import {
  Entity,
  EntityComponentTypes,
  InputPermissionCategory,
  ItemStack,
  Player,
  system,
  VirtualContainer,
  VirtualContainerCloseReason,
  VirtualContainerOpenError,
  world,
} from "@minecraft/server";
import {
  Bus,
  ChestUICloseReason,
  ChestUIMessage,
  ChestUIRequest,
  MESSAGE_EVENT,
  REQUEST_EVENT,
} from "../shared/bus";
import { COLUMNS } from "../shared/grid";
import { utf8Length } from "../shared/text";
import {
  findUIs,
  readRows,
  readSlotFlags,
  readTheme,
  readTitle,
  SlotFlags,
  uiIdOf,
  viewerTag,
} from "../shared/store";
import { inventoryOf } from "../shared/compat";
import { playerById } from "../shared/players";
import { MAX_TITLE_BYTES, themeToken } from "../shared/theme";
import { createDisplayItem, isDisplayItem, sameItem } from "./displayItem";

interface State {
  title: string;
  theme: string;
  rows?: number;
  flags: SlotFlags[];
  items: (ItemStack | undefined)[];
}

// What a slot was drawn from, and the item put into the container.
interface Rendered {
  item?: ItemStack;
  flags: SlotFlags;
  shown?: ItemStack;
}

interface Screen {
  readonly id: string;
  readonly entity: Entity;
  container?: VirtualContainer;
  // The title, theme and rows the container was made for.
  shape: string;
  rendered: Rendered[];
}

interface Viewer {
  readonly player: Player;
  readonly playerId: string;
  readonly playerName: string;
  screen: Screen;
  // The container the player has open, until its close event arrives.
  shown?: VirtualContainer;
  reason?: ChestUICloseReason;
  // Runs instead of finishing once the shown container has closed.
  next?: () => void;
}

const screens = new Map<string, Screen>();
const owners = new WeakMap<VirtualContainer, Screen>();
const viewers = new Map<string, Viewer>();
const listeners: ((message: ChestUIMessage) => void)[] = [];

// Listeners run the add-on's handlers in the middle of host work, so their errors must not stop it.
function emit(message: ChestUIMessage): void {
  for (const listener of listeners) {
    try {
      listener(message);
    } catch (error) {
      console.error(
        `[ChestUI] ${error instanceof Error ? error.stack : error}`,
      );
    }
  }
  system.sendScriptEvent(MESSAGE_EVENT, JSON.stringify(message));
}

export function viewersOf(id: string): Viewer[] {
  return [...viewers.values()].filter((viewer) => viewer.screen.id === id);
}

// Queries return a new wrapper for the same entity, so screens are found by entity ID.
function screenOf(entity: Entity): Screen | undefined {
  let screen = screens.get(entity.id);
  const id = uiIdOf(entity);
  if (!screen && id !== undefined) {
    screen = { id, entity, shape: "", rendered: [] };
    screens.set(entity.id, screen);
  }
  return screen;
}

function readState(entity: Entity): State {
  const rows = readRows(entity);
  const inventory = inventoryOf(entity);
  return {
    title: readTitle(entity),
    theme: readTheme(entity),
    rows,
    flags: readSlotFlags(entity),
    items: Array.from({ length: (rows ?? 0) * COLUMNS }, (_, slot) =>
      inventory.getItem(slot),
    ),
  };
}

const shapeOf = (state: State): string =>
  `${state.rows}|${state.theme}|${state.title}`;

const sameFlags = (a: SlotFlags, b: SlotFlags): boolean =>
  a.input === b.input &&
  a.disabled === b.disabled &&
  a.tooltip === b.tooltip &&
  a.labelShadow === b.labelShadow &&
  a.labelOffset.join() === b.labelOffset.join() &&
  a.label === b.label &&
  a.sound === b.sound;

// Titles set by commands can be too long, so they are cut instead of failing.
function containerTitle(state: State): string {
  const token = themeToken(state.theme);
  const title = [...state.title];
  while (utf8Length(title.join("") + token) > MAX_TITLE_BYTES) title.pop();
  return title.join("") + token;
}

