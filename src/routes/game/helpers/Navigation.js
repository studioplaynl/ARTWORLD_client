/**
 * @file Navigation.js
 *
 * Single unidirectional Navigation Facade & Route Coordinator for ARTWORLD_client.
 *
 * Architecture:
 *   Callers (Portals, TopBar, ItemsBar, AppLoader, Move, Admin/Auth)
 *     → Navigation facade methods (push for location/app/page, replaceState for x/y/zoom)
 *     → window.history + hash URL (SINGLE source of truth, stamped with `awIndex`)
 *     → popstate / hashchange listener (sole route coordinator)
 *     → Svelte output stores (PlayerLocation, PlayerPos, PlayerZoom, CurrentApp, CanGoBack)
 *     → SceneSwitcher (serialized Phaser scene + Nakama stream controller)
 */

import { get } from 'svelte/store';
import { parse, stringify } from 'qs';
import { loc as spaLoc } from 'svelte-spa-router';

import {
  AVATAR_BASE_SIZE,
  DEFAULT_APP,
  DEFAULT_HOME,
  DEFAULT_HOME_SPAWN,
  DEFAULT_SCENE,
  DEFAULT_WORLD_SPAWN,
  DEFAULT_ZOOM,
  SCENE_INFO,
  ZOOM_MAX,
  ZOOM_MIN,
  isLoaderApp,
} from '../../../constants';
import { CurrentApp } from '../../../session';
import { dlog, dwarn } from '../../../helpers/debugLog';
import { getAccount, getObject } from '../../../helpers/nakamaHelpers';
import {
  CanGoBack,
  PlayerLocation,
  PlayerPos,
  PlayerZoom,
  setZoomChangeHandler,
} from '../playerState';
import {
  checkIfLocationLooksLikeAHouse,
  checkIfSceneIsAllowed,
  getSceneInfo,
  resolveCanonicalSceneName,
} from './UrlHelpers';
import SceneSwitcher from '../class/SceneSwitcher';

const PAGE_ROUTES = new Set([
  'login',
  'admin',
  'moderator',
  'profile',
  'friends',
  'upload',
  'users',
  'register',
  'update',
  'printsheet',
  'debug',
]);

let currentIndex = 0;
let lastGameUrl = null;
let currentMode = null;
let phaserReady = false;
let beforeLeaveAppHook = null;
let positionTeleportHandler = null;
let postLoginRedirect = null;
let lastProcessedHref = null;
let navGeneration = 0;
let initialized = false;

/** Clamp Artworld (x, y) coordinates to the given scene's bounds. */
export function clampPosForScene(sceneName, x, y) {
  const sceneInfo = getSceneInfo(SCENE_INFO, sceneName);
  const safeX = Number.isFinite(Number(x)) ? Math.round(Number(x)) : 0;
  const safeY = Number.isFinite(Number(y)) ? Math.round(Number(y)) : 0;

  if (!sceneInfo) {
    return { x: safeX, y: safeY };
  }

  const avatarHalf = AVATAR_BASE_SIZE / 2;
  const minX = -(sceneInfo.sizeX / 2) + avatarHalf;
  const maxX = sceneInfo.sizeX / 2 - avatarHalf;
  const minY = -(sceneInfo.sizeY / 2) + avatarHalf;
  const maxY = sceneInfo.sizeY / 2 - avatarHalf;

  return {
    x: Math.round(Math.max(minX, Math.min(safeX, maxX))),
    y: Math.round(Math.max(minY, Math.min(safeY, maxY))),
  };
}

/** Clamp zoom to [ZOOM_MIN, ZOOM_MAX], falling back to DEFAULT_ZOOM. */
export function clampZoom(zoom) {
  const parsed = parseFloat(zoom);
  if (Number.isFinite(parsed) && parsed >= ZOOM_MIN && parsed <= ZOOM_MAX) {
    return Math.round(parsed * 100) / 100;
  }
  return DEFAULT_ZOOM;
}

/** Build a canonical `/game?...` hash path (without leading `#`). */
export function buildGameHash({ scene, house = null, x = 0, y = 0, zoom = DEFAULT_ZOOM }) {
  const canonicalScene = resolveCanonicalSceneName(scene) || DEFAULT_SCENE;
  const clamped = clampPosForScene(canonicalScene, x, y);
  const query = {
    location: canonicalScene,
    x: String(clamped.x),
    y: String(clamped.y),
    zoom: String(clampZoom(zoom)),
  };

  if (canonicalScene === DEFAULT_HOME && house && checkIfLocationLooksLikeAHouse(house)) {
    query.house = house;
  }

  return `/${DEFAULT_APP}?${stringify(query)}`;
}

