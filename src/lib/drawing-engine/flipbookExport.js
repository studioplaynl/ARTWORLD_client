const FLIPBOOK_CANVAS_WIDTH = 2480;
const FLIPBOOK_CANVAS_HEIGHT = 3508;
const NUM_ROWS = 4;
const NUM_COLS = 2;
const MIN_NUM_SHEETS = 3;
const OFFSET_X = 468;
const OFFSET_Y = 123;
const TEMPLATE_IMAGE_WIDTH = 700;

const NUMBER_ASSET_PATHS = [
  './assets/printSheet/flipbook/flipbook_number_w_dots1-fs8.png',
  './assets/printSheet/flipbook/flipbook_number_w_dots2-fs8.png',
  './assets/printSheet/flipbook/flipbook_number_w_dots3-fs8.png',
  './assets/printSheet/flipbook/flipbook_number_w_dots4-fs8.png',
  './assets/printSheet/flipbook/flipbook_number_w_dots5-fs8.png',
  './assets/printSheet/flipbook/flipbook_number_w_dots6-fs8.png',
  './assets/printSheet/flipbook/flipbook_number_w_dots7-fs8.png',
  './assets/printSheet/flipbook/flipbook_number_w_dots8-fs8.png',
  './assets/printSheet/flipbook/flipbook_number_w_dots9-fs8.png',
  './assets/printSheet/flipbook/flipbook_number_w_dots10-fs8.png',
  './assets/printSheet/flipbook/flipbook_number_w_dots11-fs8.png',
  './assets/printSheet/flipbook/flipbook_number_w_dots12-fs8.png',
];

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

export function downloadFlipbookCanvas(canvas, downloadFileName) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve();
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = downloadFileName;
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      resolve();
    }, 'image/png');
  });
}

/**
 * Render printable A4 flipbook sheets directly from FrameEngine's HTMLCanvasElement[]
 * and trigger PNG downloads for each sheet.
 *
 * @param {HTMLCanvasElement[]} frameCanvases
 * @param {string} filename
 */
export async function exportFlipbook(frameCanvases, filename) {
  if (!frameCanvases || frameCanvases.length === 0) {
    return;
  }

  const framesPerSheet = NUM_ROWS * NUM_COLS;
  const repeatsRoundedUp = Math.ceil((framesPerSheet * MIN_NUM_SHEETS) / frameCanvases.length);
  const framesTotal = repeatsRoundedUp * frameCanvases.length;
  const totalCanvases = Math.ceil(framesTotal / framesPerSheet);

  const [flipbookFrame, ...numbersAndDotsImages] = await Promise.all([
    loadImage('./assets/printSheet/flipbook/flipbook_template_frame.jpg'),
    ...NUMBER_ASSET_PATHS.map((path) => loadImage(path)),
  ]);

  let currentTemplateFrame = 0;
  let framesTotalSoFar = 0;

  for (let i = 0; i < totalCanvases; i++) {
    const canvas = document.createElement('canvas');
    canvas.className = 'flipbook-canvas';
    canvas.id = String(i + 1);
    canvas.width = FLIPBOOK_CANVAS_WIDTH;
    canvas.height = FLIPBOOK_CANVAS_HEIGHT;

    const ctx = canvas.getContext('2d');

    for (let j = 0; j < NUM_ROWS; j++) {
      for (let k = 0; k < NUM_COLS; k++) {
        if (framesTotalSoFar >= framesTotal) break;

        const x = k * TEMPLATE_IMAGE_WIDTH + OFFSET_X * (k + 1);
        const y = j * TEMPLATE_IMAGE_WIDTH + OFFSET_Y * (j + 1);

        // Empty flipbook frame border
        ctx.drawImage(flipbookFrame, x - OFFSET_X + 30, y);

        // Sheet number indicator symbols
        const symbolSize = flipbookFrame.width / 14;
        for (let m = 0; m < i + 1; m++) {
          ctx.drawImage(
            flipbookFrame,
            x - OFFSET_X + 80 + 13 * (m + 1),
            y + 50 + 13 * (m + 1),
            symbolSize,
            symbolSize,
          );
        }

        // Frame number + dots badge
        const badge = numbersAndDotsImages[currentTemplateFrame % numbersAndDotsImages.length];
        if (badge) {
          ctx.drawImage(badge, x - OFFSET_X + 50, y + OFFSET_Y * 3.2);
        }

        // Draw frame directly from its HTMLCanvasElement
        ctx.drawImage(
          frameCanvases[currentTemplateFrame],
          x,
          y + 20,
          TEMPLATE_IMAGE_WIDTH,
          TEMPLATE_IMAGE_WIDTH,
        );

        framesTotalSoFar++;
        currentTemplateFrame++;
        if (currentTemplateFrame === frameCanvases.length) {
          currentTemplateFrame = 0;
        }
      }
    }

    // eslint-disable-next-line no-await-in-loop
    await downloadFlipbookCanvas(canvas, `${filename}_FB_${i + 1}.png`);
    canvas.width = 0;
    canvas.height = 0;
  }
}
