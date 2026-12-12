import "../host/area";
import { hostBus } from "../host/host";
import { useBus } from "./ChestUI";

useBus(hostBus);

export { ChestUI } from "./ChestUI";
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
} from "./ChestUI";
export { MAX_LABEL_BYTES, MAX_LABEL_OFFSET } from "./slotOptions";
export type {
  DisplaySlotOptions,
  InputSlotOptions,
  SlotOptions,
} from "./slotOptions";
