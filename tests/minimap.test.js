import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import {
  getMinimapFallbackStyle,
  getMinimapStyle,
  getSceneDimensions,
  getStaticMinimapMarkers,
} from '../src/routes/game/minimapConfig';
import minimapManifest from '../src/routes/game/minimapManifest.json';
import { AVATAR_BASE_SIZE, SCENE_INFO } from '../src/constants';

async function loadFreshMove({ active = true, paused = false, playerX = 1000, playerY = 1000 } = {}) {
  vi.resetModules();

  const tweenConfigs = [];
  const killTweensOf = vi.fn();
  const animPlay = vi.fn();

  const scene = {
    worldSize: { x: 4000, y: 2000 },
    sys: { isActive: () => active },
    scene: { isPaused: () => paused },
    player: {
      x: playerX,
      y: playerY,
      setPosition(x, y) {
        this.x = x;
        this.y = y;
      },
      anims: { play: animPlay },
    },
    playerShadow: { anims: { play: vi.fn() } },
    playerMovingKey: 'walk',
    playerStopKey: 'idle',
    tweens: {
      killTweensOf,
      add: (cfg) => tweenConfigs.push(cfg),
    },
  };

  const mockManageSession = {
    currentScene: scene,
    movingByDragging: true,
    playerIsAllowedToMove: true,
    sendMoveMessage: vi.fn(),
    updateMovementTimer: 5,
  };

  const mockSyncPositionFromGame = vi.fn();
  const mockRegisterTeleport = vi.fn();

  vi.doMock('../src/routes/game/ManageSession', () => ({
    default: mockManageSession,
  }));

  vi.doMock('../src/routes/game/helpers/Navigation', () => ({
    registerPositionTeleportHandler: mockRegisterTeleport,
    syncPositionFromGame: mockSyncPositionFromGame,
  }));

  const session = await import('../src/session');
  const playerState = await import('../src/routes/game/playerState');
  const { default: Move } = await import('../src/routes/game/class/Move');

  return {
    Move,
    scene,
    tweenConfigs,
    killTweensOf,
    animPlay,
    mockManageSession,
    mockSyncPositionFromGame,
    ...session,
    ...playerState,
  };
}

