// Tells this add-on and the others what happened on a screen.
import { system } from "@minecraft/server";
import { ChestUIMessage, MESSAGE_EVENT } from "../shared/bus";

type Listener = (message: ChestUIMessage) => void;

const listeners: Listener[] = [];

export function addListener(listener: Listener): void {
  listeners.push(listener);
}

/** Tells this add-on's listeners, then every other add-on. */
export function emit(message: ChestUIMessage): void {
  for (const listener of listeners) {
    // Listeners run the add-on's handlers in the middle of host work, so their errors must not stop it.
    try {
      listener(message);
    } catch (error) {
      console.error(
        `[ChestUI] ${error instanceof Error ? error.stack : error}`,
      );
    }
  }
  system.sendScriptEvent(MESSAGE_EVENT, JSON.stringify(message));
}
