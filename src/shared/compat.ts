import {
  Container,
  Entity,
  EntityComponentTypes,
  EntityInventoryComponent,
  system,
  Vector3,
  world,
} from "@minecraft/server";

// chestui.js also runs on @minecraft/server 1.10 and later, so members that differ between versions are read here.

/** `isValid` is a method in 1.x and a property from 2.0. */
export function isValid(entity: Entity): boolean {
  const member: unknown = entity.isValid;
  return typeof member === "function" ? member.call(entity) : member === true;
}

/** `system.sendScriptEvent` exists from 1.18; before that the command does the same. */
export function sendScriptEvent(id: string, message: string): void {
  const { sendScriptEvent } = system as {
    sendScriptEvent?: (id: string, message: string) => void;
  };
  if (sendScriptEvent) {
    sendScriptEvent.call(system, id, message);
  } else {
    world.getDimension("overworld").runCommand(`scriptevent ${id} ${message}`);
  }
}

/** 2.x types `spawnEntity` to vanilla IDs unless given a type argument, which 1.x does not take. */
export function spawnEntity(id: string, location: Vector3): Entity {
  const dimension = world.getDimension("overworld");
  return (
    dimension.spawnEntity as (id: string, location: Vector3) => Entity
  ).call(dimension, id, location);
}

/** 1.x types `getComponent` as a plain component. */
export function inventoryOf(entity: Entity): Container {
  const container = (
    entity.getComponent(EntityComponentTypes.Inventory) as
      EntityInventoryComponent | undefined
  )?.container;
  if (!container) throw new Error(`${entity.typeId} has no inventory.`);
  return container;
}

/** `isChunkLoaded` exists from 2.3; `getBlock` gives nothing or throws in a chunk that is not loaded. */
export function isChunkLoaded(location: Vector3): boolean {
  try {
    return world.getDimension("overworld").getBlock(location) !== undefined;
  } catch {
    return false;
  }
}