/** Build a canonical art-app hash path (without leading `#`). */
export function buildAppHash(appName, { userId = null, key = null } = {}) {
  const cleanApp = String(appName || '')
    .replace(/^#?\/?/, '')
    .toLowerCase();
  if (userId && key) {
    return `/${cleanApp}?${stringify({ userId, key })}`;
  }
  return `/${cleanApp}`;
}

/** Parse a hash string (e.g. `#/game?location=...`) into a structured route descriptor. */
export function parseHash(hashStr = '') {
  let raw = String(hashStr || '');
  if (raw.startsWith('#')) raw = raw.slice(1);
  if (!raw.startsWith('/')) raw = `/${raw}`;

  const qIndex = raw.indexOf('?');
  const path = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const rawQuery = qIndex >= 0 ? raw.slice(qIndex + 1) : '';
  const query = rawQuery ? parse(rawQuery) : {};

  const segments = path.split('/').filter(Boolean);
  const firstSegment = (segments[0] || '').toLowerCase();

  // Game routes: `/` or `/game`
  if (firstSegment === '' || firstSegment === DEFAULT_APP) {
    const rawLocation = typeof query.location === 'string' ? query.location : null;
    const rawHouse = typeof query.house === 'string' ? query.house : null;
    const validHouse = rawHouse && checkIfLocationLooksLikeAHouse(rawHouse) ? rawHouse : null;
    const canonicalScene = rawLocation ? resolveCanonicalSceneName(rawLocation) : null;

    const hasExplicitLocation = Boolean(rawLocation || rawHouse);
    const hasValidLocation = Boolean(canonicalScene || validHouse);

    const parsedX = parseInt(query.x, 10);
    const parsedY = parseInt(query.y, 10);
    const hasExplicitPos = !Number.isNaN(parsedX) && !Number.isNaN(parsedY);

    return {
      kind: 'game',
      path: `/${DEFAULT_APP}`,
      isRootEmpty: firstSegment === '',
      rawQuery,
      query,
      scene: canonicalScene || (validHouse ? DEFAULT_HOME : null),
      house: validHouse,
      hasExplicitLocation,
      hasValidLocation,
      x: hasExplicitPos ? parsedX : null,
      y: hasExplicitPos ? parsedY : null,
      hasExplicitPos,
      zoom: 'zoom' in query ? clampZoom(query.zoom) : DEFAULT_ZOOM,
      hasExplicitZoom: 'zoom' in query,
    };
  }

  // Art apps rendered by AppLoader
  if (isLoaderApp(firstSegment)) {
    return {
      kind: 'app',
      path: `/${firstSegment}`,
      appName: firstSegment,
      rawQuery,
      query,
      userId: typeof query.userId === 'string' ? query.userId : null,
      key: typeof query.key === 'string' ? query.key : null,
    };
  }

  // Svelte <Router> pages (admin, moderator, profile, login, etc.)
  if (PAGE_ROUTES.has(firstSegment)) {
    return {
      kind: 'page',
      path,
      pageName: firstSegment,
      rawQuery,
      query,
    };
  }

  return {
    kind: 'unknown',
    path,
    rawQuery,
    query,
  };
}

function getDefaultGameHash() {
  return buildGameHash({
    scene: DEFAULT_SCENE,
    house: null,
    x: DEFAULT_WORLD_SPAWN.x,
    y: DEFAULT_WORLD_SPAWN.y,
    zoom: DEFAULT_ZOOM,
  });
}

function makeHistoryState(index) {
  const existing =
    typeof window !== 'undefined' && window.history.state && typeof window.history.state === 'object'
      ? window.history.state
      : {};
  return {
    ...existing,
    awIndex: index,
    lastGameUrl,
  };
}

function normalizeHashPath(hashPath) {
  let clean = String(hashPath || '/');
  if (clean.startsWith('#')) clean = clean.slice(1);
  if (!clean.startsWith('/')) clean = `/${clean}`;
  return clean;
}

function syncSpaRouterIfNeeded() {
  if (typeof window === 'undefined') return;
  try {
    const currentSpa = get(spaLoc);
    const actualHash = normalizeHashPath(window.location.hash || '/');
    const spaHash = currentSpa
      ? `${currentSpa.location}${currentSpa.querystring ? `?${currentSpa.querystring}` : ''}`
      : '';
    if (spaHash !== actualHash) {
      window.dispatchEvent(new Event('hashchange'));
    }
  } catch (err) {
    // Ignore if spaLoc is unavailable in test env
  }
}

function commitHash(hashPath, { replace = false, triggerRoute = true } = {}) {
  if (typeof window === 'undefined') return;
  const clean = normalizeHashPath(hashPath);
  const fullHash = `#${clean}`;

  if (replace) {
    window.history.replaceState(makeHistoryState(currentIndex), '', fullHash);
  } else {
    currentIndex += 1;
    CanGoBack.set(currentIndex > 0);
    window.history.pushState(makeHistoryState(currentIndex), '', fullHash);
  }

  if (triggerRoute) {
    lastProcessedHref = null;
    window.dispatchEvent(new Event('hashchange'));
  } else {
    lastProcessedHref = window.location.href;
  }
}

async function handleUrlChange() {
  if (typeof window === 'undefined') return;

  const href = window.location.href;
  if (href === lastProcessedHref) return;
  lastProcessedHref = href;

  const gen = ++navGeneration;
  const next = parseHash(window.location.hash);

  // If leaving an active Art App (or switching to a different app/file), run auto-save hook BEFORE unmounting
  const isLeavingApp =
    currentMode?.kind === 'app' &&
    (next.kind !== 'app' ||
      next.appName !== currentMode.appName ||
      next.rawQuery !== currentMode.rawQuery);

  if (isLeavingApp && beforeLeaveAppHook) {
    try {
      await beforeLeaveAppHook();
    } catch (err) {
      dwarn('Navigation: beforeLeaveAppHook failed:', err);
    }
    if (gen !== navGeneration) return;
  }

  // 1. Unknown / ghost routes → replace with last known game URL (or Artworld)
  if (next.kind === 'unknown') {
    const fallback = lastGameUrl || getDefaultGameHash();
    commitHash(fallback, { replace: true, triggerRoute: true });
    return;
  }

  // 2. Svelte <Router> pages (/login, /admin, /moderator, /profile, /upload, etc.)
  if (next.kind === 'page') {
    CurrentApp.set(null);
    currentMode = next;
    if (phaserReady) {
      await SceneSwitcher.pauseForPage();
    }
    return;
  }

  // 3. Art Apps (/drawing, /stopmotion, /house, /avatar, /animalchallenge, /flowerchallenge, /mariosound)
  if (next.kind === 'app') {
    currentMode = next;
    CurrentApp.set(next.appName);
    if (phaserReady) {
      await SceneSwitcher.pauseForApp(next.appName);
    }
    return;
  }

  // 4. Game route (/ or /game)
  if (next.isRootEmpty && !next.hasExplicitLocation && lastGameUrl) {
    commitHash(lastGameUrl, { replace: true, triggerRoute: true });
    return;
  }

  const prevLoc = get(PlayerLocation);
  const prevPos = get(PlayerPos);
  const prevZoom = get(PlayerZoom) ?? DEFAULT_ZOOM;

  let scene = next.scene;
  let house = next.house;

  if (!scene && !next.hasExplicitLocation) {
    scene = prevLoc?.scene || DEFAULT_SCENE;
    house = scene === DEFAULT_HOME ? prevLoc?.house || null : null;
  } else if (!scene || !checkIfSceneIsAllowed(scene)) {
    scene = DEFAULT_SCENE;
    house = null;
  }

  if (scene === DEFAULT_HOME && !house) {
    scene = DEFAULT_SCENE;
    house = null;
  }

  if (scene !== DEFAULT_HOME) {
    house = null;
  }

  const zoom = next.hasExplicitZoom ? next.zoom : prevZoom;

  let targetX;
  let targetY;
  if (next.hasExplicitPos) {
    const clamped = clampPosForScene(scene, next.x, next.y);
    targetX = clamped.x;
    targetY = clamped.y;
  } else if (scene === DEFAULT_HOME) {
    targetX = DEFAULT_HOME_SPAWN.x;
    targetY = DEFAULT_HOME_SPAWN.y;
  } else if (prevPos?.x !== null && prevPos?.y !== null && prevLoc?.scene === scene) {
    const clamped = clampPosForScene(scene, prevPos.x, prevPos.y);
    targetX = clamped.x;
    targetY = clamped.y;
  } else {
    targetX = DEFAULT_WORLD_SPAWN.x;
    targetY = DEFAULT_WORLD_SPAWN.y;
  }

  const normalizedHash = buildGameHash({
    scene,
    house,
    x: targetX,
    y: targetY,
    zoom,
  });

  // Normalize URL in-place if it was `/` or had missing/invalid params
  const currentHash = normalizeHashPath(window.location.hash || '/');
  if (currentHash !== normalizedHash && phaserReady) {
    commitHash(normalizedHash, { replace: true, triggerRoute: false });
  }

  lastGameUrl = normalizedHash;

  const sameLocation =
    prevLoc?.scene === scene && (prevLoc?.house || null) === (house || null);
  const posChanged = prevPos?.x !== targetX || prevPos?.y !== targetY;

  PlayerZoom.set(zoom);
  PlayerPos.set({ x: targetX, y: targetY });
  PlayerLocation.set({ scene, house });
  CurrentApp.set(DEFAULT_APP);
  currentMode = { kind: 'game', scene, house, x: targetX, y: targetY, zoom };

  if (phaserReady) {
    await SceneSwitcher.enterGame({ scene, house });
    if (gen !== navGeneration) return;
    if (sameLocation && posChanged && positionTeleportHandler) {
      positionTeleportHandler(targetX, targetY);
    }
  }
}

function onPopState(event) {
  const state = event?.state;
  if (state && typeof state.awIndex === 'number') {
    currentIndex = Math.max(0, state.awIndex);
  } else {
    currentIndex = 0;
  }
  if (state?.lastGameUrl) {
    lastGameUrl = state.lastGameUrl;
  }
  CanGoBack.set(currentIndex > 0);
  handleUrlChange();
  syncSpaRouterIfNeeded();
}

function onHashChange() {
  if (typeof window === 'undefined') return;
  if (window.location.href === lastProcessedHref) return;

  // Raw <a href="/#/..."> clicks or manual URL edits create a browser history entry without awIndex
  const state = window.history.state;
  if (!state || typeof state.awIndex !== 'number') {
    currentIndex += 1;
    CanGoBack.set(currentIndex > 0);
    window.history.replaceState(makeHistoryState(currentIndex), '', window.location.hash || '#/');
  } else {
    currentIndex = Math.max(0, state.awIndex);
    CanGoBack.set(currentIndex > 0);
  }

  handleUrlChange();
}

function onPageShow(event) {
  if (event?.persisted && phaserReady && currentMode?.kind === 'game') {
    SceneSwitcher.ensureGameAwake();
  }
}

/** Initialize window listeners and baseline history state (safe to call once at boot). */
export function initNavigation() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  // Stamp initial entry with awIndex = 0 if not already stamped
  const state = window.history.state;
  if (state && typeof state.awIndex === 'number') {
    currentIndex = Math.max(0, state.awIndex);
    if (state.lastGameUrl) lastGameUrl = state.lastGameUrl;
  } else {
    currentIndex = 0;
    const initialHash = window.location.hash || '#/';
    window.history.replaceState(makeHistoryState(0), '', initialHash);
  }
  CanGoBack.set(currentIndex > 0);

  setZoomChangeHandler((zoom) => syncZoomFromGame(zoom));

  window.addEventListener('popstate', onPopState);
  window.addEventListener('hashchange', onHashChange);
  window.addEventListener('pageshow', onPageShow);

  // Resolve initial URL immediately
  handleUrlChange();

  window.getNavDebug = () => ({
    currentIndex,
    canGoBack: get(CanGoBack),
    lastGameUrl,
    currentMode,
    phaserReady,
    playerLocation: get(PlayerLocation),
    playerPos: get(PlayerPos),
    playerZoom: get(PlayerZoom),
    currentApp: get(CurrentApp),
    sceneSwitcher: SceneSwitcher.getDebugState(),
  });
}

