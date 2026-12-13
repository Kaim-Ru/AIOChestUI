// Tracks who views which screen, and opens, closes and switches the screens.
import {
  Entity,
  Player,
  system,
  VirtualContainer,
  VirtualContainerCloseReason,
  VirtualContainerOpenError,
  world,
} from "@minecraft/server";
import { ChestUICloseReason } from "../shared/bus";
import { COLUMNS } from "../shared/grid";
import { addViewer, removeViewer } from "../shared/uiEntityOperations";
import { holdCamera, isCameraHeld, releaseCamera } from "./camera";
import { emit } from "./messages";
import {
  adoptContainer,
  containerTitle,
  forgetScreen,
  readState,
  render,
  Screen,
  screenOf,
  ScreenState,
  shapeOf,
} from "./screens";

interface Viewer {
  readonly player: Player;
  // Copied from `player`, which may have left by the time the screen is finished.
  readonly playerId: string;
  readonly playerName: string;
  readonly screen: Screen;
  /** The container the player has open, until its close event arrives. */
  shown?: VirtualContainer;
  /** Whether the shown container was told to close; another one can only open after its close event. */
  isClosing?: boolean;
  /** Reported instead of the reason of the close event. */
  closeReason?: ChestUICloseReason;
  /** Runs instead of finishing once the shown container has closed. */
  afterClosing?: () => void;
  /** The other screen that `afterClosing` opens. */
  next?: Screen;
}

// The reopened screen appears a little after it is opened.
const CAMERA_RELEASE_TICKS = 10;

const viewers = new Map<string, Viewer>();

export function viewerOf(playerId: string): Viewer | undefined {
  return viewers.get(playerId);
}

export function viewersOf(uiId: string): Viewer[] {
  return [...viewers.values()].filter((viewer) => viewer.screen.id === uiId);
}

/** Shows the UI of `entity` to `player`, replacing the ChestUI screen they have open. */
export function openFor(entity: Entity, player: Player): void {
  const screen = screenOf(entity);
  if (!screen) throw new Error("This entity is not a ChestUI.");

  const current = viewers.get(player.id);
  if (!current) return show(screen, player);
  if (current.screen === screen || current.next === screen) return;
  if (takeOver(current, screen)) return;

  const dropped = current.next;
  current.next = screen;
  current.closeReason = "Replaced";
  current.afterClosing = () => {
    finish(current, "Replaced", { keepCamera: true });
    show(screen, player);
  };
  holdCamera(player);
  closeShown(current);
  if (dropped) reportNotOpened(dropped, player.id, "Replaced");
}

/** Closes the ChestUI screen `player` has open, if any. */
export function closeFor(player: Player): void {
  const viewer = viewers.get(player.id);
  if (viewer) closeViewer(viewer);
}

export function closeViewer(viewer: Viewer): void {
  viewer.closeReason ??= VirtualContainerCloseReason.ServerClosed;
  viewer.afterClosing = undefined;
  dropNext(viewer, VirtualContainerCloseReason.ServerClosed);
  closeShown(viewer);
}

function dropNext(viewer: Viewer, reason: ChestUICloseReason): void {
  const { next } = viewer;
  viewer.next = undefined;
  if (next) reportNotOpened(next, viewer.playerId, reason);
}

/** A ChestUI waits for this after show(), also when its screen never opens. */
function reportNotOpened(
  screen: Screen,
  playerId: string,
  reason: ChestUICloseReason,
): void {
  emit({ type: "close", ui: screen.id, player: playerId, reason });
}

/** Call when the game reports that `player` closed `container`. */
export function handleContainerClosed(
  player: Player,
  container: VirtualContainer,
  reason: ChestUICloseReason,
): void {
  const viewer = viewers.get(player.id);
  if (viewer?.shown !== container) return;
  afterShownClosed(viewer, reason);
}

export function handlePlayerLeft(playerId: string): void {
  const viewer = viewers.get(playerId);
  if (!viewer) return;
  finish(viewer, VirtualContainerCloseReason.PlayerLeft);
  dropNext(viewer, VirtualContainerCloseReason.PlayerLeft);
}

/** Brings every open screen in line with its entity. */
export function syncOpenScreens(): void {
  const openScreens = new Set(
    [...viewers.values()].map((viewer) => viewer.screen),
  );
  for (const screen of openScreens) syncScreen(screen);
}

function syncScreen(screen: Screen): void {
  if (!screen.entity.isValid) {
    for (const viewer of viewersOf(screen.id)) closeViewer(viewer);
    forgetScreen(screen);
    return;
  }
  if (!screen.container) return;

  const state = readState(screen.entity);
  if (state) refresh(screen, state);
}

