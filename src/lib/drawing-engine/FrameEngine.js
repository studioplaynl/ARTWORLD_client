import { createHistoryStub } from './klecks/history-stub.ts';
import { LineSanitizer } from './klecks/line-sanitizer.ts';
import { LineSmoothing, translateSmoothing } from './klecks/line-smoothing.ts';
import {
  DEFAULT_BRUSH_ID,
  applyBrushSettings,
  createBrush,
  getBrushPreset,
  normalizePresetId,
  rgbToHex,
} from './brushPresets';

const DEFAULT_BASE_SIZE = 2048;
const DEFAULT_MAX_UNDO = 10;
const DEFAULT_THUMBNAIL_SIZE = 128;
const ONION_SKIN_ALPHA = 0.2;

export class FrameEngine {
  constructor(options = {}) {
    if (!options.displayCanvas) {
      throw new Error('FrameEngine requires a displayCanvas element');
    }

    this.displayCanvas = options.displayCanvas;
    this.displayCtx = this.displayCanvas.getContext('2d');
    this.baseSize = options.baseSize || DEFAULT_BASE_SIZE;
    this.maxUndo = options.maxUndo ?? DEFAULT_MAX_UNDO;
    this.thumbnailSize = options.thumbnailSize || DEFAULT_THUMBNAIL_SIZE;

    this.onionSkinning = Boolean(options.onionSkinning);
    this.interactive = options.interactive !== false;
    this.eyedropperMode = false;

    this.callbacks = {
      onChange: options.onChange || null,
      onThumbnailsChange: options.onThumbnailsChange || null,
      onHistoryChange: options.onHistoryChange || null,
      onCursorMove: options.onCursorMove || null,
      onEyedropperMove: options.onEyedropperMove || null,
      onEyedropperPick: options.onEyedropperPick || null,
    };

    // Reusable offscreen canvas for fast 128x128 filmstrip thumbnails
    this.thumbnailCanvas = document.createElement('canvas');
    this.thumbnailCanvas.width = this.thumbnailSize;
    this.thumbnailCanvas.height = this.thumbnailSize;
    this.thumbnailCtx = this.thumbnailCanvas.getContext('2d');

    // Multi-frame storage (transparent baseSize x baseSize canvases)
    this.frameCanvases = [];
    this.frameContexts = [];
    this.thumbnails = [];
    this.undoStacks = [];
    this.redoStacks = [];
    this.currentFrameIndex = 0; // 0-based internal index

    const initialFrames = Math.max(1, options.initialFrames || 1);
    for (let i = 0; i < initialFrames; i++) {
      this._createFrameSlot();
    }

    // Klecks brush pool & stabilizer pipeline
    this.historyStub = createHistoryStub();
    this.brushPool = new Map();
    this.activeBrushId = normalizePresetId(options.brush?.id || DEFAULT_BRUSH_ID);
    this.brushColor = options.brush?.color || '#000000';
    this.brushSize = options.brush?.size ?? 100;
    this.activeBrush = null;

    this.lineSanitizer = new LineSanitizer();
    this.lineSmoothing = new LineSmoothing({ smoothing: 0 });
    this.lineSanitizer.setChainOut((ev) => this._handleSanitizedEvent(ev));
    this.lineSmoothing.setChainOut((ev) => this._dispatchDrawEvent(ev));

    this.setBrush(this.activeBrushId, {
      color: this.brushColor,
      size: this.brushSize,
    });

    // Pointer tracking state
    this.activePointerId = null;
    this.pendingUndoSnapshot = null;
    this.strokeActive = false;

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onPointerCancel = this._onPointerCancel.bind(this);
    this._onPointerLeave = this._onPointerLeave.bind(this);

    this.displayCanvas.style.touchAction = 'none';
    this.displayCanvas.addEventListener('pointerdown', this._onPointerDown);
    this.displayCanvas.addEventListener('pointermove', this._onPointerMove);
    this.displayCanvas.addEventListener('pointerup', this._onPointerUp);
    this.displayCanvas.addEventListener('pointercancel', this._onPointerCancel);
    this.displayCanvas.addEventListener('pointerleave', this._onPointerLeave);

    this.render();
    this._emitThumbnailsChange();
    this._emitHistoryChange();
  }

