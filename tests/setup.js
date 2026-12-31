import { vi } from 'vitest';

if (typeof globalThis.PointerEvent === 'undefined') {
  globalThis.PointerEvent = globalThis.MouseEvent;
}

vi.mock('phaser', () => {
  class Vector2 {
    constructor(x = 0, y = 0) {
      this.x = x;
      this.y = y;
    }

    length() {
      return Math.hypot(this.x, this.y);
    }
  }

  return {
    AUTO: 'AUTO',
    Scale: { FIT: 'FIT', RESIZE: 'RESIZE' },
    Math: {
      Vector2,
      Distance: {
        Between: (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1),
      },
    },
  };
});

vi.mock('../src/nakama.svelte', () => ({
  SSL: false,
  client: {
    getAccount: vi.fn(),
    getUsers: vi.fn(),
    readStorageObjects: vi.fn(),
    listStorageObjects: vi.fn(),
    createSocket: vi.fn(),
  },
}));
