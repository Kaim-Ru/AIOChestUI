// The ChestUI API for other add-ons; it needs the All-in-One ChestUI add-on in the world.
import { scriptEventBus } from "./chestui/bus";
import { useBus } from "./chestui/ChestUI";

useBus(scriptEventBus);

export { ChestUI } from "./chestui/ChestUI";
export type {
  ChestUIClickEvent,
  ChestUICloseEvent,
  ChestUICloseReason,
  ChestUIInputEvent,
  ChestUIKey,
  ChestUILayoutName,
  ChestUILayouts,
  ChestUIOptions,
  ChestUIRows,
} from "./chestui/ChestUI";
export { MAX_LABEL_BYTES, MAX_LABEL_OFFSET } from "./chestui/slotOptions";
export type {
  DisplaySlotOptions,
  InputSlotOptions,
  SlotOptions,
} from "./chestui/slotOptions";
