import { Entity, ItemStack, Player } from "@minecraft/server";
import { Bus, callSafely, ChestUICloseReason, ChestUIMessage } from "./bus";
import {
  allSlots,
  assertKey,
  assertRows,
  INPUT_KEY,
  keyAt,
  slotsOf,
} from "./grid";
import { assertSlotOptions, SlotOptions } from "./slotOptions";
import {
  assertUIId,
  findUIs,
  hasViewers,
  inventoryOf,
  KeyDefinition,
  newUIId,
  playerById,
  readInputItems,
  restoreInputItems,
  SAVED_TAG,
  SHARED_TAG,
  spawnUIEntity,
  takeInputItems,
  viewerTag,
  writeLayout,
  writeSlots,
  writeTheme,
} from "./store";
import { assertTheme, assertTitle } from "./theme";
import { isValid } from "./compat";

function isRows(layouts: ChestUILayouts): layouts is ChestUIRows {
  return Array.isArray(layouts);
}

export type { ChestUICloseReason };

export interface ChestUIClickEvent {
  ui: ChestUI;
  player: Player;
  key: string;
  slot: number;
}

export interface ChestUIInputEvent {
  ui: ChestUI;
  player: Player;
  key: string;
  slot: number;
  /** What the slot holds now. */
  item?: ItemStack;
}

export interface ChestUICloseEvent {
  ui: ChestUI;
  /** Missing when the player has left the world. */
  player?: Player;
  playerId: string;
  reason: ChestUICloseReason;
}

/**
 * An ID lets `/chestui:open <players> <id>` open the UI; a UI entity left with that ID is replaced.
 * A saved UI is kept after its last viewer closes it, keeps what its input slots hold when the world closes,
 * and gets that back when the script makes it again; only a UI with an ID can be saved.
 */
export type ChestUIOptions =
  { id?: undefined; saved?: false } | { id: string; saved?: boolean };

/** 1-6 rows of 9 characters; each character is a key, `" "` an empty slot and `"_"` an empty input slot. */
export type ChestUIRows = readonly string[];

/** One layout, or named layouts that {@link ChestUI.layout} switches between. */
export type ChestUILayouts =
  ChestUIRows | { readonly [name: string]: ChestUIRows };

type CharsOf<S extends string> = string extends S
  ? string
  : S extends `${infer Head}${infer Rest}`
    ? (Head extends " " ? never : Head) | CharsOf<Rest>
    : never;
type RowsOf<L> = L extends ChestUIRows ? L : L[keyof L];

/** The keys the layouts use. */
export type ChestUIKey<L extends ChestUILayouts> = CharsOf<
  RowsOf<L>[number] & string
>;

/** The names of the layouts; none when there is only one. */
export type ChestUILayoutName<L extends ChestUILayouts> = L extends ChestUIRows
  ? never
  : keyof L & string;

let bus: Bus | undefined;
const dispatchers = new Map<string, (message: ChestUIMessage) => void>();

export function useBus(next: Bus): void {
  bus = next;
  bus.listen((message) => dispatchers.get(message.ui)?.(message));
}

function getBus(): Bus {
  if (!bus) throw new Error("ChestUI is not connected to the host.");
  return bus;
}

/**
 * A clickable chest screen, written the way ActionFormData is.
 * Every method can also be called while the screen is open; changes in the same tick reopen the screen at most once.
 * All viewers share the same input slots.
 *
 * - A layout is 1-6 rows of 9 characters, and each character is a key that {@link ChestUI.item} defines.
 * - `" "` is an empty slot that nothing can be put into.
 * - `"_"` starts out as an empty input slot.
 * - Unless saved, the UI is removed once its last viewer closes it, and showing it again throws.
 *
 * @example
 * const ui = new ChestUI({
 *   main: ["a   b   >", "s________"],
 *   more: ["<   c    ", "s________"],
 * })
 *   .title("Shop")
 *   .layout("main")
 *   .item("a", new ItemStack("minecraft:diamond"), { label: "x64" })
 *   .item("s", new ItemStack("minecraft:iron_sword"), { input: true })
 *   .item(">", new ItemStack("minecraft:arrow"), () => ui.layout("more"))
 *   .item("<", new ItemStack("minecraft:arrow"), () => ui.layout("main"))
 *   .onClose(({ player }) => player && ui.returnInputItems(player));
 * ui.show(player);
 */
// The default lets `ChestUI` alone stand for a ChestUI with any layouts.
export class ChestUI<const L extends ChestUILayouts = any> {
  /** The ID that `/chestui:open` and the `chestui:id:<id>` tag of the UI entity use. */
  readonly id: string;
  private readonly layouts: L;
  private rows?: readonly string[];
  private currentTitle = "";
  private currentTheme = "default";
  private readonly definitions = new Map<string, KeyDefinition>([
    [INPUT_KEY, { options: { input: true } }],
  ]);
  private uiEntity?: Entity;
  private readonly pending: ((entity: Entity) => void)[] = [];
  private clickHandler?: (event: ChestUIClickEvent) => void;
  private readonly keyClickHandlers = new Map<
    string,
    (event: ChestUIClickEvent) => void
  >();
  private inputHandler?: (event: ChestUIInputEvent) => void;
  private closeHandler?: (event: ChestUICloseEvent) => void;
  // Players this script showed the screen to and has not heard closed.
  private readonly viewers = new Set<string>();
  private readonly saved: boolean;
  private disposed = false;
  private cleanedUp = false;

