import { writable, derived, get } from 'svelte/store';
import { DEFAULT_ZOOM, ZOOM_MIN, ZOOM_MAX, ZOOM_STEP } from '../../constants';

/**
 * @var {Writable} PlayerPos A store to store player current X/Y position in Phaser game (Artworld coords)
 */
export const PlayerPos = writable({
  x: null,
  y: null,
});

/**
 * @var {Writable} LivePlayerPos Display-only live player coordinates (Artworld coords).
 * Updated during drag/tweens without triggering URL history or Phaser teleports.
 */
export const LivePlayerPos = writable({
  x: null,
  y: null,
});

PlayerPos.subscribe((pos) => {
  if (pos && pos.x !== null && pos.y !== null) {
    LivePlayerPos.set({ x: pos.x, y: pos.y });
  }
});

/**
 * @var {Writable} MinimapMarkers Normalized [0, 1] landmark markers for the active scene.
 * Array of `{ u: number, v: number, kind: 'portal' | 'house' | 'art' }`.
 */
export const MinimapMarkers = writable([]);

/**
 * @var {Writable} PlayerLocation A store reflecting the currently active scene / house.
 * Driven by Navigation.js (read-only for UI consumers).
 */
export const PlayerLocation = writable({
  scene: null,
  house: null,
});

/**
 * @var {Writable<boolean>} CanGoBack True when in-session browser history depth > 0.
 * Drives the TopBar Back button visibility so in-game Back and browser Back stay identical.
 */
export const CanGoBack = writable(false);

const playerZoom = writable(DEFAULT_ZOOM);
let zoomChangeHandler = null;

/**
 * Register a callback (used by Navigation.js) to sync zoom changes into the URL via replaceState.
 */
export function setZoomChangeHandler(fn) {
  zoomChangeHandler = fn;
}

function commitZoom(nextZoom) {
  const clamped = Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, nextZoom)) * 100) / 100;
  playerZoom.set(clamped);
  if (zoomChangeHandler) {
    zoomChangeHandler(clamped);
  }
}

/**
 * @var {Object} PlayerZoom Store to control current zoom level in Phaser.
 * `.set()` updates the store directly (used by Navigation.js on URL hydration);
 * `.in()`, `.out()`, `.pinch()`, `.reset()` update both the store and URL via replaceState.
 */
export const PlayerZoom = {
  subscribe: playerZoom.subscribe,
  set: playerZoom.set,
  update: playerZoom.update,

  pinch: (factor) => {
    const current = get(playerZoom) ?? DEFAULT_ZOOM;
    const next = current * factor;
    if (next >= ZOOM_MAX || next <= ZOOM_MIN) return;
    commitZoom(next);
  },
  in: () => {
    const current = get(playerZoom) ?? DEFAULT_ZOOM;
    const targetZoom = Math.round((current + ZOOM_STEP) * 100) / 100;
    if (targetZoom <= ZOOM_MAX) {
      commitZoom(targetZoom);
    }
  },
  out: () => {
    const current = get(playerZoom) ?? DEFAULT_ZOOM;
    const targetZoom = Math.round((current - ZOOM_STEP) * 100) / 100;
    if (targetZoom >= ZOOM_MIN) {
      commitZoom(targetZoom);
    }
  },
  reset: () => {
    commitZoom(DEFAULT_ZOOM);
  },
};

/** @var {string} playerStreamID Name of current Nakama stream to get events from/to. Either a House ID or a Scene */
export const playerStreamID = derived(PlayerLocation, ($pl, set) => {
  if ($pl?.house) set($pl.house);
  else set($pl?.scene ?? null);
});
