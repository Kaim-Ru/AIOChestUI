// Keeps the JSON of the saved UIs in the world.
import { world } from "@minecraft/server";
import { parseUIDefinition, UIDefinition } from "./parseUIDefinition";

// The world keeps the JSON of each saved UI, since its entity only says how it looks.
const propertyOf = (id: string): string => `chestui:definition:${id}`;

export function writeDefinition(id: string, json: string): void {
  world.setDynamicProperty(propertyOf(id), json);
}

export function deleteDefinition(id: string): void {
  world.setDynamicProperty(propertyOf(id), undefined);
}

export function readDefinition(id: string): UIDefinition | undefined {
  const json = world.getDynamicProperty(propertyOf(id));
  if (typeof json !== "string") return undefined;
  try {
    return parseUIDefinition(json);
  } catch (error) {
    console.warn(`[ChestUI] The saved JSON of "${id}" is invalid: ${error}`);
    return undefined;
  }
}
