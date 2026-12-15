// Converts the options of a slot into tags, and tags back into what the slot is.
import { MAX_SLOTS } from "./grid";
import {
  isButtonSize,
  LABEL_ALIGNS,
  LabelAlign,
  MAX_LABEL_OFFSET,
  SlotOptions,
} from "./slotOptions";

// What a slot is, written as tags such as "chestui:3:offset:1,2".
const SLOT_TAG =
  /^chestui:(?<slot>\d+):(?<name>input|disabled|notooltip|noshadow|hidepressed|size|align|offset|label|sound)(?::(?<value>[\s\S]*))?$/;
const DEFAULT_SOUND = "random.click";

export interface SlotFlags {
  input: boolean;
  disabled: boolean;
  tooltip: boolean;
  labelShadow: boolean;
  hideWhilePressed: boolean;
  buttonSize: readonly [number, number];
  labelAlign: LabelAlign;
  labelOffset: readonly [number, number];
  label?: string;
  // Empty plays nothing.
  sound: string;
}

export const slotTagPrefix = (slot: number): string => `chestui:${slot}:`;

export const isSlotTag = (tag: string): boolean => SLOT_TAG.test(tag);

/** The flags of every slot; tags that are not about slots are ignored. */
export function parseSlotTags(tags: readonly string[]): SlotFlags[] {
  const flags = Array.from({ length: MAX_SLOTS }, defaultSlotFlags);
  for (const tag of tags) {
    const { slot, name, value } = tag.match(SLOT_TAG)?.groups ?? {};
    const slotFlags = flags[Number(slot)];
    if (slotFlags) applySlotTag(slotFlags, name, value);
  }
  return flags;
}

function defaultSlotFlags(): SlotFlags {
  return {
    input: false,
    disabled: false,
    tooltip: true,
    labelShadow: true,
    hideWhilePressed: false,
    buttonSize: [1, 1],
    labelAlign: "bottom_right",
    labelOffset: [0, 0],
    sound: DEFAULT_SOUND,
  };
}

function applySlotTag(flags: SlotFlags, name: string, value = ""): void {
  switch (name) {
    case "input":
      flags.input = true;
      break;
    case "disabled":
      flags.disabled = true;
      break;
    case "notooltip":
      flags.tooltip = false;
      break;
    case "noshadow":
      flags.labelShadow = false;
      break;
    case "hidepressed":
      flags.hideWhilePressed = true;
      break;
    case "size":
      flags.buttonSize = parseButtonSize(value);
      break;
    case "align":
      flags.labelAlign = parseLabelAlign(value);
      break;
    case "offset":
      flags.labelOffset = parseOffset(value);
      break;
    case "label":
      flags.label = value;
      break;
    case "sound":
      flags.sound = value;
      break;
  }
}

function parseLabelAlign(text: string): LabelAlign {
  return LABEL_ALIGNS.find((align) => align === text) ?? "bottom_right";
}

// Offsets written by hand into a tag are kept within what the RP can read.
function parseOffset(text: string): [number, number] {
  const [x, y] = text.split(",").map((part) => Math.round(Number(part)) || 0);
  const clamp = (value = 0): number =>
    Math.max(-MAX_LABEL_OFFSET, Math.min(MAX_LABEL_OFFSET, value));
  return [clamp(x), clamp(y)];
}

function parseButtonSize(text: string): [number, number] {
  const [width = 1, height = 1, ...rest] = text.split(",").map(Number);
  return isButtonSize([width, height, ...rest]) ? [width, height] : [1, 1];
}

/** The tags that {@link parseSlotTags} reads `options` of `slot` back from. */
export function slotTagsOf(slot: number, options: SlotOptions): string[] {
  return settingsOf(options).map((setting) => slotTagPrefix(slot) + setting);
}

function settingsOf(options: SlotOptions): string[] {
  if (options.input) return ["input"];

  const {
    disabled,
    tooltip,
    labelShadow,
    hideWhilePressed,
    buttonSize,
    labelAlign,
    labelOffset,
    sound,
    label,
  } = options;
  const settings: string[] = [];
  if (disabled) settings.push("disabled");
  if (tooltip === false) settings.push("notooltip");
  if (labelShadow === false) settings.push("noshadow");
  if (hideWhilePressed) settings.push("hidepressed");
  if (buttonSize) settings.push(`size:${buttonSize.join(",")}`);
  if (labelAlign) settings.push(`align:${labelAlign}`);
  if (labelOffset) settings.push(`offset:${labelOffset.join(",")}`);
  if (sound !== undefined) settings.push(`sound:${sound || ""}`);
  if (label !== undefined) settings.push(`label:${label}`);
  return settings;
}
