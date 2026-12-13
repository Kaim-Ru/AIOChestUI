// The 9-column grid of slots: its size, its keys and which slots a key has.

export const INPUT_KEY = "_";
export const BLANK_KEY = " ";
export const COLUMNS = 9;
export const MAX_ROWS = 6;
export const MAX_SLOTS = COLUMNS * MAX_ROWS;

export function assertRows(rows: readonly string[]): void {
  if (rows.length < 1 || rows.length > MAX_ROWS) {
    throw new Error(`A layout needs 1-${MAX_ROWS} rows.`);
  }
  for (const [index, row] of rows.entries()) {
    if (row.length !== COLUMNS) {
      throw new Error(
        `Layout row ${index} must be ${COLUMNS} characters long, not ${row.length}.`,
      );
    }
  }
}

export function assertKey(key: string): void {
  if (key.length !== 1 || key === BLANK_KEY) {
    throw new Error(
      `Invalid key "${key}": use one character other than a space.`,
    );
  }
}

export function keyAt(rows: readonly string[], slot: number): string {
  return rows[Math.floor(slot / COLUMNS)]?.[slot % COLUMNS] ?? BLANK_KEY;
}

export function slotsOf(rows: readonly string[], key: string): number[] {
  return [...rows.join("")].flatMap((ch, slot) => (ch === key ? [slot] : []));
}

export function allSlots(rows: readonly string[]): number[] {
  return [...Array(rows.length * COLUMNS).keys()];
}
