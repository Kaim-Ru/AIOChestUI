// Runs the commands written in a UI's JSON as a player.
import { Player } from "@minecraft/server";

type Values = Record<string, string | number>;

/** Runs `commands` as `player`, filling in {player} and the names in `values`. */
export function runCommandsAs(
  player: Player,
  commands: readonly string[],
  values: Values,
): void {
  const allValues = { player: player.name, ...values };
  for (const command of commands) {
    try {
      player.runCommand(withoutSlash(fill(command, allValues)));
    } catch (error) {
      player.sendMessage(`§cCommand failed: ${command} (${error})`);
    }
  }
}

function fill(template: string, values: Values): string {
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    name in values ? String(values[name]) : placeholder,
  );
}

const withoutSlash = (command: string): string => command.replace(/^\//, "");
