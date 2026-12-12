import { utf8Length } from "./text";

export const MAX_TITLE_BYTES = 256;
export const DEFAULT_THEME = "default";
const THEME_NAME = /^[a-z0-9]{1,16}$/;
const tokens = new Map<string, string>();

export function isTheme(name: string): boolean {
  return THEME_NAME.test(name) && !name.includes("rcht");
}

export function assertTheme(name: string): void {
  if (!isTheme(name))
    throw new Error(
      `Invalid theme "${name}": use 1-16 lowercase letters or digits, without "rcht".`,
    );
}

// The RP strips every "§" from the title and draws the theme whose "rcht" + name + "r" ends it.
export function themeToken(name: string): string {
  let token = tokens.get(name);
  if (token === undefined) {
    token = `§r§c§h§t${[...name].map((ch) => `§${ch}`).join("")}§r`;
    tokens.set(name, token);
  }
  return token;
}

export function assertTitle(title: string, theme: string): void {
  if (utf8Length(title + themeToken(theme)) > MAX_TITLE_BYTES) {
    throw new Error(
      `title must be at most ${MAX_TITLE_BYTES} UTF-8 bytes including the theme token.`,
    );
  }
}
