import { Entity, ItemStack, system, world } from "@minecraft/server";
import { COLUMNS, INPUT_KEY, keyAt, MAX_SLOTS } from "./grid";
import { MAX_LABEL_OFFSET, SlotOptions } from "./slotOptions";
import { inventoryOf, isChunkLoaded, spawnEntity } from "./compat";
import { DEFAULT_THEME, isTheme } from "./theme";

// Every ChestUI is a chestui:ui entity: its name is the title, its inventory holds the slots and its tags the rest.
// Only this module reads and writes them.
const UI_ENTITY = "chestui:ui";
// The host keeps this chunk loaded with a ticking area.
export const STORE_LOCATION = { x: 8, y: 310, z: 8 };
// Kept when the world closes; the other UI entities are removed when they load again.
const SAVED_TAG = "chestui:saved";
// One UI for everyone; without this tag a UI saved by a command gives each player a copy.
const SHARED_TAG = "chestui:shared";
// With this tag the copies are saved too.
const KEEP_COPIES_TAG = "chestui:keepcopies";
const COPY_PREFIX = "chestui:copyof:";
const OWNER_PREFIX = "chestui:owner:";
const ID_PREFIX = "chestui:id:";
const THEME_PREFIX = "chestui:theme:";
const ROWS_PREFIX = "chestui:rows:";
// The keys of every slot, to tell whether a UI left from before still has the same layout.
const LAYOUT_PREFIX = "chestui:layout:";
const VIEWER_PREFIX = "chestui:viewer:";
const SLOT_TAG =
  /^chestui:(?<slot>\d+):(?<name>input|disabled|notooltip|noshadow|offset|label|sound)(?::(?<value>[\s\S]*))?$/;
const DEFAULT_SOUND = "random.click";
const ID_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_\-.]{0,63}$/;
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

export function newUIId(): string {
  const time = Date.now().toString(ID_RADIX);
  const count = (idCount++).toString(ID_RADIX);
  return `_${time}${count}${randomIdPart()}`;
}

export function assertUIId(id: string): void {
  if (!ID_PATTERN.test(id)) {
    throw new Error(
      `Invalid ID "${id}": IDs start with a letter, digit or _ and use up to 64 letters, digits, _, - and .`,
    );
  }
}

export const isUIEntity = (entity: Entity): boolean =>
  entity.typeId === UI_ENTITY;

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

function whenStoreReady(run: () => void): void {
  storeReady.then(() => system.run(run));
}

function createUIEntity(id: string): Entity {
  const entity = spawnEntity(UI_ENTITY, STORE_LOCATION);
  entity.addTag(ID_PREFIX + id);
  return entity;
}

/** Hands over the UI entity with `id`, made when there is none yet. */
export function findOrCreateUI(
  id: string,
  found: (entity: Entity) => void,
): void {
  whenStoreReady(() => found(findUIs(id)[0] ?? createUIEntity(id)));
}

export function findUIs(id?: string): Entity[] {
  return queryUIs(id === undefined ? undefined : [ID_PREFIX + id]);
}

/** The copies players have of the UI with `id`, or only those saved for `ownerName`. */
export function findCopies(id: string, ownerName?: string): Entity[] {
  return queryUIs(
    ownerName
      ? [COPY_PREFIX + id, OWNER_PREFIX + ownerName]
      : [COPY_PREFIX + id],
  );
}

function queryUIs(tags?: string[]): Entity[] {
  return world.getDimension("overworld").getEntities({ type: UI_ENTITY, tags });
}

