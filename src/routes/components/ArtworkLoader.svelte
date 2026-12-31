<script>
  /**
 * @file ArtworkLoader.svelte
 * @author Lindsey, Maarten
 *
 *  What is this file for?
 *  ======================
 *  ArtworkLoader.svelte is used in the itemsBar to load artworks
 *  it opens the artwork in the drawing app, but now there is no on:clicked handler
 *
 *  Opening is handled in the parent component with the on:clickCell="{goTo}" method
 *  (handling the clicked event from Previewer component)
 *  these components names should be changed because they are confusion and nondescriptive
 *
 *  It is used in the frieds, liked, profile page
 */
  import { onMount, onDestroy, createEventDispatcher } from 'svelte';
  import Navigation from '../game/helpers/Navigation';
  import { STOPMOTION_FPS } from '../../constants';
  import { homeElement_Selected } from '../../storage';
  import { writable } from 'svelte/store';
  import { activeDeleteButtonId } from '../../storage';

  // sends a custom event to the parent component (EditHome.svelte) delete event
  const dispatch = createEventDispatcher(); 

  export let row = null;
  export let artClickable = true;
  export let deleteIcon = false;  
  export let previewSize = 75;
  export let duplicateIcon = false;
  export let animateStopmotion = true;

  let image;
  let frame = 0;
  let interval;
  let artworkUrl;
  let deleteCheck = false;
  let deleteButton; // check if delete button is clicked

  let isStopmotion = false;
  let frameCount = 1;

  // Generate a unique ID for this instance
  const instanceId = Math.random().toString(36).substr(2, 9);

  // Subscribe to the store
  let currentActiveId;
  const unsubscribeActiveDeleteButtonId = activeDeleteButtonId.subscribe(value => {
    if (value !== instanceId && deleteCheck) {
      // Reset this instance's deleteCheck if another button becomes active
      deleteCheck = false;
    }
    currentActiveId = value;
  });

  function resetStopmotion() {
    clearInterval(interval);
    interval = null;
    frame = 0;
    frameCount = 1;
    isStopmotion = false;
    if (image) {
      image.style.transform = '';
    }
  }

  function updateStopmotionAnimation() {
    clearInterval(interval);
    interval = null;

    if (!image || !image.naturalWidth || !image.naturalHeight) {
      isStopmotion = false;
      frameCount = 1;
      frame = 0;
      if (image) {
        image.style.transform = '';
      }
      return;
    }

    isStopmotion = image.naturalWidth > image.naturalHeight;

    if (isStopmotion) {
      frameCount = Math.max(1, Math.floor(image.naturalWidth / image.naturalHeight));
      frame = 0;
      image.style.transform = 'translateX(0)';
      if (animateStopmotion && frameCount > 1) {
        interval = setInterval(() => {
          if (!image) {
            clearInterval(interval);
            interval = null;
            return;
          }
          frame = (frame + 1) % frameCount;
          image.style.transform = `translateX(-${(frame * 100) / frameCount}%)`;
        }, 1000 / STOPMOTION_FPS);
      }
    } else {
      frameCount = 1;
      frame = 0;
      image.style.transform = '';
    }
  }

  let prevArtworkUrl = null;
  $: {
    if (row) {
      if (row.user) {
        artworkUrl = row.user.url;
      } else if (row.value && row.value.previewUrl) {
        artworkUrl = row.value.previewUrl;
      } else if (row.img) {
        artworkUrl = row.img;
      } else {
        artworkUrl = null;
      }
    } else {
      artworkUrl = null;
    }

    if (artworkUrl !== prevArtworkUrl) {
      prevArtworkUrl = artworkUrl;
      resetStopmotion();
    }
  }

  $: if (image && image.complete && image.naturalWidth > 0) {
    void animateStopmotion;
    updateStopmotionAnimation();
  }

  onMount(() => {
    // for cancelling delete
    window.addEventListener('click', handleClickOutsideDeleteButton);
  });

  onDestroy(() => {
    clearInterval(interval);
    interval = null;
    unsubscribeActiveDeleteButtonId();
    window.removeEventListener('click', handleClickOutsideDeleteButton);
    // Clean up if this was the active delete button
    if (currentActiveId === instanceId) {
      activeDeleteButtonId.set(null);
    }
  });


  function handleClickOutsideDeleteButton(event) {
    // Reset all delete checks when clicking outside
    if (!deleteButton?.contains(event.target)) {
      deleteCheck = false;
      activeDeleteButtonId.set(null);
    }
  }


  function handleOpenArtwork() {
    console.log('handleOpenArtwork row', row);

    dispatch('artClicked', row);

    if (row.collection === 'homeElement') {
      // we want to make this selected in editHome menu
      // and Phaser
      homeElement_Selected.set(row);
    }
    if (!artClickable) return;
    // checks if we clicked 'voorbeeld' cell and if it has a value
    // opens the artwork with the appropriate app
    if (typeof row === 'undefined' || row === null) return;

    if (row.value) {
      // case: from self
      Navigation.openApp(row.collection, {
        userId: row.user_id,
        key: row.key,
      });
    } else if (row.key) {
      artClickable = false;
      //case: art from others, open in drawing but without editing
      //! not working reliably, so off for now
      // push(
      //   `/${row.collection}?userId=${row.userId}&key=${row.key}`,
      // );
    }
  }

  function handleDelete(event) {
    event.stopPropagation();  // Prevent the click from triggering handleOpenArtwork
    
    if (deleteCheck) {
      dispatch('deleteArtworkInContext', row);
      activeDeleteButtonId.set(null);
    } else {
      deleteCheck = true;
      activeDeleteButtonId.set(instanceId);
    }
  }

  function handleDuplicate() {
    event.stopPropagation();  // Prevent the click from triggering handleOpenArtwork
    dispatch('duplicateArtworkInContext', row);
    console.log('handleDuplicate row', row);
  }

  function handleImageLoad() {
    updateStopmotionAnimation();
  }