/** Register AppLoader's async auto-save hook (awaited before unmounting an art app). */
export function registerBeforeLeaveApp(fn) {
  beforeLeaveAppHook = fn;
}

/** Register Move.js's direct teleport handler (used on same-scene Back/Forward/teleport). */
export function registerPositionTeleportHandler(fn) {
  positionTeleportHandler = fn;
}

/**
 * Called by GameOnboarding.js to determine the initial scene, house, position, and zoom.
 * Respects deep-linked URLs; falls back to Profile.meta; defaults to Artworld.
 */
export function resolveInitialGameState(profile) {
  const parsed = typeof window !== 'undefined' ? parseHash(window.location.hash) : { kind: 'game' };
  const isDeepLinkedOverlay = parsed.kind === 'app' || parsed.kind === 'page';

  let scene = null;
  let house = null;
  let x = null;
  let y = null;
  let zoom = DEFAULT_ZOOM;

  if (parsed.kind === 'game') {
    if (parsed.hasValidLocation) {
      scene = parsed.scene;
      house = parsed.house;
    }
    if (parsed.hasExplicitPos) {
      x = parsed.x;
      y = parsed.y;
    }
    if (parsed.hasExplicitZoom) {
      zoom = parsed.zoom;
    }
  }

  // Fallback to saved Profile.meta when no location in URL
  if (!scene && profile?.meta) {
    const metaLoc = profile.meta.Location || profile.meta.location || null;
    const metaX = profile.meta.PosX ?? profile.meta.posX ?? null;
    const metaY = profile.meta.PosY ?? profile.meta.posY ?? null;

    if (metaLoc && checkIfLocationLooksLikeAHouse(metaLoc)) {
      scene = DEFAULT_HOME;
      house = metaLoc;
    } else if (metaLoc && checkIfSceneIsAllowed(metaLoc)) {
      scene = resolveCanonicalSceneName(metaLoc);
      house = null;
    }

    if (x === null && y === null && metaX !== null && metaY !== null) {
      const rx = Math.round(Number(metaX));
      const ry = Math.round(Number(metaY));
      if (Number.isFinite(rx) && Number.isFinite(ry)) {
        x = rx;
        y = ry;
      }
    }
  }

  if (!scene || !checkIfSceneIsAllowed(scene) || (scene === DEFAULT_HOME && !house)) {
    scene = DEFAULT_SCENE;
    house = null;
  }

  if (x === null || y === null) {
    if (scene === DEFAULT_HOME) {
      x = DEFAULT_HOME_SPAWN.x;
      y = DEFAULT_HOME_SPAWN.y;
    } else {
      x = Math.floor(Math.random() * 300 - 150);
      y = Math.floor(Math.random() * 300 - 150);
    }
  }

  const clamped = clampPosForScene(scene, x, y);
  x = clamped.x;
  y = clamped.y;

  const gameHash = buildGameHash({ scene, house, x, y, zoom });
  lastGameUrl = gameHash;

  PlayerZoom.set(zoom);
  PlayerPos.set({ x, y });
  PlayerLocation.set({ scene, house });

  // Only normalize the browser URL if we are actually on a game route (preserve /#/drawing or /#/admin deep links!)
  if (!isDeepLinkedOverlay) {
    CurrentApp.set(DEFAULT_APP);
    currentMode = { kind: 'game', scene, house, x, y, zoom };
    if (typeof window !== 'undefined') {
      commitHash(gameHash, { replace: true, triggerRoute: false });
      syncSpaRouterIfNeeded();
    }
  }

  return { scene, house, x, y, zoom, isDeepLinkedOverlay };
}

