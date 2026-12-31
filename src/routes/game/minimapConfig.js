import { SCENE_INFO } from '../../constants';
import { getSceneInfo } from './helpers/UrlHelpers';
import minimapManifest from './minimapManifest.json';

const SCENE_ALIASES = {
  wolkenwereld: 'CloudWorld',
  flamingowereld: 'FlamengoWereld',
};

const WORLD_THUMBNAILS = minimapManifest.thumbnails || {};
const GRADIENT_WORLDS = minimapManifest.gradients || {};

function buildCanonicalSceneMap(nodes, map = new Map()) {
  if (!nodes || typeof nodes !== 'object') {
    return map;
  }
  const entries = Array.isArray(nodes) ? nodes : Object.values(nodes);
  for (const entry of entries) {
    if (entry && typeof entry === 'object') {
      if (typeof entry.scene === 'string') {
        map.set(entry.scene.toLowerCase(), entry.scene);
      }
      if (entry.children) {
        buildCanonicalSceneMap(entry.children, map);
      }
    }
  }
  return map;
}

const CANONICAL_SCENE_MAP = buildCanonicalSceneMap(SCENE_INFO);

function resolveCanonicalSceneKey(sceneKey) {
  if (!sceneKey || typeof sceneKey !== 'string') {
    return null;
  }
  const lower = sceneKey.toLowerCase();
  if (SCENE_ALIASES[lower]) {
    return SCENE_ALIASES[lower];
  }
  return CANONICAL_SCENE_MAP.get(lower) || null;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

/**
 * Resolve fallback visual style (gradient or dotted paper) for a given scene.
 */
export function getMinimapFallbackStyle(sceneKey) {
  const canonical = resolveCanonicalSceneKey(sceneKey);
  if (canonical && GRADIENT_WORLDS[canonical]) {
    return { type: 'gradient', ...GRADIENT_WORLDS[canonical] };
  }
  return { type: 'dots' };
}

/**
 * Resolve background visual style for the minimap of a given scene.
 * Image worlds include a fallback style for graceful degradation if loading fails.
 */
export function getMinimapStyle(sceneKey) {
  const canonical = resolveCanonicalSceneKey(sceneKey);
  if (canonical && WORLD_THUMBNAILS[canonical]) {
    return {
      type: 'image',
      src: WORLD_THUMBNAILS[canonical],
      fallback: getMinimapFallbackStyle(canonical),
    };
  }
  return getMinimapFallbackStyle(canonical);
}

/**
 * Look up world dimensions from SCENE_INFO for any navigable scene key.
 * Resolves case-insensitively and handles redirect stub aliases.
 */
export function getSceneDimensions(sceneKey) {
  const canonical = resolveCanonicalSceneKey(sceneKey);
  const info = getSceneInfo(SCENE_INFO, canonical);
  if (!info || !info.sizeX || !info.sizeY) {
    return null;
  }
  return { sizeX: info.sizeX, sizeY: info.sizeY };
}

/**
 * Return static normalized minimap markers ({ u, v, kind }) for a scene.
 * Currently provides portal markers for Artworld from SCENE_INFO[1].children.
 */
export function getStaticMinimapMarkers(sceneKey) {
  const canonical = resolveCanonicalSceneKey(sceneKey);
  if (canonical !== 'Artworld') {
    return [];
  }
  const artworldInfo = SCENE_INFO[1];
  if (!artworldInfo || !artworldInfo.sizeX || !artworldInfo.sizeY || !Array.isArray(artworldInfo.children)) {
    return [];
  }
  const { sizeX, sizeY, children } = artworldInfo;
  return children
    .filter((child) => child && child.position
      && typeof child.position.x === 'number'
      && typeof child.position.y === 'number')
    .map((child) => ({
      u: clamp01((child.position.x + sizeX / 2) / sizeX),
      v: clamp01((sizeY / 2 - child.position.y) / sizeY),
      kind: 'portal',
    }));
}