function refresh(screen: Screen, state: ScreenState): void {
  if (screen.container && screen.shape === shapeOf(state)) {
    render(screen, screen.container, state);
  } else {
    replaceContainer(screen, state);
  }
}

// A container cannot change its title or size, so viewers reopen a new one.
function replaceContainer(screen: Screen, state: ScreenState): void {
  const container = world.virtualContainerManager.create({
    size: state.rows * COLUMNS,
    title: containerTitle(state),
  });
  adoptContainer(screen, container, state);

  for (const viewer of viewersOf(screen.id)) {
    if (!viewer.shown || viewer.shown === screen.container) continue;
    const isLeaving = viewer.closeReason !== undefined;
    if (isLeaving) continue;
    viewer.afterClosing = () => show(screen, viewer.player, viewer);
    holdCamera(viewer.player);
    closeShown(viewer);
  }
}

/** `viewer` is the player's entry when they already view this screen and it reopens. */
function show(screen: Screen, player: Player, viewer?: Viewer): void {
  const container = openContainer(screen, player);
  if (container) {
    const { id: playerId, name: playerName } = player;
    attach(viewer ?? { player, playerId, playerName, screen }, container);
  } else if (viewer) {
    finish(viewer, "OpenFailed");
  } else {
    releaseCamera(player.id);
    emit({
      type: "close",
      ui: screen.id,
      player: player.id,
      reason: "OpenFailed",
    });
  }
}

/** Returns the container of `screen` once `player` has it open, or nothing when it could not be opened. */
function openContainer(
  screen: Screen,
  player: Player,
): VirtualContainer | undefined {
  if (!player.isValid || !screen.entity.isValid) return undefined;
  const state = readState(screen.entity);
  if (!state) return undefined;

  refresh(screen, state);
  const { container } = screen;
  try {
    container?.open(player);
  } catch (error) {
    if (error instanceof VirtualContainerOpenError) return undefined;
    throw error;
  }
  return container;
}

// The player keeps the open container when nobody else uses it and the title, theme and rows match.
// One that is already closing cannot be kept.
function takeOver(current: Viewer, screen: Screen): boolean {
  const { player, playerId, playerName, screen: from, shown } = current;
  if (!shown || current.isClosing || from.container !== shown) return false;
  if (viewersOf(from.id).length !== 1) return false;
  if (viewersOf(screen.id).length > 0 || !screen.entity.isValid) return false;
  const state = readState(screen.entity);
  if (!state || shapeOf(state) !== from.shape) return false;

  from.container = undefined;
  adoptContainer(screen, shown, state);
  finish(current, "Replaced");
  attach({ player, playerId, playerName, screen }, shown);
  return true;
}

function attach(viewer: Viewer, container: VirtualContainer): void {
  viewer.shown = container;
  viewers.set(viewer.playerId, viewer);
  addViewer(viewer.screen.entity, viewer.playerName);
  if (isCameraHeld(viewer.playerId)) releaseCameraOnceShown(viewer, container);
}

function releaseCameraOnceShown(
  viewer: Viewer,
  container: VirtualContainer,
): void {
  system.runTimeout(() => {
    // Another reopen may have started meanwhile, and it still needs the camera held.
    const isStillShown =
      viewers.get(viewer.playerId) === viewer &&
      viewer.shown === container &&
      !viewer.afterClosing;
    if (isStillShown) releaseCamera(viewer.playerId);
  }, CAMERA_RELEASE_TICKS);
}

function closeShown(viewer: Viewer): void {
  if (viewer.isClosing) return;

  const { shown, player } = viewer;
  if (shown && player.isValid && shown.close(player) > 0) {
    viewer.isClosing = true;
  } else {
    afterShownClosed(viewer, VirtualContainerCloseReason.ServerClosed);
  }
}

function afterShownClosed(viewer: Viewer, reason: ChestUICloseReason): void {
  const { afterClosing } = viewer;
  viewer.shown = undefined;
  viewer.isClosing = false;
  viewer.afterClosing = undefined;
  viewer.next = undefined;
  if (afterClosing) afterClosing();
  else finish(viewer, viewer.closeReason ?? reason);
}

/** `keepCamera` is for a screen that another one replaces at once. */
function finish(
  viewer: Viewer,
  reason: ChestUICloseReason,
  { keepCamera = false } = {},
): void {
  const { playerId, playerName, screen } = viewer;
  if (viewers.get(playerId) !== viewer) return;

  viewers.delete(playerId);
  if (!keepCamera) releaseCamera(playerId);
  if (screen.entity.isValid) removeViewer(screen.entity, playerName);
  emit({ type: "close", ui: screen.id, player: playerId, reason });
}
