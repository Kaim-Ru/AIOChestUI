import { Entity, ItemStack, Player } from "@minecraft/server";
import {
  ChestUICloseReason,
  ChestUIMessage,
  ChestUIClickMessage,
  ChestUIInputMessage,
} from "../shared/bus";
import { inventoryOf, isValid } from "../shared/compat";
import { assertDisplayLore } from "../shared/displayItemLimits";
import {
  allSlots,
  assertKey,
  assertRows,
  INPUT_KEY,
  keyAt,
  slotsOf,
} from "../shared/grid";
import { playerById } from "../shared/players";
import {
  assertSlotOptions,
  DisplaySlotOptions,
  InputSlotOptions,
  SlotOptions,
} from "../shared/slotOptions";
import {
  assertUIId,
  hasViewers,
  KeyDefinition,
  newUIId,
  readInputItems,
  replaceEntitiesLeftWithSameId,
  SAVED_TAG,
  SHARED_TAG,
  spawnUIEntity,
  takeInputItems,
  viewerTag,
  writeLayout,
  writeSlots,
  writeTheme,
  writeTitle,
} from "../shared/store";
import { assertTheme, assertTitle, DEFAULT_THEME } from "../shared/theme";
import { dispatchers, getBus } from "./connection";
import {
  ChestUIKey,
  ChestUILayoutName,
  ChestUILayouts,
  ChestUIRows,
  everyLayout,
  isSingleLayout,
} from "./layouts";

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

type AnyLayoutsSoBareChestUIAcceptsEveryChestUI = any;
type ClickHandler = (event: ChestUIClickEvent) => void;
type InputHandler = (event: ChestUIInputEvent) => void;
type CloseHandler = (event: ChestUICloseEvent) => void;
type KeyHandlers<H> = Map<string, H | undefined>;
type Lifecycle = "alive" | "removedAfterClose" | "disposed";

const INPUT_KEY_DEFINITION: KeyDefinition = { options: { input: true } };