/**
 * Called by GameOnboarding.js after the initial scene + UIScene + Nakama socket are ready.
 * If the user deep-linked directly into an Art App or Admin/Profile page, immediately pauses Phaser.
 */
export async function setPhaserReady({ scene, house }) {
  phaserReady = true;
  SceneSwitcher.setInitialActive({ scene, house });

  if (currentMode?.kind === 'app') {
    await SceneSwitcher.pauseForApp(currentMode.appName);
  } else if (currentMode?.kind === 'page') {
    await SceneSwitcher.pauseForPage();
  }
}

/** Navigate to a non-home world scene. Fresh entry defaults to (0, 0); same world replaces in-place. */
export function navigateToWorld(
  sceneName,
  { x = DEFAULT_WORLD_SPAWN.x, y = DEFAULT_WORLD_SPAWN.y, replace = false } = {},
) {
  const canonical = resolveCanonicalSceneName(sceneName) || DEFAULT_SCENE;
  if (canonical === DEFAULT_HOME) {
    dwarn('Navigation.navigateToWorld called with DefaultUserHome; use navigateToHome(houseId).');
    return;
  }

  const zoom = get(PlayerZoom) ?? DEFAULT_ZOOM;
  const targetHash = buildGameHash({ scene: canonical, house: null, x, y, zoom });

  const isSameWorld =
    currentMode?.kind === 'game' &&
    currentMode.scene === canonical &&
    !currentMode.house;

  commitHash(targetHash, { replace: replace || isSameWorld, triggerRoute: true });
}

