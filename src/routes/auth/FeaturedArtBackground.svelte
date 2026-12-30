<script>
  import { onMount, onDestroy } from 'svelte';
  import { STOPMOTION_FPS } from '../../constants';

  const TOTAL_ART_CARDS = 14;

  let tiles = [];
  let animTick = 0;
  let animInterval;
  let destroyed = false;
  let controller;

  function shuffle(list) {
    const arr = [...list];
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function parseItems(data) {
    if (Array.isArray(data)) return data;
    if (data && typeof data.payload === 'string') {
      try {
        const parsed = JSON.parse(data.payload);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        return [];
      }
    }
    return [];
  }

  function buildSlots(items) {
    if (items.length === 0) return [];
    const pool = shuffle(items);
    const result = [];
    for (let idx = 0; idx < TOTAL_ART_CARDS; idx += 1) {
      const item = pool[idx % pool.length];
      result.push({
        id: `${idx}-${item.collection || 'art'}`,
        url: item.url,
        loaded: false,
        failed: false,
        isSpritesheet: false,
        frameCount: 1,
        offset: idx,
      });
    }
    return result;
  }

  function handleLoad(index, event) {
    if (destroyed) return;
    const img = event.currentTarget;
    const isSpritesheet =
      img &&
      img.naturalWidth > 0 &&
      img.naturalHeight > 0 &&
      img.naturalWidth > img.naturalHeight * 1.3;
    const frameCount = isSpritesheet
      ? Math.max(1, Math.round(img.naturalWidth / img.naturalHeight))
      : 1;

    tiles = tiles.map((tile, i) =>
      i === index ? { ...tile, loaded: true, isSpritesheet, frameCount } : tile,
    );
  }

  function handleError(index) {
    if (destroyed) return;
    tiles = tiles.map((tile, i) =>
      i === index ? { ...tile, failed: true } : tile,
    );
  }

  onMount(async () => {
    animInterval = setInterval(() => {
      animTick += 1;
    }, 1000 / STOPMOTION_FPS);

    controller = new AbortController();
    try {
      const response = await fetch('/api/featured-art', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok || destroyed) return;

      const data = await response.json();
      if (destroyed) return;

      const items = parseItems(data).filter(
        (item) => item && typeof item.url === 'string' && item.url.length > 0,
      );

      tiles = buildSlots(items);
    } catch {
      // Silently fall back to the dotted CSS background on <main>
    }
  });

  onDestroy(() => {
    destroyed = true;
    clearInterval(animInterval);
    if (controller) controller.abort();
  });
</script>

<div class="art-stage">
  <div class="card-grid">
    <div class="login-cell">
      <slot />
    </div>

    {#each tiles as tile, i (tile.id)}
      <div
        class="art-card"
        class:loaded={tile.loaded && !tile.failed}
        aria-hidden="true"
      >
        {#if !tile.failed}
          <img
            src={tile.url}
            alt=""
            aria-hidden="true"
            decoding="async"
            class:spritesheet={tile.isSpritesheet}
            style={tile.isSpritesheet
              ? `--frames: ${tile.frameCount}; --frame: ${(animTick + tile.offset) % tile.frameCount};`
              : ''}
            on:load={(e) => handleLoad(i, e)}
            on:error={() => handleError(i)}
          />
        {/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .art-stage {
    --card-size: min(360px, 84vw);
    --card-gap: 20px;
    position: fixed;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .card-grid {
    display: grid;
    gap: var(--card-gap);
    flex-shrink: 0;
    /* Default / landscape: 5 columns x 3 rows (15 cells = 14 art + 1 center login) */
    grid-template-columns: repeat(5, var(--card-size));
    grid-template-rows: repeat(3, var(--card-size));
  }

  .login-cell {
    grid-column: 3;
    grid-row: 2;
    position: relative;
    z-index: 2;
    width: var(--card-size);
    height: var(--card-size);
  }

  /* Portrait: rotate the 5x3 grid to 3 columns x 5 rows (6 top, 1 left, 1 right, 6 bottom) */
  @media (orientation: portrait) {
    .card-grid {
      grid-template-columns: repeat(3, var(--card-size));
      grid-template-rows: repeat(5, var(--card-size));
    }

    .login-cell {
      grid-column: 2;
      grid-row: 3;
    }
  }

  .art-card {
    box-sizing: border-box;
    position: relative;
    width: var(--card-size);
    height: var(--card-size);
    overflow: hidden;
    border-radius: 20px;
    background: rgba(255, 255, 255, 0.85);
    border: 2px solid rgba(115, 0, 235, 0.14);
    box-shadow: 0 6px 20px rgba(115, 0, 235, 0.06);
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.4s ease-in-out;
  }

  .art-card.loaded {
    opacity: 0.6;
  }

  .art-card img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    user-select: none;
  }

  .art-card img.spritesheet {
    position: absolute;
    top: 0;
    left: 0;
    height: 100%;
    width: calc(var(--frames, 1) * 100%);
    max-width: none;
    object-fit: fill;
    transform: translateX(calc(-100% * var(--frame, 0) / var(--frames, 1)));
  }

  @media (max-width: 640px) {
    .art-stage {
      --card-size: min(348px, 88vw);
      --card-gap: 14px;
    }
  }
</style>
