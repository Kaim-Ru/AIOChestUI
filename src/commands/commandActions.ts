import { Entity, ItemStack, Player, world } from "@minecraft/server";
import { ChestUI, ChestUIClickEvent, ChestUIInputEvent } from "../chestui";
import { openFor } from "../host/viewers";
import {
  copyLook,
  findCopies,
  findOrCreateUI,
  findUIs,
  isCopy,
  markAsCopy,
  readKeepsCopies,
  readSaved,
  readShared,
  uiIdOf,
  writeKeepsCopies,
  writeSaved,
  writeShared,
} from "../shared/store";
import { newUIId } from "../shared/uiId";
import { runCommandsAs } from "./playerCommands";
import { ChestUISpec, ItemSpec, parseSpec } from "./spec";

// UIs made from command JSON. The JSON gives the commands they run, and the UI entity says how they look,
// so what commands change on a saved entity stays.

// The JSON of a saved UI.
const SPEC_PREFIX = "chestui:spec:";

const commandUIs = new Map<string, ChestUI>();

const savedUIs = (id: string): Entity[] => findUIs(id).filter(readSaved);

export const isSaved = (id: string): boolean => savedUIs(id).length > 0;

export function savedIds(): string[] {
  return findUIs()
    .filter((entity) => readSaved(entity) && !isCopy(entity))
    .map(uiIdOf)
    .filter((id) => id !== undefined)
    .sort();
}

function savedSpec(id: string): ChestUISpec | undefined {
  const json = world.getDynamicProperty(SPEC_PREFIX + id);
  if (typeof json !== "string") return undefined;
  try {
    return parseSpec(json);
  } catch (error) {
    console.warn(`[ChestUI] The saved JSON of "${id}" is invalid: ${error}`);
    return undefined;
  }
}

export function openJson(players: Player[], spec: ChestUISpec): void {
  const items = createItems(spec);
  for (const player of players) {
    if (!player.isValid) continue;
    const ui = new ChestUI(spec.layout);
    draw(ui, spec, items);
    runCommandsOf(ui, spec, false);
    ui.show(player);
  }
}

export function openId(players: Player[], id: string): void {
  const entity = findUIs(id)[0];
  if (!entity) throw new Error(`No ChestUI with ID "${id}".`);
  const spec = savedSpec(id);

  for (const player of players) {
    if (!player.isValid) continue;
    // Without JSON the UI belongs to a script, which handles what happens in it.
    if (!spec) openFor(entity, player);
    else if (readShared(entity)) uiOf(entity, id, spec).show(player);
    else openOwnCopy(entity, id, spec, player);
  }
}

function openOwnCopy(
  from: Entity,
  id: string,
  spec: ChestUISpec,
  player: Player,
): void {
  const keepsCopies = readKeepsCopies(from);
  const kept = keepsCopies ? findCopies(id, player.name)[0] : undefined;
  const keptId = kept && uiIdOf(kept);
  if (kept && keptId) uiOf(kept, keptId, spec).show(player);
  else openNewCopy(from, id, spec, player, keepsCopies);
}

function openNewCopy(
  from: Entity,
  id: string,
  spec: ChestUISpec,
  player: Player,
  saved: boolean,
): void {
  const copyId = newUIId();
  findOrCreateUI(copyId, (copy) => {
    if (!player.isValid || !from.isValid) {
      copy.remove();
      return;
    }

    copyLook(from, copy);
    markAsCopy(copy, id, saved ? player.name : undefined);
    writeSaved(copy, saved);
    uiOf(copy, copyId, spec).show(player);
  });
}

export function saveUI(
  id: string,
  json: string,
  spec: ChestUISpec,
  saved: boolean,
  shared: boolean,
): void {
  const items = createItems(spec);
  // Left when its entity was removed by something else, such as /kill.
  commandUIs.get(id)?.dispose();
  commandUIs.delete(id);

  findOrCreateUI(id, (entity) => {
    // The definition is always kept; `saved` is about what players put in.
    writeSaved(entity, true);
    writeShared(entity, shared);
    writeKeepsCopies(entity, saved && !shared);
    draw(uiOf(entity, id, spec), spec, items);
    world.setDynamicProperty(SPEC_PREFIX + id, json);
  });
}

/** Removes a saved UI with the copies players have of it. */
export function removeSaved(id: string): void {
  for (const entity of [...savedUIs(id), ...findCopies(id)]) removeUI(entity);
  world.setDynamicProperty(SPEC_PREFIX + id, undefined);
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

/** The ChestUI of `entity`, which keeps how it looks and only gets the commands of `spec`. */
function uiOf(entity: Entity, id: string, spec: ChestUISpec): ChestUI {
  const known = commandUIs.get(id);
  if (known) return known;

  const saved = readSaved(entity);
  const ui = new ChestUI(spec.layout, { id, saved });
  runCommandsOf(ui, spec, saved);
  commandUIs.set(id, ui);
  return ui;
}

function createItems(spec: ChestUISpec): Map<string, ItemStack> {
  const items = new Map<string, ItemStack>();
  for (const [key, item] of spec.items) {
    items.set(key, createItem(item));
  }
  return items;
}

function createItem(spec: ItemSpec): ItemStack {
  const item = new ItemStack(spec.item, spec.amount);
  if (spec.name !== undefined) item.nameTag = spec.name;
  if (spec.lore) item.setLore(spec.lore);
  return item;
}

function draw(
  ui: ChestUI,
  spec: ChestUISpec,
  items: ReadonlyMap<string, ItemStack>,
): void {
  ui.title(spec.title).theme(spec.theme);
  for (const [key, { options }] of spec.items) {
    ui.item(key, items.get(key), options);
  }
}

function runCommandsOf(ui: ChestUI, spec: ChestUISpec, saved: boolean): void {
  ui.onClick((event) => handleClick(event, spec))
    .onInput((event) => handleInput(event, spec))
    .onClose(({ player, reason }) => {
      if (!saved) commandUIs.delete(ui.id);
      if (!player) return;
      if (!saved && spec.returnInputs) ui.returnInputItems(player);
      runCommandsAs(player, spec.onClose, { reason });
    });
}

function handleClick(
  { ui, player, key, slot }: ChestUIClickEvent,
  spec: ChestUISpec,
): void {
  const item = spec.items.get(key);
  if (!item) return;
  runCommandsAs(player, item.commands, { key, slot });
  if (item.close) ui.close(player);
}

function handleInput(
  { player, key, slot, item }: ChestUIInputEvent,
  spec: ChestUISpec,
): void {
  runCommandsAs(player, spec.onInput, {
    key,
    slot,
    item: item?.typeId ?? "",
    amount: item?.amount ?? 0,
  });
}
