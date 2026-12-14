// Makes and checks the items that display slots show, with the markers the RP reads.
import { ItemStack } from "@minecraft/server";
import { labelText, MAX_LABEL_OFFSET } from "./slotOptions";
import { SlotFlags } from "./slotTags";
import { utf8Length } from "./text";

// Markers must match the RP (ui/virtual_container_screen.json), which reads them from the tooltip text.
const MARKER = "§r§c§h§u§i";
const DISPLAY = `${MARKER}§r`;
const LABELED = `${MARKER}§t§r`;
const BLANK = `${MARKER}§b§r`;
const DISABLED = `${MARKER}§n§r`;
const NO_TOOLTIP = `${MARKER}§q§r`;
const NO_SHADOW = `${MARKER}§s§r`;
const HIDE_WHILE_PRESSED = `${MARKER}§p§r`;
const BLANK_ITEM_ID = "chestui:dummyitem";

// An item can show 20 lines of lore, and the marker takes one.
const MAX_LORE_LINES = 19;

// Added to each label offset, so the RP never reads a negative number.
const OFFSET_BASE = MAX_LABEL_OFFSET + 1;

export function assertDisplayLore(lore: readonly string[]): void {
  if (lore.length > MAX_LORE_LINES) {
    throw new Error(
      `Display items can have at most ${MAX_LORE_LINES} lore lines.`,
    );
  }
}

export function createDisplayItem(
  source: ItemStack | undefined,
  flags: SlotFlags,
): ItemStack {
  const marks =
    (flags.disabled ? DISABLED : "") +
    (flags.tooltip ? "" : NO_TOOLTIP) +
    (flags.labelShadow ? "" : NO_SHADOW) +
    // The RP has no slot that is both disabled and hiding, as a disabled one is never pressed.
    (flags.hideWhilePressed && !flags.disabled ? HIDE_WHILE_PRESSED : "");
  if (!source) {
    return withMarkerLine(new ItemStack(BLANK_ITEM_ID), BLANK + marks);
  }

  const item = source.clone();
  if (flags.label === undefined) return withMarkerLine(item, DISPLAY + marks);

  item.nameTag = labeledName(item, flags.label, flags.labelOffset);
  return withMarkerLine(item, LABELED + marks);
}

/** A clear item without a marker, which makes the RP forget that the slot was a display slot. */
export function createUnmarkedItem(): ItemStack {
  const item = new ItemStack(BLANK_ITEM_ID);
  item.nameTag = "§r";
  return item;
}

export function isDisplayItem(item: ItemStack | undefined): boolean {
  if (!item) return false;
  return (
    item.typeId === BLANK_ITEM_ID ||
    item.getLore().some((line) => line.startsWith(MARKER))
  );
}

export function sameItem(
  a: ItemStack | undefined,
  b: ItemStack | undefined,
): boolean {
  if (!a || !b) return a === b;
  const loreA = a.getLore();
  const loreB = b.getLore();
  return (
    a.typeId === b.typeId &&
    a.amount === b.amount &&
    a.nameTag === b.nameTag &&
    loreA.length === loreB.length &&
    loreA.every((line, index) => line === loreB[index])
  );
}

function withMarkerLine(item: ItemStack, marker: string): ItemStack {
  item.setLore([...item.getLore(), marker]);
  return item;
}

// In front of the label go three two-digit numbers, which the RP cuts out by byte position:
// the label's byte length, then its x and y offsets.
function labeledName(
  item: ItemStack,
  label: string,
  [x, y]: SlotFlags["labelOffset"],
): string {
  const text = labelText(label);
  const head = [utf8Length(text), x + OFFSET_BASE, y + OFFSET_BASE]
    .map(twoDigitCodes)
    .join("");
  // A name is required to carry the label, and "%" makes the game translate the key mid-text.
  const name = item.nameTag ?? `%${item.localizationKey}`;
  return `${head}${text}${name}`;
}

function twoDigitCodes(value: number): string {
  const digits = String(value).padStart(2, "0");
  return [...digits].map((digit) => `§${digit}`).join("");
}