  /** With one layout it is used at once; with named layouts, choose one with {@link ChestUI.layout} before showing. */
  constructor(layouts: L, options: ChestUIOptions = {}) {
    const { id, saved = false } = options;
    if (id !== undefined) {
      assertUIId(id);
      if (dispatchers.has(id))
        throw new Error(
          `Another ChestUI in this script already uses the ID "${id}".`,
        );
    }
    if (isRows(layouts)) assertRows(layouts);
    else for (const rows of Object.values(layouts)) assertRows(rows);
    this.layouts = layouts;
    this.saved = saved;
    this.id = id ?? newUIId();
    dispatchers.set(this.id, (message) => this.dispatch(message));
    spawnUIEntity(this.id, (entity) => {
      entity.addTag(SHARED_TAG);
      if (saved) entity.addTag(SAVED_TAG);
      this.uiEntity = entity;
      for (const write of this.pending.splice(0)) write(entity);
      // The script owns its IDs, so an entity left with the same ID is replaced, keeping its input items when saved.
      // This runs after the calls made in the same tick, so saved items win over starting items.
      const previous =
        id === undefined
          ? []
          : findUIs(id).filter((old) => old.id !== entity.id);
      for (const old of previous) {
        if (saved && old.hasTag(SAVED_TAG)) restoreInputItems(old, entity);
        old.remove();
      }
    });
    if (isRows(layouts)) this.setRows(layouts);
  }

  /** The heading; write a translation key as `%key`, such as `"%container.inventory"`, to show it translated. */
  title(text: string): this {
    this.assertAlive();
    assertTitle(text, this.currentTheme);
    this.currentTitle = text;
    return this.write((entity) => (entity.nameTag = text));
  }

  /**
   * The background, `"default"` unless set.
   * Built in: default, red, orange, yellow, lime, green, cyan, blue, purple, pink and brown; resource packs can add more.
   */
  theme(name: string): this {
    this.assertAlive();
    assertTheme(name);
    assertTitle(this.currentTitle, name);
    this.currentTheme = name;
    return this.write((entity) => writeTheme(entity, name));
  }

  /** Switches to one of the named layouts; slots that are input slots before and after keep what they hold. */
  layout(name: ChestUILayoutName<L>): this {
    this.assertAlive();
    if (isRows(this.layouts))
      throw new Error("This ChestUI has only one layout.");
    const rows = (this.layouts as Record<string, ChestUIRows>)[name];
    if (!Object.hasOwn(this.layouts, name) || !rows)
      throw new Error(`No layout named "${name}".`);
    return this.setRows(rows);
  }

  /**
   * Sets what every slot with `key` is: the item shown in a display slot, or the item an input slot starts with.
   * The slots change at once, so an input slot loses what it held.
   * `onClick` runs when one of these slots is clicked, before the handler of {@link ChestUI.onClick}.
   */
  item(
    key: ChestUIKey<L>,
    item?: ItemStack,
    onClick?: (event: ChestUIClickEvent) => void,
  ): this;
  item(
    key: ChestUIKey<L>,
    item: ItemStack | undefined,
    options: SlotOptions,
    onClick?: (event: ChestUIClickEvent) => void,
  ): this;
  item(
    key: string,
    item?: ItemStack,
    optionsOrClick?: SlotOptions | ((event: ChestUIClickEvent) => void),
    onClick?: (event: ChestUIClickEvent) => void,
  ): this {
    this.assertAlive();
    assertKey(key);
    const options =
      typeof optionsOrClick === "function" ? {} : (optionsOrClick ?? {});
    const handler =
      typeof optionsOrClick === "function" ? optionsOrClick : onClick;
    assertSlotOptions(options, item?.getLore());
    if (handler && options.input)
      throw new Error("Input slots are not clicked; use onInput instead.");
    const definition: KeyDefinition = {
      item: item?.clone(),
      options: { ...options },
    };
    this.definitions.set(key, definition);
    if (handler) this.keyClickHandlers.set(key, handler);
    else this.keyClickHandlers.delete(key);
    const rows = this.rows;
    if (rows)
      this.write((entity) =>
        writeSlots(entity, slotsOf(rows, key), definition),
      );
    return this;
  }

  /** Sets the one click handler for every key, replacing the previous one; disabled and empty slots never fire it. */
  onClick(handler: (event: ChestUIClickEvent) => void): this {
    this.clickHandler = handler;
    return this;
  }

  /** Sets the one handler for changes to input slots, replacing the previous one. */
  onInput(handler: (event: ChestUIInputEvent) => void): this {
    this.inputHandler = handler;
    return this;
  }

