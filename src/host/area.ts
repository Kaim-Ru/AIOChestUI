import { EntityInitializationCause, world } from "@minecraft/server";
import { SAVED_TAG, STORE_LOCATION, UI_ENTITY } from "../chestui/store";

const AREA_ID = "chestui:store";

// Ticking areas made by scripts disappear when the world closes, so make it on every load.
world.afterEvents.worldLoad.subscribe(() => {
  const manager = world.tickingAreaManager;
  if (manager.hasTickingArea(AREA_ID)) return;
  const options = {
    dimension: world.getDimension("overworld"),
    from: STORE_LOCATION,
    to: STORE_LOCATION,
  };
  manager
    .createTickingArea(AREA_ID, options)
    .catch((error) =>
      console.error(`[ChestUI] Could not create the ticking area: ${error}`),
    );
});

// Scripts make their ChestUIs again on every load, so only saved UI entities outlive the session.
world.afterEvents.entitySpawn.subscribe(({ entity, cause }) => {
  if (
    cause === EntityInitializationCause.Loaded &&
    entity.typeId === UI_ENTITY &&
    !entity.hasTag(SAVED_TAG)
  )
    entity.remove();
});
