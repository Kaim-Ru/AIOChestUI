// Receives the requests and the game events, passes them on, and removes display items that get out of a screen.
import { EntityComponentTypes, system, world } from "@minecraft/server";
import {
  Bus,
  ChestUICloseReason,
  ChestUIRequest,
  REQUEST_EVENT,
} from "../shared/bus";
import { inventoryOf } from "../shared/compat";
import { isDisplayItem } from "../shared/displayItem";
import { playerById } from "../shared/players";
import { findUIEntity } from "../shared/uiEntityOperations";
import { addListener, emit } from "./messages";
import { clickByScript, handleSlotChanged } from "./slotChanges";
import {
  closeViewer,
  handleContainerClosed,
  handlePlayerLeft,
  openFor,
  syncOpenScreens,
  viewerOf,
  viewersOf,
} from "./viewers";

export const hostBus: Bus = { request: handleRequest, listen: addListener };

function handleRequest(request: ChestUIRequest): void {
  switch (request.type) {
    case "open":
      return openRequested(request);
    case "close":
      return closeRequested(request);
    case "click":
      return clickRequested(request);
    default:
      throw new Error(`Unknown request type "${request.type}".`);
  }
}

function openRequested({ ui, player: playerId }: ChestUIRequest): void {
  if (!playerId) return;
  const player = playerById(playerId);
  if (!player) {
    emit({ type: "close", ui, player: playerId, reason: "PlayerLeft" });
    return;
  }

  const entity = findUIEntity(ui);
  if (!entity) {
    emit({ type: "close", ui, player: player.id, reason: "OpenFailed" });
    return;
  }
  openFor(entity, player);
}

// Without a player, the UI closes for every viewer.
function closeRequested({ ui, player: playerId }: ChestUIRequest): void {
  for (const viewer of viewersOf(ui)) {
    if (playerId === undefined || viewer.playerId === playerId) {
      closeViewer(viewer);
    }
  }
}

function clickRequested({ ui, player: playerId, slot }: ChestUIRequest): void {
  if (!playerId || slot === undefined || !Number.isInteger(slot)) return;

  const viewer = viewerOf(playerId);
  if (viewer?.screen.id !== ui) return;
  clickByScript(viewer.screen, viewer.player, slot);
}

system.afterEvents.scriptEventReceive.subscribe(
  ({ id, message }) => {
    if (id !== REQUEST_EVENT) return;
    try {
      handleRequest(JSON.parse(message));
    } catch (error) {
      console.warn(`[ChestUI] Bad request "${message}": ${error}`);
    }
  },
  { namespaces: ["chestui"] },
);

// Entities have no change events, so open screens compare their entity every tick.
system.runInterval(syncOpenScreens);

world.afterEvents.virtualContainerItemChange.subscribe(
  ({ container, player, slot, itemStack }) =>
    handleSlotChanged(player, container, slot, itemStack),
);

world.afterEvents.virtualContainerClose.subscribe(
  ({ container, player, reason }) =>
    handleContainerClosed(player, container, reason as ChestUICloseReason),
);

world.afterEvents.playerLeave.subscribe(({ playerId }) =>
  handlePlayerLeft(playerId),
);

// A click drops the display item, so remove the dropped entity as soon as it appears.
world.afterEvents.entitySpawn.subscribe(({ entity }) => {
  if (entity.typeId !== "minecraft:item") return;
  const item = entity.getComponent(EntityComponentTypes.Item)?.itemStack;
  if (isDisplayItem(item)) entity.remove();
});

// A display item that still reaches a player's inventory is removed from it.
world.afterEvents.playerInventoryItemChange.subscribe(
  ({ player, slot, itemStack }) => {
    if (!isDisplayItem(itemStack)) return;
    // The slot may have changed since the event.
    const inventory = inventoryOf(player);
    if (isDisplayItem(inventory.getItem(slot))) inventory.setItem(slot);
  },
);