  // ---------------------------------------------------------------------------
  // Internal frame & thumbnail helpers
  // ---------------------------------------------------------------------------

  _createFrameSlot() {
    const canvas = document.createElement('canvas');
    canvas.width = this.baseSize;
    canvas.height = this.baseSize;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.frameCanvases.push(canvas);
    this.frameContexts.push(ctx);
    this.undoStacks.push([]);
    this.redoStacks.push([]);
    this.thumbnails.push(this._generateThumbnail(canvas));
    return this.frameCanvases.length - 1;
  }

  _freeCanvas(canvas) {
    if (!canvas) return;
    // eslint-disable-next-line no-param-reassign
    canvas.width = 0;
    // eslint-disable-next-line no-param-reassign
    canvas.height = 0;
  }

  _generateThumbnail(frameCanvas) {
    const s = this.thumbnailSize;
    this.thumbnailCtx.clearRect(0, 0, s, s);
    this.thumbnailCtx.drawImage(frameCanvas, 0, 0, s, s);
    return this.thumbnailCanvas.toDataURL('image/png');
  }

  _updateThumbnail(frameIndex) {
    const canvas = this.frameCanvases[frameIndex];
    if (!canvas) return;
    this.thumbnails[frameIndex] = this._generateThumbnail(canvas);
  }

  _getActiveContext() {
    return this.frameContexts[this.currentFrameIndex];
  }

  _bindActiveBrushContext() {
    const ctx = this._getActiveContext();
    if (!ctx || !this.activeBrush) return;
    applyBrushSettings(this.activeBrushId, this.activeBrush, { context: ctx });
  }

  _pushUndoSnapshot(frameIndex, imageData) {
    const stack = this.undoStacks[frameIndex];
    if (!stack || !imageData) return;
    if (stack.length >= this.maxUndo) {
      stack.shift();
    }
    stack.push(imageData);
    this.redoStacks[frameIndex] = [];
  }

  _emitChange(delta = 1) {
    if (this.callbacks.onChange) {
      this.callbacks.onChange({
        frameIndex: this.currentFrameIndex + 1,
        framesCount: this.frameCanvases.length,
        delta,
      });
    }
  }

  _emitThumbnailsChange() {
    if (this.callbacks.onThumbnailsChange) {
      this.callbacks.onThumbnailsChange(this.getThumbnails());
    }
  }

