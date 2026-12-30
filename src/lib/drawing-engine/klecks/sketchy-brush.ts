// Vendored from bitbof/klecks (MIT License) with KlHistory & selection adapted for ARTWORLD.
import { BB } from './bb';
import { MultiPolygon, TIndexBounds, TPressureInput, TRgb } from './kl-types';
import {
    KlHistory,
    canvasToLayerTiles,
    createHistoryStub,
    getMultiPolyBounds,
    getPushableLayerChange,
    getSelectionPath2d,
} from './history-stub';
import { intersectBounds } from './math';

export class SketchyBrush {
    private context: CanvasRenderingContext2D = {} as CanvasRenderingContext2D;
    private settingColor: TRgb = { r: 0, g: 0, b: 0 };
    private settingSize: number = 1;
    private settingOpacity: number = 0.2;
    private settingBlending: number = 0.5;
    private settingScale: number = 1;
    private lastX: number = 0;
    private lastY: number = 0;
    private inputIsDrawing: boolean = false;
    private lastInput: TPressureInput = { x: 0, y: 0, pressure: 0 };
    private klHistory: KlHistory = createHistoryStub();
    private sketchySeed: number = 0;
    private points: [number, number][] = [];
    private count: number = 0;
    private readonly mixMode = [
        (c1: TRgb): TRgb => c1,
        (c1: TRgb, c2: TRgb): TRgb => {
            const result = new BB.RGB(c1.r, c1.g, c1.b);
            result.r *= c2.r / 255;
            result.g *= c2.g / 255;
            result.b *= c2.b / 255;
            return result;
        },
    ];

    private changedBounds: TIndexBounds | undefined;
    private selection: MultiPolygon | undefined;
    private selectionPath: Path2D | undefined;
    private selectionBounds: TIndexBounds | undefined;

    private rand(): number {
        this.sketchySeed++;
        return Math.sin(6324634.2345 * Math.cos(this.sketchySeed * 5342.3423)) * 0.5 + 0.5;
    }

    constructor() {}

    setHistory(klHistory: KlHistory): void {
        this.klHistory = klHistory;
    }

    setSeed(s: number): void {
        this.sketchySeed = parseInt('' + s, 10);
    }

    getSeed(): number {
        return parseInt('' + this.sketchySeed, 10);
    }

    getSize(): number {
        return this.settingSize / 2;
    }

    setColor(c: TRgb): void {
        this.settingColor = { r: c.r, g: c.g, b: c.b };
    }

    getOpacity(): number {
        return this.settingOpacity;
    }

    setOpacity(o: number): void {
        this.settingOpacity = o;
    }

    getBlending(): number {
        return this.settingBlending;
    }

    setBlending(b: number): void {
        this.settingBlending = b;
    }

    setSize(s: number): void {
        this.settingSize = s * 2;
    }

    getScale(): number {
        return this.settingScale;
    }

    setScale(s: number): void {
        this.settingScale = s;
    }

    setContext(c: CanvasRenderingContext2D): void {
        this.context = c;
    }

    startLine(x: number, y: number, _pressure: number = 1, shift?: boolean): void {
        this.selection = this.klHistory.getComposed().selection.value;
        this.selectionPath = this.selection ? getSelectionPath2d(this.selection) : undefined;
        this.selectionBounds = this.selection
            ? getMultiPolyBounds(this.selection, 'index')
            : undefined;
        this.changedBounds = undefined;
        if (shift && this.lastInput.x) {
            this.inputIsDrawing = true;
            this.endLine();
        } else {
            this.inputIsDrawing = true;
            this.lastX = x;
            this.lastY = y;
            this.lastInput.x = x;
            this.lastInput.y = y;
        }
    }