</script>

{#if artworkUrl}
  <div class="artwork-container">
    {#if artClickable}
      <button 
        class="artPreview clickable" 
        on:click="{handleOpenArtwork}" 
        style="--avatar-size: {previewSize}px;"
      >
        <img 
          bind:this="{image}" 
          src="{artworkUrl}" 
          alt="artwork" 
          class:stopmotion={isStopmotion} 
          style="--frame-count: {frameCount};" 
          on:load={handleImageLoad}
        />
      </button>
    {:else}
      <div 
        class="artPreview" 
        style="--avatar-size: {previewSize}px;"
      >
        <img 
          bind:this="{image}" 
          src="{artworkUrl}" 
          alt="artwork" 
          class:stopmotion={isStopmotion} 
          style="--frame-count: {frameCount};" 
          on:load={handleImageLoad}
        />
      </div>
    {/if}
    <div class="artwork-actions">
      {#if duplicateIcon}
      <button class="icon duplicate-button" on:click={handleDuplicate}>
        <img alt="duplicate HomeElement" src="/assets/SHB/svg/AW-icon-copy.svg" />
      </button>
      {/if}
      {#if deleteIcon}
        <button bind:this={deleteButton} class="icon delete-button" on:click={handleDelete}>
          {#if deleteCheck}
            <img alt="delete intent" src="/assets/SHB/svg/AW-icon-trash.svg" />
          {:else}
            <img alt="delete for sure" src="/assets/SHB/svg/AW-icon-cross.svg" />
          {/if}
        </button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .artwork-container {
    display: flex;
    align-items: center;
  }
  .artPreview {
    height: var(--avatar-size);
    width: var(--avatar-size);
    overflow: hidden;
    position: relative;
    border: none;
    border-radius: 0;
  }
  .clickable {
    cursor: pointer;
  }
  .clickable:hover {
    opacity: 0.75;
  }
  .artPreview > img {
    height: 100%;
    width: 100%;
    object-fit: cover;
  }
  .artPreview > img.stopmotion {
    width: calc(100% * var(--frame-count, 1));
    height: 100%;
    max-width: none;
    position: absolute;
    left: 0;
    top: 0;
  }
  .artwork-actions {
    display: flex;
    flex-direction: row;
    align-items: center;
    margin-left: 10px; /* Add some space between the image and actions */
  }
  .icon {
    background-color: transparent;
    border: none;
    cursor: pointer;
    padding: 0;
    width: 30px;
    height: 30px;
    margin-left: 5px;
  }
  .delete-button {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .icon img {
    width: 100%;
    height: 100%;
  }
  .icon:hover {
    opacity: 0.8;
  }
</style>