function render(screen: Screen, state: State, all: boolean): void {
  state.items.forEach((item, slot) => {
    const flags = state.flags[slot];
    const before = screen.rendered[slot];
    if (
      !all &&
      before &&
      sameFlags(before.flags, flags) &&
      sameItem(before.item, item)
    )
      return;
    const shown = flags.input ? item : createDisplayItem(item, flags);
    const container = screen.container!;
    if (!shown && isDisplayItem(container.getItem(slot)))
      clearDisplay(screen, container, slot);
    else container.setItem(slot, shown);
    screen.rendered[slot] = { item, flags, shown };
  });
}

// The RP keeps a display slot's role while it is empty, since a click empties it for a moment.
// So a display slot that becomes an empty input slot first shows an unmarked item, which resets the role.
const UNMARK_TICKS = 2;
const UNMARK_ITEM_ID = "chestui:dummyitem";

function clearDisplay(
  screen: Screen,
  container: VirtualContainer,
  slot: number,
): void {
  const unmark = new ItemStack(UNMARK_ITEM_ID);
  unmark.nameTag = "§r";
  container.setItem(slot, unmark);
  system.runTimeout(() => {
    if (screen.container === container && !screen.rendered[slot]?.shown)
      container.setItem(slot, undefined);
  }, UNMARK_TICKS);
}

function adopt(
  screen: Screen,
  container: VirtualContainer,
  state: State,
): void {
  owners.set(container, screen);
  screen.container = container;
  screen.shape = shapeOf(state);
  screen.rendered = [];
  render(screen, state, true);
}

// A container cannot change its title or size, so viewers reopen a new one.
function rebuild(screen: Screen, state: State): void {
  adopt(
    screen,
    world.virtualContainerManager.create({
      size: state.rows! * COLUMNS,
      title: containerTitle(state),
    }),
    state,
  );
  for (const viewer of viewersOf(screen.id)) {
    if (!viewer.shown || viewer.shown === screen.container) continue;
    viewer.next = () => show(screen, viewer.player, viewer);
    lockCamera(viewer.player);
    closeShown(viewer);
  }
}

// While a screen closes and reopens, the player is briefly out of any screen, so the camera is held still.
// It is given back, as it was, once the reopened screen is up or the player has no screen.
const heldCameras = new Map<string, { player: Player; wasEnabled: boolean }>();
// The reopened screen appears a little after it is opened.
const CAMERA_RELEASE_TICKS = 10;

function lockCamera(player: Player): void {
  if (heldCameras.has(player.id) || !player.isValid) return;
  const permissions = player.inputPermissions;
  heldCameras.set(player.id, {
    player,
    wasEnabled: permissions.isPermissionCategoryEnabled(
      InputPermissionCategory.Camera,
    ),
  });
  permissions.setPermissionCategory(InputPermissionCategory.Camera, false);
}

function releaseCamera(playerId: string): void {
  const held = heldCameras.get(playerId);
  if (!held) return;
  heldCameras.delete(playerId);
  if (held.player.isValid)
    held.player.inputPermissions.setPermissionCategory(
      InputPermissionCategory.Camera,
      held.wasEnabled,
    );
}

function attach(viewer: Viewer, container: VirtualContainer): void {
  viewer.shown = container;
  viewers.set(viewer.playerId, viewer);
  viewer.screen.entity.addTag(viewerTag(viewer.playerName));
  if (!heldCameras.has(viewer.playerId)) return;
  system.runTimeout(() => {
    // Another reopen may have started meanwhile, and it still needs the camera held.
    if (
      viewers.get(viewer.playerId) === viewer &&
      viewer.shown === container &&
      !viewer.next
    )
      releaseCamera(viewer.playerId);
  }, CAMERA_RELEASE_TICKS);
}

function show(screen: Screen, player: Player, viewer?: Viewer): void {
  const fail = (): void => {
    if (viewer) return finish(viewer, "OpenFailed");
    releaseCamera(player.id);
    emit({
      type: "close",
      ui: screen.id,
      player: player.id,
      reason: "OpenFailed",
    });
  };
  if (!player.isValid || !screen.entity.isValid) return fail();
  const state = readState(screen.entity);
  if (state.rows === undefined) return fail();
  if (!screen.container || screen.shape !== shapeOf(state))
    rebuild(screen, state);
  else render(screen, state, false);

  const container = screen.container!;
  try {
    container.open(player);
  } catch (error) {
    if (!(error instanceof VirtualContainerOpenError)) throw error;
    return fail();
  }
  attach(
    viewer ?? { player, playerId: player.id, playerName: player.name, screen },
    container,
  );
}