    goLine(p_x: number, p_y: number, _pressure: number = 1, preMixedColor?: TRgb): void {
        if (!this.inputIsDrawing || (p_x === this.lastInput.x && p_y === this.lastInput.y)) {
            return;
        }

        const x = parseInt('' + p_x, 10);
        const y = parseInt('' + p_y, 10);
        this.points.push([x, y]);

        let mixr = this.settingColor.r;
        let mixg = this.settingColor.g;
        let mixb = this.settingColor.b;

        if (preMixedColor) {
            mixr = preMixedColor.r;
            mixg = preMixedColor.g;
            mixb = preMixedColor.b;
        } else if (this.settingBlending !== 0) {
            if (
                x + 5 >= 0 &&
                y + 5 >= 0 &&
                x - 5 < this.context.canvas.width - 1 &&
                y - 5 < this.context.canvas.height - 1
            ) {
                let sampleR = 0;
                let sampleG = 0;
                let sampleB = 0;
                const mixX = Math.min(this.context.canvas.width - 1, Math.max(0, x - 5));
                const mixY = Math.min(this.context.canvas.height - 1, Math.max(0, y - 5));
                let mixW = Math.min(this.context.canvas.width - 1, Math.max(0, x + 5));
                let mixH = Math.min(this.context.canvas.height - 1, Math.max(0, y + 5));
                mixW -= mixX;
                mixH -= mixY;

                let countMix = 0;
                if (mixW > 0 && mixH > 0) {
                    const imDat = this.context.getImageData(mixX, mixY, mixW, mixH);
                    for (let i = 0; i < imDat.data.length; i += 4) {
                        if (imDat.data[i + 3] > 0) {
                            sampleR += imDat.data[i + 0];
                            sampleG += imDat.data[i + 1];
                            sampleB += imDat.data[i + 2];
                            countMix++;
                        }
                    }
                }

                if (countMix > 0) {
                    sampleR /= countMix;
                    sampleG /= countMix;
                    sampleB /= countMix;
                    const mixed = this.mixMode[0](
                        new BB.RGB(sampleR, sampleG, sampleB),
                        this.settingColor,
                    );
                    mixr = parseInt(
                        '' + BB.mix(this.settingColor.r, mixed.r, this.settingBlending),
                        10,
                    );
                    mixg = parseInt(
                        '' + BB.mix(this.settingColor.g, mixed.g, this.settingBlending),
                        10,
                    );
                    mixb = parseInt(
                        '' + BB.mix(this.settingColor.b, mixed.b, this.settingBlending),
                        10,
                    );
                }
            }
        }

        this.context.save();
        this.selectionPath && this.context.clip(this.selectionPath);
        this.context.strokeStyle =
            'rgba(' + mixr + ', ' + mixg + ', ' + mixb + ', ' + this.settingOpacity + ')';
        this.context.lineWidth = this.settingSize;

        this.context.beginPath();
        this.context.moveTo(this.lastX, this.lastY);
        this.context.lineTo(x, y);

        for (let e = 0; e < this.points.length; e++) {
            const b = this.points[e][0] - this.points[this.count][0];
            const a = this.points[e][1] - this.points[this.count][1];
            const g = b * b + a * a;
            if (
                g < 4000 * this.settingScale * this.settingScale &&
                this.rand() > g / 2000 / this.settingScale / this.settingScale
            ) {
                this.context.moveTo(
                    this.points[this.count][0] + b * 0.3,
                    this.points[this.count][1] + a * 0.3,
                );
                this.context.lineTo(this.points[e][0] - b * 0.3, this.points[e][1] - a * 0.3);
            }
        }

        this.context.stroke();
        this.context.restore();

        this.count++;
        this.lastX = x;
        this.lastY = y;
        this.lastInput.x = x;
        this.lastInput.y = y;

        this.changedBounds = BB.updateBounds(this.changedBounds, {
            type: 'index',
            x1: Math.floor(x - this.settingSize / 2),
            y1: Math.floor(y - this.settingSize / 2),
            x2: Math.ceil(x + this.settingSize / 2),
            y2: Math.ceil(y + this.settingSize / 2),
        });
    }

    endLine(): void {
        this.inputIsDrawing = false;
        this.count = 0;
        this.points = [];

        if (this.changedBounds) {
            const boundsWithinSelection = intersectBounds(this.changedBounds, this.selectionBounds);
            const layerData = canvasToLayerTiles(this.context.canvas, boundsWithinSelection);
            if (layerData.some((item) => item)) {
                this.klHistory.push(
                    getPushableLayerChange(this.klHistory.getComposed(), layerData),
                );
            }
        }
    }

    drawLineSegment(x1: number, y1: number, x2: number, y2: number): void {
        this.changedBounds = undefined;
        this.lastInput.x = x2;
        this.lastInput.y = y2;

        if (this.inputIsDrawing || x1 === undefined) {
            return;
        }
        this.selection = this.klHistory.getComposed().selection.value;
        this.selectionPath = this.selection ? getSelectionPath2d(this.selection) : undefined;
        this.selectionBounds = this.selection
            ? getMultiPolyBounds(this.selection, 'index')
            : undefined;

        this.context.save();
        this.selectionPath && this.context.clip(this.selectionPath);
        this.context.lineWidth = this.settingSize;
        this.context.strokeStyle =
            'rgba(' +
            this.settingColor.r +
            ', ' +
            this.settingColor.g +
            ', ' +
            this.settingColor.b +
            ', ' +
            this.settingOpacity +
            ')';
        this.context.beginPath();
        this.context.moveTo(x1, y1);
        this.context.lineTo(x2, y2);
        this.context.stroke();
        this.context.restore();
    }

    isDrawing(): boolean {
        return this.inputIsDrawing;
    }
}