/** Navigate into a user home (`DefaultUserHome`). Fresh entry spawns at (-1640, 800). */
export function navigateToHome(
  houseId,
  { x = DEFAULT_HOME_SPAWN.x, y = DEFAULT_HOME_SPAWN.y, replace = false } = {},
) {
  if (!checkIfLocationLooksLikeAHouse(houseId)) {
    dwarn('Navigation.navigateToHome called with invalid houseId:', houseId);
    return;
  }

  const zoom = get(PlayerZoom) ?? DEFAULT_ZOOM;
  const targetHash = buildGameHash({
    scene: DEFAULT_HOME,
    house: houseId,
    x,
    y,
    zoom,
  });

  const isSameHome =
    currentMode?.kind === 'game' &&
    currentMode.scene === DEFAULT_HOME &&
    currentMode.house === houseId;

  commitHash(targetHash, { replace: replace || isSameHome, triggerRoute: true });
}

/** Look up a user's home-area world & house coordinates and teleport outside their house. */
export async function goToUserHouseExterior(userId, { offsetX = -80, offsetY = -100 } = {}) {
  if (!userId) return;
  try {
    const account = await getAccount(userId);
    const homeArea = account?.meta?.Azc || account?.meta?.azc || 'GreenSquare';
    const canonicalArea = resolveCanonicalSceneName(homeArea) || 'GreenSquare';

    let homeObj = null;
    try {
      homeObj = await getObject('home', canonicalArea, userId);
    } catch (err) {
      dlog('goToUserHouseExterior getObject fallback:', err);
    }

    const rawX = Number(homeObj?.value?.posX);
    const rawY = Number(homeObj?.value?.posY);
    const x = Number.isFinite(rawX) ? rawX + offsetX : offsetX;
    const y = Number.isFinite(rawY) ? rawY + offsetY : offsetY;

    navigateToWorld(canonicalArea, { x, y });
  } catch (err) {
    dwarn('goToUserHouseExterior failed:', err);
  }
}

