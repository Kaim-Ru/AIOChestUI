// The RP marker takes one lore line of the 20 an item can show.
const MAX_LORE_LINES = 19;

export function assertDisplayLore(lore: readonly string[]): void {
  if (lore.length > MAX_LORE_LINES) {
    throw new Error(
      `Display items can have at most ${MAX_LORE_LINES} lore lines.`,
    );
  }
}
