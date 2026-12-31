<script>
  import { onMount } from 'svelte';
  import { location } from 'svelte-spa-router';
  import { CurrentApp } from '../../session';
  import {
    DEFAULT_APP,
    DEFAULT_ZOOM,
    MINIMAP_MARGIN,
    MINIMAP_SIZE,
    ZOOM_MAX,
    ZOOM_MIN,
  } from '../../constants';
  import {
    LivePlayerPos,
    MinimapMarkers,
    PlayerLocation,
    PlayerPos,
    PlayerZoom,
  } from '../game/playerState';
  import {
    getMinimapStyle,
    getSceneDimensions,
    getStaticMinimapMarkers,
  } from '../game/minimapConfig';
  import Move from '../game/class/Move';

  let viewportW = typeof window !== 'undefined' ? window.innerWidth : 1024;
  let viewportH = typeof window !== 'undefined' ? window.innerHeight : 768;
  let surfaceEl = null;
  let lastPointerDownAt = 0;
  let lastSceneKey = null;
  let imageFailed = false;

  function updateViewportSize() {
    viewportW = window.innerWidth;
    viewportH = window.innerHeight;
  }

  onMount(() => {
    updateViewportSize();
    window.addEventListener('resize', updateViewportSize);
    window.addEventListener('orientationchange', updateViewportSize);
    return () => {
      window.removeEventListener('resize', updateViewportSize);
      window.removeEventListener('orientationchange', updateViewportSize);
    };
  });

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function mergeMarkers(staticList, dynamicList) {
    if (!staticList?.length) return dynamicList || [];
    if (!dynamicList?.length) return staticList;

    const merged = [...dynamicList];
    const seenExact = new Set(merged.map((m) => `${m.kind}:${m.u}:${m.v}`));

    for (let i = 0; i < staticList.length; i++) {
      const candidate = staticList[i];
      const isDuplicate = merged.some(
        (existing) =>
          existing.kind === candidate.kind &&
          Math.hypot(existing.u - candidate.u, existing.v - candidate.v) < 0.025,
      );
      const exactKey = `${candidate.kind}:${candidate.u}:${candidate.v}`;
      if (!isDuplicate && !seenExact.has(exactKey)) {
        seenExact.add(exactKey);
        merged.push(candidate);
      }
    }
    return merged;
  }

  $: sceneKey = $PlayerLocation?.scene || null;
  $: if (sceneKey !== lastSceneKey) {
    lastSceneKey = sceneKey;
    imageFailed = false;
  }
  $: sceneDims = getSceneDimensions(sceneKey);
  $: isGameRoute = $location === '/' || $location === '/game' || $location === '';
  $: visible = Boolean(sceneDims && $CurrentApp === DEFAULT_APP && isGameRoute);

  $: maxDim = viewportW < 500 ? Math.min(96, MINIMAP_SIZE) : MINIMAP_SIZE;
  $: mapWidth = sceneDims
    ? sceneDims.sizeX >= sceneDims.sizeY
      ? maxDim
      : Math.max(36, Math.round(maxDim * (sceneDims.sizeX / sceneDims.sizeY)))
    : maxDim;
  $: mapHeight = sceneDims
    ? sceneDims.sizeX >= sceneDims.sizeY
      ? Math.max(36, Math.round(maxDim * (sceneDims.sizeY / sceneDims.sizeX)))
      : maxDim
    : maxDim;

  $: minimapStyle = getMinimapStyle(sceneKey);
  $: effectiveStyle =
    minimapStyle.type === 'image' && imageFailed
      ? minimapStyle.fallback || { type: 'dots' }
      : minimapStyle;

  $: staticMarkers = getStaticMinimapMarkers(sceneKey);
  $: dynamicMarkers = $MinimapMarkers || [];
  $: displayedMarkers = mergeMarkers(staticMarkers, dynamicMarkers);

  $: activePos =
    $LivePlayerPos?.x !== null && $LivePlayerPos?.y !== null
      ? $LivePlayerPos
      : $PlayerPos;

  $: hasPos =
    Boolean(sceneDims) &&
    activePos?.x !== null &&
    activePos?.y !== null &&
    typeof activePos?.x === 'number' &&
    typeof activePos?.y === 'number';

  $: dotXPct = hasPos
    ? clamp(((activePos.x + sceneDims.sizeX / 2) / sceneDims.sizeX) * 100, 0, 100)
    : 50;
  $: dotYPct = hasPos
    ? clamp(((sceneDims.sizeY / 2 - activePos.y) / sceneDims.sizeY) * 100, 0, 100)
    : 50;

  $: zoom = $PlayerZoom || DEFAULT_ZOOM;
  $: rectWPct = sceneDims
    ? Math.min(100, (viewportW / zoom / sceneDims.sizeX) * 100)
    : 20;
  $: rectHPct = sceneDims
    ? Math.min(100, (viewportH / zoom / sceneDims.sizeY) * 100)
    : 20;

  $: canZoomOut = zoom > ZOOM_MIN + 0.001;
  $: canZoomIn = zoom < ZOOM_MAX - 0.001;

  function navigateFromEvent(event) {
    if (!sceneDims || !surfaceEl) return;
    const rect = surfaceEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const u = (event.clientX - rect.left) / rect.width;
    const v = (event.clientY - rect.top) / rect.height;
    Move.moveToNormalizedPoint(u, v);
  }

  function handleMapPointerDown(event) {
    lastPointerDownAt = Date.now();
    navigateFromEvent(event);
  }

  function handleMapClick(event) {
    if (Date.now() - lastPointerDownAt < 400) return;
    navigateFromEvent(event);
  }
