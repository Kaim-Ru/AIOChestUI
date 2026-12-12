import { Entity, ItemStack, system, world } from "@minecraft/server";
import { BLANK_KEY, COLUMNS, keyAt, MAX_SLOTS } from "./grid";
import { MAX_LABEL_OFFSET, SlotOptions } from "./slotOptions";
import { inventoryOf, isChunkLoaded, spawnEntity } from "./compat";
import { DEFAULT_THEME, isTheme } from "./theme";

// Every ChestUI is a chestui:ui entity: its name is the title, its inventory holds the slots and its tags the rest.
export const UI_ENTITY = "chestui:ui";
// The host keeps this chunk loaded with a ticking area.
export const STORE_LOCATION = { x: 8, y: 310, z: 8 };
// Kept when the world closes; the other UI entities are removed when they load again.
export const SAVED_TAG = "chestui:saved";
// Opened as is by ID, instead of as a copy for each player.
export const SHARED_TAG = "chestui:shared";
const ID_PREFIX = "chestui:id:";
const THEME_PREFIX = "chestui:theme:";
const ROWS_PREFIX = "chestui:rows:";
const VIEWER_PREFIX = "chestui:viewer:";
const SLOT_TAG =
  /^chestui:(?<slot>\d+):(?<name>input|disabled|notooltip|noshadow|offset|label|sound)(?::(?<value>[\s\S]*))?$/;
const DEFAULT_SOUND = "random.click";
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_\-.]{0,63}$/;
const STORE_CHECK_TICKS = 10;

export interface KeyDefinition {
  readonly item?: ItemStack;
  readonly options: SlotOptions;
}

export interface SlotFlags {
  input: boolean;
  disabled: boolean;
  tooltip: boolean;
  labelShadow: boolean;
  labelOffset: readonly [number, number];
  label?: string;
  // Empty plays nothing.
  sound: string;
}

// The random part keeps two add-ons that make a UI in the same millisecond apart.
const RANDOM_ID_CHARS = 8;
const ID_RADIX = 36;
let idCount = 0;

function randomIdPart(): string {
  return Array.from({ length: RANDOM_ID_CHARS }, () =>
    Math.floor(Math.random() * ID_RADIX).toString(ID_RADIX),
  ).join("");
}

// Chosen IDs start with a letter or digit, so generated ones start with "_".
export function newUIId(): string {
  const time = Date.now().toString(ID_RADIX);
  const count = (idCount++).toString(ID_RADIX);
  return `_${time}${count}${randomIdPart()}`;
}

export function assertUIId(id: string): void {
  if (!ID_PATTERN.test(id)) {
    throw new Error(
      `Invalid ID "${id}": IDs start with a letter or digit and use up to 64 letters, digits, _, - and .`,
    );
  }
}

export const idTag = (id: string): string => ID_PREFIX + id;
export const viewerTag = (playerName: string): string =>
  VIEWER_PREFIX + playerName;
export const hasViewers = (entity: Entity): boolean =>
  entity.getTags().some((tag) => tag.startsWith(VIEWER_PREFIX));

export function tagValue(entity: Entity, prefix: string): string | undefined {
  return entity
    .getTags()
    .find((tag) => tag.startsWith(prefix))
    ?.slice(prefix.length);
}

export const uiIdOf = (entity: Entity): string | undefined =>
  tagValue(entity, ID_PREFIX);

// UI entities are made and found in the store chunk, so everything waits until it is loaded.
const storeReady = new Promise<void>((resolve) => {
  const check = (): void => {
    if (isChunkLoaded(STORE_LOCATION)) resolve();
    else system.runTimeout(check, STORE_CHECK_TICKS);
  };
  system.run(check);
});

export function spawnUIEntity(
  id: string,
  spawned: (entity: Entity) => void,
): void {
  void storeReady.then(() =>
    system.run(() => {
      const entity = spawnEntity(UI_ENTITY, STORE_LOCATION);
      entity.addTag(idTag(id));
      spawned(entity);
    }),
  );
}

export function findUIs(id?: string): Entity[] {
  return world.getDimension("overworld").getEntities({
    type: UI_ENTITY,
    tags: id === undefined ? undefined : [idTag(id)],
  });
}

function removeTags(entity: Entity, prefix: string): void {
  for (const tag of entity.getTags()) {
    if (tag.startsWith(prefix)) entity.removeTag(tag);
  }
}

function setTagValue(entity: Entity, prefix: string, value: string): void {
  removeTags(entity, prefix);
  entity.addTag(prefix + value);
}

/** Whether `tag` describes the look of the UI: its theme, rows or a slot. */
export const isLookTag = (tag: string): boolean =>
  tag.startsWith(THEME_PREFIX) ||
  tag.startsWith(ROWS_PREFIX) ||
  SLOT_TAG.test(tag);

export function writeTitle(entity: Entity, title: string): void {
  entity.nameTag = title;
}

export function readTitle(entity: Entity): string {
  return entity.nameTag;
}

export function writeTheme(entity: Entity, theme: string): void {
  setTagValue(entity, THEME_PREFIX, theme);
}

export function readTheme(entity: Entity): string {
  const theme = tagValue(entity, THEME_PREFIX);
  return theme && isTheme(theme) ? theme : DEFAULT_THEME;
}

export function readRows(entity: Entity): number | undefined {
  const rows = Number(tagValue(entity, ROWS_PREFIX));
  return Number.isInteger(rows) && rows >= 1 && rows * COLUMNS <= MAX_SLOTS
    ? rows
    : undefined;
}

