export type CandleDirection = 'Bull' | 'Bear' | 'Unknown';

export interface ChartRead {
  direction: CandleDirection;
  inkColumns: number;
}

export interface PriceRead {
  price: number | null;
  raw: string;
}

let workerPromise: Promise<Awaited<ReturnType<typeof import('tesseract.js').createWorker>>> | null = null;

function loadImage(base64: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not read the screen capture.'));
    image.src = `data:image/png;base64,${base64}`;
  });
}

function classify(r: number, g: number, b: number): 1 | -1 | 0 {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 25) return 0;
  if (g > 60 && g > r + 12 && g + 8 >= b && r < 190) return 1;
  if (r > 90 && r > g + 18 && r > b + 8) return -1;
  return 0;
}

export async function analyzeChart(pngBase64: string): Promise<ChartRead> {
  const image = await loadImage(pngBase64);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return { direction: 'Unknown', inkColumns: 0 };
  context.drawImage(image, 0, 0);
  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data, width, height } = frame;
  const bull = new Uint16Array(width);
  const bear = new Uint16Array(width);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const kind = classify(data[index], data[index + 1], data[index + 2]);
      if (kind === 1) bull[x] += 1;
      else if (kind === -1) bear[x] += 1;
    }
  }

  const minInk = Math.max(3, Math.floor(height * 0.02));
  let inkColumns = 0;
  let last = -1;
  for (let x = 0; x < width; x += 1) {
    if (bull[x] + bear[x] >= minInk) {
      inkColumns += 1;
      last = x;
    }
  }
  if (last < 0) return { direction: 'Unknown', inkColumns: 0 };

  const from = Math.max(0, last - 10);
  let bullSum = 0;
  let bearSum = 0;
  for (let x = from; x <= last; x += 1) {
    bullSum += bull[x];
    bearSum += bear[x];
  }
  if (bullSum === 0 && bearSum === 0) return { direction: 'Unknown', inkColumns };
  return { direction: bullSum >= bearSum ? 'Bull' : 'Bear', inkColumns };
}

function prepareForOcr(image: HTMLImageElement): HTMLCanvasElement {
  const scale = 4;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const source = document.createElement('canvas');
  source.width = width;
  source.height = height;
  const sourceContext = source.getContext('2d', { willReadFrequently: true });
  if (!sourceContext) return source;
  sourceContext.imageSmoothingEnabled = true;
  sourceContext.drawImage(image, 0, 0, width, height);
  const frame = sourceContext.getImageData(0, 0, width, height);
  const pixels = frame.data;
  const count = width * height;
  const luminance = new Float32Array(count);
  const colored = new Uint8Array(count);
  for (let pixel = 0; pixel < count; pixel += 1) {
    const index = pixel * 4;
    const red = pixels[index];
    const green = pixels[index + 1];
    const blue = pixels[index + 2];
    luminance[pixel] = 0.299 * red + 0.587 * green + 0.114 * blue;
    const max = Math.max(red, green, blue);
    const min = Math.min(red, green, blue);
    colored[pixel] = max - min > 40 && max > 70 ? 1 : 0;
  }
  const nearColor = dilate(colored, width, height, 6);
  const binary = sourceContext.createImageData(width, height);
  const out = binary.data;
  for (let pixel = 0; pixel < count; pixel += 1) {
    const lightDigit = luminance[pixel] > 155 && nearColor[pixel] === 1;
    const darkDigit = luminance[pixel] < 140 && colored[pixel] === 0;
    const value = lightDigit || darkDigit ? 0 : 255;
    const index = pixel * 4;
    out[index] = value;
    out[index + 1] = value;
    out[index + 2] = value;
    out[index + 3] = 255;
  }
  const pad = 18;
  const canvas = document.createElement('canvas');
  canvas.width = width + pad * 2;
  canvas.height = height + pad * 2;
  const context = canvas.getContext('2d');
  if (!context) return source;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const plate = document.createElement('canvas');
  plate.width = width;
  plate.height = height;
  plate.getContext('2d')?.putImageData(binary, 0, 0);
  context.drawImage(plate, pad, pad);
  return canvas;
}

function dilate(source: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const across = new Uint8Array(source.length);
  const result = new Uint8Array(source.length);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      let hit = 0;
      const from = Math.max(0, x - radius);
      const to = Math.min(width - 1, x + radius);
      for (let next = from; next <= to; next += 1) {
        if (source[row + next] === 1) {
          hit = 1;
          break;
        }
      }
      across[row + x] = hit;
    }
  }
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) {
      let hit = 0;
      const from = Math.max(0, y - radius);
      const to = Math.min(height - 1, y + radius);
      for (let next = from; next <= to; next += 1) {
        if (across[next * width + x] === 1) {
          hit = 1;
          break;
        }
      }
      result[y * width + x] = hit;
    }
  }
  return result;
}

export function parsePrice(raw: string): number | null {
  const matches = raw.match(/\d[\d.,]*/g);
  if (!matches?.length) return null;
  const token = [...matches].sort((left, right) => right.length - left.length)[0];
  let normalized = token;
  if (token.includes(',') && token.includes('.')) {
    normalized = token.replace(/,/g, '');
  } else if (token.includes(',') && /,\d{1,2}$/.test(token)) {
    normalized = token.replace(',', '.');
  } else {
    normalized = token.replace(/,/g, '');
  }
  const value = Number(normalized);
  return Number.isFinite(value) && value > 0 ? value : null;
}

async function ocrWorker() {
  if (!workerPromise) {
    workerPromise = import('tesseract.js').then(async (mod) => {
      const created = await mod.createWorker('eng');
      await created.setParameters({
        tessedit_char_whitelist: '0123456789.,',
        tessedit_pageseg_mode: mod.PSM.SINGLE_LINE
      });
      return created;
    });
  }
  return workerPromise;
}

export async function readPrice(pngBase64: string): Promise<PriceRead> {
  const image = await loadImage(pngBase64);
  const canvas = prepareForOcr(image);
  const worker = await ocrWorker();
  const result = await worker.recognize(canvas);
  const raw = (result.data.text ?? '').replace(/\s+/g, ' ').trim();
  return { price: parsePrice(raw), raw };
}
