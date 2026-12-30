import { ALPHA_CHALK, ALPHA_CIRCLE, PenBrush } from './klecks/pen-brush.ts';
import { BlendBrush } from './klecks/blend-brush.ts';
import { SketchyBrush } from './klecks/sketchy-brush.ts';
import { EraserBrush } from './klecks/eraser-brush.ts';
import { createHistoryStub } from './klecks/history-stub.ts';

export const DEFAULT_BRUSH_ID = 'pen';

export const BRUSH_PRESETS = {
  pen: {
    id: 'pen',
    label: 'Pen',
    smoothing: 2,
    isEraser: false,
  },
  blend: {
    id: 'blend',
    label: 'Blend',
    smoothing: 1,
    isEraser: false,
  },
  spray: {
    id: 'spray',
    label: 'Spray',
    smoothing: 0,
    isEraser: false,
  },
  sketchy: {
    id: 'sketchy',
    label: 'Sketchy',
    smoothing: 0,
    isEraser: false,
  },
  eraser: {
    id: 'eraser',
    label: 'Eraser',
    smoothing: 1,
    isEraser: true,
  },
};

export function hexToRgb(color) {
  if (color && typeof color === 'object' && 'r' in color) {
    return {
      r: Math.max(0, Math.min(255, Math.round(color.r))),
      g: Math.max(0, Math.min(255, Math.round(color.g))),
      b: Math.max(0, Math.min(255, Math.round(color.b))),
    };
  }
  if (typeof color !== 'string') {
    return { r: 0, g: 0, b: 0 };
  }
  let cleaned = color.trim().replace(/^#/, '');
  if (cleaned.length === 3) {
    cleaned = cleaned[0] + cleaned[0] + cleaned[1] + cleaned[1] + cleaned[2] + cleaned[2];
  }
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return { r: 0, g: 0, b: 0 };
  }
  return {
    r: parseInt(cleaned.slice(0, 2), 16),
    g: parseInt(cleaned.slice(2, 4), 16),
    b: parseInt(cleaned.slice(4, 6), 16),
  };
}

export function rgbToHex(r, g, b) {
  const toHex = (n) => Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function normalizePresetId(presetId) {
  if (presetId && Object.prototype.hasOwnProperty.call(BRUSH_PRESETS, presetId)) {
    return presetId;
  }
  return DEFAULT_BRUSH_ID;
}

/**
 * Map ARTWORLD's logarithmic brush width (diameter in baseSize px, ~2..1000)
 * to each Klecks brush's internal size parameter.
 */
export function mapBrushSize(presetId, diameter) {
  const safeDiameter = Math.max(1, Number(diameter) || 1);
  switch (normalizePresetId(presetId)) {
    case 'pen':
      return Math.max(1, safeDiameter / 2);
    case 'blend':
      // Clamp BlendBrush radius so per-pixel watercolor mixing stays responsive.
      return Math.max(2, Math.min(220, safeDiameter / 2));
    case 'spray':
      return Math.max(2, safeDiameter / 2);
    case 'sketchy':
      // SketchyBrush uses thin filament strokes + scale for web reach.
      return Math.max(0.5, Math.min(18, safeDiameter / 24));
    case 'eraser':
      return Math.max(2, safeDiameter / 2);
    default:
      return Math.max(1, safeDiameter / 2);
  }
}

export function createBrush(presetId, history = createHistoryStub()) {
  const id = normalizePresetId(presetId);
  let brush;
  if (id === 'pen') {
    brush = new PenBrush();
    brush.setAlpha(ALPHA_CIRCLE);
    brush.setSpacing(0.25);
    brush.setOpacity(1);
    brush.setScatter(0);
    brush.sizePressure(true);
    brush.opacityPressure(false);
    brush.scatterPressure(false);
  } else if (id === 'spray') {
    brush = new PenBrush();
    brush.setAlpha(ALPHA_CHALK);
    brush.setSpacing(0.45);
    brush.setOpacity(0.85);
    brush.setScatter(1.4);
    brush.sizePressure(false);
    brush.opacityPressure(false);
    brush.scatterPressure(false);
  } else if (id === 'blend') {
    brush = new BlendBrush();
    brush.setOpacity(0.65);
    brush.setBlending(0.65);
    brush.setSizePressure(true);
    brush.setOpacityPressure(false);
  } else if (id === 'sketchy') {
    brush = new SketchyBrush();
    brush.setOpacity(0.28);
    brush.setBlending(0.35);
    brush.setScale(1);
  } else {
    brush = new EraserBrush();
    brush.setTransparentBG(true);
    brush.setOpacity(1);
    brush.sizePressure(false);
    brush.opacityPressure(false);
  }

  brush.setHistory(history);
  return brush;
}

export function applyBrushSettings(presetId, brush, { color, size, context } = {}) {
  const id = normalizePresetId(presetId);

  if (context) {
    if (id === 'eraser') {
      brush.setLayer({ index: 0, context });
    } else if (id === 'blend') {
      brush.setContext(context, 'frame');
    } else {
      brush.setContext(context);
    }
  }

  if (color !== undefined && id !== 'eraser') {
    brush.setColor(hexToRgb(color));
  }

  if (size !== undefined) {
    const mapped = mapBrushSize(id, size);
    brush.setSize(mapped);
    if (id === 'sketchy') {
      const safeDiameter = Math.max(1, Number(size) || 1);
      brush.setScale(Math.max(0.6, Math.min(3.5, safeDiameter / 45)));
    }
  }
}

export function getBrushPreset(presetId) {
  return BRUSH_PRESETS[normalizePresetId(presetId)];
}