function tagValue(entity: Entity, prefix: string): string | undefined {
  return entity
    .getTags()
    .find((tag) => tag.startsWith(prefix))
    ?.slice(prefix.length);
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

function writeFlag(entity: Entity, tag: string, value: boolean): void {
  if (value) {
    entity.addTag(tag);
  } else {
    entity.removeTag(tag);
  }
}

export function readSaved(entity: Entity): boolean {
  return entity.hasTag(SAVED_TAG);
}

export function writeSaved(entity: Entity, saved: boolean): void {
  writeFlag(entity, SAVED_TAG, saved);
}

export function readShared(entity: Entity): boolean {
  return entity.hasTag(SHARED_TAG);
}

export function writeShared(entity: Entity, shared: boolean): void {
  writeFlag(entity, SHARED_TAG, shared);
}

export function readKeepsCopies(entity: Entity): boolean {
  return entity.hasTag(KEEP_COPIES_TAG);
}

export function writeKeepsCopies(entity: Entity, keepsCopies: boolean): void {
  writeFlag(entity, KEEP_COPIES_TAG, keepsCopies);
}

export function isCopy(entity: Entity): boolean {
  return tagValue(entity, COPY_PREFIX) !== undefined;
}

/** Makes {@link findCopies} find `entity`. */
export function markAsCopy(
  entity: Entity,
  id: string,
  ownerName?: string,
): void {
  entity.addTag(COPY_PREFIX + id);
  if (ownerName) entity.addTag(OWNER_PREFIX + ownerName);
}

export function addViewer(entity: Entity, playerName: string): void {
  entity.addTag(VIEWER_PREFIX + playerName);
}

export function removeViewer(entity: Entity, playerName: string): void {
  entity.removeTag(VIEWER_PREFIX + playerName);
}

export function clearViewers(entity: Entity): void {
  removeTags(entity, VIEWER_PREFIX);
}

export function isViewer(entity: Entity, playerName: string): boolean {
  return entity.hasTag(VIEWER_PREFIX + playerName);
}

export function hasViewers(entity: Entity): boolean {
  return tagValue(entity, VIEWER_PREFIX) !== undefined;
}

/** Copies the title, theme, layout and slots of `from`. */
export function copyLook(from: Entity, to: Entity): void {
  writeTitle(to, readTitle(from));
  for (const tag of from.getTags().filter(isLookTag)) to.addTag(tag);

  const inventory = inventoryOf(to);
  readSlotItems(from, MAX_SLOTS).forEach((item, slot) =>
    inventory.setItem(slot, item),
  );
}

const isLookTag = (tag: string): boolean =>
  tag.startsWith(THEME_PREFIX) ||
  tag.startsWith(ROWS_PREFIX) ||
  tag.startsWith(LAYOUT_PREFIX) ||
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

/** What a slot is until its key is defined. */
const undefinedSlot = (key: string): KeyDefinition => ({
  options: key === INPUT_KEY ? { input: true } : {},
});

/**
 * Writes the slots; those that are input slots before and after keep what they hold.
 * When `entity` already has this layout, slots whose key is not defined stay as they are.
 */
export function writeLayout(
  entity: Entity,
  rows: readonly string[],
  definitions: ReadonlyMap<string, KeyDefinition>,
): void {
  const layout = rows.join("");
  const hadThisLayout = tagValue(entity, LAYOUT_PREFIX) === layout;
  if (!hadThisLayout) {
    setTagValue(entity, LAYOUT_PREFIX, layout);
    setTagValue(entity, ROWS_PREFIX, String(rows.length));
  }

  const inventory = inventoryOf(entity);
  readSlotFlags(entity).forEach(({ input: wasInput }, slot) => {
    const key = keyAt(rows, slot);
    const definition = definitions.get(key);
    if (!definition && hadThisLayout) return;

    const { item, options } = definition ?? undefinedSlot(key);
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

export function readSlotItem(
  entity: Entity,
  slot: number,
): ItemStack | undefined {
  return inventoryOf(entity).getItem(slot);
}

/** What the first `count` slots hold. */
export function readSlotItems(
  entity: Entity,
  count: number,
): (ItemStack | undefined)[] {
  const inventory = inventoryOf(entity);
  return Array.from({ length: count }, (_, slot) => inventory.getItem(slot));
}

export function writeSlotItem(
  entity: Entity,
  slot: number,
  item: ItemStack | undefined,
): void {
  inventoryOf(entity).setItem(slot, item);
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
