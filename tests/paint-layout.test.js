import { expect, it } from 'vitest';
import { paintLayout } from '../src/routes/apps/paintLayout';

const screens = [
  [1704,2000], [1591,2037], [1576,1379], [1440,900], [1024,768],
  [900,900], [768,800], [390,390], [820,1180], [390,844],
  [320,568], [844,390], [568,320], [599,600], [600,599],
];

it.each(screens)('fits the paper and controls at %i × %i', (w,h) => {
  for (const animated of [true,false]) {
    const width = w - 20;
    const height = h - 56;
    const {size, rail, gap, mode, toolsHeight, toolsWidth, frame} = paintLayout(width, height, animated);
    const group = size + (animated ? rail + gap : 0);
    expect(size).toBeGreaterThan(120);
    expect(mode === 'side' ? group + gap + toolsWidth : Math.max(group, toolsWidth)).toBeLessThanOrEqual(width);
    expect(mode === 'side' ? Math.max(size, toolsHeight) : size + gap + toolsHeight).toBeLessThanOrEqual(height);
    if (animated) {
      expect(frame).toBeGreaterThan(20);
      expect(4 * frame + 40).toBeLessThanOrEqual(size);
    }
  }
});
