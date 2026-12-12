import {
  CommandPermissionLevel,
  CustomCommandParamType,
  CustomCommandResult,
  CustomCommandStatus,
  Player,
  system,
} from "@minecraft/server";
import { assertUIId, findUIs } from "../shared/store";
import { closeFor } from "../host/viewers";
import {
  isSaved,
  openId,
  openJson,
  removeSaved,
  savedIds,
  saveUI,
} from "./commandUIs";
import { ChestUISpec, parseSpec } from "./spec";

// Commands may only read the world, so they check and report now and make their changes on the next tick.

const success = (message: string): CustomCommandResult => ({
  status: CustomCommandStatus.Success,
  message,
});
const failure = (message: string): CustomCommandResult => ({
  status: CustomCommandStatus.Failure,
  message,
});

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function registerChestUICommands(): void {
  system.beforeEvents.startup.subscribe(
    ({ customCommandRegistry: registry }) => {
      const permissionLevel = CommandPermissionLevel.GameDirectors;

      registry.registerCommand(
        {
          name: "chestui:open",
          description: "Opens a ChestUI from JSON or by ID",
          permissionLevel,
          mandatoryParameters: [
            { name: "players", type: CustomCommandParamType.PlayerSelector },
            { name: "json_or_id", type: CustomCommandParamType.String },
          ],
        },
        (_origin, players: Player[], jsonOrId: string) => {
          if (players.length === 0) return failure("No target players.");
          const source = jsonOrId.trim();
          if (!source.startsWith("{")) {
            if (findUIs(source).length === 0)
              return failure(`No ChestUI with ID "${source}".`);
            system.run(() => openId(players, source));
            return success(
              `Opened "${source}" for ${players.length} player(s).`,
            );
          }
          let spec: ChestUISpec;
          try {
            spec = parseSpec(source);
          } catch (error) {
            return failure(errorText(error));
          }
          system.run(() => openJson(players, spec));
          return success(`Opened a ChestUI for ${players.length} player(s).`);
        },
      );

      registry.registerCommand(
        {
          name: "chestui:close",
          description: "Closes the ChestUI screens of players",
          permissionLevel,
          mandatoryParameters: [
            { name: "players", type: CustomCommandParamType.PlayerSelector },
          ],
        },
        (_origin, players: Player[]) => {
          system.run(() => {
            for (const player of players) if (player.isValid) closeFor(player);
          });
          return success(`Closed the ChestUI of ${players.length} player(s).`);
        },
      );

      registry.registerCommand(
        {
          name: "chestui:add",
          description:
            "Saves a ChestUI from JSON under an ID; saved keeps what the slots hold, shared makes one UI for everyone",
          permissionLevel,
          mandatoryParameters: [
            { name: "id", type: CustomCommandParamType.String },
            { name: "json", type: CustomCommandParamType.String },
          ],
          optionalParameters: [
            { name: "saved", type: CustomCommandParamType.Boolean },
            { name: "shared", type: CustomCommandParamType.Boolean },
          ],
        },
        (_origin, id: string, json: string, saved = false, shared = false) => {
          if (shared && !saved)
            return failure(
              "shared requires saved, since a UI for everyone has nobody to return its items to.",
            );
          let spec: ChestUISpec;
          try {
            assertUIId(id);
            spec = parseSpec(json);
          } catch (error) {
            return failure(errorText(error));
          }
          if (findUIs(id).length > 0)
            return failure(
              `A ChestUI with ID "${id}" already exists; remove it first.`,
            );
          system.run(() => saveUI(id, json, spec, saved, shared));
          return success(`Saved "${id}".`);
        },
      );

      registry.registerCommand(
        {
          name: "chestui:remove",
          description:
            "Deletes a saved ChestUI and the copies players keep of it",
          permissionLevel,
          mandatoryParameters: [
            { name: "id", type: CustomCommandParamType.String },
          ],
        },
        (_origin, id: string) => {
          if (!isSaved(id)) return failure(`No saved ChestUI "${id}".`);
          system.run(() => removeSaved(id));
          return success(`Deleted "${id}".`);
        },
      );

      registry.registerCommand(
        {
          name: "chestui:list",
          description: "Lists the saved ChestUIs",
          permissionLevel,
        },
        () => {
          const ids = savedIds();
          return success(
            ids.length ? `Saved: ${ids.join(", ")}` : "No saved ChestUIs.",
          );
        },
      );
    },
  );
}
