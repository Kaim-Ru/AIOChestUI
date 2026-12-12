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

// The RP marker takes one lore line of the 20 an item can show.
const MAX_LORE_LINES = 19;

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
  /** Draws the label with a shadow, as item counts have. Defaults to true. */
  labelShadow?: boolean;
  /** Moves the label from the count's place by `[x, y]` pixels, right and down; whole numbers from -{@link MAX_LABEL_OFFSET} to {@link MAX_LABEL_OFFSET}. */
  labelOffset?: readonly [number, number];
  /** The sound ID played to the player who clicks, `"random.click"` unless set; `false` plays nothing. */
  sound?: string | false;
}

/** Options for an input slot, which players can put items into and take them out of; the item is what it starts with. */
export interface InputSlotOptions {
  input: true;
}

export type SlotOptions = DisplaySlotOptions | InputSlotOptions;

export function utf8Length(text: string): number {
  let length = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    length += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return length;
}

export function assertSlotOptions(
  options: SlotOptions,
  lore: readonly string[] = [],
): void {
  const { label, disabled, tooltip, sound, labelShadow, labelOffset } =
    options as DisplaySlotOptions;
  if (options.input) {
    if (
      [label, disabled, tooltip, sound, labelShadow, labelOffset].some(
        (option) => option !== undefined,
      )
    ) {
      throw new Error(
        "label, labelShadow, labelOffset, disabled, tooltip and sound only apply to display slots, not to input slots.",
      );
    }
    return;
  }
  if (label !== undefined && utf8Length(label) > MAX_LABEL_BYTES)
    throw new Error(`label must be at most ${MAX_LABEL_BYTES} UTF-8 bytes.`);
  const inRange = (value: number): boolean =>
    Number.isInteger(value) && Math.abs(value) <= MAX_LABEL_OFFSET;
  if (
    labelOffset !== undefined &&
    !(labelOffset.length === 2 && labelOffset.every(inRange))
  ) {
    throw new Error(
      `labelOffset must be two whole numbers from -${MAX_LABEL_OFFSET} to ${MAX_LABEL_OFFSET}.`,
    );
  }
  if (lore.length > MAX_LORE_LINES)
    throw new Error(
      `Display items can have at most ${MAX_LORE_LINES} lore lines.`,
    );
}