/**
 * Open an Art App overlay
 * (`drawing`, `stopmotion`, `house`, `avatar`, `animalchallenge`, `flowerchallenge`, `mariosound`).
 */
export function openApp(appName, { userId = null, key = null, replace = false } = {}) {
  const cleanApp = String(appName || '')
    .replace(/^#?\/?/, '')
    .toLowerCase();

  if (!isLoaderApp(cleanApp)) {
    dwarn('Navigation.openApp called with invalid loader app:', appName);
    return;
  }

  const targetHash = buildAppHash(cleanApp, { userId, key });
  const currentHash =
    typeof window !== 'undefined' ? normalizeHashPath(window.location.hash || '/') : '';
  if (currentHash === targetHash) return;

  commitHash(targetHash, { replace, triggerRoute: true });
}

/** Close the currently open Art App (pops back if in-session history exists, else returns to game). */
export function closeApp() {
  if (currentIndex > 0) {
    goBack();
  } else {
    const fallback = lastGameUrl || getDefaultGameHash();
    commitHash(fallback, { replace: true, triggerRoute: true });
  }
}

/** Navigate to a Svelte <Router> page (`/admin`, `/moderator`, `/profile/...`, etc.). */
export function goToPage(path, { replace = false } = {}) {
  const targetHash = normalizeHashPath(path);
  const currentHash =
    typeof window !== 'undefined' ? normalizeHashPath(window.location.hash || '/') : '';
  if (currentHash === targetHash) return;

  commitHash(targetHash, { replace, triggerRoute: true });
}

/**
 * Close a Svelte <Router> page cleanly
 * (pops if in-session history exists, else returns to fallback or last game URL).
 */
export function closePage({ fallback = null } = {}) {
  if (currentIndex > 0) {
    goBack();
  } else {
    const target = fallback
      ? normalizeHashPath(fallback)
      : lastGameUrl || getDefaultGameHash();
    commitHash(target, { replace: true, triggerRoute: true });
  }
}

/** Return directly to the active/last game world (e.g. AdminMenu "Game" link or Admin/Moderate close). */
export function returnToGame() {
  const target = lastGameUrl || getDefaultGameHash();
  if (currentIndex > 0 && currentMode?.kind === 'page') {
    // If previous entry might be another admin subpage, push/replace directly to lastGameUrl?
    // Keeping it concise: if we're directly 1 step from game, goBack() preserves forward/back cleanly;
    // otherwise navigate to lastGameUrl without wiping query params.
    commitHash(target, { replace: false, triggerRoute: true });
  } else {
    commitHash(target, { replace: true, triggerRoute: true });
  }
}

/** Go back one location/app/page (identical to Browser Back). */
export function goBack() {
  if (typeof window === 'undefined') return;
  if (currentIndex > 0) {
    window.history.back();
  }
}

/**
 * Sync in-game avatar movement into PlayerPos & URL via replaceState ONLY.
 * Never pushes a history entry and never re-triggers route resolution.
 */
export function syncPositionFromGame(x, y) {
  const loc = get(PlayerLocation);
  if (!loc?.scene) return;

  const clamped = clampPosForScene(loc.scene, x, y);
  PlayerPos.set(clamped);

  if (currentMode?.kind !== 'game') return;

  const zoom = get(PlayerZoom) ?? DEFAULT_ZOOM;
  const updatedHash = buildGameHash({
    scene: loc.scene,
    house: loc.house || null,
    x: clamped.x,
    y: clamped.y,
    zoom,
  });

  lastGameUrl = updatedHash;
  currentMode = {
    ...currentMode,
    x: clamped.x,
    y: clamped.y,
    zoom,
  };

  if (typeof window !== 'undefined') {
    commitHash(updatedHash, { replace: true, triggerRoute: false });
  }
}

/**
 * Sync in-game camera zoom into URL via replaceState ONLY.
 * Never pushes a history entry and never re-triggers route resolution.
 */
export function syncZoomFromGame(zoom) {
  const clampedZoom = clampZoom(zoom);
  const loc = get(PlayerLocation);
  const pos = get(PlayerPos);

  if (
    currentMode?.kind !== 'game' ||
    !loc?.scene ||
    pos?.x === null ||
    pos?.y === null
  ) {
    return;
  }

  const updatedHash = buildGameHash({
    scene: loc.scene,
    house: loc.house || null,
    x: pos.x,
    y: pos.y,
    zoom: clampedZoom,
  });

  lastGameUrl = updatedHash;
  currentMode = {
    ...currentMode,
    zoom: clampedZoom,
  };

  if (typeof window !== 'undefined') {
    commitHash(updatedHash, { replace: true, triggerRoute: false });
  }
}

/** Redirect an unauthenticated user to /login via replace, remembering deep-link destination. */
export function redirectToLogin() {
  if (typeof window === 'undefined') return;
  const currentHash = normalizeHashPath(window.location.hash || '/');
  const parsed = parseHash(currentHash);

  if (parsed.kind !== 'page' || parsed.pageName !== 'login') {
    if (parsed.kind === 'app' || (parsed.kind === 'game' && parsed.hasExplicitLocation)) {
      postLoginRedirect = currentHash;
    }
    currentIndex = 0;
    CanGoBack.set(false);
    const loginHash = parsed.rawQuery ? `/login?${parsed.rawQuery}` : '/login';
    commitHash(loginHash, { replace: true, triggerRoute: true });
  }
}

/** Complete login via replace so Back never returns to /login. */
export function completeLogin() {
  if (typeof window === 'undefined') return;
  currentIndex = 0;
  CanGoBack.set(false);

  const parsed = parseHash(window.location.hash || '/');
  const target =
    postLoginRedirect ||
    (parsed.rawQuery ? `/${DEFAULT_APP}?${parsed.rawQuery}` : `/${DEFAULT_APP}`);
  postLoginRedirect = null;

  commitHash(target, { replace: true, triggerRoute: true });
}

// Auto-initialize in browser environments
initNavigation();

export default {
  initNavigation,
  parseHash,
  buildGameHash,
  buildAppHash,
  clampPosForScene,
  clampZoom,
  resolveInitialGameState,
  setPhaserReady,
  navigateToWorld,
  navigateToHome,
  goToUserHouseExterior,
  openApp,
  closeApp,
  goToPage,
  closePage,
  returnToGame,
  goBack,
  syncPositionFromGame,
  syncZoomFromGame,
  registerBeforeLeaveApp,
  registerPositionTeleportHandler,
  redirectToLogin,
  completeLogin,
};