function closeShown(viewer: Viewer): void {
  const { shown, player } = viewer;
  if (shown && player.isValid && shown.close(player) > 0) return;
  viewer.shown = undefined;
  afterClose(viewer, VirtualContainerCloseReason.ServerClosed);
}

function afterClose(viewer: Viewer, reason: ChestUICloseReason): void {
  const next = viewer.next;
  viewer.next = undefined;
  if (next) next();
  else finish(viewer, viewer.reason ?? reason);
}

// `keepCamera` is for a screen that another one replaces at once.
function finish(
  viewer: Viewer,
  reason: ChestUICloseReason,
  keepCamera = false,
): void {
  if (viewers.get(viewer.playerId) !== viewer) return;
  viewers.delete(viewer.playerId);
  if (!keepCamera) releaseCamera(viewer.playerId);
  if (viewer.screen.entity.isValid)
    viewer.screen.entity.removeTag(viewerTag(viewer.playerName));
  emit({
    type: "close",
    ui: viewer.screen.id,
    player: viewer.playerId,
    reason,
  });
}

// The player keeps the open container when nobody else uses it and the title, theme and rows match.
function takeOver(current: Viewer, screen: Screen): boolean {
  const from = current.screen;
  if (!current.shown || current.next || from.container !== current.shown)
    return false;
  if (
    viewersOf(from.id).length !== 1 ||
    viewersOf(screen.id).length > 0 ||
    !screen.entity.isValid
  )
    return false;
  const state = readState(screen.entity);
  if (state.rows === undefined || shapeOf(state) !== from.shape) return false;

  const container = from.container;
  from.container = undefined;
  adopt(screen, container, state);
  finish(current, "Replaced");
  attach(
    {
      player: current.player,
      playerId: current.playerId,
      playerName: current.playerName,
      screen,
    },
    container,
  );
  return true;
}

export function open(entity: Entity, player: Player): void {
  const screen = screenOf(entity);
  if (!screen) throw new Error("This entity is not a ChestUI.");
  const current = viewers.get(player.id);
  if (current?.screen === screen) return;
  if (!current) return show(screen, player);
  if (takeOver(current, screen)) return;
  current.reason = "Replaced";
  current.next = () => {
    finish(current, "Replaced", true);
    show(screen, player);
  };
  lockCamera(player);
  closeShown(current);
}

function closeViewer(viewer: Viewer): void {
  viewer.reason ??= VirtualContainerCloseReason.ServerClosed;
  viewer.next = undefined;
  closeShown(viewer);
}

/** Closes the ChestUI screen `player` has open, if any. */
export function closeFor(player: Player): void {
  const viewer = viewers.get(player.id);
  if (viewer) closeViewer(viewer);
}

// Slots emptied by a script click, so their change is not taken for a player's click.
const pressing = new Set<string>();
// Long enough for the empty slot to be seen.
const PRESS_TICKS = 2;

function press(screen: Screen, player: Player, slot: number): void {
  const before = screen.rendered[slot];
  if (
    !before?.item ||
    before.flags.input ||
    before.flags.disabled ||
    viewers.get(player.id)?.screen !== screen
  )
    return;
  if (before.flags.sound) player.playSound(before.flags.sound);
  emit({ type: "click", ui: screen.id, player: player.id, slot });
}

// Looks like the drop a player's click makes, then fires the same click.
function scriptClick(viewer: Viewer, slot: number): void {
  const { screen, player } = viewer;
  const container = screen.container;
  const before = screen.rendered[slot];
  if (
    !container ||
    !before?.item ||
    before.flags.input ||
    before.flags.disabled
  )
    return;
  const mark = `${screen.id}|${slot}`;
  if (!pressing.has(mark)) {
    pressing.add(mark);
    container.setItem(slot, undefined);
    system.runTimeout(() => {
      pressing.delete(mark);
      if (screen.container === container)
        container.setItem(slot, screen.rendered[slot]?.shown);
    }, PRESS_TICKS);
  }
  press(screen, player, slot);
}

