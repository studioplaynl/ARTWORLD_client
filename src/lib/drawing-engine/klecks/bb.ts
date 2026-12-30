import { BezierLine } from './line';
import {
    clamp,
    dist,
    intersectBounds,
    lenSquared,
    mix,
    pointsToAngleDeg,
    updateBounds,
} from './math';
import { Vec2 } from './vec2';

export class RGB {
    r: number;
    g: number;
    b: number;
    constructor(r: number, g: number, b: number) {
        this.r = r;
        this.g = g;
        this.b = b;
    }
}

export function canvas(w?: number, h?: number): HTMLCanvasElement {
    const result = document.createElement('canvas');
    if (w !== undefined && h !== undefined) {
        result.width = w;
        result.height = h;
    }
    return result;
}

export function ctx(canvasEl: HTMLCanvasElement): CanvasRenderingContext2D {
    return canvasEl.getContext('2d')!;
}

export function copyObj<T>(obj: T): T {
    return JSON.parse(JSON.stringify(obj));
}

export function createArray<T>(length: number, defaultValue: T): T[] {
    const result: T[] = [];
    for (let i = 0; i < length; i++) {
        result.push(defaultValue);
    }
    return result;
}

export const BB = {
    RGB,
    canvas,
    ctx,
    copyObj,
    createArray,
    clamp,
    dist,
    mix,
    lenSquared,
    pointsToAngleDeg,
    updateBounds,
    intersectBounds,
    BezierLine,
    Vec2,
};
