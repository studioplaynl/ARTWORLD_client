<script>
  import { createEventDispatcher, onDestroy, onMount } from 'svelte';
  import { get } from 'svelte/store';
  import { setLoader } from '../../helpers/nakamaHelpers';
  import { Profile } from '../../session';
  import { IMAGE_BASE_SIZE, STOPMOTION_BASE_SIZE } from '../../constants';
  import {
    hasSpecialCharacter,
    removeSpecialCharacters,
  } from '../../validations';
  import { dlog } from '../../helpers/debugLog';
  import ColorPicker from '../components/ColorPicker.svelte';
  import { FrameEngine } from '../../lib/drawing-engine/FrameEngine';
  import {
    DEFAULT_BRUSH_ID,
    hexToRgb,
  } from '../../lib/drawing-engine/brushPresets';
  import { exportFlipbook } from '../../lib/drawing-engine/flipbookExport';

  export let file; // file is currentFile in the appLoader (synced)
  export let data;
  export let changes;

  // change artwork name
  export let displayName;

  // In order to allow for multi-frames (stopmotion), we need to expose these values
  export let frames = 1;
  export let currentFrame = 1;
  export let stopMotion = false;
  export let framesArray = [];

  // In order to hide editor functions when previewing stopmotion
  export let enableEditor = true;
  export let enableOnionSkinning = false;

  const dispatch = createEventDispatcher();

  let hex = '#000000';
  let prevColor = '#000000';
  let changePrevColor = true;

  let selectedColor = '#000000'; // Store the selected color
  let showConfirmIcons = false; // Control visibility of accept/reject icons
  let confirmIconPosition = { top: '0px', left: '0px', transform: 'translate(-50%, -100%)' };

  let eyeDropper = false;
  let drawingColor = hex;

  let canUndo = false;
  let canRedo = false;

  $: baseSize = stopMotion ? STOPMOTION_BASE_SIZE : IMAGE_BASE_SIZE;

  // remove forbidden characters from displayname reactively
  // but only if the file has done loading
  $: if (file?.loaded || file?.new) {
    if (hasSpecialCharacter(displayName)) {
      displayName = removeSpecialCharacters(displayName);
    }
  }

  $: {
    dlog('changes', changes);
  }

  $: {
    dlog('file: ', file);
  }

  // Window size, canvas size
  let innerHeight = 0;
  let innerWidth = 0;
  let canvasHeight = 0;

  $: controlsHeight = innerWidth > 600 ? `${canvasHeight}px` : 'auto';
  $: controlsWidth = innerWidth <= 600 ? `${canvasHeight}px` : 'auto';

  $: if (innerWidth && innerHeight) {
    const canvasEdge = 16; // Reduced edge spacing

    // Calculate available space considering orientation
    if (window.matchMedia('(orientation: landscape)').matches) {
      // In landscape, use height as the limiting factor
      canvasHeight = Math.min(innerHeight * 0.95, innerWidth * 0.7);
    } else {
      // In portrait, use width as the limiting factor
      canvasHeight = innerWidth * 0.95 - canvasEdge;
    }
  }

  // DOM elements & engine
  let drawingCanvasEl;
  let engine = null;

  let lineWidth = 100;
  let currentTab = 'draw';
  let activeTool = 'draw';
  let showOptionbox = true;
  let selectedBrush = DEFAULT_BRUSH_ID;

  // Logarithmic brush size slider (2..1000)
  const brushSliderMax = 1000;
  const brushSliderMin = 2;
  const brushSliderQuarter = (brushSliderMax - brushSliderMin) * 0.9;
  const brushSliderOffset = brushSliderMin + brushSliderQuarter;

  function updateLineWidth(_value) {
    let value = parseInt(_value, 10);
    if (value <= brushSliderOffset) {
      value =
        Math.round(((value - brushSliderMin) / brushSliderQuarter) * 190) +
        brushSliderMin;
    } else {
      value =
        Math.round(
          ((value - brushSliderOffset) / (brushSliderMax - brushSliderOffset)) *
            800,
        ) + 200;
    }
    return value;
  }

  $: brushWidthLogarithmic = updateLineWidth(lineWidth);

  // Live circular brush-size preview cursor state
  const cursorOpacity = 0.5;
  let cursorVisible = false;
  let cursorX = 0;
  let cursorY = 0;

  $: cursorScale = canvasHeight && baseSize ? canvasHeight / baseSize : 0;
  $: cursorDiameterPx = eyeDropper
    ? Math.max(24, canvasHeight * 0.1)
    : Math.max(2, brushWidthLogarithmic * cursorScale);
  $: cursorFill = (() => {
    if (activeTool === 'erase' && !eyeDropper) {
      return `rgba(255, 255, 255, ${cursorOpacity})`;
    }
    const { r, g, b } = hexToRgb(drawingColor);
    return `rgba(${r}, ${g}, ${b}, ${cursorOpacity})`;
  })();

  function handleSliderInput() {
    if (canvasHeight > 0) {
      cursorX = canvasHeight / 2;
      cursorY = canvasHeight / 2;
      cursorVisible = true;
    }
  }

  // Sync display canvas resolution with responsive container size
  $: if (engine && canvasHeight > 0) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    engine.resize(canvasHeight * dpr, canvasHeight * dpr);
  }

  // Sync onion skinning & interactive mode with engine
  $: if (engine) {
    engine.setOnionSkinning(enableOnionSkinning);
  }

  $: if (engine) {
    engine.setInteractive(enableEditor);
    if (!enableEditor) {
      cursorVisible = false;
    }
  }

  // Sync external currentFrame changes (e.g. play preview) to engine
  $: if (engine && currentFrame !== engine.getCurrentFrame()) {
    engine.switchFrame(currentFrame);
  }

  // Sync brush preset, color, and size reactively to engine
  $: if (engine) {
    const presetId = activeTool === 'erase' ? 'eraser' : selectedBrush;
    engine.setBrush(presetId, {
      color: drawingColor,
      size: brushWidthLogarithmic,
    });
  }

  // Sync eyedropper mode to engine
  $: if (engine) {
    engine.setEyedropperMode(eyeDropper);
  }

  function applyBrush(brushType) {
    if (typeof brushType === 'string') {
      selectedBrush = brushType;
    }
    activeTool = 'draw';
    disableColorPicker();
  }

  onMount(() => {
    setLoader(true);

    const initialBaseSize = stopMotion ? STOPMOTION_BASE_SIZE : IMAGE_BASE_SIZE;

    engine = new FrameEngine({
      displayCanvas: drawingCanvasEl,
      baseSize: initialBaseSize,
      onionSkinning: enableOnionSkinning,
      interactive: enableEditor,
      brush: {
        id: selectedBrush,
        color: drawingColor,
        size: brushWidthLogarithmic,
      },
      onChange: ({ delta }) => {
        changes = Math.max(0, (changes || 0) + delta);
      },
      onThumbnailsChange: (thumbnails) => {
        framesArray = thumbnails;
      },
      onHistoryChange: ({ canUndo: nextCanUndo, canRedo: nextCanRedo }) => {
        canUndo = nextCanUndo;
        canRedo = nextCanRedo;
      },
      onCursorMove: ({ x, y, visible }) => {
        cursorVisible = Boolean(visible && enableEditor);
        if (visible && canvasHeight && baseSize) {
          const scale = canvasHeight / baseSize;
          cursorX = x * scale;
          cursorY = y * scale;
        }
      },
      onEyedropperMove: ({ color }) => {
        hex = color;
        drawingColor = color;
      },
      onEyedropperPick: ({ color, pageX, pageY }) => {
        selectedColor = color;
        hex = color;
        drawingColor = color;

        const windowWidth = window.innerWidth;
        const iconWidth = 150;
        const iconHeight = 50;
        const verticalOffset = 20;

        let left = pageX;
        let top = pageY;

        if (left + iconWidth / 2 > windowWidth) {
          left = windowWidth - iconWidth / 2;
          top -= verticalOffset;
        }
        if (left - iconWidth / 2 < 0) {
          left = iconWidth / 2;
          top -= verticalOffset;
        }
        if (top - iconHeight < 0) {
          confirmIconPosition = {
            top: `${top + 20}px`,
            left: `${left}px`,
            transform: 'translate(-50%, 0)',
          };
        } else {
          confirmIconPosition = {
            top: `${top}px`,
            left: `${left}px`,
            transform: 'translate(-50%, -100%)',
          };
        }

        showConfirmIcons = true;
      },
    });

    if (canvasHeight > 0) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      engine.resize(canvasHeight * dpr, canvasHeight * dpr);
    }

    if (file?.url) {
      dlog('load file url drawing');
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (!engine) return;
        frames = engine.loadSpritesheet(img);
        currentFrame = engine.getCurrentFrame();
        setLoader(false);
      };
      img.onerror = () => {
        frames = 1;
        currentFrame = 1;
        setLoader(false);
      };
      img.src = file.url;
    } else {
      frames = 1;
      currentFrame = 1;
      setLoader(false);
    }
  });

  onDestroy(() => {
    if (engine) {
      engine.destroy();
      engine = null;
    }
  });

  export async function saveHandler() {
    if (!engine) return data;
    data = engine.exportSpritesheetDataUrl();
    dlog('saveHandler saved');
    return data;
  }

  export function clearCanvas() {
    if (engine) {
      engine.reset();
    }
    frames = 1;
    currentFrame = 1;
    changes = 0;
    dispatch('clearCanvas');
  }

  export function addFrame() {
    if (!engine) return frames;
    const newFrameNumber = engine.addFrame();
    frames = engine.getFrameCount();
    currentFrame = engine.switchFrame(newFrameNumber);
    return currentFrame;
  }

  export function deleteFrame(frameNumber) {
    if (!engine) return currentFrame;
    const nextFrame = engine.deleteFrame(frameNumber);
    frames = engine.getFrameCount();
    currentFrame = nextFrame;
    return currentFrame;
  }

  export function switchFrame(frameNumber) {
    if (!engine) return currentFrame;
    currentFrame = engine.switchFrame(frameNumber);
    return currentFrame;
  }

  function undoDrawingCanvas() {
    engine?.undo();
  }

  function redoDrawingCanvas() {
    engine?.redo();
  }

  async function downloadImage() {
    await saveHandler();

    const userProfile = get(Profile);
    let filename = `${userProfile.username}`;
    if (userProfile.display_name) {
      filename += `_${userProfile.display_name}`;
    }

    filename += `_${file.key}_${displayName}.png`;
    const a = document.createElement('a');
    a.download = filename;
    a.href = data;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function downloadFlipbook() {
    if (!engine) return;

    const userProfile = get(Profile);
    let filename = `${userProfile.username}`;
    if (userProfile.display_name) {
      filename += `_${userProfile.display_name}`;
    }

    filename += `_${file.key}_${displayName}`;
    await exportFlipbook(engine.getFrameCanvases(), filename);
  }

  function switchMode(mode) {
    if (currentTab === mode) {
      if (!showOptionbox) {
        showOptionbox = true;
      } else {
        showOptionbox = false;
        currentTab = null;
      }
    } else {
      currentTab = mode;
      showOptionbox = true;
    }

    switch (mode) {
      case 'draw':
        activeTool = 'draw';
        disableColorPicker();
        break;

      case 'erase':
        activeTool = 'erase';
        disableColorPicker();
        break;

      case 'save':
        disableColorPicker();
        break;

      default:
        break;
    }
  }

  function toggleEyedropperState() {
    eyeDropper = !eyeDropper;
    if (eyeDropper) {
      prevColor = hex;
      changePrevColor = false;
    } else {
      if (!changePrevColor) {
        hex = prevColor;
        drawingColor = prevColor;
        showConfirmIcons = false;
      }
      activeTool = 'draw';
    }
  }

  function disableColorPicker() {
    if (eyeDropper) {
      eyeDropper = false;
      showConfirmIcons = false;
    }
  }

  function acceptColor() {
    prevColor = selectedColor;
    hex = selectedColor;
    drawingColor = selectedColor;
    changePrevColor = true;
    showConfirmIcons = false;
    toggleEyedropperState();
  }

  function rejectColor() {
    showConfirmIcons = false;
  }
</script>

<svelte:window
  bind:innerHeight="{innerHeight}"
  bind:innerWidth="{innerWidth}"
/>

<div class="drawing-app-main-container">
  <div class="canvas-with-controls-container">
    <div
      class="canvas-frame-container"
      style="width: {canvasHeight}px; height: {canvasHeight}px; "
    >
      <div
        class="canvas-box"
        style="
          left: 0px;
          pointer-events: {enableEditor ? 'all' : 'none'};
        "
      >
        <canvas
          bind:this="{drawingCanvasEl}"
          class="drawingCanvasEl"
          style="
            width: {canvasHeight}px;
            height: {canvasHeight}px;
            display: block;
            touch-action: none;
            cursor: {eyeDropper ? 'crosshair' : 'none'};
          "
        ></canvas>
      </div>

      {#if enableEditor && cursorVisible}
        <div
          class="brush-cursor-preview"
          style="
            width: {cursorDiameterPx}px;
            height: {cursorDiameterPx}px;
            left: {cursorX}px;
            top: {cursorY}px;
            background-color: {cursorFill};
          "
        ></div>
      {/if}
    </div>

    {#if framesArray.length >= 0 && stopMotion}
      <div
        class="stopmotion-controls"
        style="height: {controlsHeight}; width: {controlsWidth};"
      >
        <slot name="stopmotion" />
      </div>
    {/if}
  </div>

  {#if enableEditor}
    <div class="tools-container">
      <div class="tools-content">
        {#if currentTab === 'draw'}
          <div class="brush-options-container">
            <button type="button" on:click="{() => applyBrush('pen')}">
              <img
                class="icon"
                class:selected="{selectedBrush === 'pen'}"
                src="assets/svg/drawing_pencil2.svg"
                alt="Draw with pen"
              />
            </button>
            <button type="button" on:click="{() => applyBrush('blend')}">
              <img
                class="icon"
                class:selected="{selectedBrush === 'blend'}"
                src="assets/svg/drawing_circle2.svg"
                alt="Paint with blend brush"
              />
            </button>
            <button type="button" on:click="{() => applyBrush('spray')}">
              <img
                class="icon"
                class:selected="{selectedBrush === 'spray'}"
                src="assets/svg/drawing_spray.svg"
                alt="Paint with spray"
              />
            </button>
            <button type="button" on:click="{() => applyBrush('sketchy')}">
              <img
                class="icon"
                class:selected="{selectedBrush === 'sketchy'}"
                src="assets/svg/drawing_pattern.svg"
                alt="Draw with sketchy brush"
              />
            </button>
          </div>

          <div class="range-selector-container" style="--selected-color: {drawingColor}">
            <div class="circle-box-small" style="border-color: {drawingColor}"></div>
            <input
              type="range"
              min="{brushSliderMin}"
              max="{brushSliderMax}"
              bind:value="{lineWidth}"
              on:input="{handleSliderInput}"
            />
            <div class="circle-box-big" style="border-color: {drawingColor}"></div>
          </div>

          <div class="color-selection">
            <div class="eyedropper-container">
              {#if eyeDropper}
                <img
                  class="eyedropper-active-indicator"
                  src="assets/svg/eyeDropper.svg"
                  alt="eyeDropper active"
                />
              {/if}
              <button on:click="{() => toggleEyedropperState()}">
                <img
                  id="eyeDropper"
                  alt="eyeDropper"
                  src="assets/svg/eyeDropper.svg"
                  style="border-color: {drawingColor};"
                />
              </button>
            </div>

            <ColorPicker
              bind:color="{drawingColor}"
              on:colorChange="{({ detail }) => {
                drawingColor = detail.color;
                hex = detail.color;
              }}"
            />
          </div>
        {:else if currentTab === 'erase'}
          <div class="range-selector-container">
            <div class="circle-box-small"></div>

            <input
              type="range"
              min="{brushSliderMin}"
              max="{brushSliderMax}"
              id="erase-line-width"
              title="Set erase thickness"
              bind:value="{lineWidth}"
              on:input="{handleSliderInput}"
            />
            <div class="circle-box-big"></div>
          </div>
        {:else if currentTab === 'save'}
          <label for="title">displayName</label>
          <input type="text" bind:value="{displayName}" />
          <div class="icon-group">
            <br />
            <button type="button" on:click="{downloadImage}">
              <img
                class="iconImage"
                id="pointer-cursor"
                src="{stopMotion
                  ? 'assets/svg/icon/3strip_straight.svg'
                  : 'assets/svg/icon/single_frame.svg'}"
                alt="Download Artwork"
              />
            </button>
            <button type="button" on:click="{downloadImage}">
              <img
                class="icon"
                src="assets/SHB/svg/AW-icon-save.svg"
                alt="Download Artwork"
              />
            </button>
          </div>
          <div class="icon-group">
            <!-- only show flipbook download if stopMotion -->
            {#if stopMotion}
              <br />
              <button type="button" on:click="{downloadFlipbook}">
                <img
                  class="iconImage"
                  id="pointer-cursor"
                  src="assets/svg/icon/3stack_straight.svg"
                  alt="Download Flipbook"
                />
              </button>
              <button type="button" on:click="{downloadFlipbook}">
                <img
                  class="icon"
                  src="assets/SHB/svg/AW-icon-save.svg"
                  alt="Download Flipbook"
                />
              </button>
            {/if}
          </div>
        {/if}
      </div>

      <div class="tools-navbar">
        <button
          on:click="{undoDrawingCanvas}"
          disabled="{!canUndo}"
          style="background-image: url('assets/SHB/svg/AW-icon-rotate-CCW.svg');"
        >
        </button>
        <button
          on:click="{redoDrawingCanvas}"
          disabled="{!canRedo}"
          style="background-image: url('assets/SHB/svg/AW-icon-rotate-CW.svg');"
        >
        </button>
        <button
          id="drawing-mode"
          on:click="{() => {
            switchMode('draw');
            applyBrush();
          }}"
          class:currentSelected="{currentTab === 'draw' ||
            currentTab === null}"
          style="background-image: url('assets/SHB/svg/AW-icon-pen.svg');"
        >
        </button>
        <button
          on:click="{() => switchMode('erase')}"
          id="erase-mode"
          class:currentSelected="{currentTab === 'erase'}"
          style="background-image: url('assets/SHB/svg/AW-icon-erase.svg');"
        >
        </button>

        <button
          class:currentSelected="{currentTab === 'save'}"
          on:click="{() => {
            switchMode('save');
          }}"
          style="background-image: url('assets/SHB/svg/AW-icon-save.svg');"
        >
        </button>
      </div>
    </div>
  {/if}
