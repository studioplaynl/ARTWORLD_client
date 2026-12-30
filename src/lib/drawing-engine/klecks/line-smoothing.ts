import { BB } from './bb';
import { TDrawEvent, TDrawMoveEvent } from './kl-types';

/**
 * From stabilizer level (0-5) to line-smoothing value (0-1).
 */
export function translateSmoothing(s: number): number {
    if (s === 1) {
        return 1 - 0.5;
    }
    if (s === 2) {
        return 1 - 0.16;
    }
    if (s === 3) {
        return 1 - 0.035;
    }
    if (s === 4) {
        return 1 - 0.0175;
    }
    if (s === 5) {
        return 1 - 0.00875;
    }
    return s;
}

/**
 * Line smoothing via exponential moving average of pointer position & pressure.
 */
export class LineSmoothing {
    private chainOut: ((drawEvent: TDrawEvent) => void) | undefined;
    private smoothing: number;
    private lastMixedInput:
        | {
              x: number;
              y: number;
              pressure: number;
          }
        | undefined;
    private interval: ReturnType<typeof setInterval> | undefined;
    private timeout: ReturnType<typeof setTimeout> | undefined;

    constructor(p: {
        smoothing: number; // 0-1, 0: no smoothing, 1: 100% smoothing
    }) {
        this.smoothing = BB.clamp(p.smoothing, 0, 1);
    }

    chainIn(event: TDrawEvent): TDrawEvent | null {
        event = BB.copyObj(event);
        clearTimeout(this.timeout);
        clearInterval(this.interval);

        if (event.type === 'down') {
            this.lastMixedInput = {
                x: event.x,
                y: event.y,
                pressure: event.pressure,
            };
        }

        if (event.type === 'move' && this.lastMixedInput) {
            const inputX = event.x;
            const inputY = event.y;
            const inputPressure = event.pressure;

            event.x = BB.mix(event.x, this.lastMixedInput.x, this.smoothing);
            event.y = BB.mix(event.y, this.lastMixedInput.y, this.smoothing);
            event.pressure = BB.mix(event.pressure, this.lastMixedInput.pressure, this.smoothing);
            this.lastMixedInput = {
                x: event.x,
                y: event.y,
                pressure: event.pressure,
            };

            if (this.smoothing > 0) {
                this.timeout = setTimeout(() => {
                    this.interval = setInterval(() => {
                        if (!this.lastMixedInput) {
                            this.cancel();
                            return;
                        }
                        const catchupEvent = JSON.parse(JSON.stringify(event)) as TDrawMoveEvent;

                        catchupEvent.x = BB.mix(inputX, this.lastMixedInput.x, this.smoothing);
                        catchupEvent.y = BB.mix(inputY, this.lastMixedInput.y, this.smoothing);
                        catchupEvent.pressure = BB.mix(
                            inputPressure,
                            this.lastMixedInput.pressure,
                            this.smoothing,
                        );
                        this.lastMixedInput = {
                            x: catchupEvent.x,
                            y: catchupEvent.y,
                            pressure: catchupEvent.pressure,
                        };

                        this.chainOut?.(catchupEvent);
                    }, 35);
                }, 80);
            }
        }

        if (event.type === 'up') {
            this.lastMixedInput = undefined;
        }

        return event;
    }

    setChainOut(func: (drawEvent: TDrawEvent) => void): void {
        this.chainOut = func;
    }

    setSmoothing(s: number): void {
        this.smoothing = BB.clamp(s, 0, 1);
    }

    cancel(): void {
        clearTimeout(this.timeout);
        clearInterval(this.interval);
        this.timeout = undefined;
        this.interval = undefined;
        this.lastMixedInput = undefined;
    }
}
