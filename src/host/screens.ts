// Draws UI entities into the containers that players see.
import { Entity, ItemStack, system, VirtualContainer } from "@minecraft/server";
import {
  createDisplayItem,
  createUnmarkedItem,
  isDisplayItem,
  sameItem,
} from "../shared/displayItem";
import { COLUMNS } from "../shared/grid";
import { SlotFlags } from "../shared/slotTags";
import { utf8Length } from "../shared/text";
import { MAX_TITLE_BYTES, themeToken } from "../shared/theme";
import {
  readRows,
  readSlotFlags,
  readSlotItems,
  readTheme,
  readTitle,
  uiIdOf,
} from "../shared/uiEntityOperations";

/** What a UI entity says its screen looks like. */
export interface ScreenState {
  readonly title: string;
  readonly theme: string;
  readonly rows: number;
  readonly flags: readonly SlotFlags[];
  readonly items: readonly (ItemStack | undefined)[];
}

/** What a slot was drawn from, and the item put into the container. */
export interface RenderedSlot {
  readonly item?: ItemStack;
  readonly flags: SlotFlags;
  readonly shown?: ItemStack;
}

export interface Screen {
  readonly id: string;
  readonly entity: Entity;
  container?: VirtualContainer;
  /** The {@link shapeOf} the state the container was made for. */
  shape: string;
  rendered: RenderedSlot[];
}

// Long enough for the RP to see the unmarked item.
const UNMARK_TICKS = 2;

const screens = new Map<string, Screen>();
const owners = new WeakMap<VirtualContainer, Screen>();

// Queries return a new wrapper for the same entity, so screens are found by entity ID.
export function screenOf(entity: Entity): Screen | undefined {
  const known = screens.get(entity.id);
  if (known) return known;

  const id = uiIdOf(entity);
  if (!id) return undefined;
  const screen: Screen = { id, entity, shape: "", rendered: [] };
  screens.set(entity.id, screen);
  return screen;
}

export function forgetScreen(screen: Screen): void {
  screens.delete(screen.entity.id);
}

/** The screen that uses `container` now. */
export function ownerOf(container: VirtualContainer): Screen | undefined {
  const screen = owners.get(container);
  return screen?.container === container ? screen : undefined;
}

/** Nothing when the entity has no layout yet. */
export function readState(entity: Entity): ScreenState | undefined {
  const rows = readRows(entity);
  if (!rows) return undefined;

  return {
    title: readTitle(entity),
    theme: readTheme(entity),
    rows,
    flags: readSlotFlags(entity),
    items: readSlotItems(entity, rows * COLUMNS),
  };
}

/** What a container cannot change once it is made. */
export function shapeOf({ rows, theme, title }: ScreenState): string {
  return `${rows}|${theme}|${title}`;
}

// Titles set by commands can be too long, so they are cut instead of failing.
export function containerTitle({ title, theme }: ScreenState): string {
  const token = themeToken(theme);
  const characters = [...title];
  while (utf8Length(characters.join("") + token) > MAX_TITLE_BYTES) {
    characters.pop();
  }
  return characters.join("") + token;
}

/** Makes `container` the one `screen` draws into. */
export function adoptContainer(
  screen: Screen,
  container: VirtualContainer,
  state: ScreenState,
): void {
  owners.set(container, screen);
  screen.container = container;
  screen.shape = shapeOf(state);
  screen.rendered = [];
  render(screen, container, state);
}

/** Draws the slots that differ from what was drawn last. */
export function render(
  screen: Screen,
  container: VirtualContainer,
  state: ScreenState,
): void {
  state.items.forEach((item, slot) => {
    const flags = state.flags[slot];
    if (isUpToDate(screen.rendered[slot], item, flags)) return;

    const shown = flags.input ? item : createDisplayItem(item, flags);
    if (!shown && isDisplayItem(container.getItem(slot))) {
      clearDisplaySlot(screen, container, slot);
    } else {
      container.setItem(slot, shown);
    }
    screen.rendered[slot] = { item, flags, shown };
  });
}

function isUpToDate(
  rendered: RenderedSlot | undefined,
  item: ItemStack | undefined,
  flags: SlotFlags,
): boolean {
  if (!rendered) return false;
  return sameFlags(rendered.flags, flags) && sameItem(rendered.item, item);
}

function sameFlags(a: SlotFlags, b: SlotFlags): boolean {
  return (
    a.input === b.input &&
    a.disabled === b.disabled &&
    a.tooltip === b.tooltip &&
    a.labelShadow === b.labelShadow &&
    a.hideWhilePressed === b.hideWhilePressed &&
    a.buttonSize.join() === b.buttonSize.join() &&
    a.labelAlign === b.labelAlign &&
    a.labelOffset.join() === b.labelOffset.join() &&
    a.label === b.label &&
    a.sound === b.sound
  );
}

// The RP keeps a display slot's role while it is empty, since a click empties it for a moment.
// So a display slot that becomes an empty input slot first shows an unmarked item, which resets the role.
function clearDisplaySlot(
  screen: Screen,
  container: VirtualContainer,
  slot: number,
): void {
  container.setItem(slot, createUnmarkedItem());
  system.runTimeout(() => {
    if (screen.container === container && !screen.rendered[slot]?.shown) {
      container.setItem(slot, undefined);
    }
  }, UNMARK_TICKS);
}
