// Reads and checks the JSON that describes a UI in a command.
import { ItemStack } from "@minecraft/server";
import { assertDisplayLore } from "../shared/displayItem";
import { assertKey, assertRows } from "../shared/grid";
import {
  assertSlotOptions,
  DisplaySlotOptions,
  LabelAlign,
  SlotOptions,
} from "../shared/slotOptions";
import { assertTheme, assertTitle, DEFAULT_THEME } from "../shared/theme";
import { errorMessage } from "./errorMessage";
import {
  isObject,
  readCount,
  readNumberPair,
  readOptionalBoolean,
  readOptionalString,
  readString,
  readStrings,
} from "./jsonValues";

export interface ItemDefinition {
  item: string;
  amount: number;
  name?: string;
  lore: string[];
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
export interface UIDefinition {
  title: string;
  theme: string;
  layout: string[];
  items: Map<string, ItemDefinition>;
  onInput: string[];
  onClose: string[];
  returnInputs: boolean;
}

export function parseUIDefinition(text: string): UIDefinition {
  const json = parseJson(text);
  if (!isObject(json)) throw new Error("The definition must be a JSON object.");

  const layout = parseLayout(json.layout);
  const theme = readOptionalString(json.theme, "theme") ?? DEFAULT_THEME;
  assertTheme(theme);
  const title = readOptionalString(json.title, "title") ?? "";
  assertTitle(title, theme);

  return {
    title,
    theme,
    layout,
    items: parseItems(json.items),
    onInput: readStrings(json.onInput, "onInput"),
    onClose: readStrings(json.onClose, "onClose"),
    returnInputs:
      readOptionalBoolean(json.returnInputs, "returnInputs") ?? true,
  };
}

/**
 * Checks that the items exist and stack up to their amounts.
 * Not part of {@link parseUIDefinition}, so a saved UI still opens after the add-on of one of its items is gone.
 */
export function assertItems(definition: UIDefinition): void {
  for (const [key, { item, amount }] of definition.items) {
    withPath(`items.${key}`, () => {
      const { maxAmount } = new ItemStack(item);
      if (amount > maxAmount) {
        throw new Error(`${item} stacks up to ${maxAmount}, not ${amount}.`);
      }
    });
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    try {
      return JSON.parse(swapQuotes(text));
    } catch {
      // The first error fits the text as it was written.
      throw new Error(`Invalid JSON: ${errorMessage(error)}`);
    }
  }
}

// Command arguments are wrapped in `"`, so `'` is easier to write there.
function swapQuotes(text: string): string {
  return text.replace(/\\'|'/g, (quote) => (quote === "'" ? '"' : "'"));
}

function parseLayout(value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw new Error("layout must be an array of strings.");
  }
  const rows = value.map((row, index) => readString(row, `layout[${index}]`));
  assertRows(rows);
  return rows;
}

function parseItems(value: unknown): Map<string, ItemDefinition> {
  if (value === undefined) return new Map();
  if (!isObject(value)) {
    throw new Error("items must be an object of key: item.");
  }
  return new Map(
    Object.entries(value).map(([key, item]) => {
      assertKey(key);
      return [key, parseItem(item, `items.${key}`)];
    }),
  );
}

function parseItem(value: unknown, path: string): ItemDefinition {
  const json = typeof value === "string" ? { item: value } : value;
  if (!isObject(json)) {
    throw new Error(`${path} must be an item ID or an object.`);
  }

  const { options, lore } = parseLook(json, path);
  return {
    item: readString(json.item, `${path}.item`),
    amount: readCount(json.amount, `${path}.amount`),
    name: readOptionalString(json.name, `${path}.name`),
    lore,
    options,
    commands: readStrings(json.commands, `${path}.commands`),
    close: readOptionalBoolean(json.close, `${path}.close`) ?? false,
  };
}

function parseLook(
  json: Record<string, unknown>,
  path: string,
): Pick<ItemDefinition, "options" | "lore"> {
  const input = readOptionalBoolean(json.input, `${path}.input`) ?? false;
  if (input && (json.commands !== undefined || json.close !== undefined)) {
    throw new Error(`${path}: an input slot has no commands or close.`);
  }

  const display = parseDisplayOptions(json, path);
  const lore = readStrings(json.lore, `${path}.lore`);
  withPath(path, () => {
    // An input slot is checked along with the display options, so any given ones are rejected.
    assertSlotOptions(input ? { input: true, ...display } : display);
    if (!input) assertDisplayLore(lore);
  });
  return { options: input ? { input: true } : display, lore };
}

function parseDisplayOptions(json: Record<string, unknown>, path: string) {
  return {
    label: readOptionalString(json.label, `${path}.label`),
    disabled: readOptionalBoolean(json.disabled, `${path}.disabled`),
    tooltip: readOptionalBoolean(json.tooltip, `${path}.tooltip`),
    labelShadow: readOptionalBoolean(json.labelShadow, `${path}.labelShadow`),
    hideWhilePressed: readOptionalBoolean(
      json.hideWhilePressed,
      `${path}.hideWhilePressed`,
    ),
    buttonSize: readNumberPair(json.buttonSize, `${path}.buttonSize`),
    // assertSlotOptions rejects any other text.
    labelAlign: readOptionalString(json.labelAlign, `${path}.labelAlign`) as
      LabelAlign | undefined,
    labelOffset: readNumberPair(json.labelOffset, `${path}.labelOffset`),
    sound:
      json.sound === false
        ? false
        : readOptionalString(json.sound, `${path}.sound`),
  } satisfies DisplaySlotOptions;
}

function withPath(path: string, assert: () => void): void {
  try {
    assert();
  } catch (error) {
    throw new Error(`${path}: ${errorMessage(error)}`);
  }
}
