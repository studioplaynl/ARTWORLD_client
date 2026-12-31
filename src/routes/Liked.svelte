<script>
  import { onDestroy } from 'svelte';
  import { Liked } from '../storage';
  import Navigation from './game/helpers/Navigation';
  import ArtworkLoader from './components/ArtworkLoader.svelte';
  import ToggleLikeButton from './components/ToggleLikeButton.svelte';
  import { convertImage } from '../helpers/nakamaHelpers';
  import {
    DEFAULT_PREVIEW_HEIGHT,
    STOPMOTION_MAX_FRAMES,
  } from '../constants';
  import { returnPartsOfArtUrl } from './game/helpers/UrlHelpers';
  import { dlog } from '../helpers/debugLog';

  let images = [];
  let lastSignature = null;
  let loadRequestId = 0;
  let destroyed = false;
  const convertedUrlCache = new Map();

  onDestroy(() => {
    destroyed = true;
  });

  async function loadLikedImages(likedList) {
    const requestId = ++loadRequestId;
    const items = Array.isArray(likedList) ? likedList : [];

    if (items.length === 0) {
      images = [];
      return;
    }

    const results = await Promise.all(
      items.map(async (liked) => {
        const url = liked?.value?.url;
        if (!url) return null;

        try {
          let img = convertedUrlCache.get(url);
          if (!img) {
            img = await convertImage(
              url,
              DEFAULT_PREVIEW_HEIGHT,
              DEFAULT_PREVIEW_HEIGHT * STOPMOTION_MAX_FRAMES,
            );
            if (img) {
              convertedUrlCache.set(url, img);
            }
          }

          if (!img) return null;

          return {
            key: liked.key,
            img,
            url,
            collection: liked.value.collection,
            likedValue: liked.value,
          };
        } catch (err) {
          dlog('Failed to load liked artwork preview:', url, err);
          return null;
        }
      }),
    );

    if (destroyed || requestId !== loadRequestId) return;
    images = results.filter(Boolean);
  }

  $: {
    const items = Array.isArray($Liked) ? $Liked : [];
    const signature = items
      .map((item) => `${item?.key || ''}:${item?.value?.url || ''}`)
      .join('|');
    if (signature !== lastSignature) {
      lastSignature = signature;
      loadLikedImages(items);
    }
  }

  async function handleArtworkClick(row) {
    const likedArtUrl = row?.url;
    if (!likedArtUrl) return;

    const parts = returnPartsOfArtUrl(likedArtUrl);
    if (parts === null) return;

    try {
      const { userId } = parts;
      await Navigation.goToUserHouseExterior(userId);
    } catch (err) {
      dlog('Failed to navigate to liked artwork home:', err);
    }
  }
</script>

<div class="liked-container">
  {#each images as artwork (artwork.key || artwork.url)}
    <div class="artwork-row">
      <button
        type="button"
        class="artwork-preview"
        on:click={() => handleArtworkClick(artwork)}
      >
        <ArtworkLoader
          row={artwork}
          artClickable={false}
        />
      </button>

      <ToggleLikeButton row={artwork} />
    </div>
  {/each}
</div>

<style>
  .liked-container {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .artwork-row {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 0.5rem;
    border: 2px solid lightgrey;
    border-radius: 10px;
  }

  .artwork-preview {
    flex-grow: 1;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    text-align: left;
  }

  .artwork-preview:focus {
    outline: 2px solid #7300ed;
    outline-offset: -2px;
  }
</style>
