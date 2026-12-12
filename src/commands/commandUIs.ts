import {
  Entity,
  EntityComponentTypes,
  ItemStack,
  Player,
  world,
} from "@minecraft/server";
import { allSlots, INPUT_KEY, keyAt, MAX_SLOTS } from "../shared/grid";
import {
  findUIs,
  isLookTag,
  KeyDefinition,
  newUIId,
  readTitle,
  SAVED_TAG,
  SHARED_TAG,
  spawnUIEntity,
  tagValue,
  takeInputItems,
  UI_ENTITY,
  uiIdOf,
  writeLayout,
  writeTheme,
  writeTitle,
} from "../shared/store";
import { inventoryOf } from "../shared/compat";
import { playerById } from "../shared/players";
import { ChestUICloseMessage, ChestUIMessage } from "../shared/bus";
import { hostBus } from "../host/host";
import { closeFor, openFor, viewersOf } from "../host/viewers";
import { runCommandsAs } from "./playerCommands";
import { ChestUISpec, createItem, parseSpec } from "./spec";

// UIs made from command JSON: the JSON gives their commands, and the UI entity holds the slots.

// The JSON of a saved UI.
const SPEC_PREFIX = "chestui:spec:";
// A saved UI that is not shared gives each player a copy; with this tag the copies are saved too.
const KEEP_COPIES_TAG = "chestui:keepcopies";
const COPY_PREFIX = "chestui:copyof:";
const OWNER_PREFIX = "chestui:owner:";

// UIs opened from JSON keep their JSON here until they close.
const inlineSpecs = new Map<string, ChestUISpec>();

const copyOf = (entity: Entity): string | undefined =>
  tagValue(entity, COPY_PREFIX);

const copiesOf = (id: string, playerName?: string): Entity[] =>
  world.getDimension("overworld").getEntities({
    type: UI_ENTITY,
    tags:
      playerName === undefined
        ? [COPY_PREFIX + id]
        : [COPY_PREFIX + id, OWNER_PREFIX + playerName],
  });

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

// The JSON whose commands a UI runs: its own, or that of the saved UI it is a copy of.
function specOf(
  entity: Entity | undefined,
  id: string,
): ChestUISpec | undefined {
  return inlineSpecs.get(id) ?? savedSpec((entity && copyOf(entity)) ?? id);
}

function writeSpec(entity: Entity, spec: ChestUISpec): void {
  writeTitle(entity, spec.title);
  writeTheme(entity, spec.theme);
  const definitions = new Map<string, KeyDefinition>([
    [INPUT_KEY, { options: { input: true } }],
  ]);
  for (const [key, item] of spec.items) {
    definitions.set(key, { item: createItem(item), options: item.options });
  }
  writeLayout(entity, spec.layout, (key) => definitions.get(key));
}

function copyUI(from: Entity, to: Entity): void {
  writeTitle(to, readTitle(from));
  for (const tag of from.getTags().filter(isLookTag)) to.addTag(tag);

  const source = inventoryOf(from);
  const target = inventoryOf(to);
  for (let slot = 0; slot < MAX_SLOTS; slot++) {
    target.setItem(slot, source.getItem(slot));
  }
}

function giveItems(player: Player, items: ItemStack[]): void {
  const inventory = player.getComponent(
    EntityComponentTypes.Inventory,
  )?.container;
  for (const item of items) {
    const rest = inventory ? inventory.addItem(item) : item;
    if (rest) player.dimension.spawnItem(rest, player.location);
  }
}

export function openJson(players: Player[], spec: ChestUISpec): void {
  for (const player of players) {
    const id = newUIId();
    spawnUIEntity(id, (entity) => {
      writeSpec(entity, spec);
      inlineSpecs.set(id, spec);
      if (player.isValid) openFor(entity, player);
    });
  }
}

export function openId(players: Player[], id: string): void {
  const entity = findUIs(id)[0];
  if (!entity) throw new Error(`No ChestUI with ID "${id}".`);

  for (const player of players) {
    if (!player.isValid) continue;
    if (entity.hasTag(SHARED_TAG)) openFor(entity, player);
    else openOwnCopy(entity, id, player);
  }
}

