// Connects every ChestUI to the host: requests go out, and each message comes back to the ChestUI with its ID.
import { Bus, ChestUIMessage } from "../shared/bus";

let bus: Bus | undefined;

/** Routes each message from the host to the ChestUI with its ID. */
export const dispatchers = new Map<string, (message: ChestUIMessage) => void>();

export function useBus(next: Bus): void {
  bus = next;
  bus.listen((message) => dispatchers.get(message.ui)?.(message));
}

export function getBus(): Bus {
  if (!bus) throw new Error("ChestUI is not connected to the host.");
  return bus;
}
