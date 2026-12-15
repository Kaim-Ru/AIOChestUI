// The options of a slot, with their limits and checks.
import { COLUMNS, MAX_ROWS } from "./grid";
import { utf8Length } from "./text";

// The game reads any JSON UI result that starts with a digit as a number, so a label always starts with "§r".
const LABEL_PREFIX = "§r";
// The RP slices the label out of the name with a two-digit byte length.
const MAX_LABEL_TEXT_BYTES = 99;

/** The longest `label` in UTF-8 bytes. */
export const MAX_LABEL_BYTES = MAX_LABEL_TEXT_BYTES - utf8Length(LABEL_PREFIX);

/** The label as the RP reads it. */
export const labelText = (label: string): string => LABEL_PREFIX + label;

/** The farthest `labelOffset` moves a label, in pixels; the RP reads each offset plus this as two digits. */
export const MAX_LABEL_OFFSET = 49;

/** The point of the slot that the same point of the label sits on. */
export type LabelAlign =
  "bottom_right" | "top_right" | "bottom_left" | "top_left" | "center";

// The RP knows each one by its place here; the first is the default and has no mark.
export const LABEL_ALIGNS: readonly LabelAlign[] = [
  "bottom_right",
  "top_right",
  "bottom_left",
  "top_left",
  "center",
];

/** Options for a display slot, which shows an item that players cannot take. */
export interface DisplaySlotOptions {
  input?: false;
  /**
   * Text shown in the count area instead of the amount, up to {@link MAX_LABEL_BYTES} UTF-8 bytes.
   * An item without a name tag shows its default name in the tooltip.
   */
  label?: string;
  /** Ignores clicks and focus, while still showing the tooltip. */
  disabled?: boolean;
  /** Shows the tooltip on hover or tap. Defaults to true. */
  tooltip?: boolean;
  /** Hides the item until the player lets go of the button, so a pressed button can be drawn behind it. Touch does not use this. */
  hideWhilePressed?: boolean;
  /**
   * Makes the slot a button of `[width, height]` slots around itself, up to 9 wide and 6 high, for an item drawn that large.
   * It lies over the slots it reaches, which cannot be clicked there, and hides while pressed as with `hideWhilePressed`.
   * It spreads the same distance to every side, so an even number ends halfway across slots; a theme that moves the slot
   * by 9 pixels (`$chestui_slot_<n>_x` and `_y`) lines it up with them.
   * Does nothing while `disabled`.
   */
  buttonSize?: readonly [number, number];
  /** Draws the label with a shadow, as item counts have. Defaults to true. */
  labelShadow?: boolean;
  /**
   * Which point of the slot the label is lined up with, by the same point of the label: `"bottom_right"` (the count's place,
   * the default), `"top_right"`, `"bottom_left"`, `"top_left"` or `"center"`.
   */
  labelAlign?: LabelAlign;
  /** Moves the label from where `labelAlign` puts it by `[x, y]` pixels, right and down; whole numbers from -{@link MAX_LABEL_OFFSET} to {@link MAX_LABEL_OFFSET}. */
  labelOffset?: readonly [number, number];
  /** The sound ID played to the player who clicks, `"random.click"` unless set; `false` plays nothing. */
  sound?: string | false;
}

/** Options for an input slot, which players can put items into and take them out of; the item is what it starts with. */
export interface InputSlotOptions {
  input: true;
}

export type SlotOptions = DisplaySlotOptions | InputSlotOptions;

export function assertSlotOptions(options: SlotOptions): void {
  if (options.input) assertInputSlotOptions(options);
  else assertDisplaySlotOptions(options);
}

function assertInputSlotOptions(options: InputSlotOptions): void {
  const hasDisplayOption = Object.entries(options).some(
    ([name, value]) => name !== "input" && value !== undefined,
  );
  if (hasDisplayOption) {
    throw new Error(
      "label, labelShadow, labelAlign, labelOffset, disabled, tooltip, hideWhilePressed, buttonSize and sound only apply to display slots, not to input slots.",
    );
  }
}

function assertDisplaySlotOptions(options: DisplaySlotOptions): void {
  const { label, labelAlign, labelOffset, buttonSize } = options;
  if (label !== undefined && utf8Length(label) > MAX_LABEL_BYTES) {
    throw new Error(`label must be at most ${MAX_LABEL_BYTES} UTF-8 bytes.`);
  }

  if (labelAlign !== undefined && !LABEL_ALIGNS.includes(labelAlign)) {
    throw new Error(`labelAlign must be one of ${LABEL_ALIGNS.join(", ")}.`);
  }

  const isOffsetInRange = (value: number): boolean =>
    Number.isInteger(value) && Math.abs(value) <= MAX_LABEL_OFFSET;
  if (
    labelOffset !== undefined &&
    !(labelOffset.length === 2 && labelOffset.every(isOffsetInRange))
  ) {
    throw new Error(
      `labelOffset must be two whole numbers from -${MAX_LABEL_OFFSET} to ${MAX_LABEL_OFFSET}.`,
    );
  }

  if (buttonSize !== undefined && !isButtonSize(buttonSize)) {
    throw new Error(
      `buttonSize must be [width, height] in whole slots, up to ${COLUMNS} wide and ${MAX_ROWS} high.`,
    );
  }
}

export function isButtonSize(size: readonly number[]): boolean {
  const [width = 0, height = 0] = size;
  const isCount = (value: number, max: number): boolean =>
    Number.isInteger(value) && value >= 1 && value <= max;
  return (
    size.length === 2 && isCount(width, COLUMNS) && isCount(height, MAX_ROWS)
  );
}
