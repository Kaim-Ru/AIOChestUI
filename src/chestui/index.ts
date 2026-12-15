// The ChestUI API for this add-on's own scripts, connected straight to the host.
import { hostBus } from "../host/host";
import { useBus } from "./connection";

useBus(hostBus);

export { ChestUI } from "./ChestUI";
export type {
  ChestUIClickEvent,
  ChestUICloseEvent,
  ChestUICloseReason,
  ChestUIInputEvent,
  ChestUIOptions,
} from "./ChestUI";
export type {
  ChestUIKey,
  ChestUILayoutName,
  ChestUILayouts,
  ChestUIRows,
} from "./layouts";
export { MAX_LABEL_BYTES, MAX_LABEL_OFFSET } from "../shared/slotOptions";
export type {
  DisplaySlotOptions,
  InputSlotOptions,
  LabelAlign,
  SlotOptions,
} from "../shared/slotOptions";