</script>

{#if visible}
  <div
    class="minimap-hud"
    style="top: {MINIMAP_MARGIN}px; right: {MINIMAP_MARGIN}px;"
  >
    <button
      type="button"
      class="minimap-box"
      style="width: {mapWidth}px; height: {mapHeight}px;"
      aria-label="Minimap - click or tap to move"
      on:pointerdown|stopPropagation={handleMapPointerDown}
      on:click|stopPropagation={handleMapClick}
    >
      <div class="minimap-surface" bind:this={surfaceEl}>
        {#key sceneKey}
          {#if effectiveStyle.type === 'image'}
            <img
              class="minimap-bg"
              src={effectiveStyle.src}
              alt=""
              draggable="false"
              on:error={() => {
                imageFailed = true;
              }}
            />
          {:else if effectiveStyle.type === 'gradient'}
            <div
              class="minimap-bg"
              style="background: linear-gradient(to bottom, {effectiveStyle.from}, {effectiveStyle.to});"
            />
          {:else}
            <div class="minimap-bg minimap-dots" />
          {/if}
        {/key}

        {#each displayedMarkers as marker, i (`${marker.kind}:${marker.u}:${marker.v}:${i}`)}
          <div
            class="map-marker map-marker--{marker.kind}"
            style="left: {clamp(marker.u * 100, 0, 100)}%; top: {clamp(marker.v * 100, 0, 100)}%;"
          />
        {/each}

        {#if hasPos}
          <div
            class="viewport-rect"
            style="left: {dotXPct}%; top: {dotYPct}%; width: {rectWPct}%; height: {rectHPct}%;"
          />
          <div
            class="player-dot"
            style="left: {dotXPct}%; top: {dotYPct}%;"
          />
        {/if}
      </div>
    </button>

    <div
      class="zoom-controls"
      on:pointerdown|stopPropagation={() => {}}
    >
      <button
        type="button"
        class="zoom-btn"
        aria-label="Zoom out"
        disabled={!canZoomOut}
        on:click|stopPropagation={() => PlayerZoom.out()}
      >
        <img src="/assets/SHB/svg/AW-icon-minus.svg" alt="Zoom out" />
      </button>
      <button
        type="button"
        class="zoom-btn"
        aria-label="Reset zoom"
        on:click|stopPropagation={() => PlayerZoom.reset()}
      >
        <img src="/assets/SHB/svg/AW-icon-zoom-reset.svg" alt="Reset zoom" />
      </button>
      <button
        type="button"
        class="zoom-btn"
        aria-label="Zoom in"
        disabled={!canZoomIn}
        on:click|stopPropagation={() => PlayerZoom.in()}
      >
        <img src="/assets/SHB/svg/AW-icon-plus.svg" alt="Zoom in" />
      </button>
    </div>
  </div>
{/if}

<style>
  .minimap-hud {
    position: fixed;
    z-index: 8;
    display: flex;
    flex-direction: column;
    align-items: center;
    pointer-events: none;
    user-select: none;
    -webkit-user-select: none;
  }

  .minimap-box {
    position: relative;
    pointer-events: auto;
    overflow: hidden;
    padding: 0;
    margin: 0;
    border: 2px solid #7300ed;
    border-radius: 12px;
    background-color: #ffffff;
    box-shadow: 4px 4px 0px #7300ed;
    cursor: pointer;
    touch-action: none;
    display: block;
  }

  .minimap-box:focus-visible {
    outline: 2px solid #ff2222;
    outline-offset: 2px;
  }

  .minimap-surface {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }

  .minimap-bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: fill;
    pointer-events: none;
    display: block;
  }

  .minimap-dots {
    background-color: #ffffff;
    background-image: radial-gradient(#7300ed 1.25px, transparent 1.25px);
    background-size: 8px 8px;
  }

  .map-marker {
    position: absolute;
    transform: translate(-50%, -50%);
    pointer-events: none;
    box-sizing: border-box;
  }

  .map-marker--portal {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background-color: rgba(115, 0, 237, 0.85);
    border: 1.5px solid #ffffff;
    box-shadow: 0 0 2px rgba(0, 0, 0, 0.45);
  }

  .map-marker--house {
    width: 7px;
    height: 7px;
    border-radius: 1.5px;
    background-color: #ffb800;
    border: 1px solid #7a4200;
    box-shadow: 0 0 2px rgba(0, 0, 0, 0.35);
  }

  .map-marker--art {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background-color: rgba(217, 70, 239, 0.85);
    border: 1px solid rgba(255, 255, 255, 0.9);
  }

  .viewport-rect {
    position: absolute;
    transform: translate(-50%, -50%);
    border: 2px solid #ff2222;
    background: rgba(255, 0, 0, 0.14);
    box-sizing: border-box;
    pointer-events: none;
  }

  .player-dot {
    position: absolute;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background-color: #ff1e1e;
    border: 1.5px solid #ffffff;
    box-shadow: 0 0 4px rgba(255, 0, 0, 0.8);
    transform: translate(-50%, -50%);
    pointer-events: none;
    animation: minimapPulse 1.6s ease-in-out infinite;
  }

  @keyframes minimapPulse {
    0%, 100% {
      transform: translate(-50%, -50%) scale(0.85);
      opacity: 0.85;
    }
    50% {
      transform: translate(-50%, -50%) scale(1.25);
      opacity: 1;
    }
  }

  .zoom-controls {
    pointer-events: auto;
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: center;
    gap: 5px;
    margin-top: 8px;
  }

  .zoom-btn {
    width: 34px;
    height: 34px;
    padding: 0;
    margin: 0;
    border: 2px solid #7300ed;
    border-radius: 50%;
    background-color: #ffffff;
    box-shadow: 2px 2px 0px #7300ed;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    touch-action: manipulation;
  }

  .zoom-btn:active:not(:disabled) {
    transform: scale(1.06);
  }

  .zoom-btn:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .zoom-btn img {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    pointer-events: none;
    display: block;
  }

  @media (max-width: 499px) {
    .zoom-btn {
      width: 30px;
      height: 30px;
    }
  }
</style>
