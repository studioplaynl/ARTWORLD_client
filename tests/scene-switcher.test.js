import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import { DEFAULT_HOME } from '../src/constants';

function createMockScene(key) {
  const start = vi.fn();
  const pause = vi.fn();
  const resume = vi.fn();
  let paused = false;

  return {
    scene: {
      key,
      start,
      pause: () => {
        paused = true;
        pause();
      },
      resume: () => {
        paused = false;
        resume();
      },
      isPaused: () => paused,
    },
    game: {
      loop: {
        sleeping: false,
        sleep() {
          this.sleeping = true;
        },
        wake() {
          this.sleeping = false;
        },
      },
    },
    physics: {
      pause: vi.fn(),
      resume: vi.fn(),
    },
    input: { enabled: true },
    _spies: { start, pause, resume },
  };
}

async function loadFreshSceneSwitcher() {
  vi.resetModules();

  const mockSetLoader = vi.fn();
  const destroyedSprites = [];
  const mockScene = createMockScene('Artworld');

  const mockManageSession = {
    currentScene: mockScene,
    game: { scene: { getScene: vi.fn(() => mockScene) } },
    socket: { rpc: vi.fn().mockResolvedValue({ id: 'leave', payload: 'Success' }) },
    socketIsConnected: true,
    allConnectedUsers: [
      { destroy: () => destroyedSprites.push('p1') },
      { destroy: () => destroyedSprites.push('p2') },
    ],
    getStreamUsers: vi.fn().mockResolvedValue(undefined),
  };

  vi.doMock('../src/routes/game/ManageSession', () => ({
    default: mockManageSession,
  }));

  vi.doMock('../src/helpers/nakamaHelpers', () => ({
    setLoader: mockSetLoader,
  }));

  const session = await import('../src/session');
  const { default: SceneSwitcher } = await import('../src/routes/game/class/SceneSwitcher');

  return {
    SceneSwitcher,
    mockManageSession,
    mockScene,
    mockSetLoader,
    destroyedSprites,
    ...session,
  };
}

describe('SceneSwitcher serialized scene & stream transitions (Cases 31-36)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('Case 31: enterGame resumes a paused scene in-place when returning to exact same location', async () => {
    const { SceneSwitcher, mockManageSession, mockScene } = await loadFreshSceneSwitcher();
    SceneSwitcher.setInitialActive({ scene: 'Artworld', house: null });

    await SceneSwitcher.pauseForApp('drawing');
    expect(mockScene.game.loop.sleeping).toBe(true);
    expect(mockScene.scene.isPaused()).toBe(true);

    await SceneSwitcher.enterGame({ scene: 'Artworld', house: null });
    expect(mockScene.game.loop.sleeping).toBe(false);
    expect(mockScene.scene.isPaused()).toBe(false);
    expect(mockScene.physics.resume).toHaveBeenCalled();
    expect(mockScene._spies.start).not.toHaveBeenCalled();
    expect(mockManageSession.getStreamUsers).toHaveBeenLastCalledWith('join', 'Artworld');
  });

  it('Case 32: enterGame is a no-op when already active and unpaused on the same location', async () => {
    const { SceneSwitcher, mockManageSession, mockScene } = await loadFreshSceneSwitcher();
    SceneSwitcher.setInitialActive({ scene: 'FireWorld', house: null });

    await SceneSwitcher.enterGame({ scene: 'FireWorld', house: null });
    expect(mockScene._spies.start).not.toHaveBeenCalled();
    expect(mockManageSession.socket.rpc).not.toHaveBeenCalled();
    expect(mockManageSession.getStreamUsers).not.toHaveBeenCalled();
  });

  it(
    'Case 33: enterGame switches scenes, passes user_id for homes, clears ShowHomeEditBar, and swaps streams',
    async () => {
    const { SceneSwitcher, mockManageSession, mockScene, destroyedSprites, ShowHomeEditBar } =
      await loadFreshSceneSwitcher();
    const houseId = '11111111-2222-3333-4444-555555555555';

    SceneSwitcher.setInitialActive({ scene: 'Artworld', house: null });
    ShowHomeEditBar.set(true);

    await SceneSwitcher.enterGame({ scene: DEFAULT_HOME, house: houseId });
    expect(mockScene._spies.start).toHaveBeenCalledWith(DEFAULT_HOME, { user_id: houseId });
    expect(destroyedSprites).toEqual(['p1', 'p2']);
    expect(mockManageSession.allConnectedUsers.length).toBe(0);
    expect(mockManageSession.socket.rpc).toHaveBeenCalledWith('leave', 'Artworld');
    expect(mockManageSession.getStreamUsers).toHaveBeenCalledWith('join', houseId);

    // Leaving home to a world scene clears ShowHomeEditBar
    await SceneSwitcher.enterGame({ scene: 'MoonWorld', house: null });
    expect(get(ShowHomeEditBar)).toBe(false);
    expect(mockScene._spies.start).toHaveBeenCalledWith('MoonWorld');
  });

  it('Case 34: pauseForApp pauses Phaser once and supports App A -> App B stream switches', async () => {
    const { SceneSwitcher, mockManageSession, mockScene } = await loadFreshSceneSwitcher();
    SceneSwitcher.setInitialActive({ scene: 'Artworld', house: null });

    await SceneSwitcher.pauseForApp('drawing');
    expect(mockScene._spies.pause).toHaveBeenCalledTimes(1);
    expect(mockManageSession.getStreamUsers).toHaveBeenCalledWith('join', 'drawing');

    await SceneSwitcher.pauseForApp('stopmotion');
    expect(mockScene._spies.pause).toHaveBeenCalledTimes(1);
    expect(mockManageSession.socket.rpc).toHaveBeenCalledWith('leave', 'drawing');
    expect(mockManageSession.getStreamUsers).toHaveBeenCalledWith('join', 'stopmotion');
  });

  it('Case 35: pauseForPage pauses Phaser and leaves active stream cleanly', async () => {
    const { SceneSwitcher, mockManageSession } = await loadFreshSceneSwitcher();
    SceneSwitcher.setInitialActive({ scene: 'Artworld', house: null });

    await SceneSwitcher.pauseForPage();
    expect(mockManageSession.socket.rpc).toHaveBeenCalledWith('leave', 'Artworld');
    expect(SceneSwitcher.getDebugState()).toMatchObject({
      pausedForOverlay: true,
      activeStreamKey: null,
    });
  });

  it('Case 36: SceneSwitcher serializes concurrent transitions and ensureGameAwake wakes Phaser loop', async () => {
    const { SceneSwitcher, mockManageSession, mockScene } = await loadFreshSceneSwitcher();
    SceneSwitcher.setInitialActive({ scene: 'Artworld', house: null });

    const order = [];
    mockManageSession.getStreamUsers.mockImplementation(async (_action, stream) => {
      await new Promise((r) => setTimeout(r, 10));
      order.push(stream);
    });

    const p1 = SceneSwitcher.enterGame({ scene: 'MarsWorld', house: null });
    const p2 = SceneSwitcher.enterGame({ scene: 'SeaWorld', house: null });
    await Promise.all([p1, p2]);

    expect(order).toEqual(['MarsWorld', 'SeaWorld']);

    mockScene.game.loop.sleep();
    mockScene.scene.pause();
    mockScene.input.enabled = false;
    SceneSwitcher.ensureGameAwake();
    expect(mockScene.game.loop.sleeping).toBe(false);
    expect(mockScene.scene.isPaused()).toBe(false);
    expect(mockScene.input.enabled).toBe(true);
  });
});
