<script>
  import { dlog } from '../../helpers/debugLog';
  import { Liked } from '../../storage';
  import { returnPartsOfArtUrl } from '../game/helpers/UrlHelpers';

  export let liked = false;
  export let row = null;
  export const col = null;
  let showConfirm = false;
  let busy = false;

  function getArtKey(item) {
    if (!item) return null;
    if (item.key) return item.key;
    const url = item.url || item.value?.url;
    if (!url) return null;
    return returnPartsOfArtUrl(url)?.artKey || null;
  }

  function buildLikePayload(item, key) {
    if (item?.likedValue) {
      return { ...item.likedValue };
    }
    const url = item?.url || item?.value?.url;
    const parts = url ? returnPartsOfArtUrl(url) : null;
    return {
      user_id: item?.user_id || item?.value?.user_id || parts?.userId || '',
      collection: item?.collection || item?.value?.collection || parts?.artType || '',
      key,
      version: item?.version ?? item?.value?.version ?? 0,
      url: url || '',
    };
  }

  $: artKey = getArtKey(row);
  $: liked = artKey
    ? Array.isArray($Liked) && $Liked.some((item) => item?.key === artKey)
    : false;
  $: if (!liked) {
    showConfirm = false;
  }

  async function toggleLike() {
    if (busy || !artKey) return;
    if (liked) {
      showConfirm = true; // if it was liked, show confirmation on click
    } else {
      busy = true;
      try {
        await Liked.create(artKey, buildLikePayload(row, artKey));
      } catch (err) {
        dlog('like event error', artKey, err);
      } finally {
        busy = false;
      }
    }
  }

  async function confirmUnlike() {
    if (busy || !artKey) return;
    busy = true;
    showConfirm = false;
    try {
      dlog('unlike event', artKey);
      await Liked.delete(artKey);
    } catch (err) {
      dlog('unlike event error', artKey, err);
    } finally {
      busy = false;
    }
  }

  function cancel() {
    showConfirm = false;
  }
</script>

<!-- Actual Like/Unlike Button -->
<div class="button-grid">
  {#if !showConfirm}
    <button
      type="button"
      class="full-grid clean-button"
      disabled={busy || !artKey}
      aria-pressed={liked}
      on:click={toggleLike}
    >
      {#if liked}
        <img class="clean-button" src="assets/SHB/svg/AW-icon-heart-full-red.svg" alt="Liked" />
      {:else}
        <img class="clean-button" src="assets/SHB/svg/AW-icon-heart.svg" alt="Not liked" />
      {/if}
    </button>
  {:else}
    <img class="full-grid clean-button" src="assets/SHB/svg/AW-icon-heart.svg" alt="Unlike confirmation" />
    <button type="button" on:click={confirmUnlike} disabled={busy} class="small-button">
      <img class="small-button" src="/assets/SHB/svg/AW-icon-check.svg" alt="Confirm" />
    </button>
    <button type="button" on:click={cancel} disabled={busy} class="small-button">
      <img class="small-button" src="/assets/SHB/svg/AW-icon-cross.svg" alt="Cancel" />
    </button>
  {/if}
</div>


<style>
.clean-button{
    background-color: white;
    height: 50px;
    width: auto;
}

.small-button{
    background-color: white;
    height: 40px;
    width: auto;
}

.button-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-template-rows: 1fr 1fr;
    align-items: center;       /* Vertical alignment */
    justify-items: flex-start;     /* Horizontal alignment */
}

.full-grid {
    grid-column: 1 / span 2;
    grid-row: 1 / span 2;
}
</style>


