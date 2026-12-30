import { TDrawEvent } from './kl-types';

/**
 * Cleans up DrawEvents so they strictly follow: down -> n x move -> up.
 * Vendored from bitbof/klecks (MIT License).
 */
export class LineSanitizer {
    private chainOut: ((drawEvent: TDrawEvent) => void) | undefined;
    private isDrawing: boolean = false;

    chainIn(event: TDrawEvent): TDrawEvent | null {
        if (event.type === 'down') {
            if (this.isDrawing) {
                this.chainOut &&
                    this.chainOut({
                        type: 'up',
                        scale: event.scale,
                        shiftIsPressed: event.shiftIsPressed,
                        isCoalesced: false,
                    });
            } else {
                this.isDrawing = true;
            }
        }
        if (!this.isDrawing && (event.type === 'move' || event.type === 'up')) {
            return null;
        }

        if (event.type === 'up' && this.isDrawing) {
            this.isDrawing = false;
        }

        return event;
    }

    setChainOut(func: (drawEvent: TDrawEvent) => void): void {
        this.chainOut = func;
    }

    getIsDrawing(): boolean {
        return this.isDrawing;
    }

    reset(): void {
        this.isDrawing = false;
    }
}
