// Turns a caught error into the text to show.

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