function splitOptionsAndHandler(
  optionsOrHandler: SlotOptions | ClickHandler | undefined,
  handler: ClickHandler | InputHandler | undefined,
) {
  if (typeof optionsOrHandler === "function")
    return { options: {}, handler: optionsOrHandler };
  return { options: optionsOrHandler ?? {}, handler };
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
export class ChestUI<
  const L extends ChestUILayouts = AnyLayoutsSoBareChestUIAcceptsEveryChestUI,
> {
  /** The ID that `/chestui:open` and the `chestui:id:<id>` tag of the UI entity use. */
  readonly id: string;
  private readonly layouts: ChestUILayouts;
  private readonly saved: boolean;
  private lifecycle: Lifecycle = "alive";

  private rows?: readonly string[];
  private currentTitle = "";
  private currentTheme = DEFAULT_THEME;
  private readonly definitions = new Map<string, KeyDefinition>();

  private uiEntity?: Entity;
  private readonly shownPlayerIdsNotYetClosed = new Set<string>();

  private clickHandler?: ClickHandler;
  private inputHandler?: InputHandler;
  private closeHandler?: CloseHandler;
  private readonly keyClickHandlers: KeyHandlers<ClickHandler> = new Map();
  private readonly keyInputHandlers: KeyHandlers<InputHandler> = new Map();

  /** With one layout it is used at once; with named layouts, choose one with {@link ChestUI.layout} before showing. */
  constructor(layouts: L, options: ChestUIOptions = {}) {
    const { id, saved = false } = options;
    if (id !== undefined) {
      assertUIId(id);
      if (dispatchers.has(id)) {
        throw new Error(
          `Another ChestUI in this script already uses the ID "${id}".`,
        );
      }
    }
    for (const rows of everyLayout(layouts)) {
      assertRows(rows);
    }

    this.layouts = layouts;
    this.saved = saved;
    this.id = id ?? newUIId();
    this.define(INPUT_KEY, INPUT_KEY_DEFINITION);

    dispatchers.set(this.id, (message) => this.dispatch(message));
    spawnUIEntity(this.id, (entity) => this.adoptSpawnedEntity(entity));
    if (isSingleLayout(layouts)) this.setRows(layouts);
  }

  /** The heading; write a translation key as `%key`, such as `"%container.inventory"`, to show it translated. */
  title(text: string): this {
    this.assertAlive();
    assertTitle(text, this.currentTheme);

    this.currentTitle = text;
    if (this.uiEntity) writeTitle(this.uiEntity, text);
    return this;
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
    if (this.uiEntity) {
      writeTheme(this.uiEntity, name);
    }
    return this;
  }

  /** Switches to one of the named layouts; slots that are input slots before and after keep what they hold. */
  layout(name: ChestUILayoutName<L>): this {
    this.assertAlive();
    if (isSingleLayout(this.layouts)) {
      throw new Error("This ChestUI has only one layout.");
    }
    if (!Object.hasOwn(this.layouts, name)) {
      throw new Error(`No layout named "${name}".`);
    }

    this.setRows(this.layouts[name]);
    return this;
  }

  /**
   * Sets what every slot with `key` is: the item shown in a display slot, or the item an input slot starts with.
   * The slots change at once, so an input slot loses what it held.
   * The handler runs before the one of {@link ChestUI.onClick} or {@link ChestUI.onInput}:
   * on a click for a display slot, and on a change for an input slot.
   */
  item(key: ChestUIKey<L>, item?: ItemStack, onClick?: ClickHandler): this;
  item(
    key: ChestUIKey<L>,
    item: ItemStack | undefined,
    options: DisplaySlotOptions,
    onClick?: ClickHandler,
  ): this;
  item(
    key: ChestUIKey<L>,
    item: ItemStack | undefined,
    options: InputSlotOptions,
    onInput?: InputHandler,
  ): this;
  item(
    key: string,
    item?: ItemStack,
    optionsOrHandler?: SlotOptions | ClickHandler,
    onClickOrInput?: ClickHandler | InputHandler,
  ): this {
    this.assertAlive();
    assertKey(key);
    const { options, handler } = splitOptionsAndHandler(
      optionsOrHandler,
      onClickOrInput,
    );
    assertSlotOptions(options);
    if (!options.input && item) {
      assertDisplayLore(item.getLore());
    }

    this.define(key, { item: item?.clone(), options: { ...options } });
    if (options.input) {
      this.keyClickHandlers.delete(key);
      this.keyInputHandlers.set(key, handler as InputHandler | undefined);
    } else {
      this.keyInputHandlers.delete(key);
      this.keyClickHandlers.set(key, handler as ClickHandler | undefined);
    }

    return this;
  }

  /** Sets the one click handler for every key, replacing the previous one; disabled and empty slots never fire it. */
  onClick(handler: ClickHandler): this {
    this.clickHandler = handler;
    return this;
  }

  /** Sets the one handler for changes to input slots, replacing the previous one. */
  onInput(handler: InputHandler): this {
    this.inputHandler = handler;
    return this;
  }

  /**
   * Sets the one handler called once per viewer whenever their screen closes or fails to show.
   * Unless saved, the UI is removed with its input slots after its last viewer's handler, so return their items here.
   */
  onClose(handler: CloseHandler): this {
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
    this.shownPlayerIdsNotYetClosed.add(player.id);
    if (this.uiEntity) this.requestOpen(player.id);
    return this;
  }

  /** Closes the screen for `player`, or for every viewer when omitted. */
  close(player?: Player): this {
    this.assertAlive();
    if (this.uiEntity) {
      getBus().request({ type: "close", ui: this.id, player: player?.id });
    } else {
      this.reportClosedBeforeOpening(player);
    }
    return this;
  }

  /**
   * Clicks `slot` for `player` as if they had: the item vanishes for a moment, the sound plays and onClick fires.
   * Does nothing unless the player has this screen open and the slot is a clickable display slot.
   */
  click(player: Player, slot: number): this {
    this.assertAlive();
    if (this.uiEntity) {
      getBus().request({ type: "click", ui: this.id, player: player.id, slot });
    }
    return this;
  }

  /**
   * Closes the screen for every viewer without calling onClose and removes the UI with its input slots.
   * Only a saved UI needs this; any other is removed once its last viewer closes it.
   */
  dispose(): void {
    if (this.lifecycle !== "alive") return;
    this.lifecycle = "disposed";
    dispatchers.delete(this.id);
    if (this.uiEntity) {
      getBus().request({ type: "close", ui: this.id });
      this.uiEntity.remove();
    }
  }

  /** The chestui:ui entity of this UI once it exists; its inventory holds the slots, and writing to it changes the screen. */
  get entity(): Entity | undefined {
    return this.uiEntity;
  }

  /** Whether `player` has this screen open now. */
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

  private adoptSpawnedEntity(entity: Entity): void {
    entity.addTag(SHARED_TAG);
    if (this.saved) entity.addTag(SAVED_TAG);
    this.uiEntity = entity;
    if (this.lifecycle !== "alive") {
      replaceEntitiesLeftWithSameId(this.id, entity, this.saved);
      entity.remove();
      return;
    }

    writeTitle(entity, this.currentTitle);
    writeTheme(entity, this.currentTheme);
    if (this.rows) {
      writeLayout(entity, this.rows, (key) => this.definitions.get(key));
    }
    // Restores the saved input items, so it comes after the layout that would empty them.
    replaceEntitiesLeftWithSameId(this.id, entity, this.saved);
    this.shownPlayerIdsNotYetClosed.forEach((playerId) =>
      this.requestOpen(playerId),
    );
  }

  private reportClosedBeforeOpening(player?: Player): void {
    const playerIds = player
      ? [player.id].filter((id) => this.shownPlayerIdsNotYetClosed.has(id))
      : [...this.shownPlayerIdsNotYetClosed];
    playerIds.forEach((id) => this.handleClose(id, "ServerClosed"));
  }

  private requestOpen(playerId: string): void {
    getBus().request({ type: "open", ui: this.id, player: playerId });
  }

  private assertAlive(): void {
    switch (this.lifecycle) {
      case "removedAfterClose":
        throw new Error(
          "This ChestUI was removed after its last viewer closed it; make a new one, or save it to keep it.",
        );
      case "disposed":
        throw new Error("This ChestUI has been disposed.");
    }
  }

  private define(key: string, definition: KeyDefinition): void {
    this.definitions.set(key, definition);
    if (this.uiEntity && this.rows) {
      writeSlots(this.uiEntity, slotsOf(this.rows, key), definition);
    }
  }

  private setRows(rows: ChestUIRows): void {
    this.rows = [...rows];
    if (this.uiEntity) {
      writeLayout(this.uiEntity, this.rows, (key) => this.definitions.get(key));
    }
  }

  private isStillViewed(): boolean {
    if (this.shownPlayerIdsNotYetClosed.size > 0) return true;
    return (
      this.uiEntity !== undefined &&
      isValid(this.uiEntity) &&
      hasViewers(this.uiEntity)
    );
  }

  private removeIfNoLongerViewed(): void {
    if (this.saved || this.lifecycle !== "alive" || this.isStillViewed())
      return;
    this.lifecycle = "removedAfterClose";
    dispatchers.delete(this.id);
    this.uiEntity?.remove();
  }

  private slots(key?: string): number[] {
    if (!this.rows) return [];
    return key === undefined ? allSlots(this.rows) : slotsOf(this.rows, key);
  }

  private dispatch(message: ChestUIMessage): void {
    switch (message.type) {
      case "close":
        return this.handleClose(message.player, message.reason);
      case "click":
        return this.handleClick(message);
      case "input":
        return this.handleInput(message);
    }
  }

  private handleClose(playerId: string, reason: ChestUICloseReason): void {
    this.shownPlayerIdsNotYetClosed.delete(playerId);

    try {
      this.closeHandler?.({
        ui: this,
        player: playerById(playerId),
        playerId,
        reason,
      });
    } finally {
      this.removeIfNoLongerViewed();
    }
  }

  private handleClick({ player: playerId, slot }: ChestUIClickMessage): void {
    const player = playerById(playerId);
    if (!player || !this.rows) return;
    const key = keyAt(this.rows, slot);

    const event: ChestUIClickEvent = { ui: this, player, key, slot };
    this.keyClickHandlers.get(key)?.(event);
    this.clickHandler?.(event);
  }

  private handleInput({ player: playerId, slot }: ChestUIInputMessage): void {
    const player = playerById(playerId);
    if (!player || !this.rows) return;
    const key = keyAt(this.rows, slot);

    let item: ItemStack | undefined;
    if (this.uiEntity && isValid(this.uiEntity)) {
      item = inventoryOf(this.uiEntity).getItem(slot);
    }
    const event: ChestUIInputEvent = { ui: this, player, key, slot, item };
    this.keyInputHandlers.get(key)?.(event);
    this.inputHandler?.(event);
  }
}
