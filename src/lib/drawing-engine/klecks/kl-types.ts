// Minimal Klecks & BB types required by the vendored Canvas2D brushes.

export type TVector2D = {
    x: number;
    y: number;
};

export type TRect = {
    x: number;
    y: number;
    width: number;
    height: number;
};

export type TBoundsType = 'index' | 'coordinate';

export type TIndexBounds = {
    type: 'index';
    x1: number;
    y1: number;
    x2: number;
    y2: number;
};

export type TCoordinateBounds = {
    type: 'coordinate';
    x1: number;
    y1: number;
    x2: number;
    y2: number;
};

export type TRgb = {
    r: number;
    g: number;
    b: number;
};

export type TRgba = {
    r: number;
    g: number;
    b: number;
    a: number;
};

export type TPressureInput = {
    x: number;
    y: number;
    pressure: number;
};

export type TDrawDownEvent = {
    type: 'down';
    scale: number;
    shiftIsPressed: boolean;
    pressure: number;
    isCoalesced: boolean;
    x: number;
    y: number;
};

export type TDrawMoveEvent = {
    type: 'move';
    scale: number;
    shiftIsPressed: boolean;
    pressure: number;
    isCoalesced: boolean;
    x: number;
    y: number;
};

export type TDrawUpEvent = {
    type: 'up';
    scale: number;
    shiftIsPressed: boolean;
    isCoalesced: boolean;
};

export type TDrawLineEvent = {
    type: 'line';
    x0: number | null;
    y0: number | null;
    x1: number;
    y1: number;
    pressure0: number | null;
    pressure1: number;
};

export type TDrawEvent = TDrawDownEvent | TDrawMoveEvent | TDrawUpEvent | TDrawLineEvent;

export type TKlCanvasLayer = {
    index: number;
    context: CanvasRenderingContext2D;
};

export type MultiPolygon = unknown;
