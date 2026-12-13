// Does what the commands ask for: opens, closes, adds, removes and lists UIs.
import { Entity, ItemStack, Player } from "@minecraft/server";
import { ChestUI } from "../chestui";
import { closeFor, openFor } from "../host/viewers";
import {
  copyLook,
  findAllUIEntities,
  findCopies,
  findOrSpawnUIEntity,
  findSavedCopy,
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
import { ItemDefinition, UIDefinition } from "./parseUIDefinition";
import { runCommandsAs } from "./playerCommands";
import {
  deleteDefinition,
  readDefinition,
  writeDefinition,
} from "./savedDefinitions";

// UIs made from command JSON. The JSON gives the commands they run, and the UI entity says how they look,
// so what commands change on a saved entity stays.

const commandUIs = new Map<string, ChestUI>();

export function savedIds(): string[] {
  return findAllUIEntities()
    .filter((entity) => readSaved(entity) && !isCopy(entity))
    .map(uiIdOf)
    .filter((id) => id !== undefined)
    .sort();
}

export function openJson(players: Player[], definition: UIDefinition): void {
  const items = createItems(definition);
  for (const player of players) {
    if (!player.isValid) continue;
    const ui = new ChestUI(definition.layout);
    draw(ui, definition, items);
    setEventHandlers(ui, definition, false);
    ui.show(player);
  }
}

export function openId(players: Player[], id: string, entity: Entity): void {
  if (!entity.isValid) return;
  const definition = readDefinition(id);

  for (const player of players) {
    if (!player.isValid) continue;
    if (!definition) {
      openScriptUI(entity, player);
    } else if (readShared(entity)) {
      openSharedUI(entity, definition, player);
    } else {
      openOwnCopy(entity, id, definition, player);
    }
  }
}

function openScriptUI(entity: Entity, player: Player): void {
  openFor(entity, player);
}

function openSharedUI(
  entity: Entity,
  definition: UIDefinition,
  player: Player,
): void {
  getOrCreateChestUI(entity, definition).show(player);
}

function openOwnCopy(
  entity: Entity,
  id: string,
  definition: UIDefinition,
  player: Player,
): void {
  const savedCopyEntity = findSavedCopy(id, player.name);
  if (savedCopyEntity) {
    getOrCreateChestUI(savedCopyEntity, definition).show(player);
  } else {
    openNewCopy(entity, id, definition, player);
  }
}

function openNewCopy(
  from: Entity,
  id: string,
  definition: UIDefinition,
  player: Player,
): void {
  findOrSpawnUIEntity(newUIId(), (copy) => {
    if (!player.isValid || !from.isValid) {
      copy.remove();
      return;
    }

    copyLook(from, copy);
    const saved = readKeepsCopies(from);
    markAsCopy(copy, id, saved ? player.name : undefined);
    writeSaved(copy, saved);
    getOrCreateChestUI(copy, definition).show(player);
  });
}

export function closeUIs(players: Player[]): void {
  for (const player of players) {
    if (player.isValid) closeFor(player);
  }
}

export function addUI(
  id: string,
  json: string,
  definition: UIDefinition,
  keepsItems: boolean,
  shared: boolean,
): void {
  const items = createItems(definition);
  // Left when its entity was removed by something else, such as /kill.
  commandUIs.get(id)?.dispose();
  commandUIs.delete(id);

  findOrSpawnUIEntity(id, (entity) => {
    // Players get copies of this entity unless it is shared, so it stays even when their items do not.
    writeSaved(entity, true);
    writeShared(entity, shared);
    writeKeepsCopies(entity, keepsItems && !shared);
    draw(getOrCreateChestUI(entity, definition), definition, items);
    writeDefinition(id, json);
  });
}

/** Removes a saved UI with the copies players have of it. */
export function removeSaved(id: string, entity: Entity): void {
  // Another command may have removed it since it was found.
  if (entity.isValid) removeUI(entity);
  for (const copy of findCopies(id)) removeUI(copy);
  deleteDefinition(id);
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
function getOrCreateChestUI(entity: Entity, definition: UIDefinition): ChestUI {
  const id = uiIdOf(entity);
  if (!id) throw new Error("This UI entity has no ID tag.");

  const known = commandUIs.get(id);
  if (known) {
    return known;
  } else {
    const saved = readSaved(entity);
    const ui = new ChestUI(definition.layout, { id, saved });
    setEventHandlers(ui, definition, saved);
    commandUIs.set(id, ui);
    return ui;
  }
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

function setEventHandlers(
  ui: ChestUI,
  definition: UIDefinition,
  saved: boolean,
): void {
  ui.onClick(({ player, key, slot }) => {
    const item = definition.items.get(key);
    if (!item) return;
    runCommandsAs(player, item.commands, { key, slot });
    if (item.close) ui.close(player);
  });

  ui.onInput(({ player, key, slot, item }) => {
    runCommandsAs(player, definition.onInput, {
      key,
      slot,
      item: item?.typeId ?? "",
      amount: item?.amount ?? 0,
    });
  });

  ui.onClose(({ player, reason }) => {
    if (!saved) {
      commandUIs.delete(ui.id);
      if (player && definition.returnInputs) {
        ui.returnInputItems(player);
      }
    }
    if (player) {
      runCommandsAs(player, definition.onClose, { reason });
    }
  });
}
