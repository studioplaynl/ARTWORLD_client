<script>
  import { onMount, tick } from 'svelte';
  import Drawing from './DrawingApp.svelte';
  import {
    STOPMOTION_MAX_FRAMES,
    STOPMOTION_FPS,
  } from '../../constants';

  export let file;
  export let data;
  export let changes;
  export let displayName;

  export let drawing = null;
  let frames = 1;
  let currentFrame = 1;
  let frameList;
  let listHeight;
  $: if (frameList && listHeight && currentFrame && frames) {
    tick().then(() => frameList?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' }));
  }
  let framesArray = [];
  let playPreviewInterval = null;

  let enableOnionSkinning = false;
  $: enableEditor = playPreviewInterval === null;

  export const saveHandler = async () => {
    if (drawing) {
      return drawing.saveHandler();
    }
  };

  onMount(() => {
    // Initialize first frame with empty canvas
    if (drawing) {
      framesArray[0] = drawing.getEmptyFrameData();
    }
  });

  function switchFrame(frameNumber) {
    currentFrame = frameNumber;
  }

  function addFrame() {
    if (drawing) {
      // Save current frame before adding new one
      drawing.putDrawingCanvasIntoFramesArray(currentFrame);
      
      // Add empty frame
      const emptyFrameData = drawing.getEmptyFrameData();
      framesArray[frames] = emptyFrameData;
      
      if (frames < STOPMOTION_MAX_FRAMES) {
        frames++;
        currentFrame = frames;
      }
    }
  }

  function deleteFrame(deleteableFrame) {
    const deleteframe = deleteableFrame - 1;
    
    if (deleteframe >= 0 && deleteframe < framesArray.length) {
      framesArray.splice(deleteframe, 1);
      framesArray = [...framesArray]; // Trigger reactivity
      
      // update drawingCanvas with currentFrame
      drawing.getImageFromFramesArray(currentFrame - 1);
    }

    onFrameContentDeleted();
    // Only increment changes if we're working with a loaded file
    if (file.loaded) {
      changes = Math.max(0, changes + 1);
    }
  }

  function toggleOnionSkinning() {
    enableOnionSkinning = !enableOnionSkinning;
  }

  function togglePlayPreview() {
    if (playPreviewInterval) {
      clearInterval(playPreviewInterval);
      playPreviewInterval = null;
    } else {
      playPreviewInterval = setInterval(() => {
        if (currentFrame === frames) currentFrame = 1;
        else {
          currentFrame = Math.min(frames, currentFrame + 1);
        }
      }, 1000 / STOPMOTION_FPS);
    }
  }

  function onClearCanvas() {
    currentFrame = 1;
    frames = 1;
    if (drawing) {
    drawing.putDrawingCanvasIntoFramesArray(1);
  }
  }

  function onFrameContentDeleted() {
    frames = Math.max(1, frames - 1);
    if (currentFrame > frames) currentFrame = frames;
  }
  

</script>

{#if framesArray !== null}
  <Drawing
    bind:this="{drawing}"
    bind:file="{file}"
    bind:data="{data}"
    bind:changes="{changes}"
    bind:currentFrame="{currentFrame}"
    bind:frames="{frames}"
    bind:framesArray="{framesArray}"
    bind:enableEditor="{enableEditor}"
    bind:displayName="{displayName}"
    stopMotion="{true}"
    enableOnionSkinning="{enableOnionSkinning && enableEditor}"
    on:save
    on:frameContentDeleted="{onFrameContentDeleted}"
    on:clearCanvas="{onClearCanvas}"
  >
    <svelte:fragment slot="stopmotion">
    <!-- <slot name="stopmotion"> -->
      <div class="stopmotion__frames">
        <div class="frames-container">
          <div class="frames-controls">
            <button
              type="button"
              id="playPause" class:playing={playPreviewInterval !== null}
              class="stopmotion_button button--play-pause"
              on:click="{() => togglePlayPreview()}"
              on:keydown={(e) => e.key === 'Enter' && togglePlayPreview()}
            >
              {#if playPreviewInterval}
                <img src="assets/SHB/svg/AW-icon-pause.svg" alt="Pause" />
              {:else}
                <img src="assets/SHB/svg/AW-icon-play.svg" alt="Play" />
              {/if}
            </button>

            <button
              type="button"
              on:click="{toggleOnionSkinning}"
              on:keydown={(e) => e.key === 'Enter' && toggleOnionSkinning()}
              class="stopmotion_button button--toggle-onion-skinning status"
              class:status--on="{enableOnionSkinning}"
            >
              <img src="assets/SHB/svg/AW-icon-onion.svg" alt="Hide background" />
            </button>
          </div>
          
          <div class="frames-scroll-container">
            <div class="frames-list" bind:this={frameList} bind:clientHeight={listHeight}>
              {#each Array.from({ length: frames }, (_, i) => i) as index}
                <button 
                  type="button"
                  class="stopmotion__frame {currentFrame === index + 1 ? 'selected' : ''}"
                  on:click={() => switchFrame(index + 1)}
                  on:keydown={(e) => e.key === 'Enter' && switchFrame(index + 1)}
                >
                  {#if framesArray[index]}
                    <div
                      class="stopmotion__frame__background"
                      style="background-image: url({framesArray[index]});"
                    />
                  {/if}
                  <div class="stopmotion__frame__index">
                    {index + 1}
                  </div>
                  {#if currentFrame === index + 1 && frames > 1}
                    <button
                      class="clear-button-styles stopmotion__delete"
                      on:click|stopPropagation={() => {
                        deleteFrame(index + 1);
                      }}
                    >
                      &times;
                    </button>
                  {/if}
                </button>
              {/each}
            </div>

            {#if frames < STOPMOTION_MAX_FRAMES && playPreviewInterval === null}
              <div class="add-frame-container">
                <button
                  type="button"
                  class="stopmotion__frame"
                  on:click={addFrame}
                  on:keydown={(e) => e.key === 'Enter' && addFrame()}
                >
                  <div class="stopmotion__frame__index">+</div>
                </button>
              </div>
            {/if}
          </div>
        </div>
      </div>
    </svelte:fragment>
    <!-- </slot> -->

  </Drawing>
{/if}

<style>

  .frames-container, .frames-controls, .frames-scroll-container, .frames-list {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    min-height: 0;
    width: 100%;
  }
  .frames-container { max-height: calc(var(--paper) - 12px); }
  .frames-controls, .add-frame-container { flex: none; }
  .frames-list {
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-bottom: 4px;
    scrollbar-width: thin;
    touch-action: pan-y;
  }
  .frames-list :global(*) { touch-action: pan-y; }
  .stopmotion_button, .stopmotion__frame {
    position: relative;
    display: grid;
    place-items: center;
    width: var(--frame);
    height: var(--frame);
    flex: none;
    border-radius: 50%;
    cursor: pointer;
    background: white;
    padding: 0;
    margin: 0;
    border: none;
    box-shadow: none;
  }
  .stopmotion_button img { width: 100%; }
  .frames-list .stopmotion__frame { border-radius: 10px; overflow: hidden; }
  .selected, .status--on, .playing { box-shadow: 3px 3px #7300ed; }
  .add-frame-container .stopmotion__frame__index { font-size: calc(var(--frame) * .65); }

  .stopmotion__frame__background {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100% !important;
    background-color: white;
    background-repeat: no-repeat;
    background-position: left top;
    background-size: cover;
  }

  .stopmotion__frame__index {
    font-size: 16px;
    color: #7300eb;
    text-align: center;
    display: inline-block;
    z-index: 1;
  }

  .stopmotion__delete {
    display: block;
    position: absolute;
    z-index: 1;
    top: -3px;
    right: -0;
    border-radius: 50%;
    background-color: gray;
    color: white;
    width: 20px;
    height: 20px;
    line-height: 1;
    font-size: 16px;
    padding-left: 1px;
    padding-bottom: 3px;
  }

  .stopmotion__delete:hover {
    background: red;
  }

</style>
