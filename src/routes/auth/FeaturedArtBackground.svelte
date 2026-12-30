<script>
  import { onMount, onDestroy } from 'svelte';
  import { STOPMOTION_FPS } from '../../constants';

  const TOTAL_ART_CARDS = 14;
  const CACHE_STORAGE_KEY = 'artworld_featured_art_v1';
  const WARMUP_RETRY_DELAYS_MS = [2500, 6000];

  let tiles = [];
  let fallbackQueue = [];
  let animTick = 0;
  let animInterval;
  let retryTimer;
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

  function isMultiFrame(collection) {
    return collection === 'stopmotion' || collection === 'animalchallenge';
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

  function readCachedItems() {
    try {
      const raw = localStorage.getItem(CACHE_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item) => item && typeof item.url === 'string' && item.url.length > 0,
      );
    } catch {
      return [];
    }
  }

  function writeCachedItems(items) {
    try {
      localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }

  function applyItems(items) {
    if (items.length === 0) return;

    const pool = shuffle(items);
    const chosen = [];
    for (let idx = 0; idx < TOTAL_ART_CARDS; idx += 1) {
      const item = pool[idx % pool.length];
      chosen.push({
        id: `${idx}-${item.url}`,
        url: item.url,
        collection: item.collection || 'drawing',
        highPriority: !isMultiFrame(item.collection) && idx < 8,
        loaded: false,
        failed: false,
        isSpritesheet: false,
        frameCount: 1,
        offset: idx,
        retries: 0,
      });
    }

    // Extra items beyond the 14 visible slots act as instant error fallbacks
    fallbackQueue = pool.slice(TOTAL_ART_CARDS);
    tiles = chosen;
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
    const current = tiles[index];
    if (!current) return;

    // Try swapping in an unused fallback item so the grid stays completely filled
    if (fallbackQueue.length > 0 && current.retries < 3) {
      const replacement = fallbackQueue.shift();
      tiles = tiles.map((tile, i) =>
        i === index
          ? {
              ...tile,
              id: `${index}-${replacement.url}-${tile.retries + 1}`,
              url: replacement.url,
              collection: replacement.collection || 'drawing',
              loaded: false,
              failed: false,
              isSpritesheet: false,
              frameCount: 1,
              retries: tile.retries + 1,
            }
          : tile,
      );
      return;
    }

    // Last resort: reuse a tile that already loaded cleanly so no blank hole remains
    const healthy = tiles.find(
      (t, i) => i !== index && t.loaded && !t.failed && t.url !== current.url,
    );
    if (healthy && current.retries < 3) {
      tiles = tiles.map((tile, i) =>
        i === index
          ? {
              ...tile,
              id: `${index}-fallback-${healthy.url}-${tile.retries + 1}`,
              url: healthy.url,
              collection: healthy.collection,
              loaded: false,
              failed: false,
              isSpritesheet: false,
              frameCount: 1,
              retries: tile.retries + 1,
            }
          : tile,
      );
      return;
    }

    tiles = tiles.map((tile, i) =>
      i === index ? { ...tile, failed: true } : tile,
    );
  }

  async function fetchFeaturedArt(retryIdx = 0) {
    if (destroyed) return;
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

      if (items.length > 0) {
        writeCachedItems(items);
        // If we haven't rendered anything yet (or cached URLs are stale), apply fresh items
        const currentUrls = new Set(tiles.map((t) => t.url));
        const freshUrls = new Set(items.map((item) => item.url));
        const hasStaleOrEmpty =
          tiles.length === 0 ||
          tiles.some((t) => t.failed || !freshUrls.has(t.url)) ||
          (currentUrls.size < TOTAL_ART_CARDS && freshUrls.size > currentUrls.size);
        if (hasStaleOrEmpty) {
          applyItems(items);
        }
      } else if (retryIdx < WARMUP_RETRY_DELAYS_MS.length) {
        // First-ever server warmup: retry briefly until background sync populates disk cache
        retryTimer = setTimeout(() => {
          fetchFeaturedArt(retryIdx + 1);
        }, WARMUP_RETRY_DELAYS_MS[retryIdx]);
      }
    } catch {
      // Silently fall back to cached tiles or the dotted CSS background on <main>
    }
  }

  onMount(() => {
    animInterval = setInterval(() => {
      animTick += 1;
    }, 1000 / STOPMOTION_FPS);

    // Paint immediately from previous visit's cached manifest while revalidating in background
    const cached = readCachedItems();
    if (cached.length > 0) {
      applyItems(cached);
    }

    fetchFeaturedArt(0);
  });

  onDestroy(() => {
    destroyed = true;
    clearInterval(animInterval);
    clearTimeout(retryTimer);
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
            fetchpriority={tile.highPriority ? 'high' : 'auto'}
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
    --login-size: min(360px, 84vw);
    --art-size: var(--login-size);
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
    grid-template-columns: repeat(5, var(--art-size));
    grid-template-rows: repeat(3, var(--art-size));
  }

  .login-cell {
    grid-column: 3;
    grid-row: 2;
    position: relative;
    z-index: 2;
    width: var(--login-size);
    height: var(--login-size);
  }

  /* Portrait (tablet/desktop): rotate the 5x3 grid to 3 columns x 5 rows */
  @media (orientation: portrait) {
    .card-grid {
      grid-template-columns: repeat(3, var(--art-size));
      grid-template-rows: repeat(5, var(--art-size));
    }

    .login-cell {
      grid-column: 2;
      grid-row: 3;
    }
  }

  .art-card {
    box-sizing: border-box;
    position: relative;
    width: var(--art-size);
    height: var(--art-size);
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

  /* Small screens (portrait): 2 quarter-size previews above and 2 below the login card */
  @media (max-width: 640px) and (orientation: portrait) {
    .art-stage {
      --card-gap: 14px;
      --login-size: min(348px, 88vw);
      --art-size: min(
        calc((var(--login-size) - var(--card-gap)) / 2),
        calc((100dvh - var(--login-size) - 4 * var(--card-gap)) / 2)
      );
    }

    .card-grid {
      grid-template-columns: repeat(2, var(--art-size));
      grid-template-rows: var(--art-size) var(--login-size) var(--art-size);
      justify-items: center;
    }

    .login-cell {
      grid-column: 1 / -1;
      grid-row: 2;
    }

    .art-card:nth-child(n + 6) {
      display: none;
    }
  }

  /* Small screens (landscape): 2 quarter-size previews left and 2 right of the login card */
  @media (max-width: 960px) and (max-height: 540px) and (orientation: landscape),
    (max-width: 640px) and (orientation: landscape) {
    .art-stage {
      --card-gap: 12px;
      --login-size: min(348px, 88dvh, 46vw);
      --art-size: calc((var(--login-size) - var(--card-gap)) / 2);
    }

    .card-grid {
      grid-template-columns: var(--art-size) var(--login-size) var(--art-size);
      grid-template-rows: repeat(2, var(--art-size));
    }

    .login-cell {
      grid-column: 2;
      grid-row: 1 / -1;
    }

    .art-card:nth-child(n + 6) {
      display: none;
    }
  }
</style>