  /**
   * Sets the one handler called once per viewer whenever their screen closes or fails to show.
   * Unless saved, the UI is removed with its input slots after its last viewer's handler, so return their items here.
   */
  onClose(handler: (event: ChestUICloseEvent) => void): this {
    this.closeHandler = handler;
    return this;
  }

  /** Shows the screen; the player's current ChestUI screen is reused when the title, theme and rows match. */
  show(player: Player): this {
    this.assertAlive();
    if (!this.rows)
      throw new Error(
        "Choose a layout with layout() before showing the ChestUI.",
      );
    const playerId = player.id;
    this.viewers.add(playerId);
    return this.write(() =>
      getBus().request({ type: "open", ui: this.id, player: playerId }),
    );
  }

  /** Closes the screen for `player`, or for every viewer when omitted. */
  close(player?: Player): this {
    this.assertAlive();
    const playerId = player?.id;
    return this.write(() =>
      getBus().request({ type: "close", ui: this.id, player: playerId }),
    );
  }

  /**
   * Clicks `slot` for `player` as if they had: the item vanishes for a moment, the sound plays and onClick fires.
   * Does nothing unless the player has this screen open and the slot is a clickable display slot.
   */
  click(player: Player, slot: number): this {
    this.assertAlive();
    const playerId = player.id;
    return this.write(() =>
      getBus().request({ type: "click", ui: this.id, player: playerId, slot }),
    );
  }

  /**
   * Closes the screen for every viewer without calling onClose and removes the UI with its input slots.
   * Only a saved UI needs this; any other is removed once its last viewer closes it.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    dispatchers.delete(this.id);
    this.write((entity) => {
      getBus().request({ type: "close", ui: this.id });
      entity.remove();
    });
  }

  /** The chestui:ui entity of this UI once it exists; its inventory holds the slots, and writing to it changes the screen. */
  get entity(): Entity | undefined {
    return this.uiEntity;
  }

  isOpenFor(player: Player): boolean {
    return this.uiEntity?.hasTag(viewerTag(player.name)) ?? false;
  }

  /** Returns what the input slots hold, by slot; with `key`, only that key's slots. */
  getInputItems(key?: string): Map<number, ItemStack> {
    return this.uiEntity
      ? readInputItems(this.uiEntity, this.slots(key))
      : new Map();
  }

  /** Empties the input slots, or only `key`'s, and returns what they held. */
  takeInputItems(key?: string): ItemStack[] {
    return this.uiEntity ? takeInputItems(this.uiEntity, this.slots(key)) : [];
  }

  /** Empties the input slots, or only `key`'s, into `player`'s inventory; what does not fit drops at their feet. */
  returnInputItems(player: Player, key?: string): this {
    const inventory = inventoryOf(player);
    for (const item of this.takeInputItems(key)) {
      const rest = inventory.addItem(item);
      if (rest) player.dimension.spawnItem(rest, player.location);
    }
    return this;
  }

  private assertAlive(): void {
    if (this.cleanedUp)
      throw new Error(
        "This ChestUI was removed after its last viewer closed it; make a new one, or save it to keep it.",
      );
    if (this.disposed) throw new Error("This ChestUI has been disposed.");
  }

  private setRows(rows: ChestUIRows): this {
    const copy = [...rows];
    this.rows = copy;
    return this.write((entity) =>
      writeLayout(entity, copy, (key) => this.definitions.get(key)),
    );
  }

  // An unsaved UI goes away once nobody has it open, counting screens shown by /chestui:open too.
  private cleanUpIfUnused(): void {
    if (this.saved || this.disposed || this.viewers.size > 0) return;
    if (this.uiEntity && isValid(this.uiEntity) && hasViewers(this.uiEntity))
      return;
    this.cleanedUp = true;
    this.disposed = true;
    dispatchers.delete(this.id);
    this.write((entity) => entity.remove());
  }

  private slots(key?: string): number[] {
    if (!this.rows) return [];
    return key === undefined ? allSlots(this.rows) : slotsOf(this.rows, key);
  }

  // Writes wait for the UI entity, so the order of calls is kept.
  private write(change: (entity: Entity) => void): this {
    if (this.uiEntity) change(this.uiEntity);
    else this.pending.push(change);
    return this;
  }

  private dispatch(message: ChestUIMessage): void {
    const player = playerById(message.player);
    if (message.type === "close") {
      this.viewers.delete(message.player);
      callSafely(this.closeHandler, {
        ui: this,
        player,
        playerId: message.player,
        reason: message.reason,
      });
      return this.cleanUpIfUnused();
    }
    if (!player || !this.rows) return;
    const { slot } = message;
    const key = keyAt(this.rows, slot);
    if (message.type === "click") {
      const event = { ui: this, player, key, slot };
      callSafely(this.keyClickHandlers.get(key), event);
      return callSafely(this.clickHandler, event);
    }
    const item =
      this.uiEntity && isValid(this.uiEntity)
        ? inventoryOf(this.uiEntity).getItem(slot)
        : undefined;
    callSafely(this.inputHandler, { ui: this, player, key, slot, item });
  }
}
