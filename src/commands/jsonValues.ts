// Readers for values from JSON written by hand; `path` tells the author where a wrong value is.

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readString(value: unknown, path: string): string {
  if (typeof value !== "string") throw new Error(`${path} must be a string.`);
  return value;
}

export function readOptionalString(
  value: unknown,
  path: string,
): string | undefined {
  return value === undefined ? undefined : readString(value, path);
}

export function readOptionalBoolean(
  value: unknown,
  path: string,
): boolean | undefined {
  if (value === undefined || typeof value === "boolean") return value;
  throw new Error(`${path} must be true or false.`);
}

/** One string may stand for a list of one. */
export function readStrings(value: unknown, path: string): string[] {
  if (value === undefined) return [];
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) {
    throw new Error(`${path} must be a string or an array of strings.`);
  }
  return value.map((entry, index) => readString(entry, `${path}[${index}]`));
}

export function readOffset(
  value: unknown,
  path: string,
): [number, number] | undefined {
  if (value === undefined) return undefined;
  if (Array.isArray(value) && value.length === 2) {
    const [x, y]: unknown[] = value;
    if (typeof x === "number" && typeof y === "number") return [x, y];
  }
  throw new Error(`${path} must be [x, y].`);
}

export function readCount(value: unknown, path: string): number {
  if (value === undefined) return 1;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new Error(`${path} must be a positive integer.`);
  }
  return value;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
