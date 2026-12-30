import { MultiPolygon, TIndexBounds } from './kl-types';

/**
 * Minimal adapter replacing Klecks' KlHistory and tile/selection helpers.
 * FrameEngine manages per-frame ImageData undo/redo directly, and ARTWORLD
 * does not use polygon selections.
 */
export const HISTORY_TILE_SIZE = 256;

export type TComposedHistoryStub = {
    selection: { value: MultiPolygon | undefined };
    layerMap: Record<string, { tiles: unknown[] }>;
};

export interface KlHistory {
    getComposed(): TComposedHistoryStub;
    push(entry: unknown): void;
}

export function createHistoryStub(): KlHistory {
    const composed: TComposedHistoryStub = {
        selection: { value: undefined },
        layerMap: {},
    };
    return {
        getComposed: () => composed,
        push: () => {},
    };
}

export function getPushableLayerChange(_composed: unknown, _tiles: unknown): unknown {
    return undefined;
}

export function canvasAndChangedTilesToLayerTiles(
    _canvas: HTMLCanvasElement,
    _changedTiles: boolean[],
): unknown[] {
    return [];
}

export function canvasToLayerTiles(
    _canvas: HTMLCanvasElement,
    _bounds: TIndexBounds | undefined,
): unknown[] {
    return [];
}

export function getChangedTiles(
    _bounds: TIndexBounds,
    _width: number,
    _height: number,
): boolean[] {
    return [];
}

export function updateChangedTiles(
    existing: boolean[],
    _next: boolean[],
): boolean[] {
    return existing;
}

export function getSelectionPath2d(_selection: MultiPolygon): Path2D | undefined {
    return undefined;
}

export function getMultiPolyBounds(
    _selection: MultiPolygon,
    _type: 'index',
): TIndexBounds | undefined {
    return undefined;
}

export function getBinaryMask(
    _selection: MultiPolygon,
    _width: number,
    _height: number,
): Uint8Array | undefined {
    return undefined;
}

export function createImageDataTile(data: ImageData): { data: ImageData } {
    return { data };
}
