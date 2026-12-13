// Finds, spawns, reads and writes the UI entities; no other module touches what is in them.
import { Entity, ItemStack, system, world } from "@minecraft/server";
import { inventoryOf, isChunkLoaded, spawnEntity } from "./compat";
import { COLUMNS, INPUT_KEY, keyAt, MAX_SLOTS } from "./grid";
import { SlotOptions } from "./slotOptions";
import {
  isSlotTag,
  parseSlotTags,
  SlotFlags,
  slotTagPrefix,
  slotTagsOf,
} from "./slotTags";
import { DEFAULT_THEME, isTheme } from "./theme";

// Every ChestUI is a chestui:ui entity: its name is the title, its inventory holds the slots and its tags the rest.
const UI_ENTITY = "chestui:ui";
// The host keeps this chunk loaded with a ticking area.
export const UI_ENTITY_LOCATION = { x: 8, y: 310, z: 8 };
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
const LOCATION_CHECK_TICKS = 10;

export interface KeyDefinition {
  readonly item?: ItemStack;
  readonly options: SlotOptions;
}

export const isUIEntity = (entity: Entity): boolean =>
  entity.typeId === UI_ENTITY;

export const uiIdOf = (entity: Entity): string | undefined =>
  tagValue(entity, ID_PREFIX);

// UI entities are made and found at one location, so everything waits until it is loaded.
const locationLoaded = new Promise<void>((resolve) => {
  const check = (): void => {
    if (isChunkLoaded(UI_ENTITY_LOCATION)) {
      resolve();
    } else {
      system.runTimeout(check, LOCATION_CHECK_TICKS);
    }
  };
  system.run(check);
});

function whenLocationLoaded(run: () => void): void {
  locationLoaded.then(() => system.run(run));
}

function spawnUIEntity(id: string): Entity {
  const entity = spawnEntity(UI_ENTITY, UI_ENTITY_LOCATION);
  entity.addTag(ID_PREFIX + id);
  return entity;
}

/** Hands over the UI entity with `id`, made when there is none yet. */
export function findOrSpawnUIEntity(
  id: string,
  found: (entity: Entity) => void,
): void {
  whenLocationLoaded(() => found(findUIEntity(id) ?? spawnUIEntity(id)));
}

export function findUIEntity(id: string): Entity | undefined {
  return queryUIEntities([ID_PREFIX + id])[0];
}

export function findSavedUIEntity(id: string): Entity | undefined {
  const entity = findUIEntity(id);
  return entity && readSaved(entity) ? entity : undefined;
}

export function findAllUIEntities(): Entity[] {
  return queryUIEntities();
}

/** The copies players have of the UI with `id`. */
export function findCopies(id: string): Entity[] {
  return queryUIEntities([COPY_PREFIX + id]);
}

/** The saved copy `ownerName` has of the UI with `id`, if there is one. */
export function findSavedCopy(
  id: string,
  ownerName: string,
): Entity | undefined {
  return queryUIEntities([COPY_PREFIX + id, OWNER_PREFIX + ownerName])[0];
}

function queryUIEntities(tags?: string[]): Entity[] {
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
  copyLookTags(from, to);
  copySlotItems(from, to);
}

const LOOK_TAG_PREFIXES = [THEME_PREFIX, ROWS_PREFIX, LAYOUT_PREFIX];

function copyLookTags(from: Entity, to: Entity): void {
  for (const tag of from.getTags()) {
    if (isLookTag(tag)) to.addTag(tag);
  }
}

function isLookTag(tag: string): boolean {
  return (
    isSlotTag(tag) || LOOK_TAG_PREFIXES.some((prefix) => tag.startsWith(prefix))
  );
}

function copySlotItems(from: Entity, to: Entity): void {
  const items = readSlotItems(from, MAX_SLOTS);
  items.forEach((item, slot) => writeSlotItem(to, slot, item));
}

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
  return parseSlotTags(entity.getTags());
}

function writeSlotTags(
  entity: Entity,
  slot: number,
  options: SlotOptions,
): void {
  removeTags(entity, slotTagPrefix(slot));
  for (const tag of slotTagsOf(slot, options)) entity.addTag(tag);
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