function openOwnCopy(from: Entity, id: string, player: Player): void {
  const keepsCopies = from.hasTag(KEEP_COPIES_TAG);
  const kept = keepsCopies ? copiesOf(id, player.name)[0] : undefined;
  if (kept) openFor(kept, player);
  else openNewCopy(from, id, player, keepsCopies);
}

function openNewCopy(
  from: Entity,
  id: string,
  player: Player,
  saved: boolean,
): void {
  spawnUIEntity(newUIId(), (copy) => {
    copyUI(from, copy);
    copy.addTag(COPY_PREFIX + id);
    if (saved) {
      copy.addTag(SAVED_TAG);
      copy.addTag(OWNER_PREFIX + player.name);
    }
    if (player.isValid) openFor(copy, player);
  });
}

export function saveUI(
  id: string,
  json: string,
  spec: ChestUISpec,
  saved: boolean,
  shared: boolean,
): void {
  spawnUIEntity(id, (entity) => {
    writeSpec(entity, spec);
    // The definition is always kept; KEEP_COPIES_TAG keeps each player's copy too.
    entity.addTag(SAVED_TAG);
    if (shared) entity.addTag(SHARED_TAG);
    else if (saved) entity.addTag(KEEP_COPIES_TAG);
    world.setDynamicProperty(SPEC_PREFIX + id, json);
  });
}

const savedUIs = (id: string): Entity[] =>
  findUIs(id).filter((entity) => entity.hasTag(SAVED_TAG));

export const isSaved = (id: string): boolean => savedUIs(id).length > 0;

/** Removes a saved UI with the copies players keep of it. */
export function removeSaved(id: string): void {
  for (const entity of [...savedUIs(id), ...copiesOf(id)]) entity.remove();
  world.setDynamicProperty(SPEC_PREFIX + id, undefined);
}

export function savedIds(): string[] {
  return findUIs()
    .filter(
      (entity) => entity.hasTag(SAVED_TAG) && copyOf(entity) === undefined,
    )
    .map(uiIdOf)
    .filter((id) => id !== undefined)
    .sort();
}

hostBus.listen((message) => {
  const entity = findUIs(message.ui)[0];
  const spec = specOf(entity, message.ui);
  if (!spec) return;
  const player = playerById(message.player);

  if (message.type === "close") handleClose(message, spec, entity, player);
  else if (player) handleSlotUsed(message, spec, entity, player);
});

function handleClose(
  { ui, reason }: ChestUICloseMessage,
  spec: ChestUISpec,
  entity: Entity | undefined,
  player: Player | undefined,
): void {
  // Unsaved command UIs belong to one player and go away when they close.
  const isDone =
    entity !== undefined &&
    !entity.hasTag(SAVED_TAG) &&
    viewersOf(ui).length === 0;

  if (isDone && spec.returnInputs && player) {
    giveItems(player, takeInputItems(entity, allSlots(spec.layout)));
  }
  if (player) runCommandsAs(player, spec.onClose, { reason });
  if (isDone) {
    entity.remove();
    inlineSpecs.delete(ui);
  }
}

function handleSlotUsed(
  { type, slot }: Exclude<ChestUIMessage, ChestUICloseMessage>,
  spec: ChestUISpec,
  entity: Entity | undefined,
  player: Player,
): void {
  const key = keyAt(spec.layout, slot);
  switch (type) {
    case "click": {
      const item = spec.items.get(key);
      if (!item) return;
      runCommandsAs(player, item.commands, { key, slot });
      if (item.close) closeFor(player);
      return;
    }
    case "input": {
      const held = entity && inventoryOf(entity).getItem(slot);
      runCommandsAs(player, spec.onInput, {
        key,
        slot,
        item: held?.typeId ?? "",
        amount: held?.amount ?? 0,
      });
      return;
    }
  }
}
