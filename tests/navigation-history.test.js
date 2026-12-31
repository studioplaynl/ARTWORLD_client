import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { get } from 'svelte/store';
import { DEFAULT_HOME, DEFAULT_HOME_SPAWN, DEFAULT_SCENE, DEFAULT_ZOOM, ZOOM_MAX, ZOOM_MIN } from '../src/constants';

const HOUSE_A = '11111111-2222-3333-4444-555555555555';
const HOUSE_B = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const registeredWindowListeners = [];

function cleanupWindowListeners() {
  while (registeredWindowListeners.length > 0) {
    const { type, fn, options } = registeredWindowListeners.pop();
    window.removeEventListener(type, fn, options);
  }
}

async function loadFreshNav(initialHash = '#/') {
  cleanupWindowListeners();
  vi.resetModules();

  window.history.replaceState(null, '', initialHash);

  const origAdd = window.addEventListener.bind(window);
  const addSpy = vi.spyOn(window, 'addEventListener').mockImplementation((type, fn, options) => {
    if (type === 'popstate' || type === 'hashchange' || type === 'pageshow') {
      registeredWindowListeners.push({ type, fn, options });
    }
    return origAdd(type, fn, options);
  });

  const mockSceneSwitcher = {
    setInitialActive: vi.fn(),
    enterGame: vi.fn().mockResolvedValue(undefined),
    pauseForApp: vi.fn().mockResolvedValue(undefined),
    pauseForPage: vi.fn().mockResolvedValue(undefined),
    ensureGameAwake: vi.fn(),
    getDebugState: vi.fn(() => ({})),
  };

  const mockGetAccount = vi.fn();
  const mockGetObject = vi.fn();

  vi.doMock('../src/routes/game/class/SceneSwitcher', () => ({
    default: mockSceneSwitcher,
  }));

  vi.doMock('../src/helpers/nakamaHelpers', () => ({
    getAccount: mockGetAccount,
    getObject: mockGetObject,
  }));

  const playerState = await import('../src/routes/game/playerState');
  const session = await import('../src/session');
  const navModule = await import('../src/routes/game/helpers/Navigation');
  addSpy.mockRestore();

  return {
    Navigation: navModule.default,
    ...navModule,
    ...playerState,
    ...session,
    mockSceneSwitcher,
    mockGetAccount,
    mockGetObject,
  };
}

