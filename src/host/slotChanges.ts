// Turns slot changes into clicks and inputs, and makes the clicks that scripts ask for.
import { ItemStack, Player, system, VirtualContainer } from "@minecraft/server";
import { writeSlotItem } from "../shared/uiEntityOperations";
import { emit } from "./messages";
import { ownerOf, RenderedSlot, Screen } from "./screens";
import { viewerOf } from "./viewers";

// Long enough for the empty slot to be seen.
const PRESS_TICKS = 2;

/** Call when the game reports that `player` changed a slot of `container`; changes made by scripts are not reported. */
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
    writeSlotItem(screen.entity, slot, item);
    screen.rendered[slot] = { ...rendered, item, shown: item };
    emit({ type: "input", ui: screen.id, player: player.id, slot });
    return;
  }

  // The RP turns every click on a display slot into a drop, so any change there is a click.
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
  container.setItem(slot, undefined);
  system.runTimeout(() => {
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
  // An empty slot only makes the sound.
  if (!rendered.item) return;
  emit({ type: "click", ui: screen.id, player: player.id, slot });
}

function isClickable(
  rendered: RenderedSlot | undefined,
): rendered is RenderedSlot {
  return (
    rendered !== undefined && !rendered.flags.input && !rendered.flags.disabled
  );
}
