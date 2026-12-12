import { system } from "@minecraft/server";
import { sendScriptEvent } from "./compat";

/**
 * Why a screen closed. `"Replaced"` means another ChestUI was opened for the player,
 * and `"OpenFailed"` that the screen could not be opened; the others come from VirtualContainer.
 */
export type ChestUICloseReason =
  | "PlayerClosed"
  | "PlayerDied"
  | "PlayerLeft"
  | "PlayerSpectating"
  | "ServerClosed"
  | "Replaced"
  | "OpenFailed";

// What a ChestUI asks the host to do.
export interface ChestUIRequest {
  type: "open" | "close" | "click";
  ui: string;
  player?: string;
  slot?: number;
}

// What the host reports back; `player` is the player's entity ID.
export type ChestUIClickMessage = {
  type: "click";
  ui: string;
  player: string;
  slot: number;
};
export type ChestUIInputMessage = {
  type: "input";
  ui: string;
  player: string;
  slot: number;
};
export type ChestUICloseMessage = {
  type: "close";
  ui: string;
  player: string;
  reason: ChestUICloseReason;
};
export type ChestUIMessage =
  ChestUIClickMessage | ChestUIInputMessage | ChestUICloseMessage;

export interface Bus {
  request(request: ChestUIRequest): void;
  listen(handler: (message: ChestUIMessage) => void): void;
}

// The script event IDs that also let other add-ons and /scriptevent talk to the host.
export const REQUEST_EVENT = "chestui:request";
export const MESSAGE_EVENT = "chestui:event";

export const scriptEventBus: Bus = {
  request(request) {
    sendScriptEvent(REQUEST_EVENT, JSON.stringify(request));
  },
  listen(handler) {
    system.afterEvents.scriptEventReceive.subscribe(
      ({ id, message }) => {
        if (id === MESSAGE_EVENT) {
          handler(JSON.parse(message));
        }
      },
      { namespaces: ["chestui"] },
    );
  },
};

// Handlers belong to the add-on using ChestUI, so their errors are logged instead of breaking the caller.
export function callSafely<T>(
  handler: ((event: T) => void) | undefined,
  event: T,
): void {
  try {
    handler?.(event);
  } catch (error) {
    console.error(`[ChestUI] ${error}`);
  }
}