export function readSlotFlags(entity: Entity): SlotFlags[] {
  const flags = Array.from({ length: MAX_SLOTS }, defaultSlotFlags);
  for (const tag of entity.getTags()) {
    const { slot, name, value } = tag.match(SLOT_TAG)?.groups ?? {};
    const slotFlags = flags[Number(slot)];
    if (slotFlags) applySlotTag(slotFlags, name, value);
  }
  return flags;
}

function defaultSlotFlags(): SlotFlags {
  return {
    input: false,
    disabled: false,
    tooltip: true,
    labelShadow: true,
    labelOffset: [0, 0],
    sound: DEFAULT_SOUND,
  };
}

function applySlotTag(flags: SlotFlags, name: string, value = ""): void {
  switch (name) {
    case "input":
      flags.input = true;
      break;
    case "disabled":
      flags.disabled = true;
      break;
    case "notooltip":
      flags.tooltip = false;
      break;
    case "noshadow":
      flags.labelShadow = false;
      break;
    case "offset":
      flags.labelOffset = parseOffset(value);
      break;
    case "label":
      flags.label = value;
      break;
    case "sound":
      flags.sound = value;
      break;
  }
}

// Offsets written by hand into a tag are kept within what the RP can read.
function parseOffset(text: string): [number, number] {
  const [x, y] = text.split(",").map((part) => Math.round(Number(part)) || 0);
  const clamp = (value = 0): number =>
    Math.max(-MAX_LABEL_OFFSET, Math.min(MAX_LABEL_OFFSET, value));
  return [clamp(x), clamp(y)];
}

/** The tags {@link readSlotFlags} reads `options` back from, without their slot prefix. */
function slotTagsOf(options: SlotOptions): string[] {
  if (options.input) return ["input"];

  const { disabled, tooltip, labelShadow, labelOffset, sound, label } = options;
  const tags: string[] = [];
  if (disabled) tags.push("disabled");
  if (tooltip === false) tags.push("notooltip");
  if (labelShadow === false) tags.push("noshadow");
  if (labelOffset) tags.push(`offset:${labelOffset.join(",")}`);
  if (sound !== undefined) tags.push(`sound:${sound || ""}`);
  if (label !== undefined) tags.push(`label:${label}`);
  return tags;
}

function writeSlotTags(
  entity: Entity,
  slot: number,
  options: SlotOptions,
): void {
  const prefix = `chestui:${slot}:`;
  removeTags(entity, prefix);
  for (const tag of slotTagsOf(options)) entity.addTag(prefix + tag);
}

/** Writes every slot; slots that are input slots before and after keep what they hold. */
export function writeLayout(
  entity: Entity,
  rows: readonly string[],
  definitionOf: (key: string) => KeyDefinition | undefined,
): void {
  const inventory = inventoryOf(entity);
  const flagsBefore = readSlotFlags(entity);
  setTagValue(entity, ROWS_PREFIX, String(rows.length));

  flagsBefore.forEach(({ input: wasInput }, slot) => {
    const key = keyAt(rows, slot);
    const { item, options = {} }: Partial<KeyDefinition> =
      (key === BLANK_KEY ? undefined : definitionOf(key)) ?? {};
    writeSlotTags(entity, slot, options);
    const keepsItem = wasInput && options.input;
    if (!keepsItem) inventory.setItem(slot, item?.clone());
  });
}

export function writeSlots(
  entity: Entity,
  slots: readonly number[],
  { item, options }: KeyDefinition,
): void {
  for (const slot of slots) {
    writeSlotTags(entity, slot, options);
    inventoryOf(entity).setItem(slot, item?.clone());
  }
}

/** Puts what the input slots of `from` hold into the same slots of `to` where those are input slots too. */
export function restoreInputItems(from: Entity, to: Entity): void {
  const fromFlags = readSlotFlags(from);
  const toFlags = readSlotFlags(to);
  const source = inventoryOf(from);
  const target = inventoryOf(to);
  for (let slot = 0; slot < MAX_SLOTS; slot++) {
    if (fromFlags[slot].input && toFlags[slot].input) {
      target.setItem(slot, source.getItem(slot));
    }
  }
}

/** What the input slots among `slots` hold, by slot. */
export function readInputItems(
  entity: Entity,
  slots: readonly number[],
): Map<number, ItemStack> {
  const flags = readSlotFlags(entity);
  const inventory = inventoryOf(entity);
  const items = new Map<number, ItemStack>();
  for (const slot of slots) {
    const item = flags[slot]?.input ? inventory.getItem(slot) : undefined;
    if (item) items.set(slot, item);
  }
  return items;
}

export function takeInputItems(
  entity: Entity,
  slots: readonly number[],
): ItemStack[] {
  const items = readInputItems(entity, slots);
  const inventory = inventoryOf(entity);
  for (const slot of items.keys()) inventory.setItem(slot);
  return [...items.values()];
}

/** Removes the UI entities left with `id` besides `entity`; a saved one first gives its input items to `entity`. */
export function replaceEntitiesLeftWithSameId(
  id: string,
  entity: Entity,
  saved: boolean,
): void {
  const leftovers = findUIs(id).filter((old) => old.id !== entity.id);
  for (const old of leftovers) {
    if (saved && old.hasTag(SAVED_TAG)) restoreInputItems(old, entity);
    old.remove();
  }
}
