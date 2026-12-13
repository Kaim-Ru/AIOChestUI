import { Entity, ItemStack, Player, world } from "@minecraft/server";
import { ChestUI, ChestUIClickEvent, ChestUIInputEvent } from "../chestui";
import { openFor } from "../host/viewers";
import {
  copyLook,
  findAllUIEntities,
  findCopies,
  findOrSpawnUIEntity,
  findSavedCopy,
  findSavedUIEntity,
  findUIEntity,
  isCopy,
  markAsCopy,
  readKeepsCopies,
  readSaved,
  readShared,
  uiIdOf,
  writeKeepsCopies,
  writeSaved,
  writeShared,
} from "../shared/uiEntityOperations";
import { newUIId } from "../shared/uiId";
import { runCommandsAs } from "./playerCommands";
import {
  ItemDefinition,
  parseUIDefinition,
  UIDefinition,
} from "./parseUIDefinition";

// UIs made from command JSON. The JSON gives the commands they run, and the UI entity says how they look,
// so what commands change on a saved entity stays.

// The JSON of a saved UI.
const DEFINITION_PREFIX = "chestui:spec:";

const commandUIs = new Map<string, ChestUI>();

export const isSaved = (id: string): boolean =>
  findSavedUIEntity(id) !== undefined;

export function savedIds(): string[] {
  return findAllUIEntities()
    .filter((entity) => readSaved(entity) && !isCopy(entity))
    .map(uiIdOf)
    .filter((id) => id !== undefined)
    .sort();
}

function savedDefinition(id: string): UIDefinition | undefined {
  const json = world.getDynamicProperty(DEFINITION_PREFIX + id);
  if (typeof json !== "string") return undefined;
  try {
    return parseUIDefinition(json);
  } catch (error) {
    console.warn(`[ChestUI] The saved JSON of "${id}" is invalid: ${error}`);
    return undefined;
  }
}

export function openJson(players: Player[], definition: UIDefinition): void {
  const items = createItems(definition);
  for (const player of players) {
    if (!player.isValid) continue;
    const ui = new ChestUI(definition.layout);
    draw(ui, definition, items);
    runCommandsOf(ui, definition, false);
    ui.show(player);
  }
}

export function openId(players: Player[], id: string): void {
  const entity = findUIEntity(id);
  if (!entity) throw new Error(`No ChestUI with ID "${id}".`);
  const definition = savedDefinition(id);

  for (const player of players) {
    if (!player.isValid) continue;
    // Without JSON the UI belongs to a script, which handles what happens in it.
    if (!definition) openFor(entity, player);
    else if (readShared(entity)) uiOf(entity, id, definition).show(player);
    else openOwnCopy(entity, id, definition, player);
  }
}

function openOwnCopy(
  from: Entity,
  id: string,
  definition: UIDefinition,
  player: Player,
): void {
  const keepsCopies = readKeepsCopies(from);
  const kept = keepsCopies ? findSavedCopy(id, player.name) : undefined;
  const keptId = kept && uiIdOf(kept);
  if (kept && keptId) uiOf(kept, keptId, definition).show(player);
  else openNewCopy(from, id, definition, player, keepsCopies);
}

function openNewCopy(
  from: Entity,
  id: string,
  definition: UIDefinition,
  player: Player,
  saved: boolean,
): void {
  const copyId = newUIId();
  findOrSpawnUIEntity(copyId, (copy) => {
    if (!player.isValid || !from.isValid) {
      copy.remove();
      return;
    }

    copyLook(from, copy);
    markAsCopy(copy, id, saved ? player.name : undefined);
    writeSaved(copy, saved);
    uiOf(copy, copyId, definition).show(player);
  });
}

export function saveUI(
  id: string,
  json: string,
  definition: UIDefinition,
  saved: boolean,
  shared: boolean,
): void {
  const items = createItems(definition);
  // Left when its entity was removed by something else, such as /kill.
  commandUIs.get(id)?.dispose();
  commandUIs.delete(id);

  findOrSpawnUIEntity(id, (entity) => {
    // The definition is always kept; `saved` is about what players put in.
    writeSaved(entity, true);
    writeShared(entity, shared);
    writeKeepsCopies(entity, saved && !shared);
    draw(uiOf(entity, id, definition), definition, items);
    world.setDynamicProperty(DEFINITION_PREFIX + id, json);
  });
}

/** Removes a saved UI with the copies players have of it. */
export function removeSaved(id: string): void {
  const entity = findSavedUIEntity(id);
  if (entity) removeUI(entity);
  for (const copy of findCopies(id)) removeUI(copy);
  world.setDynamicProperty(DEFINITION_PREFIX + id, undefined);
}

function removeUI(entity: Entity): void {
  const id = uiIdOf(entity);
  const ui = id && commandUIs.get(id);
  if (!ui) {
    // Nobody has opened it since the world loaded, or it belongs to a script.
    entity.remove();
    return;
  }
  commandUIs.delete(ui.id);
  ui.dispose();
}

/** The ChestUI of `entity`, which keeps how it looks and only gets the commands of `definition`. */
function uiOf(entity: Entity, id: string, definition: UIDefinition): ChestUI {
  const known = commandUIs.get(id);
  if (known) return known;

  const saved = readSaved(entity);
  const ui = new ChestUI(definition.layout, { id, saved });
  runCommandsOf(ui, definition, saved);
  commandUIs.set(id, ui);
  return ui;
}

function createItems(definition: UIDefinition): Map<string, ItemStack> {
  const items = new Map<string, ItemStack>();
  for (const [key, item] of definition.items) {
    items.set(key, createItem(item));
  }
  return items;
}

function createItem(definition: ItemDefinition): ItemStack {
  const { item: itemId, amount, name, lore } = definition;
  const item = new ItemStack(itemId, amount);
  if (name !== undefined) item.nameTag = name;
  if (lore) item.setLore(lore);
  return item;
}

function draw(
  ui: ChestUI,
  definition: UIDefinition,
  items: ReadonlyMap<string, ItemStack>,
): void {
  ui.title(definition.title).theme(definition.theme);
  for (const [key, { options }] of definition.items) {
    ui.item(key, items.get(key), options);
  }
}

function runCommandsOf(
  ui: ChestUI,
  definition: UIDefinition,
  saved: boolean,
): void {
  ui.onClick((event) => handleClick(event, definition))
    .onInput((event) => handleInput(event, definition))
    .onClose(({ player, reason }) => {
      if (!saved) commandUIs.delete(ui.id);
      if (!player) return;
      if (!saved && definition.returnInputs) ui.returnInputItems(player);
      runCommandsAs(player, definition.onClose, { reason });
    });
}

function handleClick(
  { ui, player, key, slot }: ChestUIClickEvent,
  definition: UIDefinition,
): void {
  const item = definition.items.get(key);
  if (!item) return;
  runCommandsAs(player, item.commands, { key, slot });
  if (item.close) ui.close(player);
}

function handleInput(
  { player, key, slot, item }: ChestUIInputEvent,
  definition: UIDefinition,
): void {
  runCommandsAs(player, definition.onInput, {
    key,
    slot,
    item: item?.typeId ?? "",
    amount: item?.amount ?? 0,
  });
}