describe('Navigation history, Back button & URL coordination (Cases 13-30)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanupWindowListeners();
  });

  it('Case 13: boot stamps history.state.awIndex = 0 and sets CanGoBack = false', async () => {
    const { CanGoBack } = await loadFreshNav('#/');
    expect(window.history.state?.awIndex).toBe(0);
    expect(get(CanGoBack)).toBe(false);
  });

  it('Case 14: resolveInitialGameState respects deep-linked game URL without pushing history', async () => {
    const { resolveInitialGameState, PlayerLocation, PlayerPos, PlayerZoom, CanGoBack } =
      await loadFreshNav('#/game?location=moonworld&x=50&y=-60&zoom=1.2');

    const initial = resolveInitialGameState(null);
    expect(initial).toMatchObject({
      scene: 'MoonWorld',
      house: null,
      x: 50,
      y: -60,
      zoom: 1.2,
      isDeepLinkedOverlay: false,
    });
    expect(get(PlayerLocation)).toEqual({ scene: 'MoonWorld', house: null });
    expect(get(PlayerPos)).toEqual({ x: 50, y: -60 });
    expect(get(PlayerZoom)).toBe(1.2);
    expect(window.location.hash).toBe('#/game?location=MoonWorld&x=50&y=-60&zoom=1.2');
    expect(window.history.state?.awIndex).toBe(0);
    expect(get(CanGoBack)).toBe(false);
  });

  it('Case 15: resolveInitialGameState falls back to Profile.meta for world and house', async () => {
    const worldCtx = await loadFreshNav('#/');
    const resWorld = worldCtx.resolveInitialGameState({
      meta: { Location: 'FireWorld', PosX: 111, PosY: -222 },
    });
    expect(resWorld).toMatchObject({ scene: 'FireWorld', house: null, x: 111, y: -222 });

    const houseCtx = await loadFreshNav('#/');
    const resHouse = houseCtx.resolveInitialGameState({
      meta: { Location: HOUSE_A, PosX: -500, PosY: 300 },
    });
    expect(resHouse).toMatchObject({ scene: DEFAULT_HOME, house: HOUSE_A, x: -500, y: 300 });
  });

  it('Case 16: resolveInitialGameState preserves deep-linked app/page hash and pauses Phaser on ready', async () => {
    const { resolveInitialGameState, setPhaserReady, mockSceneSwitcher } =
      await loadFreshNav('#/drawing?userId=u1&key=k1');

    const initial = resolveInitialGameState(null);
    expect(initial.isDeepLinkedOverlay).toBe(true);
    expect(window.location.hash).toBe('#/drawing?userId=u1&key=k1');

    await setPhaserReady({ scene: DEFAULT_SCENE, house: null });
    expect(mockSceneSwitcher.setInitialActive).toHaveBeenCalledWith({
      scene: DEFAULT_SCENE,
      house: null,
    });
    expect(mockSceneSwitcher.pauseForApp).toHaveBeenCalledWith('drawing');
  });

  it('Case 17: navigateToWorld pushes 1 history entry, increments awIndex, sets CanGoBack = true', async () => {
    const ctx = await loadFreshNav('#/game?location=Artworld&x=0&y=0&zoom=0.8');
    ctx.resolveInitialGameState(null);
    await ctx.setPhaserReady({ scene: 'Artworld', house: null });

    ctx.navigateToWorld('FireWorld');
    await Promise.resolve();

    expect(window.history.state?.awIndex).toBe(1);
    expect(get(ctx.CanGoBack)).toBe(true);
    expect(get(ctx.PlayerLocation)).toEqual({ scene: 'FireWorld', house: null });
    expect(get(ctx.PlayerPos)).toEqual({ x: 0, y: 0 });
    expect(ctx.mockSceneSwitcher.enterGame).toHaveBeenCalledWith({
      scene: 'FireWorld',
      house: null,
    });
  });

  it('Case 18: navigateToWorld to the same active world replaces in-place without incrementing awIndex', async () => {
    const ctx = await loadFreshNav('#/game?location=Artworld&x=250&y=-300&zoom=0.8');
    ctx.resolveInitialGameState(null);
    await ctx.setPhaserReady({ scene: 'Artworld', house: null });

    ctx.navigateToWorld('Artworld', { x: 0, y: 0 });
    await Promise.resolve();

    expect(window.history.state?.awIndex).toBe(0);
    expect(get(ctx.CanGoBack)).toBe(false);
    expect(get(ctx.PlayerPos)).toEqual({ x: 0, y: 0 });
  });

  it('Case 19: navigateToHome pushes single entry per house and replaces when already in same house', async () => {
    const ctx = await loadFreshNav('#/game?location=Artworld&x=0&y=0&zoom=0.8');
    ctx.resolveInitialGameState(null);
    await ctx.setPhaserReady({ scene: 'Artworld', house: null });

    ctx.navigateToHome(HOUSE_A);
    await Promise.resolve();
    expect(window.history.state?.awIndex).toBe(1);
    expect(get(ctx.CanGoBack)).toBe(true);
    expect(get(ctx.PlayerLocation)).toEqual({ scene: DEFAULT_HOME, house: HOUSE_A });
    expect(get(ctx.PlayerPos)).toEqual(DEFAULT_HOME_SPAWN);

    // Same house replaces in-place (no duplicate history entry)
    ctx.navigateToHome(HOUSE_A, { x: 10, y: 20 });
    expect(window.history.state?.awIndex).toBe(1);

    // Different house pushes a new entry
    ctx.navigateToHome(HOUSE_B);
    expect(window.history.state?.awIndex).toBe(2);
    expect(get(ctx.PlayerLocation)).toEqual({ scene: DEFAULT_HOME, house: HOUSE_B });
  });

  it('Case 20: navigateToHome rejects invalid houseId without mutating state', async () => {
    const ctx = await loadFreshNav('#/game?location=Artworld&x=0&y=0&zoom=0.8');
    ctx.resolveInitialGameState(null);
    await ctx.setPhaserReady({ scene: 'Artworld', house: null });

    ctx.navigateToHome('bad-house');
    expect(window.history.state?.awIndex).toBe(0);
    expect(get(ctx.PlayerLocation)).toEqual({ scene: 'Artworld', house: null });
  });

  it('Case 21: goToUserHouseExterior resolves user Azc & home coordinates with offset', async () => {
    const ctx = await loadFreshNav('#/game?location=Artworld&x=0&y=0&zoom=0.8');
    ctx.resolveInitialGameState(null);
    await ctx.setPhaserReady({ scene: 'Artworld', house: null });

    ctx.mockGetAccount.mockResolvedValueOnce({ meta: { azc: 'yellowdiamond' } });
    ctx.mockGetObject.mockResolvedValueOnce({ value: { posX: 500, posY: -200 } });

    await ctx.goToUserHouseExterior('user-42');

    expect(ctx.mockGetAccount).toHaveBeenCalledWith('user-42');
    expect(ctx.mockGetObject).toHaveBeenCalledWith('home', 'YellowDiamond', 'user-42');
    expect(get(ctx.PlayerLocation)).toEqual({ scene: 'YellowDiamond', house: null });
    expect(get(ctx.PlayerPos)).toEqual({ x: 420, y: -300 });
  });

  it('Case 22: goBack calls window.history.back() only when awIndex > 0', async () => {
    const ctx = await loadFreshNav('#/game?location=Artworld&x=0&y=0&zoom=0.8');
    ctx.resolveInitialGameState(null);
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {});

    ctx.goBack();
    expect(backSpy).not.toHaveBeenCalled();

    ctx.navigateToWorld('MarsWorld');
    ctx.goBack();
    expect(backSpy).toHaveBeenCalledTimes(1);
    backSpy.mockRestore();
  });

  it('Case 23: popstate restores awIndex, CanGoBack, stores, and teleports on same-scene position change', async () => {
    const ctx = await loadFreshNav('#/game?location=Artworld&x=10&y=20&zoom=0.8');
    ctx.resolveInitialGameState(null);
    await ctx.setPhaserReady({ scene: 'Artworld', house: null });

    const teleportHandler = vi.fn();
    ctx.registerPositionTeleportHandler(teleportHandler);

    // Move to MarsWorld (awIndex = 1)
    ctx.navigateToWorld('MarsWorld', { x: 100, y: 200 });
    await Promise.resolve();
    expect(window.history.state?.awIndex).toBe(1);

    // Simulate Browser Back to Artworld (awIndex = 0)
    window.history.replaceState(
      { awIndex: 0, lastGameUrl: '/game?location=Artworld&x=10&y=20&zoom=0.8' },
      '',
      '#/game?location=Artworld&x=10&y=20&zoom=0.8',
    );
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    await Promise.resolve();

    expect(get(ctx.CanGoBack)).toBe(false);
    expect(get(ctx.PlayerLocation)).toEqual({ scene: 'Artworld', house: null });
    expect(get(ctx.PlayerPos)).toEqual({ x: 10, y: 20 });

    // Simulate same-scene popstate with different position (x=300, y=-400)
    window.history.replaceState(
      { awIndex: 1, lastGameUrl: '/game?location=Artworld&x=300&y=-400&zoom=0.8' },
      '',
      '#/game?location=Artworld&x=300&y=-400&zoom=0.8',
    );
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    await Promise.resolve();

    expect(teleportHandler).toHaveBeenCalledWith(300, -400);
  });

  it('Case 24: syncPositionFromGame updates PlayerPos & URL via replaceState without pushing history', async () => {
    const ctx = await loadFreshNav('#/game?location=Artworld&x=0&y=0&zoom=0.8');
    ctx.resolveInitialGameState(null);
    await ctx.setPhaserReady({ scene: 'Artworld', house: null });

    const pushSpy = vi.spyOn(window.history, 'pushState');
    ctx.mockSceneSwitcher.enterGame.mockClear();

    ctx.syncPositionFromGame(456, -789);

    expect(pushSpy).not.toHaveBeenCalled();
    expect(ctx.mockSceneSwitcher.enterGame).not.toHaveBeenCalled();
    expect(window.history.state?.awIndex).toBe(0);
    expect(get(ctx.PlayerPos)).toEqual({ x: 456, y: -789 });
    expect(window.location.hash).toBe('#/game?location=Artworld&x=456&y=-789&zoom=0.8');
    pushSpy.mockRestore();
  });

  it('Case 25: PlayerZoom.in/out/pinch/reset sync zoom to URL via replaceState and respect bounds', async () => {
    const ctx = await loadFreshNav('#/game?location=Artworld&x=0&y=0&zoom=0.8');
    ctx.resolveInitialGameState(null);
    await ctx.setPhaserReady({ scene: 'Artworld', house: null });

    const pushSpy = vi.spyOn(window.history, 'pushState');

    ctx.PlayerZoom.in();
    expect(get(ctx.PlayerZoom)).toBe(0.9);
    expect(window.location.hash).toContain('zoom=0.9');

    ctx.PlayerZoom.out();
    expect(get(ctx.PlayerZoom)).toBe(0.8);

    ctx.PlayerZoom.set(ZOOM_MAX);
    ctx.PlayerZoom.in(); // ignored above ZOOM_MAX
    expect(get(ctx.PlayerZoom)).toBe(ZOOM_MAX);

    ctx.PlayerZoom.set(ZOOM_MIN);
    ctx.PlayerZoom.out(); // ignored below ZOOM_MIN
    expect(get(ctx.PlayerZoom)).toBe(ZOOM_MIN);

    ctx.PlayerZoom.pinch(1.5);
    expect(get(ctx.PlayerZoom)).toBe(0.45);

    ctx.PlayerZoom.reset();
    expect(get(ctx.PlayerZoom)).toBe(DEFAULT_ZOOM);
    expect(pushSpy).not.toHaveBeenCalled();
    pushSpy.mockRestore();
  });

  it('Case 26: openApp pushes app route, ignores duplicate open, and closeApp pops back or falls back', async () => {
    const ctx = await loadFreshNav('#/game?location=Artworld&x=0&y=0&zoom=0.8');
    ctx.resolveInitialGameState(null);
    await ctx.setPhaserReady({ scene: 'Artworld', house: null });

    ctx.openApp('drawing', { userId: 'u1', key: 'k1' });
    await Promise.resolve();
    expect(window.history.state?.awIndex).toBe(1);
    expect(get(ctx.CurrentApp)).toBe('drawing');
    expect(ctx.mockSceneSwitcher.pauseForApp).toHaveBeenCalledWith('drawing');

    // Duplicate openApp to identical hash does not push another history entry
    ctx.openApp('drawing', { userId: 'u1', key: 'k1' });
    expect(window.history.state?.awIndex).toBe(1);

    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    ctx.closeApp();
    expect(backSpy).toHaveBeenCalledTimes(1);
    backSpy.mockRestore();

    // Deep-linked app at awIndex === 0 falls back to game hash
    const deepCtx = await loadFreshNav('#/drawing');
    deepCtx.resolveInitialGameState(null);
    await deepCtx.setPhaserReady({ scene: 'Artworld', house: null });
    deepCtx.closeApp();
    await Promise.resolve();
    expect(get(deepCtx.CurrentApp)).toBe('game');
    expect(window.location.hash).toContain('#/game?location=Artworld');
  });

  it('Case 27: leaving an Art App awaits beforeLeaveApp auto-save hook before resuming game', async () => {
    const ctx = await loadFreshNav('#/game?location=Artworld&x=0&y=0&zoom=0.8');
    ctx.resolveInitialGameState(null);
    await ctx.setPhaserReady({ scene: 'Artworld', house: null });

    const events = [];
    let resolveSave;
    ctx.registerBeforeLeaveApp(
      () =>
        new Promise((resolve) => {
          events.push('save:start');
          resolveSave = () => {
            events.push('save:done');
            resolve();
          };
        }),
    );

    ctx.openApp('drawing');
    await Promise.resolve();
    ctx.mockSceneSwitcher.enterGame.mockImplementation(async () => {
      events.push('enterGame');
    });

    // Simulate leaving /drawing back to game
    window.history.replaceState({ awIndex: 0 }, '', '#/game?location=Artworld&x=0&y=0&zoom=0.8');
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    await Promise.resolve();

    expect(events).toEqual(['save:start']);
    expect(ctx.mockSceneSwitcher.enterGame).not.toHaveBeenCalled();

    resolveSave();
    await Promise.resolve();
    await Promise.resolve();
    expect(events).toEqual(['save:start', 'save:done', 'enterGame']);
  });

  it('Case 28: goToPage, closePage, and returnToGame pause Phaser and restore game route', async () => {
    const ctx = await loadFreshNav('#/game?location=SeaWorld&x=10&y=20&zoom=1');
    ctx.resolveInitialGameState(null);
    await ctx.setPhaserReady({ scene: 'SeaWorld', house: null });

    ctx.goToPage('/admin');
    await Promise.resolve();
    expect(get(ctx.CurrentApp)).toBeNull();
    expect(ctx.mockSceneSwitcher.pauseForPage).toHaveBeenCalledTimes(1);
    expect(window.history.state?.awIndex).toBe(1);

    ctx.returnToGame();
    await Promise.resolve();
    expect(get(ctx.CurrentApp)).toBe('game');
    expect(window.location.hash).toBe('#/game?location=SeaWorld&x=10&y=20&zoom=1');

    // closePage with awIndex === 0 falls back to provided fallback
    const pageCtx = await loadFreshNav('#/admin');
    pageCtx.resolveInitialGameState(null);
    pageCtx.closePage({ fallback: '/moderator' });
    await Promise.resolve();
    expect(window.location.hash).toBe('#/moderator');
  });

  it(
    'Case 29: raw hashchange without awIndex increments awIndex; unknown route replaces with lastGameUrl',
    async () => {
    const ctx = await loadFreshNav('#/game?location=PizzaWorld&x=0&y=0&zoom=0.8');
    ctx.resolveInitialGameState(null);
    await ctx.setPhaserReady({ scene: 'PizzaWorld', house: null });

    // Simulate raw <a href="#/profile"> creating a history entry without awIndex
    window.history.pushState(null, '', '#/profile');
    window.dispatchEvent(new Event('hashchange'));
    await Promise.resolve();
    expect(window.history.state?.awIndex).toBe(1);
    expect(get(ctx.CanGoBack)).toBe(true);

    // Unknown route redirects via replace back to lastGameUrl
    ctx.goToPage('/does-not-exist', { replace: true });
    await Promise.resolve();
    expect(window.location.hash).toBe('#/game?location=PizzaWorld&x=0&y=0&zoom=0.8');
  });

  it('Case 30: redirectToLogin stores deep link and completeLogin replaces without login in Back stack', async () => {
    const ctx = await loadFreshNav('#/game?location=MoonWorld&x=15&y=25&zoom=1.1');

    ctx.redirectToLogin();
    await Promise.resolve();
    expect(window.location.hash).toBe('#/login?location=MoonWorld&x=15&y=25&zoom=1.1');
    expect(window.history.state?.awIndex).toBe(0);
    expect(get(ctx.CanGoBack)).toBe(false);

    ctx.completeLogin();
    await Promise.resolve();
    expect(window.location.hash).toBe('#/game?location=MoonWorld&x=15&y=25&zoom=1.1');
    expect(window.history.state?.awIndex).toBe(0);
    expect(get(ctx.CanGoBack)).toBe(false);
  });
});
