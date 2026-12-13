// Finds players.
import { Player, world } from "@minecraft/server";

export function playerById(id: string): Player | undefined {
  const entity = world.getEntity(id);
  return entity instanceof Player ? entity : undefined;
}
