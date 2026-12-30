import { TCoordinateBounds, TIndexBounds, TVector2D } from './kl-types';

export function mix(a: number, b: number, f: number): number {
    return a * (1 - f) + b * f;
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
    return Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2);
}

export function distSquared(ax: number, ay: number, bx: number, by: number): number {
    return (ax - bx) ** 2 + (ay - by) ** 2;
}

export function lenSquared(x: number, y: number): number {
    return x * x + y * y;
}

export function pointsToAngleRad(p1: TVector2D, p2: TVector2D): number {
    return Math.atan2(p2.y - p1.y, p2.x - p1.x);
}

export function pointsToAngleDeg(p1: TVector2D, p2: TVector2D): number {
    return (pointsToAngleRad(p1, p2) * 180) / Math.PI;
}

export function clamp(num: number, min: number, max: number): number {
    return num < min ? min : num > max ? max : num;
}

export function updateBounds<GBoundsType extends TCoordinateBounds | TIndexBounds>(
    target: GBoundsType | undefined,
    bounds: GBoundsType | undefined,
): GBoundsType {
    if (!bounds && !target) {
        throw new Error('at least one param needs to be defined');
    }
    if (!bounds) {
        return target!;
    }
    if (!target) {
        target = {
            type: bounds.type,
            x1: bounds.x1,
            y1: bounds.y1,
            x2: bounds.x2,
            y2: bounds.y2,
        } as GBoundsType;
    } else {
        target.x1 = Math.min(target.x1, bounds.x1);
        target.y1 = Math.min(target.y1, bounds.y1);
        target.x2 = Math.max(target.x2, bounds.x2);
        target.y2 = Math.max(target.y2, bounds.y2);
    }
    return target;
}

export function intersectBounds<GBoundsType extends TCoordinateBounds | TIndexBounds>(
    bounds: GBoundsType | undefined,
    limit: GBoundsType | undefined,
): GBoundsType | undefined {
    if (!bounds) {
        return undefined;
    }
    if (!limit) {
        return bounds;
    }
    const x1 = Math.max(limit.x1, bounds.x1);
    const y1 = Math.max(limit.y1, bounds.y1);
    const x2 = Math.min(limit.x2, bounds.x2);
    const y2 = Math.min(limit.y2, bounds.y2);

    if (x1 > x2 || y1 > y2) {
        return undefined;
    }
    return { type: bounds?.type ?? limit?.type, x1, y1, x2, y2 } as GBoundsType;
}
