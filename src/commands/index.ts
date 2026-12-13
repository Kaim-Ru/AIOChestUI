// Registers the /chestui: commands, checks their arguments and reports the result.
import {
  CommandPermissionLevel,
  CustomCommandParamType,
  CustomCommandRegistry,
  CustomCommandResult,
  CustomCommandStatus,
  Player,
  system,
} from "@minecraft/server";
import { findSavedUIEntity, findUIEntity } from "../shared/uiEntityOperations";
import { assertUIId } from "../shared/uiId";
import {
  addUI,
  closeUIs,
  openId,
  openJson,
  removeSaved,
  savedIds,
} from "./commandActions";
import { errorMessage } from "./errorMessage";
import {
  assertItems,
  parseUIDefinition,
  UIDefinition,
} from "./parseUIDefinition";

// Commands may only read the world, so they check and report now and make their changes on the next tick.

const PERMISSION_LEVEL = CommandPermissionLevel.GameDirectors;

export function registerChestUICommands(): void {
  system.beforeEvents.startup.subscribe(({ customCommandRegistry }) => {
    registerAdd(customCommandRegistry);
    registerRemove(customCommandRegistry);
    registerOpen(customCommandRegistry);
    registerClose(customCommandRegistry);
    registerIds(customCommandRegistry);
  });
}

function registerAdd(registry: CustomCommandRegistry): void {
  registry.registerCommand(
    {
      name: "chestui:add",
      description:
        "Adds a ChestUI from JSON under an ID; saved keeps what the slots hold, shared makes one UI for everyone",
      permissionLevel: PERMISSION_LEVEL,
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
      if (shared && !saved) {
        return failure(
          "shared requires saved, since a UI for everyone has nobody to return its items to.",
        );
      }
      let definition: UIDefinition;
      try {
        assertUIId(id);
        definition = parseUIDefinition(json);
        assertItems(definition);
      } catch (error) {
        return failure(errorMessage(error));
      }
      if (findUIEntity(id)) {
        return failure(
          `A ChestUI with ID "${id}" already exists; remove it first.`,
        );
      }

      system.run(() => addUI(id, json, definition, saved, shared));
      return success(`Added "${id}".`);
    },
  );
}

function registerRemove(registry: CustomCommandRegistry): void {
  registry.registerCommand(
    {
      name: "chestui:remove",
      description: "Deletes a saved ChestUI and the copies players keep of it",
      permissionLevel: PERMISSION_LEVEL,
      mandatoryParameters: [
        { name: "id", type: CustomCommandParamType.String },
      ],
    },
    (_origin, id: string) => {
      const entity = findSavedUIEntity(id);
      if (!entity) return failure(`No saved ChestUI "${id}".`);

      system.run(() => removeSaved(id, entity));
      return success(`Deleted "${id}".`);
    },
  );
}

function registerOpen(registry: CustomCommandRegistry): void {
  registry.registerCommand(
    {
      name: "chestui:open",
      description: "Opens a ChestUI from JSON or by ID",
      permissionLevel: PERMISSION_LEVEL,
      mandatoryParameters: [
        { name: "players", type: CustomCommandParamType.PlayerSelector },
        { name: "json_or_id", type: CustomCommandParamType.String },
      ],
    },
    (_origin, players: Player[], jsonOrId: string) => {
      if (players.length === 0) return failure("No target players.");
      const source = jsonOrId.trim();
      if (source.startsWith("{")) {
        return openFromJson(players, source);
      } else {
        return openById(players, source);
      }
    },
  );
}

function openFromJson(players: Player[], json: string): CustomCommandResult {
  let definition: UIDefinition;
  try {
    definition = parseUIDefinition(json);
    assertItems(definition);
  } catch (error) {
    return failure(errorMessage(error));
  }

  system.run(() => openJson(players, definition));
  return success(`Opened a ChestUI for ${players.length} player(s).`);
}

function openById(players: Player[], id: string): CustomCommandResult {
  const entity = findUIEntity(id);
  if (!entity) return failure(`No ChestUI with ID "${id}".`);

  system.run(() => openId(players, id, entity));
  return success(`Opened "${id}" for ${players.length} player(s).`);
}

function registerClose(registry: CustomCommandRegistry): void {
  registry.registerCommand(
    {
      name: "chestui:close",
      description: "Closes the ChestUI screens of players",
      permissionLevel: PERMISSION_LEVEL,
      mandatoryParameters: [
        { name: "players", type: CustomCommandParamType.PlayerSelector },
      ],
    },
    (_origin, players: Player[]) => {
      system.run(() => closeUIs(players));
      return success(`Closed the ChestUI of ${players.length} player(s).`);
    },
  );
}

function registerIds(registry: CustomCommandRegistry): void {
  registry.registerCommand(
    {
      name: "chestui:ids",
      description: "Lists the IDs of the saved ChestUIs",
      permissionLevel: PERMISSION_LEVEL,
    },
    () => {
      const ids = savedIds();
      if (ids.length === 0) return success("No saved ChestUIs.");
      return success(`Saved: ${ids.join(", ")}`);
    },
  );
}

function success(message: string): CustomCommandResult {
  return { status: CustomCommandStatus.Success, message };
}

function failure(message: string): CustomCommandResult {
  return { status: CustomCommandStatus.Failure, message };
}