function handleRequest({
  type,
  ui,
  player: playerId,
  slot,
}: ChestUIRequest): void {
  if (type === "close") {
    for (const viewer of viewersOf(ui))
      if (playerId === undefined || viewer.playerId === playerId)
        closeViewer(viewer);
    return;
  }
  if (type === "click") {
    const viewer = playerId === undefined ? undefined : viewers.get(playerId);
    if (viewer?.screen.id === ui && Number.isInteger(slot))
      scriptClick(viewer, slot!);
    return;
  }
  const player = playerId === undefined ? undefined : playerById(playerId);
  if (!player) return;
  const entity = findUIs(ui)[0];
  if (entity) open(entity, player);
  else emit({ type: "close", ui, player: player.id, reason: "OpenFailed" });
}

export const hostBus: Bus = {
  request: handleRequest,
  listen: (listener) => listeners.push(listener),
};

function sync(screen: Screen): void {
  if (!screen.entity.isValid) {
    for (const viewer of viewersOf(screen.id)) closeViewer(viewer);
    screens.delete(screen.entity.id);
    return;
  }
  if (!screen.container) return;
  const state = readState(screen.entity);
  if (state.rows === undefined) return;
  if (shapeOf(state) !== screen.shape) rebuild(screen, state);
  else render(screen, state, false);
}

// Entities have no change events, so open screens compare their entity every tick.
system.runInterval(() => {
  for (const screen of new Set(
    [...viewers.values()].map((viewer) => viewer.screen),
  ))
    sync(screen);
});

// The RP turns every click on a display slot into a drop, so any change there is a click.
world.afterEvents.virtualContainerItemChange.subscribe(
  ({ container, player, slot, itemStack }) => {
    const screen = owners.get(container);
    const before = screen?.rendered[slot];
    if (
      !screen ||
      screen.container !== container ||
      !before ||
      !screen.entity.isValid
    )
      return;

    if (before.flags.input) {
      if (sameItem(itemStack, before.item)) return;
      inventoryOf(screen.entity).setItem(slot, itemStack);
      screen.rendered[slot] = { ...before, item: itemStack, shown: itemStack };
      return emit({ type: "input", ui: screen.id, player: player.id, slot });
    }

    if (
      sameItem(itemStack, before.shown) ||
      pressing.has(`${screen.id}|${slot}`)
    )
      return;
    container.setItem(slot, before.shown);
    press(screen, player, slot);
  },
);

world.afterEvents.virtualContainerClose.subscribe(
  ({ container, player, reason }) => {
    const viewer = viewers.get(player.id);
    if (!viewer || viewer.shown !== container) return;
    viewer.shown = undefined;
    afterClose(viewer, reason as ChestUICloseReason);
  },
);

world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  const viewer = viewers.get(playerId);
  if (viewer) finish(viewer, VirtualContainerCloseReason.PlayerLeft);
});

// A click drops the display item, so remove the dropped entity as soon as it appears.
world.afterEvents.entitySpawn.subscribe(({ entity }) => {
  if (
    entity.typeId === "minecraft:item" &&
    isDisplayItem(entity.getComponent(EntityComponentTypes.Item)?.itemStack)
  )
    entity.remove();
});

// A display item that still reaches a player's inventory is removed from it.
world.afterEvents.playerInventoryItemChange.subscribe(
  ({ player, slot, itemStack }) => {
    if (!isDisplayItem(itemStack)) return;
    const inventory = inventoryOf(player);
    if (isDisplayItem(inventory.getItem(slot)))
      inventory.setItem(slot, undefined);
  },
);

system.afterEvents.scriptEventReceive.subscribe(
  ({ id, message }) => {
    if (id !== REQUEST_EVENT) return;
    try {
      handleRequest(JSON.parse(message));
    } catch (error) {
      console.warn(`[ChestUI] Bad request "${message}": ${error}`);
    }
  },
  { namespaces: ["chestui"] },
);