  _emitHistoryChange() {
    if (this.callbacks.onHistoryChange) {
      this.callbacks.onHistoryChange({
        canUndo: this.canUndo(),
        canRedo: this.canRedo(),
        frameIndex: this.currentFrameIndex + 1,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Pointer & Klecks stabilizer pipeline
  // ---------------------------------------------------------------------------

  _clientToBase(clientX, clientY) {
    const rect = this.displayCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return { x: 0, y: 0 };
    }
    return {
      x: ((clientX - rect.left) / rect.width) * this.baseSize,
      y: ((clientY - rect.top) / rect.height) * this.baseSize,
    };
  }

  _extractPressure(evt) {
    if (evt.pointerType === 'pen') {
      return evt.pressure > 0 ? Math.min(1, evt.pressure) : 0.5;
    }
    return 1;
  }

  _feedRawDrawEvent(rawEvent) {
    const sanitized = this.lineSanitizer.chainIn(rawEvent);
    if (sanitized) {
      this._handleSanitizedEvent(sanitized);
    }
  }

  _handleSanitizedEvent(event) {
    const smoothed = this.lineSmoothing.chainIn(event);
    if (smoothed) {
      this._dispatchDrawEvent(smoothed);
    }
  }

  _dispatchDrawEvent(event) {
    if (!this.activeBrush) return;

    if (event.type === 'down') {
      const ctx = this._getActiveContext();
      this.pendingUndoSnapshot = ctx.getImageData(0, 0, this.baseSize, this.baseSize);
      this.strokeActive = true;
      this.activeBrush.startLine(event.x, event.y, event.pressure);
      if (typeof this.activeBrush.transferToCanvas === 'function') {
        this.activeBrush.transferToCanvas();
      }
      this.render();
    } else if (event.type === 'move') {
      if (!this.strokeActive) return;
      this.activeBrush.goLine(event.x, event.y, event.pressure, Boolean(event.isCoalesced));
      if (typeof this.activeBrush.transferToCanvas === 'function') {
        this.activeBrush.transferToCanvas();
      }
      this.render();
    } else if (event.type === 'up') {
      if (!this.strokeActive) return;
      this.activeBrush.endLine();
      this.strokeActive = false;

      if (this.pendingUndoSnapshot) {
        this._pushUndoSnapshot(this.currentFrameIndex, this.pendingUndoSnapshot);
        this.pendingUndoSnapshot = null;
      }

      this._updateThumbnail(this.currentFrameIndex);
      this.render();
      this._emitHistoryChange();
      this._emitThumbnailsChange();
      this._emitChange(1);
    }
  }

  _cancelActiveStroke() {
    this.lineSmoothing.cancel();
    if (this.strokeActive && this.activeBrush) {
      this.activeBrush.endLine();
      this.strokeActive = false;
      if (this.pendingUndoSnapshot) {
        this._pushUndoSnapshot(this.currentFrameIndex, this.pendingUndoSnapshot);
        this.pendingUndoSnapshot = null;
        this._updateThumbnail(this.currentFrameIndex);
        this._emitHistoryChange();
        this._emitThumbnailsChange();
        this._emitChange(1);
      }
      this.render();
    }
    this.lineSanitizer.reset();
    this.activePointerId = null;
  }

  _onPointerDown(evt) {
    if (!this.interactive) return;
    if (evt.button !== 0 && evt.pointerType === 'mouse') return;

    const { x, y } = this._clientToBase(evt.clientX, evt.clientY);

    if (this.eyedropperMode) {
      const color = this.sampleColorAt(x, y);
      if (this.callbacks.onEyedropperPick) {
        this.callbacks.onEyedropperPick({
          color,
          x,
          y,
          pageX: evt.pageX,
          pageY: evt.pageY,
          clientX: evt.clientX,
          clientY: evt.clientY,
        });
      }
      return;
    }

    if (this.activePointerId !== null) return;

    evt.preventDefault();
    this.activePointerId = evt.pointerId;
    if (typeof this.displayCanvas.setPointerCapture === 'function') {
      try {
        this.displayCanvas.setPointerCapture(evt.pointerId);
      } catch {
        // Ignore capture errors on synthetic events
      }
    }

    this._bindActiveBrushContext();
    this._feedRawDrawEvent({
      type: 'down',
      x,
      y,
      pressure: this._extractPressure(evt),
      scale: 1,
      shiftIsPressed: Boolean(evt.shiftKey),
      isCoalesced: false,
    });
  }

  _onPointerMove(evt) {
    const { x, y } = this._clientToBase(evt.clientX, evt.clientY);

    if (this.callbacks.onCursorMove) {
      this.callbacks.onCursorMove({
        x,
        y,
        clientX: evt.clientX,
        clientY: evt.clientY,
        visible: true,
      });
    }

    if (!this.interactive) return;

    if (this.eyedropperMode) {
      const color = this.sampleColorAt(x, y);
      if (this.callbacks.onEyedropperMove) {
        this.callbacks.onEyedropperMove({
          color,
          x,
          y,
          clientX: evt.clientX,
          clientY: evt.clientY,
        });
      }
      return;
    }

    if (this.activePointerId !== evt.pointerId) return;

    evt.preventDefault();
    const coalesced = typeof evt.getCoalescedEvents === 'function'
      ? evt.getCoalescedEvents()
      : null;

    if (coalesced && coalesced.length > 1) {
      for (let i = 0; i < coalesced.length; i++) {
        const sub = coalesced[i];
        const pt = this._clientToBase(sub.clientX, sub.clientY);
        this._feedRawDrawEvent({
          type: 'move',
          x: pt.x,
          y: pt.y,
          pressure: this._extractPressure(sub),
          scale: 1,
          shiftIsPressed: Boolean(sub.shiftKey),
          isCoalesced: i < coalesced.length - 1,
        });
      }
    } else {
      this._feedRawDrawEvent({
        type: 'move',
        x,
        y,
        pressure: this._extractPressure(evt),
        scale: 1,
        shiftIsPressed: Boolean(evt.shiftKey),
        isCoalesced: false,
      });
    }
  }

  _onPointerUp(evt) {
    if (this.activePointerId !== evt.pointerId) return;

    if (typeof this.displayCanvas.releasePointerCapture === 'function') {
      try {
        this.displayCanvas.releasePointerCapture(evt.pointerId);
      } catch {
        // Ignore if not captured
      }
    }

    this.activePointerId = null;
    this._feedRawDrawEvent({
      type: 'up',
      scale: 1,
      shiftIsPressed: Boolean(evt.shiftKey),
      isCoalesced: false,
    });
  }

  _onPointerCancel(evt) {
    if (this.activePointerId !== evt.pointerId) return;
    this._cancelActiveStroke();
  }

  _onPointerLeave(evt) {
    if (this.callbacks.onCursorMove) {
      this.callbacks.onCursorMove({
        x: -100,
        y: -100,
        clientX: evt.clientX,
        clientY: evt.clientY,
        visible: false,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Slice a horizontal spritesheet image into square baseSize x baseSize frames.
   * Returns the number of loaded frames.
   */
  loadSpritesheet(img) {
    this._cancelActiveStroke();

    const frameCount = Math.max(1, Math.floor(img.width / img.height));

    // Free old canvases
    this.frameCanvases.forEach((canvas) => this._freeCanvas(canvas));
    this.frameCanvases = [];
    this.frameContexts = [];
    this.thumbnails = [];
    this.undoStacks = [];
    this.redoStacks = [];

    for (let i = 0; i < frameCount; i++) {
      const idx = this._createFrameSlot();
      const ctx = this.frameContexts[idx];
      ctx.clearRect(0, 0, this.baseSize, this.baseSize);
      ctx.drawImage(
        img,
        i * img.height,
        0,
        img.height,
        img.height,
        0,
        0,
        this.baseSize,
        this.baseSize,
      );
      this._updateThumbnail(idx);
    }

    this.currentFrameIndex = 0;
    this._bindActiveBrushContext();
    this.render();
    this._emitThumbnailsChange();
    this._emitHistoryChange();
    return frameCount;
  }

  /**
   * Export all frames side-by-side into a single transparent PNG spritesheet data URL.
   */
  exportSpritesheetDataUrl() {
    this._cancelActiveStroke();

    const count = this.frameCanvases.length;
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = this.baseSize * count;
    exportCanvas.height = this.baseSize;
    const ctx = exportCanvas.getContext('2d');

    for (let i = 0; i < count; i++) {
      ctx.drawImage(this.frameCanvases[i], i * this.baseSize, 0);
    }

    const dataUrl = exportCanvas.toDataURL('image/png');
    this._freeCanvas(exportCanvas);
    return dataUrl;
  }

  getFrameCanvases() {
    return this.frameCanvases;
  }

  getThumbnails() {
    return [...this.thumbnails];
  }

  getFrameCount() {
    return this.frameCanvases.length;
  }

  getCurrentFrame() {
    return this.currentFrameIndex + 1;
  }

  getBaseSize() {
    return this.baseSize;
  }

  setBrush(presetId, { color, size } = {}) {
    const id = normalizePresetId(presetId || this.activeBrushId);
    if (color !== undefined) this.brushColor = color;
    if (size !== undefined) this.brushSize = size;

    if (!this.brushPool.has(id)) {
      this.brushPool.set(id, createBrush(id, this.historyStub));
    }

    this.activeBrushId = id;
    this.activeBrush = this.brushPool.get(id);

    const preset = getBrushPreset(id);
    this.lineSmoothing.setSmoothing(translateSmoothing(preset.smoothing));

    applyBrushSettings(id, this.activeBrush, {
      color: this.brushColor,
      size: this.brushSize,
      context: this._getActiveContext(),
    });
  }

  canUndo() {
    const stack = this.undoStacks[this.currentFrameIndex];
    return Boolean(stack && stack.length > 0);
  }

  canRedo() {
    const stack = this.redoStacks[this.currentFrameIndex];
    return Boolean(stack && stack.length > 0);
  }

  undo() {
    this._cancelActiveStroke();
    const idx = this.currentFrameIndex;
    const undoStack = this.undoStacks[idx];
    if (!undoStack || undoStack.length === 0) {
      return false;
    }

    const ctx = this.frameContexts[idx];
    const current = ctx.getImageData(0, 0, this.baseSize, this.baseSize);
    this.redoStacks[idx].push(current);

    const previous = undoStack.pop();
    ctx.putImageData(previous, 0, 0);

    this._updateThumbnail(idx);
    this.render();
    this._emitHistoryChange();
    this._emitThumbnailsChange();
    this._emitChange(-1);
    return true;
  }

  redo() {
    this._cancelActiveStroke();
    const idx = this.currentFrameIndex;
    const redoStack = this.redoStacks[idx];
    if (!redoStack || redoStack.length === 0) {
      return false;
    }

    const ctx = this.frameContexts[idx];
    const current = ctx.getImageData(0, 0, this.baseSize, this.baseSize);
    this.undoStacks[idx].push(current);

    const next = redoStack.pop();
    ctx.putImageData(next, 0, 0);

    this._updateThumbnail(idx);
    this.render();
    this._emitHistoryChange();
    this._emitThumbnailsChange();
    this._emitChange(1);
    return true;
  }

  switchFrame(index1Based) {
    this._cancelActiveStroke();
    const clamped = Math.max(1, Math.min(this.frameCanvases.length, Math.floor(index1Based)));
    this.currentFrameIndex = clamped - 1;
    this._bindActiveBrushContext();
    this.render();
    this._emitHistoryChange();
    return clamped;
  }

  addFrame() {
    this._cancelActiveStroke();
    const newIndex = this._createFrameSlot();
    this._emitThumbnailsChange();
    this._emitChange(1);
    return newIndex + 1;
  }

  deleteFrame(index1Based) {
    this._cancelActiveStroke();
    const idx = Math.max(0, Math.min(this.frameCanvases.length - 1, Math.floor(index1Based) - 1));

    if (this.frameCanvases.length <= 1) {
      this.clearAll();
      return 1;
    }

    const [removedCanvas] = this.frameCanvases.splice(idx, 1);
    this.frameContexts.splice(idx, 1);
    this.thumbnails.splice(idx, 1);
    this.undoStacks.splice(idx, 1);
    this.redoStacks.splice(idx, 1);
    this._freeCanvas(removedCanvas);

    if (this.currentFrameIndex >= this.frameCanvases.length) {
      this.currentFrameIndex = this.frameCanvases.length - 1;
    }

    this._bindActiveBrushContext();
    this.render();
    this._emitThumbnailsChange();
    this._emitHistoryChange();
    this._emitChange(1);
    return this.currentFrameIndex + 1;
  }

  clearAll() {
    this._cancelActiveStroke();
    const idx = this.currentFrameIndex;
    const ctx = this.frameContexts[idx];
    if (!ctx) return;

    const snapshot = ctx.getImageData(0, 0, this.baseSize, this.baseSize);
    this._pushUndoSnapshot(idx, snapshot);

    ctx.clearRect(0, 0, this.baseSize, this.baseSize);
    this._updateThumbnail(idx);
    this.render();
    this._emitHistoryChange();
    this._emitThumbnailsChange();
    this._emitChange(1);
  }

  /**
   * Reset the engine to a single blank frame with cleared undo/redo history.
   */
  reset() {
    this._cancelActiveStroke();

    this.frameCanvases.forEach((canvas) => this._freeCanvas(canvas));
    this.frameCanvases = [];
    this.frameContexts = [];
    this.thumbnails = [];
    this.undoStacks = [];
    this.redoStacks = [];

    this._createFrameSlot();
    this.currentFrameIndex = 0;
    this._bindActiveBrushContext();
    this.render();
    this._emitThumbnailsChange();
    this._emitHistoryChange();
  }

  setOnionSkinning(enabled) {
    this.onionSkinning = Boolean(enabled);
    this.render();
  }

  setInteractive(enabled) {
    const next = Boolean(enabled);
    if (!next) {
      this._cancelActiveStroke();
    }
    this.interactive = next;
  }

  setEyedropperMode(enabled) {
    const next = Boolean(enabled);
    if (next) {
      this._cancelActiveStroke();
    }
    this.eyedropperMode = next;
  }

  sampleColorAt(x, y) {
    const ctx = this._getActiveContext();
    if (!ctx) return '#FFFFFF';

    const px = Math.max(0, Math.min(this.baseSize - 1, Math.floor(x)));
    const py = Math.max(0, Math.min(this.baseSize - 1, Math.floor(y)));
    const pixel = ctx.getImageData(px, py, 1, 1).data;

    if (pixel[3] === 0) {
      return '#FFFFFF';
    }
    return rgbToHex(pixel[0], pixel[1], pixel[2]);
  }

  resize(width, height) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (this.displayCanvas.width !== w || this.displayCanvas.height !== h) {
      this.displayCanvas.width = w;
      this.displayCanvas.height = h;
    }
    this.render();
  }

  render() {
    const ctx = this.displayCtx;
    const w = this.displayCanvas.width;
    const h = this.displayCanvas.height;
    if (!ctx || !w || !h) return;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Visual white backdrop (underlying frame canvases remain transparent)
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    // Onion skinning: previous frame at 0.2 alpha behind current frame
    if (this.onionSkinning && this.currentFrameIndex > 0) {
      const prevFrame = this.frameCanvases[this.currentFrameIndex - 1];
      if (prevFrame) {
        ctx.globalAlpha = ONION_SKIN_ALPHA;
        ctx.drawImage(prevFrame, 0, 0, w, h);
      }
    }

    // Active frame at full opacity
    const activeFrame = this.frameCanvases[this.currentFrameIndex];
    if (activeFrame) {
      ctx.globalAlpha = 1;
      ctx.drawImage(activeFrame, 0, 0, w, h);
    }

    ctx.restore();
  }

  destroy() {
    this._cancelActiveStroke();

    this.displayCanvas.removeEventListener('pointerdown', this._onPointerDown);
    this.displayCanvas.removeEventListener('pointermove', this._onPointerMove);
    this.displayCanvas.removeEventListener('pointerup', this._onPointerUp);
    this.displayCanvas.removeEventListener('pointercancel', this._onPointerCancel);
    this.displayCanvas.removeEventListener('pointerleave', this._onPointerLeave);

    this.frameCanvases.forEach((canvas) => this._freeCanvas(canvas));
    this.frameCanvases = [];
    this.frameContexts = [];
    this.thumbnails = [];
    this.undoStacks = [];
    this.redoStacks = [];
    this.brushPool.clear();
    this._freeCanvas(this.thumbnailCanvas);
  }
}
