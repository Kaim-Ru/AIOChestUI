import { ItemStack } from "@minecraft/server";
import { assertKey, assertRows } from "../shared/grid";
import { assertSlotOptions, SlotOptions } from "../shared/slotOptions";
import { assertDisplayLore } from "../shared/displayItemLimits";
import { assertTheme, assertTitle, DEFAULT_THEME } from "../shared/theme";

export interface ItemSpec {
  item: string;
  amount: number;
  name?: string;
  lore?: string[];
  options: SlotOptions;
  commands: string[];
  close: boolean;
}

/**
 * A ChestUI written as JSON for the commands; `'` may stand for `"`, and `\'` for a literal `'`.
 *
 * ```
 * {
 *   "title": "Menu", "theme": "blue",
 *   "layout": ["a   b   c", "_________", "        x"],
 *   "items": {
 *     "a": "minecraft:diamond",
 *     "x": { "item": "minecraft:barrier", "amount": 1, "name": "§cClose", "lore": ["..."], "label": "x64",
 *            "commands": ["say {player} pressed {key}"], "close": true, "disabled": false, "tooltip": true, "sound": "random.click" },
 *     "s": { "item": "minecraft:iron_sword", "input": true }
 *   },
 *   "onInput": ["..."], "onClose": ["..."], "returnInputs": true
 * }
 * ```
 * Commands run as the player and may use {player} {key} {slot} {item} {amount} {reason}.
 */
export interface ChestUISpec {
  title: string;
  theme: string;
  layout: string[];
  items: Map<string, ItemSpec>;
  onInput: string[];
  onClose: string[];
  returnInputs: boolean;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, path: string): string {
  if (typeof value !== "string") throw new Error(`${path} must be a string.`);
  return value;
}

function optionalStr(value: unknown, path: string): string | undefined {
  return value === undefined ? undefined : str(value, path);
}

function optionalBool(value: unknown, path: string): boolean | undefined {
  if (value !== undefined && typeof value !== "boolean")
    throw new Error(`${path} must be true or false.`);
  return value as boolean | undefined;
}

function strList(value: unknown, path: string): string[] {
  if (value === undefined) return [];
  if (typeof value === "string") return [value];
  if (!Array.isArray(value))
    throw new Error(`${path} must be a string or an array of strings.`);
  return value.map((entry, index) => str(entry, `${path}[${index}]`));
}

function offset(value: unknown, path: string): [number, number] | undefined {
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    value.length !== 2 ||
    !value.every((part) => typeof part === "number")
  ) {
    throw new Error(`${path} must be [x, y].`);
  }
  return [value[0], value[1]];
}

function count(value: unknown, path: string): number {
  if (value === undefined) return 1;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1)
    throw new Error(`${path} must be a positive integer.`);
  return value;
}

function withPath(path: string, assert: () => void): void {
  try {
    assert();
  } catch (error) {
    throw new Error(
      `${path}: ${error instanceof Error ? error.message : error}`,
    );
  }
}

function parseItem(value: unknown, path: string): ItemSpec {
  if (typeof value === "string") value = { item: value };
  if (!isObject(value))
    throw new Error(`${path} must be an item ID or an object.`);
  const input = optionalBool(value.input, `${path}.input`) ?? false;
  if (input && (value.commands !== undefined || value.close !== undefined))
    throw new Error(`${path}: an input slot has no commands or close.`);
  const display = {
    label: optionalStr(value.label, `${path}.label`),
    disabled: optionalBool(value.disabled, `${path}.disabled`),
    tooltip: optionalBool(value.tooltip, `${path}.tooltip`),
    labelShadow: optionalBool(value.labelShadow, `${path}.labelShadow`),
    labelOffset: offset(value.labelOffset, `${path}.labelOffset`),
    sound:
      value.sound === false
        ? (false as const)
        : optionalStr(value.sound, `${path}.sound`),
  };
  const options: SlotOptions = input ? { input: true } : display;
  const lore =
    value.lore === undefined ? undefined : strList(value.lore, `${path}.lore`);
  withPath(path, () => {
    // An input slot is checked along with the display options, so any given ones are rejected.
    assertSlotOptions(input ? { input: true, ...display } : display);
    if (!input && lore) assertDisplayLore(lore);
  });
  return {
    item: str(value.item, `${path}.item`),
    amount: count(value.amount, `${path}.amount`),
    name: optionalStr(value.name, `${path}.name`),
    lore,
    options,
    commands: strList(value.commands, `${path}.commands`),
    close: optionalBool(value.close, `${path}.close`) ?? false,
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    try {
      return JSON.parse(
        text.replace(/\\'|'/g, (quote) => (quote === "'" ? '"' : "'")),
      );
    } catch {
      throw new Error(
        `Invalid JSON: ${error instanceof Error ? error.message : error}`,
      );
    }
  }
}

export function parseSpec(text: string): ChestUISpec {
  const json = parseJson(text);
  if (!isObject(json)) throw new Error("The definition must be a JSON object.");
  if (!Array.isArray(json.layout))
    throw new Error("layout must be an array of strings.");
  const layout = json.layout.map((row, index) => str(row, `layout[${index}]`));
  assertRows(layout);

  const theme = optionalStr(json.theme, "theme") ?? DEFAULT_THEME;
  assertTheme(theme);
  const title = optionalStr(json.title, "title") ?? "";
  assertTitle(title, theme);

  const items = new Map<string, ItemSpec>();
  if (json.items !== undefined) {
    if (!isObject(json.items))
      throw new Error("items must be an object of key: item.");
    for (const [key, value] of Object.entries(json.items)) {
      assertKey(key);
      items.set(key, parseItem(value, `items.${key}`));
    }
  }

  return {
    title,
    theme,
    layout,
    items,
    onInput: strList(json.onInput, "onInput"),
    onClose: strList(json.onClose, "onClose"),
    returnInputs: optionalBool(json.returnInputs, "returnInputs") ?? true,
  };
}

export function createItem(spec: ItemSpec): ItemStack {
  const item = new ItemStack(spec.item);
  if (spec.amount > item.maxAmount)
    throw new Error(
      `${spec.item} stacks up to ${item.maxAmount}, not ${spec.amount}.`,
    );
  item.amount = spec.amount;
  if (spec.name !== undefined) item.nameTag = spec.name;
  if (spec.lore) item.setLore(spec.lore);
  return item;
}
