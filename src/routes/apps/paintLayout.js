// Inputs are the usable bounds after safe areas and the top controls.
export function paintLayout(width, height, animated) {
  const compact = width < 600 || height < 480;
  const gap = compact ? 10 : 20;
  const rail = animated ? (compact ? 56 : Math.min(96, Math.round(width * 0.088))) : 0;
  const available = width - (animated ? rail + gap : 0);
  const panelWidth = Math.min(322, Math.max(240, Math.round(width * 0.235)));
  const split = width >= 560;
  const panelHeight = split
    ? Math.max(166, Math.min(252, Math.round(height * 0.22)))
    : Math.max(158, Math.min(250, Math.round(height * 0.42)));
  const beside = Math.min(available - panelWidth - gap, height);
  const below = Math.min(available, height - panelHeight - gap);
  const side = height >= 250 && beside >= below;
  const size = Math.max(1, Math.floor(side ? beside : below));
  const bottomWidth = split ? Math.min(870, Math.max(560, size + width - available)) : 408;
  const toolsWidth = side ? panelWidth : Math.min(width, bottomWidth);
  const toolsHeight = side ? Math.min(height, Math.round(panelWidth * 1.57)) : panelHeight;
  const frame = Math.min(rail - 16, Math.floor((size - 40) / 4));
  return { size, gap, rail, frame: animated ? frame : 0, toolsWidth, toolsHeight,
    mode: side ? 'side' : split ? 'split' : 'stack' };
}
