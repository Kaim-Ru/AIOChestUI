// The ChestUI API for other add-ons; it needs the All-in-One ChestUI add-on in the world.
import { scriptEventBus } from "./shared/bus";
import { useBus } from "./chestui/connection";

useBus(scriptEventBus);

export { ChestUI } from "./chestui/ChestUI";
export type {
  ChestUIClickEvent,
  ChestUICloseEvent,
  ChestUICloseReason,
  ChestUIInputEvent,
  ChestUIOptions,
} from "./chestui/ChestUI";
export type {
  ChestUIKey,
  ChestUILayoutName,
  ChestUILayouts,
  ChestUIRows,
} from "./chestui/layouts";
export { MAX_LABEL_BYTES, MAX_LABEL_OFFSET } from "./shared/slotOptions";
export type {
  DisplaySlotOptions,
  InputSlotOptions,
  LabelAlign,
  SlotOptions,
} from "./shared/slotOptions";
