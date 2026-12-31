import { describe, it, expect } from 'vitest';
import {
  parseHash,
  buildGameHash,
  buildAppHash,
  clampPosForScene,
  clampZoom,
} from '../src/routes/game/helpers/Navigation';
import {
  checkIfSceneIsAllowed,
  resolveCanonicalSceneName,
  getAllScenes,
  getSceneInfo,
  findParentScenes,
  checkIfLocationLooksLikeAHouse,
  returnPartsOfArtUrl,
} from '../src/routes/game/helpers/UrlHelpers';
import {
  AVATAR_BASE_SIZE,
  DEFAULT_HOME,
  DEFAULT_SCENE,
  DEFAULT_ZOOM,
  SCENE_INFO,
  ZOOM_MAX,
  ZOOM_MIN,
} from '../src/constants';

describe('Navigation URL helpers & UrlHelpers (Cases 1-12)', () => {
  it('Case 1: parseHash parses empty or root hash as empty game route', () => {
    for (const input of ['', '#', '#/', '/']) {
      const parsed = parseHash(input);
      expect(parsed.kind).toBe('game');
      expect(parsed.isRootEmpty).toBe(true);
      expect(parsed.hasExplicitLocation).toBe(false);
      expect(parsed.hasValidLocation).toBe(false);
      expect(parsed.scene).toBeNull();
    }
  });

  it('Case 2: parseHash parses explicit game route with scene, coordinates, and zoom', () => {
    const parsed = parseHash('#/game?location=FireWorld&x=120&y=-45&zoom=1.5');
    expect(parsed).toMatchObject({
      kind: 'game',
      path: '/game',
      isRootEmpty: false,
      scene: 'FireWorld',
      house: null,
      hasExplicitLocation: true,
      hasValidLocation: true,
      x: 120,
      y: -45,
      hasExplicitPos: true,
      zoom: 1.5,
      hasExplicitZoom: true,
    });
  });

  it('Case 3: parseHash resolves scene casing case-insensitively', () => {
    expect(parseHash('#/game?location=fireworld').scene).toBe('FireWorld');
    expect(parseHash('#/game?location=artworld').scene).toBe('Artworld');
    expect(parseHash('#/game?location=turquoisetriangle').scene).toBe('TurquoiseTriangle');
  });

  it('Case 4: parseHash detects valid house UUID and selects DefaultUserHome', () => {
    const houseId = '11111111-2222-3333-4444-555555555555';
    const parsed = parseHash(`#/game?house=${houseId}&x=-1640&y=800`);
    expect(parsed.kind).toBe('game');
    expect(parsed.scene).toBe(DEFAULT_HOME);
    expect(parsed.house).toBe(houseId);
    expect(parsed.hasValidLocation).toBe(true);
    expect(parsed.x).toBe(-1640);
    expect(parsed.y).toBe(800);
  });

  it('Case 5: parseHash rejects malformed non-UUID house parameter', () => {
    const parsed = parseHash('#/game?house=not-a-uuid');
    expect(parsed.kind).toBe('game');
    expect(parsed.house).toBeNull();
    expect(parsed.scene).toBeNull();
    expect(parsed.hasExplicitLocation).toBe(true);
    expect(parsed.hasValidLocation).toBe(false);
  });

  it('Case 6: parseHash parses Art App routes with optional userId and key', () => {
    const fresh = parseHash('#/drawing');
    expect(fresh).toMatchObject({
      kind: 'app',
      path: '/drawing',
      appName: 'drawing',
      userId: null,
      key: null,
    });

    const existing = parseHash('#/STOPMOTION?userId=user-1&key=art-9');
    expect(existing).toMatchObject({
      kind: 'app',
      path: '/stopmotion',
      appName: 'stopmotion',
      userId: 'user-1',
      key: 'art-9',
    });
  });

  it('Case 7: parseHash parses Svelte Router page routes', () => {
    expect(parseHash('#/admin')).toMatchObject({ kind: 'page', pageName: 'admin' });
    expect(parseHash('#/moderator')).toMatchObject({ kind: 'page', pageName: 'moderator' });
    expect(parseHash('#/profile/user-123')).toMatchObject({
      kind: 'page',
      pageName: 'profile',
      path: '/profile/user-123',
    });
    expect(parseHash('#/login')).toMatchObject({ kind: 'page', pageName: 'login' });
  });

  it('Case 8: parseHash classifies unknown/ghost routes as unknown', () => {
    const parsed = parseHash('#/totally-nonexistent-route');
    expect(parsed.kind).toBe('unknown');
    expect(parsed.path).toBe('/totally-nonexistent-route');
  });

  it('Case 9: clampPosForScene clamps to scene bounds minus half avatar and handles NaN', () => {
    const info = getSceneInfo(SCENE_INFO, 'ChallengeAnimalGarden'); // 4000 x 1200
    const halfAvatar = AVATAR_BASE_SIZE / 2;
    const maxX = info.sizeX / 2 - halfAvatar;
    const maxY = info.sizeY / 2 - halfAvatar;

    expect(clampPosForScene('ChallengeAnimalGarden', 99999, -99999)).toEqual({
      x: maxX,
      y: -maxY,
    });
    expect(clampPosForScene('ChallengeAnimalGarden', 12.6, -44.2)).toEqual({
      x: 13,
      y: -44,
    });
    expect(clampPosForScene('ChallengeAnimalGarden', 'bad', Infinity)).toEqual({
      x: 0,
      y: 0,
    });
  });

  it('Case 10: clampZoom enforces [ZOOM_MIN, ZOOM_MAX] with DEFAULT_ZOOM fallback', () => {
    expect(clampZoom(1.234)).toBe(1.23);
    expect(clampZoom(ZOOM_MIN)).toBe(ZOOM_MIN);
    expect(clampZoom(ZOOM_MAX)).toBe(ZOOM_MAX);
    expect(clampZoom(ZOOM_MIN - 0.1)).toBe(DEFAULT_ZOOM);
    expect(clampZoom(ZOOM_MAX + 0.5)).toBe(DEFAULT_ZOOM);
    expect(clampZoom('invalid')).toBe(DEFAULT_ZOOM);
  });

  it('Case 11: buildGameHash & buildAppHash build canonical hashes', () => {
    const houseId = '11111111-2222-3333-4444-555555555555';
    expect(
      buildGameHash({ scene: 'fireworld', house: houseId, x: 10000, y: -10000, zoom: 1.5 }),
    ).toBe('/game?location=FireWorld&x=2718&y=-2718&zoom=1.5');

    expect(
      buildGameHash({ scene: DEFAULT_HOME, house: houseId, x: -1640, y: 800, zoom: 0.8 }),
    ).toBe(`/game?location=DefaultUserHome&x=-1640&y=800&zoom=0.8&house=${houseId}`);

    expect(buildAppHash('Drawing')).toBe('/drawing');
    expect(buildAppHash('/stopmotion', { userId: 'u1', key: 'k1' })).toBe(
      '/stopmotion?userId=u1&key=k1',
    );
  });

  it('Case 12: UrlHelpers resolve scenes, parents, houses, and art URLs', () => {
    expect(checkIfSceneIsAllowed('artworld')).toBe(true);
    expect(checkIfSceneIsAllowed('NoSuchWorld')).toBe(false);
    expect(resolveCanonicalSceneName('yellowdiamond')).toBe('YellowDiamond');
    expect(getAllScenes(SCENE_INFO).length).toBeGreaterThan(25);
    expect(findParentScenes('YellowDiamond', SCENE_INFO)).toEqual([DEFAULT_SCENE]);
    expect(findParentScenes(DEFAULT_SCENE, SCENE_INFO)).toEqual([]);
    expect(checkIfLocationLooksLikeAHouse('11111111-2222-3333-4444-555555555555')).toBe(true);
    expect(checkIfLocationLooksLikeAHouse('Artworld')).toBe(false);
    expect(returnPartsOfArtUrl('drawing/user-1/12345_myKey.png')).toEqual({
      userId: 'user-1',
      artType: 'drawing',
      fullArtUrl: '12345_myKey.png',
      artKey: 'myKey',
    });
  });
});