describe('Minimap config, markers & Move.moveToNormalizedPoint (Cases 37-43)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('Case 37: getMinimapStyle resolves all 24 thumbnail worlds and dots fallback for procedural worlds', () => {
    for (const [sceneKey, src] of Object.entries(minimapManifest.thumbnails)) {
      const style = getMinimapStyle(sceneKey);
      expect(style.type).toBe('image');
      expect(style.src).toBe(src);
      expect(style.fallback).toBeDefined();
    }

    for (const dotsScene of ['DefaultUserHome', 'BlueSail', 'GreenSquare', 'ChallengeAnimalGarden']) {
      expect(getMinimapStyle(dotsScene)).toEqual({ type: 'dots' });
      expect(getMinimapFallbackStyle(dotsScene)).toEqual({ type: 'dots' });
    }
  });

  it('Case 38: getMinimapStyle resolves case-insensitive keys and redirect aliases', () => {
    expect(getMinimapStyle('wolkenwereld')).toMatchObject({
      type: 'image',
      src: '/assets/minimaps/CloudWorld.jpg',
      fallback: { type: 'gradient', from: '#9de0ff', to: '#1999c5' },
    });
    expect(getMinimapStyle('flamingowereld')).toMatchObject({
      type: 'image',
      src: '/assets/minimaps/FlamengoWereld.jpg',
    });
    expect(getMinimapStyle('fireworld').src).toBe('/assets/minimaps/FireWorld.jpg');
  });

  it('Case 39: getSceneDimensions returns exact dimensions including non-square scenes and null for unknown', () => {
    expect(getSceneDimensions('Artworld')).toEqual({ sizeX: 6144, sizeY: 6144 });
    expect(getSceneDimensions('DefaultUserHome')).toEqual({ sizeX: 4000, sizeY: 3000 });
    expect(getSceneDimensions('ChallengeAnimalGarden')).toEqual({ sizeX: 4000, sizeY: 1200 });
    expect(getSceneDimensions('challengeflowerfield')).toEqual({ sizeX: 3000, sizeY: 2000 });
    expect(getSceneDimensions('UnknownScene')).toBeNull();
    expect(getSceneDimensions(null)).toBeNull();
  });

  it('Case 40: getStaticMinimapMarkers computes normalized Y-flipped portal markers for Artworld only', () => {
    const markers = getStaticMinimapMarkers('artworld');
    const childrenWithPos = SCENE_INFO[1].children.filter((c) => c.position);

    expect(markers.length).toBe(childrenWithPos.length);
    for (const marker of markers) {
      expect(marker.kind).toBe('portal');
      expect(marker.u).toBeGreaterThanOrEqual(0);
      expect(marker.u).toBeLessThanOrEqual(1);
      expect(marker.v).toBeGreaterThanOrEqual(0);
      expect(marker.v).toBeLessThanOrEqual(1);
    }

    // Dieren Tuin is at x: 1048, y: 592 in 6144x6144 -> u > 0.5, v < 0.5 (Y-up -> top-down)
    expect(markers[0].u).toBeCloseTo((1048 + 3072) / 6144, 5);
    expect(markers[0].v).toBeCloseTo((3072 - 592) / 6144, 5);

    expect(getStaticMinimapMarkers('FireWorld')).toEqual([]);
  });

  it(
    'Case 41: Move.moveToNormalizedPoint clamps bounds, clears HUD selection, and caps tween distance at 3000',
    async () => {
    const { Move, tweenConfigs, mockManageSession, ShowItemsBar, SelectedOnlinePlayer } =
      await loadFreshMove({ playerX: 200, playerY: 200 });

    ShowItemsBar.set(true);
    SelectedOnlinePlayer.set({ id: 'player-2' });

    // Out-of-range (u=1.5, v=-0.5) clamps to worldSize - AVATAR_BASE_SIZE and AVATAR_BASE_SIZE
    Move.moveToNormalizedPoint(1.5, -0.5);

    expect(get(ShowItemsBar)).toBe(false);
    expect(get(SelectedOnlinePlayer)).toBeNull();
    expect(mockManageSession.movingByDragging).toBe(false);
    expect(mockManageSession.playerIsAllowedToMove).toBe(false);

    expect(tweenConfigs).toHaveLength(1);
    expect(tweenConfigs[0].x).toBe(4000 - AVATAR_BASE_SIZE);
    expect(tweenConfigs[0].y).toBe(AVATAR_BASE_SIZE);
    expect(tweenConfigs[0].duration).toBe(3000 * 0.5);
  });

  it('Case 42: Move.moveToNormalizedPoint snaps directly without tween when distance < 5', async () => {
    const { Move, scene, tweenConfigs, mockManageSession, mockSyncPositionFromGame } =
      await loadFreshMove({ playerX: 2000, playerY: 1000 });

    // (0.5, 0.5) in 4000x2000 is (2000, 1000) -> distance 0
    Move.moveToNormalizedPoint(0.5, 0.5);

    expect(tweenConfigs).toHaveLength(0);
    expect(scene.player.x).toBe(2000);
    expect(scene.player.y).toBe(1000);
    const [sx, sy] = mockSyncPositionFromGame.mock.calls[0];
    expect(sx + 0).toBe(0);
    expect(sy + 0).toBe(0);
    expect(mockManageSession.sendMoveMessage).toHaveBeenCalledWith(scene, 2000, 1000);
  });

  it(
    'Case 43: Move.moveToNormalizedPoint ignores inactive/paused scenes & LivePlayerPos mirrors PlayerPos',
    async () => {
    const inactive = await loadFreshMove({ active: false });
    inactive.Move.moveToNormalizedPoint(0.25, 0.25);
    expect(inactive.tweenConfigs).toHaveLength(0);

    const paused = await loadFreshMove({ active: true, paused: true });
    paused.Move.moveToNormalizedPoint(0.25, 0.25);
    expect(paused.tweenConfigs).toHaveLength(0);

    paused.PlayerPos.set({ x: 333, y: -444 });
    expect(get(paused.LivePlayerPos)).toEqual({ x: 333, y: -444 });

    paused.LivePlayerPos.set({ x: 555, y: -666 });
    expect(get(paused.LivePlayerPos)).toEqual({ x: 555, y: -666 });
    expect(get(paused.PlayerPos)).toEqual({ x: 333, y: -444 });
  });
});