</div>

{#if showConfirmIcons}
  <div
    class="confirmation-icons"
    style="
      top: {confirmIconPosition.top};
      left: {confirmIconPosition.left};
      transform: {confirmIconPosition.transform};
    "
  >
    <button on:click="{acceptColor}">
      <img
        src="assets/SHB/svg/AW-icon-check.svg"
        alt="Accept"
        class="icon"
      />
    </button>
    <div
      class="color-preview"
      style="background-color: {selectedColor};"
    ></div>
    <button on:click="{rejectColor}">
      <img
        src="assets/SHB/svg/AW-icon-trash.svg"
        alt="Reject"
        class="icon"
      />
    </button>
  </div>
{/if}

<style>
  /* scale slider */
  .range-selector-container {
    display: flex;
    align-items: center;
    width: 100%;
    padding: 4px 5px;
    margin: 8px 0;
    position: relative;
  }

  /* Add tapered line */
  .range-selector-container::before {
    content: '';
    position: absolute;
    left: 5px;
    right: 10px;
    height: 14px;
    background: linear-gradient(to right, grey 0%, black 100%);
    clip-path: polygon(0 45%, 100% 0, 100% 100%, 0 55%);
    opacity: 0.3;
    z-index: 0;
  }

  .circle-box-small {
    min-width: 12px;
    min-height: 12px;
    border: 2px solid var(--selected-color);
    border-radius: 50%;
    background-color: white;
    position: relative;
    z-index: 1;
  }

  .circle-box-big {
    min-width: 24px;
    min-height: 24px;
    aspect-ratio: 1;
    border: 2px solid var(--selected-color);
    border-radius: 50%;
    background-color: white;
    position: relative;
    z-index: 1;
  }

  input[type='range'] {
    flex: 1;
    -webkit-appearance: none;
    appearance: none;
    height: 4px;
    border: none;
    border-radius: 4px;
    background: transparent;
    outline: none;
    padding: 0;
    margin: 0;
    position: relative;
    margin-left: -10px;
    margin-right: -10px;
    z-index: 1;
  }

  input[type='range']::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--selected-color);
    border: 2px solid white;
    cursor: pointer;
    transition: all 0.2s ease-in-out;
  }

  input[type='range']::-webkit-slider-thumb:hover {
    transform: scale(1.1);
    box-shadow: 0 0 0 2px #e0c1ff;
  }

  input[type='range']::-moz-range-thumb {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--selected-color);
    border: 2px solid white;
    cursor: pointer;
    transition: all 0.2s ease-in-out;
  }

  input[type='range']::-moz-range-thumb:hover {
    transform: scale(1.1);
    box-shadow: 0 0 0 2px #e0c1ff;
  }

  input[type='range']::-moz-range-track {
    background: #e0c1ff;
    height: 4px;
    border-radius: 4px;
  }
  /* end scale slider */

  * {
    box-sizing: border-box;
    padding: 0;
    margin: 0;
    -webkit-user-select: none;
    -moz-user-select: none;
    -ms-user-select: none;
    user-select: none;
  }

  .drawing-app-main-container {
    display: flex;
    height: 100vh;
    width: 100vw;
    background-color: rgb(115, 0, 237, 0.15);
  }

  .brush-cursor-preview {
    position: absolute;
    pointer-events: none;
    border-radius: 50%;
    border: 1px solid #000000;
    transform: translate(-50%, -50%);
    z-index: 5;
  }

  .selected {
    box-shadow: 3px 3px #7300ed;
  }

  .tools-container {
    display: flex;
    background-color: #e0c1ff;
  }

  .tools-content {
    border-right: 2px solid #7300ed;
    background-color: white;
    display: flex;
    justify-content: center;
    align-items: center;
    flex-wrap: wrap;
    z-index: 20;
    max-width: 280px;
    min-width: 160px;
  }

  .tools-navbar {
    position: relative;
    display: flex;
    z-index: 10;
  }

  .icon,
  .tools-navbar button {
    width: clamp(24px, 4vh, 50px);
    height: auto;
    aspect-ratio: 1;
    padding: 2px;
    border-radius: 50%;
    cursor: pointer;
    background-color: white;
  }

  .icon {
    object-fit: contain;
  }

  .tools-navbar button {
    background-size: contain;
    background-position: center;
    background-repeat: no-repeat;
    background-color: transparent;
  }

  .iconImage {
    min-width: 40px;
    height: 50px;
    padding: 4px;
    object-fit: contain;
    flex: 1 1 auto;
  }

  #pointer-cursor {
    cursor: pointer;
  }

  .color-selection {
    display: flex;
    justify-content: flex-start;
    width: 100%;
    max-height: 60%;
  }

  .eyedropper-container {
    position: relative;
    display: inline-block;
    flex-shrink: 0;
  }

  .eyedropper-active-indicator {
    position: absolute;
    min-width: 28px;
    width: 28px;
    height: 28px;
    top: -2rem;
    left: 50%;
    transform: translateX(-50%);
    opacity: 0.6;
    pointer-events: none;
  }

  #eyeDropper {
    min-width: 28px;
    width: 28px;
    height: 28px;
    border: 5px solid black;
    border-radius: 50%;
    cursor: pointer;
    object-fit: contain;
    background-color: white;
  }

  .currentSelected {
    box-shadow: 3px 3px #7300ed;
    border-radius: 50%;
    padding: 0;
  }

  .canvas-frame-container {
    background-color: white;
    position: relative;
    overflow: hidden;
    box-shadow: 2px 2px 0px #7300ed;
  }

  .canvas-box {
    position: relative;
    pointer-events: all;
    z-index: 1;
  }

  .stopmotion-controls {
    position: relative;
    background-color: #e0c1ff;
    overflow: hidden;
    padding: 0;
    box-shadow: 2px 2px 0px #7300ed;
    width: fit-content;
    height: fit-content;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin: 0;
  }

  button {
    border: 0;
    background: transparent;
    cursor: pointer;
    border-radius: 0;
    appearance: none;
    display: inline-block;
    width: auto;
    transform-origin: center;
    transform: scale(1);
    padding: 0;
    margin: 0;
  }

  button:disabled {
    opacity: 0.3;
  }

  .brush-options-container {
    width: 100%;
    padding: 8px;
  }

  .color-preview {
    width: 24px;
    height: 24px;
    aspect-ratio: 1;
    border-radius: 50%;
    border: 2px solid white;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.2);
    flex-shrink: 0;
  }

  .confirmation-icons {
    position: absolute;
    z-index: 10;
    display: flex;
    align-items: center;
    gap: 8px;
    white-space: nowrap;
    flex-shrink: 0;
  }

  @media screen and (orientation: landscape) {
    .drawing-app-main-container {
      flex-direction: row;
      align-items: center;
      justify-content: end;
      padding-right: 0;
      height: 100vh;
    }

    .canvas-with-controls-container {
      display: flex;
      flex-direction: row;
      align-items: center;
      order: 2;
      height: 100vh;
    }

    .canvas-frame-container {
      height: 95vh;
      width: auto;
      margin: 0;
    }

    .stopmotion-controls {
      height: fit-content;
    }

    .tools-navbar {
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 1rem;
      height: 86vh;
      min-width: 45px;
      max-width: 60px;
      padding: 16px 0;
      overflow-y: auto;
      flex-shrink: 0;
    }

    .tools-container {
      margin: 0;
      display: flex;
      order: 1;
      align-self: flex-end;
      margin-right: -2px;
      max-width: 90%;
    }

    .tools-content {
      border-right: 2px solid #7300ed;
      border-top: none;
      flex-direction: column;
      padding: 16px 8px;
      overflow-y: auto;
      height: 86vh;
      margin-right: 0;
      background-color: #e0c1ff;
      align-items: flex-end;
      justify-content: start;
    }

    .currentSelected {
      border-radius: 0% 50% 50% 0;
      margin-top: 0;
    }

    .brush-options-container {
      display: flex;
      flex-direction: row;
      flex-wrap: wrap;
      gap: clamp(4px, 2vw, 16px);
      justify-content: center;
    }

    .brush-options-container .icon {
      min-width: 28px;
      max-width: 45px;
      width: clamp(28px, 3vw, 45px);
      height: auto;
      aspect-ratio: 1;
      padding: 2px;
    }

    .color-selection {
      flex-direction: row;
      align-items: center;
      max-width: none;
      justify-content: center;
      padding: 2px;
    }
  }

  @media screen and (orientation: portrait) {
    .drawing-app-main-container {
      flex-direction: column;
      align-items: center;
      justify-content: start;
      padding-top: 2.6rem;
      width: 100%;
    }

    .canvas-with-controls-container {
      display: flex;
      flex-direction: column;
      align-items: center;
      order: 1;
      width: 100%;
    }

    .stopmotion-controls {
      position: relative;
      background-color: #e0c1ff;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 95vw;
      height: auto;
      min-height: 0;
      max-height: 6dvh;
      padding: 0;
      margin: 0;
    }

    .canvas-frame-container {
      width: 95vw;
      max-width: 95vw;
      order: 2;
      margin: 0 auto;
    }

    .tools-container {
      margin: 0;
      margin-top: 0.4rem;
      display: flex;
      order: 2;
      flex-direction: column;
      align-items: center;
      height: 100%;
    }

    .tools-content {
      border-right: none;
      border-top: 2px solid #7300ed;
      background-color: #e0c1ff;
      justify-content: space-around;
      order: 2;
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
    }

    .tools-navbar {
      flex-direction: row;
      order: 1;
      align-items: center;
      justify-content: center;
      gap: 1rem;
    }

    .currentSelected {
      box-shadow: 2px 2px #7300ed;
      border-radius: 50% 50% 0 0;
    }

    .brush-options-container {
      display: flex;
      flex-direction: row;
      flex-wrap: wrap;
      gap: clamp(4px, 3vw, 16px);
      padding: 8px;
      width: 100%;
      justify-content: center;
    }

    .brush-options-container .icon {
      min-width: 28px;
      max-width: 40px;
      width: clamp(28px, 8vw, 40px);
      height: auto;
      aspect-ratio: 1;
      padding: 2px;
    }

    .color-selection {
      display: flex;
      justify-content: space-between;
      width: 100%;
      max-height: 60%;
      padding: 0px 16px;
      gap: 16px;
      align-items: center;
    }

    #eyeDropper {
      min-width: 28px;
      width: 28px;
      height: 28px;
    }
  }
</style>
