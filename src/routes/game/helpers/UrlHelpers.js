/**
 * @file UrlHelpers.js
 *
 * Pure scene/URL utility helpers shared across Phaser scenes and Svelte components.
 * All stateful navigation, history tracking, and route-to-scene coordination now lives
 * in `./Navigation.js`.
 */

import { SCENE_INFO } from '../../../constants';
import { dlog } from '../../../helpers/debugLog';

/** Does this string exist as a scene name?
 * @return {boolean} Exists yes/no
 */
export const checkIfSceneIsAllowed = (loc) => {
  if (!loc || typeof loc !== 'string') return false;
  const lowercaseScenes = getAllScenes(SCENE_INFO, { lowercase: true });
  return lowercaseScenes.indexOf(loc.toLowerCase()) > -1;
};

/** Resolve canonical scene casing from SCENE_INFO (case-insensitive match). */
export function resolveCanonicalSceneName(loc) {
  if (!loc || typeof loc !== 'string') return null;
  const allScenes = getAllScenes(SCENE_INFO);
  const lower = loc.toLowerCase();
  return allScenes.find((s) => s.toLowerCase() === lower) || null;
}

/** Get all scenes from the SCENE_INFO object */
export function getAllScenes(obj, options = {}) {
  let scenes = [];

  for (const key in obj) {
    if (typeof obj[key] === 'object' && obj[key] !== null) {
      if (obj[key].scene) {
        scenes.push(options.lowercase ? obj[key].scene.toLowerCase() : obj[key].scene);
      }
      scenes = scenes.concat(getAllScenes(obj[key], options));
    }
  }

  return scenes;
}

/** Get info back about a specific scene from the SCENE_INFO object */
export function getSceneInfo(obj, targetScene) {
  if (!targetScene) return null;
  for (const key in obj) {
    if (typeof obj[key] === 'object' && obj[key] !== null) {
      if (obj[key].scene === targetScene) {
        return obj[key];
      }
      const nestedResult = getSceneInfo(obj[key], targetScene);
      if (nestedResult) return nestedResult;
    }
  }
  return null;
}

/** Find all parent scenes of a specific scene in the SCENE_INFO object */
export function findParentScenes(location, scenes, parents = []) {
  for (const scene of scenes) {
    if (scene.scene === location) {
      return parents;
    }
    if (scene.children) {
      const result = findParentScenes(location, scene.children, [...parents, scene.scene]);
      if (result && result.length > 0) {
        return result;
      }
    }
  }

  return [];
}

/** Does this string look like a house UUID?
 * @return {boolean} yes/no
 */
export const checkIfLocationLooksLikeAHouse = (loc) =>
  typeof loc === 'string' && loc.length > 0 && loc.split('-').length > 3;

export function returnPartsOfArtUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const parts = url.split('/');
  if (parts.length > 2) {
    const artType = parts[0];
    const userId = parts[1];
    const fullArtUrl = parts[2];

    // Extracting artKey by removing X_ prefix and .png suffix
    const artKey = fullArtUrl.split('_').slice(1).join('_').replace('.png', '');

    return {
      userId,
      artType,
      fullArtUrl,
      artKey,
    };
  }
  dlog('String does not match the expected format.');
  return null;
}
