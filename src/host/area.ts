// Keeps the place of the UI entities loaded, and removes the unsaved ones left from the last session.
import { EntityInitializationCause, world } from "@minecraft/server";
import {
  isUIEntity,
  readSaved,
  UI_ENTITY_LOCATION,
} from "../shared/uiEntityOperations";

const AREA_ID = "chestui:ui_entities";

// Ticking areas made by scripts disappear when the world closes, so make it on every load.
world.afterEvents.worldLoad.subscribe(() => {
  const manager = world.tickingAreaManager;
  if (manager.hasTickingArea(AREA_ID)) return;
  const options = {
    dimension: world.getDimension("overworld"),
    from: UI_ENTITY_LOCATION,
    to: UI_ENTITY_LOCATION,
  };
  manager
    .createTickingArea(AREA_ID, options)
    .catch((error) =>
      console.error(`[ChestUI] Could not create the ticking area: ${error}`),
    );
});

// Scripts make their ChestUIs again on every load, so only saved UI entities outlive the session.
world.afterEvents.entitySpawn.subscribe(({ entity, cause }) => {
  if (cause !== EntityInitializationCause.Loaded) return;
  if (!isUIEntity(entity) || readSaved(entity)) return;
  entity.remove();
});
