import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { tick } from 'svelte';
import { writable } from 'svelte/store';
import { DEFAULT_APP, DEFAULT_HOME, DEFAULT_ZOOM, ZOOM_MAX, ZOOM_MIN } from '../src/constants';

describe('MiniMap.svelte & TopBar.svelte HUD components (Cases 44-50)', () => {
  let target;
  let mountedComponents = [];

  beforeEach(() => {
    localStorage.clear();
    target = document.createElement('div');
    document.body.appendChild(target);
    mountedComponents = [];
  });

  afterEach(() => {
    for (const comp of mountedComponents) {
      comp.$destroy();
    }
    target.remove();
    vi.restoreAllMocks();
  });

  async function mountMiniMap({ width = 1024, height = 768, route = '/' } = {}) {
    vi.resetModules();
    window.innerWidth = width;
    window.innerHeight = height;

    const locationStore = writable(route);
    const mockMoveToNormalizedPoint = vi.fn();

    vi.doMock('svelte-spa-router', () => ({
      location: locationStore,
      loc: writable({ location: route, querystring: '' }),
      querystring: writable(''),
    }));

    vi.doMock('../src/routes/game/class/Move', () => ({
      default: { moveToNormalizedPoint: mockMoveToNormalizedPoint },
    }));

    const session = await import('../src/session');
    const playerState = await import('../src/routes/game/playerState');
    const { default: MiniMap } = await import('../src/routes/components/MiniMap.svelte');

    session.CurrentApp.set(DEFAULT_APP);
    playerState.PlayerLocation.set({ scene: 'Artworld', house: null });
    playerState.PlayerPos.set({ x: 0, y: 0 });
    playerState.PlayerZoom.set(DEFAULT_ZOOM);
    playerState.MinimapMarkers.set([]);

    const comp = new MiniMap({ target });
    mountedComponents.push(comp);
    await tick();

    return {
      comp,
      locationStore,
      mockMoveToNormalizedPoint,
      ...session,
      ...playerState,
    };
  }

  async function mountTopBar({ route = '/' } = {}) {
    vi.resetModules();

    const locationStore = writable(route);
    const mockGoBack = vi.fn();
    const mockNavigateToWorld = vi.fn();
    const mockGoToUserHouseExterior = vi.fn().mockResolvedValue(undefined);
    const mockGetAccount = vi.fn();
    const mockGetObject = vi.fn();
    const mockConvertImage = vi.fn(async (u) => `${u}?thumb`);

    vi.doMock('svelte-spa-router', () => ({
      location: locationStore,
      loc: writable({ location: route, querystring: '' }),
      querystring: writable(''),
    }));

    vi.doMock('../src/routes/game/helpers/Navigation', () => ({
      default: {
        goBack: mockGoBack,
        navigateToWorld: mockNavigateToWorld,
        goToUserHouseExterior: mockGoToUserHouseExterior,
      },
    }));

    vi.doMock('../src/helpers/nakamaHelpers', () => ({
      getAccount: mockGetAccount,
      getObject: mockGetObject,
      convertImage: mockConvertImage,
    }));

    vi.doMock('../src/storage', () => ({
      homeElement_Selected: writable(null),
      activeDeleteButtonId: writable(null),
    }));

    const session = await import('../src/session');
    const playerState = await import('../src/routes/game/playerState');
    const { default: TopBar } = await import('../src/routes/components/TopBar.svelte');

    session.CurrentApp.set(DEFAULT_APP);
    playerState.PlayerLocation.set({ scene: 'Artworld', house: null });
    playerState.CanGoBack.set(false);

    const comp = new TopBar({ target });
    mountedComponents.push(comp);
    await tick();

    return {
      comp,
      locationStore,
      mockGoBack,
      mockNavigateToWorld,
      mockGoToUserHouseExterior,
      mockGetAccount,
      mockGetObject,
      ...session,
      ...playerState,
    };
  }

  it('Case 44: MiniMap renders only on game route when CurrentApp === game and scene is known', async () => {
    const ctx = await mountMiniMap({ route: '/' });
    expect(target.querySelector('.minimap-hud')).not.toBeNull();

    ctx.CurrentApp.set('drawing');
    await tick();
    expect(target.querySelector('.minimap-hud')).toBeNull();

    ctx.CurrentApp.set(DEFAULT_APP);
    ctx.locationStore.set('/admin');
    await tick();
    expect(target.querySelector('.minimap-hud')).toBeNull();

    ctx.locationStore.set('/game');
    await tick();
    expect(target.querySelector('.minimap-hud')).not.toBeNull();

    ctx.PlayerLocation.set({ scene: 'UnknownScene', house: null });
    await tick();
    expect(target.querySelector('.minimap-hud')).toBeNull();
  });

  it('Case 45: MiniMap sizes aspect-ratio box to 116px desktop, 96px small phone, and min 36px height', async () => {
    const ctx = await mountMiniMap({ width: 1024, height: 768 });
    let box = target.querySelector('.minimap-box');
    expect(box.style.width).toBe('116px');
    expect(box.style.height).toBe('116px');

    // Non-square ChallengeAnimalGarden (4000x1200 -> 116 * 0.3 = 34.8 -> clamped to 36px)
    ctx.PlayerLocation.set({ scene: 'ChallengeAnimalGarden', house: null });
    await tick();
    expect(box.style.width).toBe('116px');
    expect(box.style.height).toBe('36px');

    // Small phone (< 500px) uses 96px max side
    ctx.PlayerLocation.set({ scene: 'DefaultUserHome', house: '11111111-2222-3333-4444-555555555555' });
    window.innerWidth = 375;
    window.dispatchEvent(new Event('resize'));
    await tick();
    box = target.querySelector('.minimap-box');
    expect(box.style.width).toBe('96px');
    expect(box.style.height).toBe('72px'); // 96 * (3000 / 4000)
  });

  it('Case 46: MiniMap degrades image -> gradient/dots on img error and resets when scene changes', async () => {
    const ctx = await mountMiniMap();
    ctx.PlayerLocation.set({ scene: 'FireWorld', house: null });
    await tick();

    const img = target.querySelector('.minimap-bg');
    expect(img.tagName).toBe('IMG');
    img.dispatchEvent(new Event('error'));
    await tick();

    // FireWorld has a gradient fallback in minimapManifest.json
    const fallbackDiv = target.querySelector('.minimap-bg');
    expect(fallbackDiv.tagName).toBe('DIV');
    expect(fallbackDiv.style.background).toContain('linear-gradient');

    // Switching scene clears imageFailed so the new world's image attempts to render
    ctx.PlayerLocation.set({ scene: 'MoonWorld', house: null });
    await tick();
    expect(target.querySelector('.minimap-bg').tagName).toBe('IMG');
  });

  it(
    'Case 47: MiniMap merges & deduplicates static/dynamic markers and positions player dot & viewport rect',
    async () => {
    const ctx = await mountMiniMap({ width: 1000, height: 800 });
    ctx.PlayerLocation.set({ scene: 'Artworld', house: null });
    ctx.PlayerPos.set({ x: 1536, y: -1536 }); // 75% X, 75% Y in 6144x6144
    ctx.PlayerZoom.set(1);

    // Dieren Tuin is at u ~ 0.6706, v ~ 0.4036 — add a duplicate portal within 0.025 and a house marker
    ctx.MinimapMarkers.set([
      { u: (1048 + 3072) / 6144 + 0.005, v: (3072 - 592) / 6144, kind: 'portal' },
      { u: 0.25, v: 0.75, kind: 'house' },
    ]);
    await tick();

    const dot = target.querySelector('.player-dot');
    const rect = target.querySelector('.viewport-rect');
    expect(parseFloat(dot.style.left)).toBeCloseTo(75, 2);
    expect(parseFloat(dot.style.top)).toBeCloseTo(75, 2);
    expect(parseFloat(rect.style.width)).toBeCloseTo((1000 / 6144) * 100, 2);
    expect(parseFloat(rect.style.height)).toBeCloseTo((800 / 6144) * 100, 2);

    // Duplicate portal was NOT added twice; house marker WAS added
    const { getStaticMinimapMarkers } = await import('../src/routes/game/minimapConfig');
    const portals = target.querySelectorAll('.map-marker--portal');
    const houses = target.querySelectorAll('.map-marker--house');
    expect(houses.length).toBe(1);
    expect(portals.length).toBe(getStaticMinimapMarkers('Artworld').length);
  });

  it(
    'Case 48: MiniMap pointerdown/click moves player (deduped within 400ms) and zoom buttons enforce bounds',
    async () => {
    const ctx = await mountMiniMap();
    const box = target.querySelector('.minimap-box');
    const surface = target.querySelector('.minimap-surface');
    surface.getBoundingClientRect = () => ({ left: 100, top: 20, width: 100, height: 100 });

    box.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 125, clientY: 70 }));
    expect(ctx.mockMoveToNormalizedPoint).toHaveBeenCalledTimes(1);
    expect(ctx.mockMoveToNormalizedPoint).toHaveBeenCalledWith(0.25, 0.5);

    // Immediate synthetic click within 400ms is deduplicated
    box.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 180, clientY: 80 }));
    expect(ctx.mockMoveToNormalizedPoint).toHaveBeenCalledTimes(1);

    const [zoomOutBtn, resetBtn, zoomInBtn] = target.querySelectorAll('.zoom-btn');
    zoomInBtn.click();
    await tick();
    expect(ctx.PlayerZoom).toBeDefined();

    ctx.PlayerZoom.set(ZOOM_MIN);
    await tick();
    expect(zoomOutBtn.disabled).toBe(true);

    resetBtn.click();
    await tick();
    expect(zoomOutBtn.disabled).toBe(false);

    ctx.PlayerZoom.set(ZOOM_MAX);
    await tick();
    expect(zoomInBtn.disabled).toBe(true);
  });

  it(
    'Case 49: TopBar Back button tracks CanGoBack, renders world/home breadcrumbs with titles, and navigates',
    async () => {
    const ctx = await mountTopBar();
    const backBtn = target.querySelector('.back-button');
    expect(backBtn.classList.contains('hidden')).toBe(true);
    expect(target.querySelector('.pill-text')).toBeNull();

    ctx.CanGoBack.set(true);
    ctx.PlayerLocation.set({ scene: 'YellowDiamond', house: null });
    await tick();
    expect(backBtn.classList.contains('hidden')).toBe(false);

    backBtn.click();
    expect(ctx.mockGoBack).toHaveBeenCalledTimes(1);

    const worldPill = target.querySelector('.pill-text');
    expect(worldPill.getAttribute('title')).toBe('Gele Diamant Wereld');
    expect(worldPill.textContent).toContain('Gele Diamant Wereld');

    // Inside DefaultUserHome renders parent icon-only pill + house/username pill
    ctx.mockGetAccount.mockResolvedValueOnce({
      id: 'owner-1',
      username: 'kid_artist',
      display_name: 'Very Long Kid Display Name',
      url: 'avatar.png',
      meta: { Azc: 'TurquoiseTriangle' },
    });
    ctx.mockGetObject.mockResolvedValueOnce({ value: { url: 'house.png' } });

    ctx.PlayerLocation.set({ scene: DEFAULT_HOME, house: '11111111-2222-3333-4444-555555555555' });
    await tick();
    await new Promise((r) => setTimeout(r, 0));
    await tick();

    const parentBtn = target.querySelector('.pill-button.icon-only');
    expect(parentBtn).not.toBeNull();
    expect(parentBtn.getAttribute('title')).toBe('Turquoise Driehoek Wereld');
    const homeContainer = target.querySelector('.pill-container');
    expect(homeContainer.getAttribute('title')).toBe('Very Long Kid Display Name');

    parentBtn.click();
    expect(ctx.mockGoToUserHouseExterior).toHaveBeenCalledWith('11111111-2222-3333-4444-555555555555');
  });

  it(
    'Case 50: TopBar CSS keeps back/logo/icon-only un-squashed and truncates long location names on small phones',
    () => {
    const topbarPath = path.resolve(__dirname, '../src/routes/components/TopBar.svelte');
    const src = fs.readFileSync(topbarPath, 'utf8');

    expect(src).toMatch(/\.back-button\s*\{[^}]*flex-shrink:\s*0;/s);
    expect(src).toMatch(/\.topbar\s*>\s*button:not\(\.pill-button\)\s*\{[^}]*flex-shrink:\s*0;/s);
    expect(src).toMatch(/\.pill-button\.icon-only\s*\{[^}]*flex-shrink:\s*0;/s);
    expect(src).toMatch(
      /\.pill-button:not\(\.icon-only\),\s*\.pill-text,\s*\.pill-container\s*\{[^}]*flex:\s*0 1 auto;/s,
    );
    expect(src).toMatch(/\.pill-container\s*\{[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;/s);
    expect(src).toMatch(
      /\.pill-button-text\s*\{[^}]*white-space:\s*nowrap;[^}]*overflow:\s*hidden;/s,
    );
    expect(src).toMatch(
      /\.pill-button-text\s*\{[^}]*text-overflow:\s*ellipsis;[^}]*min-width:\s*0;/s,
    );
    expect(src).toMatch(
      /@media\s*\(max-width:\s*499px\)\s*\{[\s\S]*max-width:\s*calc\(100vw - 136px\);/,
    );
  });
});
