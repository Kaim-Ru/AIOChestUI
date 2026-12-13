// Turns slot changes into clicks and inputs, and makes the clicks that scripts ask for.
import { ItemStack, Player, system, VirtualContainer } from "@minecraft/server";
import { sameItem } from "../shared/displayItem";
import { writeSlotItem } from "../shared/uiEntityOperations";
import { emit } from "./messages";
import { ownerOf, RenderedSlot, Screen } from "./screens";
import { viewerOf } from "./viewers";

// Long enough for the empty slot to be seen.
const PRESS_TICKS = 2;

// Slots emptied by a script click, so their change is not taken for a player's click.
const pressedSlots = new Set<string>();

const slotName = (screen: Screen, slot: number): string =>
  `${screen.id}|${slot}`;

/** Call when the game reports that `player` changed a slot of `container`. */
export function handleSlotChanged(
  player: Player,
  container: VirtualContainer,
  slot: number,
  item: ItemStack | undefined,
): void {
  const screen = ownerOf(container);
  const rendered = screen?.rendered[slot];
  if (!screen || !rendered || !screen.entity.isValid) return;

  if (rendered.flags.input) {
    if (sameItem(item, rendered.item)) return;
    writeSlotItem(screen.entity, slot, item);
    screen.rendered[slot] = { ...rendered, item, shown: item };
    emit({ type: "input", ui: screen.id, player: player.id, slot });
    return;
  }

  // The RP turns every click on a display slot into a drop, so any change there is a click.
  if (sameItem(item, rendered.shown)) return;
  if (pressedSlots.has(slotName(screen, slot))) return;
  container.setItem(slot, rendered.shown);
  click(screen, player, slot);
}

/** Looks like the drop a player's click makes, then fires the same click. */
export function clickByScript(
  screen: Screen,
  player: Player,
  slot: number,
): void {
  const { container } = screen;
  if (!container || !isClickable(screen.rendered[slot])) return;
  emptyForAMoment(screen, container, slot);
  click(screen, player, slot);
}

function emptyForAMoment(
  screen: Screen,
  container: VirtualContainer,
  slot: number,
): void {
  const name = slotName(screen, slot);
  if (pressedSlots.has(name)) return;

  pressedSlots.add(name);
  container.setItem(slot, undefined);
  system.runTimeout(() => {
    pressedSlots.delete(name);
    if (screen.container === container) {
      container.setItem(slot, screen.rendered[slot]?.shown);
    }
  }, PRESS_TICKS);
}

function click(screen: Screen, player: Player, slot: number): void {
  const rendered = screen.rendered[slot];
  if (!isClickable(rendered)) return;
  if (viewerOf(player.id)?.screen !== screen) return;

  const { sound } = rendered.flags;
  if (sound) player.playSound(sound);
  emit({ type: "click", ui: screen.id, player: player.id, slot });
}

function isClickable(
  rendered: RenderedSlot | undefined,
): rendered is RenderedSlot {
  return (
    rendered?.item !== undefined &&
    !rendered.flags.input &&
    !rendered.flags.disabled
  );
}
