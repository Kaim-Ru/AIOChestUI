// Holds a player's camera still while their screen closes and reopens, since they are briefly out of any screen.
import { InputPermissionCategory, Player } from "@minecraft/server";

interface HeldCamera {
  readonly player: Player;
  readonly wasEnabled: boolean;
}

const heldCameras = new Map<string, HeldCamera>();

export function isCameraHeld(playerId: string): boolean {
  return heldCameras.has(playerId);
}

export function holdCamera(player: Player): void {
  if (isCameraHeld(player.id) || !player.isValid) return;

  const permissions = player.inputPermissions;
  const wasEnabled = permissions.isPermissionCategoryEnabled(
    InputPermissionCategory.Camera,
  );
  heldCameras.set(player.id, { player, wasEnabled });
  permissions.setPermissionCategory(InputPermissionCategory.Camera, false);
}

/** Gives the camera back as it was before {@link holdCamera}. */
export function releaseCamera(playerId: string): void {
  const held = heldCameras.get(playerId);
  if (!held) return;

  heldCameras.delete(playerId);
  if (!held.player.isValid) return;
  held.player.inputPermissions.setPermissionCategory(
    InputPermissionCategory.Camera,
    held.wasEnabled,
  );
}
