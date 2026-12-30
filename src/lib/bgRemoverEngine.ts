import type {
  CropBounds,
  EffectiveDespillMode,
  ProcessingSettings,
  ProcessStats,
  RemovalMethod,
} from '../types';

export interface NamedColorPreset {
  key: string;
  label: string;
  hex: string;
  rgb: [number, number, number];
}

/** Matches NAMED_COLORS from Oriphi0311/bg-remover/remove_green.py */
export const NAMED_COLORS: NamedColorPreset[] = [
  { key: 'green', label: 'グリーン', hex: '#00FF00', rgb: [0, 255, 0] },
  { key: 'lime', label: 'ライム', hex: '#B8FF00', rgb: [184, 255, 0] },
  { key: 'magenta', label: 'マゼンタ', hex: '#FF00FF', rgb: [255, 0, 255] },
  { key: 'pink', label: 'ピンク', hex: '#FF00AA', rgb: [255, 0, 170] },
  { key: 'blue', label: 'ブルー', hex: '#0000FF', rgb: [0, 0, 255] },
  { key: 'cyan', label: 'シアン', hex: '#00E5FF', rgb: [0, 229, 255] },
  { key: 'red', label: 'レッド', hex: '#FF0000', rgb: [255, 0, 0] },
  { key: 'orange', label: 'オレンジ', hex: '#FF9900', rgb: [255, 153, 0] },
  { key: 'yellow', label: 'イエロー', hex: '#FFFF00', rgb: [255, 255, 0] },
  { key: 'white', label: 'ホワイト', hex: '#FFFFFF', rgb: [255, 255, 255] },
  { key: 'black', label: 'ブラック', hex: '#000000', rgb: [0, 0, 0] },
];

const NAMED_COLOR_MAP: Record<string, [number, number, number]> = Object.fromEntries(
  NAMED_COLORS.map((c) => [c.key, c.rgb]),
);

export function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${clampByte(r)}${clampByte(g)}${clampByte(b)}`;
}

export function parseColorSpec(spec: string): [number, number, number] | null {
  const s = spec.trim().toLowerCase();
  if (s in NAMED_COLOR_MAP) {
    return NAMED_COLOR_MAP[s];
  }
  const m6 = s.match(/^#?([0-9a-f]{6})$/);
  if (m6) {
    const hx = m6[1];
    return [
      parseInt(hx.slice(0, 2), 16),
      parseInt(hx.slice(2, 4), 16),
      parseInt(hx.slice(4, 6), 16),
    ];
  }
  const m3 = s.match(/^#?([0-9a-f]{3})$/);
  if (m3) {
    const hx = m3[1];
    return [
      parseInt(hx[0] + hx[0], 16),
      parseInt(hx[1] + hx[1], 16),
      parseInt(hx[2] + hx[2], 16),
    ];
  }
  return null;
}

/** Exact port of _sample_border_bg: per-channel median across top/bottom/left/right borders */
export function sampleBorderBg(imageData: ImageData): [number, number, number] {
  const { width: w, height: h, data } = imageData;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  const pushPx = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    rs.push(data[i]);
    gs.push(data[i + 1]);
    bs.push(data[i + 2]);
  };

  for (let x = 0; x < w; x++) {
    pushPx(x, 0);
    if (h > 1) pushPx(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    pushPx(0, y);
    if (w > 1) pushPx(w - 1, y);
  }

  const median = (arr: number[]) => {
    arr.sort((a, b) => a - b);
    const mid = arr.length >> 1;
    if (arr.length % 2 === 1) return arr[mid];
    return (arr[mid - 1] + arr[mid]) * 0.5;
  };

  return [median(rs), median(gs), median(bs)];
}

/** Matches _is_pure_green in remove_green.py */
export function isPureGreen(bg: [number, number, number]): boolean {
  return bg[1] - Math.max(bg[0], bg[2]) > 60.0;
}

/** Matches _detect_despill_mode in remove_green.py */
export function detectDespillMode(bg: [number, number, number]): EffectiveDespillMode {
  const [r, g, b] = bg;
  const sat = Math.max(r, g, b) - Math.min(r, g, b);
  if (sat < 50.0) return 'none';
  if (g - Math.max(r, b) > 60.0) return 'green';
  if (Math.min(r, b) - g > 60.0) return 'magenta';
  if (Math.min(g, b) - r > 60.0) return 'cyan';
  if (b - Math.max(r, g) > 60.0) return 'blue';
  if (r - Math.max(g, b) > 60.0) return 'red';
  return 'none';
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function applyDespillPixel(
  r: number,
  g: number,
  b: number,
  mode: EffectiveDespillMode,
): [number, number, number] {
  if (mode === 'green') {
    const maxRb = r > b ? r : b;
    return [r, g > maxRb ? maxRb : g, b];
  }
  if (mode === 'magenta') {
    const minRb = r < b ? r : b;
    const spill = minRb - g > 0 ? minRb - g : 0;
    return [clamp255(r - spill * 0.85), g, clamp255(b - spill * 0.85)];
  }
  if (mode === 'blue') {
    const maxRg = r > g ? r : g;
    return [r, g, b > maxRg ? maxRg : b];
  }
  if (mode === 'red') {
    const maxGb = g > b ? g : b;
    return [r > maxGb ? maxGb : r, g, b];
  }
  if (mode === 'cyan') {
    const minGb = g < b ? g : b;
    const spill = minGb - r > 0 ? minGb - r : 0;
    return [r, clamp255(g - spill * 0.85), clamp255(b - spill * 0.85)];
  }
  return [r, g, b];
}

/**
 * Flood-fill from image borders to identify background-connected pixels
 * (and a 2px halo for smooth anti-aliased edge unmixing).
 */
function buildContiguousMask(
  alphas: Float32Array,
  width: number,
  height: number,
): Uint8Array {
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const isPassable = (idx: number) => alphas[idx] < 0.99;

  const enqueue = (x: number, y: number) => {
    const idx = y * width + x;
    if (visited[idx] || !isPassable(idx)) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };

  for (let x = 0; x < width; x++) {
    enqueue(x, 0);
    if (height > 1) enqueue(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    enqueue(0, y);
    if (width > 1) enqueue(width - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0) {
      const ni = idx - 1;
      if (!visited[ni] && isPassable(ni)) {
        visited[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (x < width - 1) {
      const ni = idx + 1;
      if (!visited[ni] && isPassable(ni)) {
        visited[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (y > 0) {
      const ni = idx - width;
      if (!visited[ni] && isPassable(ni)) {
        visited[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (y < height - 1) {
      const ni = idx + width;
      if (!visited[ni] && isPassable(ni)) {
        visited[ni] = 1;
        queue[tail++] = ni;
      }
    }
  }

  return visited;
}

/**
 * Separable 2-pass morphological minimum filter on alpha channel.
 * Shrinks silhouettes inward by `radius` pixels to remove stubborn 1-3px halos.
 */
function erodeAlpha(
  alphas: Float32Array<ArrayBuffer>,
  width: number,
  height: number,
  radius: number,
): Float32Array<ArrayBuffer> {
  const r = Math.round(radius);
  if (r <= 0) return alphas;

  const temp = new Float32Array(alphas.length);
  const out = new Float32Array(alphas.length);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let minVal = alphas[row + x];
      const start = x - r < 0 ? 0 : x - r;
      const end = x + r >= width ? width - 1 : x + r;
      for (let kx = start; kx <= end; kx++) {
        const v = alphas[row + kx];
        if (v < minVal) minVal = v;
      }
      temp[row + x] = minVal;
    }
  }

  // Vertical pass
  for (let y = 0; y < height; y++) {
    const start = y - r < 0 ? 0 : y - r;
    const end = y + r >= height ? height - 1 : y + r;
    for (let x = 0; x < width; x++) {
      let minVal = temp[y * width + x];
      for (let ky = start; ky <= end; ky++) {
        const v = temp[ky * width + x];
        if (v < minVal) minVal = v;
      }
      out[y * width + x] = minVal;
    }
  }

  return out;
}

export function computePaddedCropBounds(
  contentBounds: CropBounds | null,
  imageWidth: number,
  imageHeight: number,
  padding: number,
): CropBounds | null {
  if (!contentBounds) return null;
  const pad = Math.max(0, Math.round(padding));
  const x = Math.max(0, contentBounds.x - pad);
  const y = Math.max(0, contentBounds.y - pad);
  const right = Math.min(imageWidth, contentBounds.x + contentBounds.width + pad);
  const bottom = Math.min(imageHeight, contentBounds.y + contentBounds.height + pad);
  return {
    x,
    y,
    width: Math.max(1, right - x),
    height: Math.max(1, bottom - y),
  };
}

export function cropImageData(
  imageData: ImageData,
  contentBounds: CropBounds | null,
  padding: number,
): ImageData {
  const bounds = computePaddedCropBounds(
    contentBounds,
    imageData.width,
    imageData.height,
    padding,
  );
  if (!bounds) return imageData;
  if (
    bounds.x === 0 &&
    bounds.y === 0 &&
    bounds.width === imageData.width &&
    bounds.height === imageData.height
  ) {
    return imageData;
  }

  const out = new Uint8ClampedArray(bounds.width * bounds.height * 4);
  const srcStride = imageData.width * 4;
  const dstStride = bounds.width * 4;
  const srcData = imageData.data;

  for (let y = 0; y < bounds.height; y++) {
    const srcStart = (bounds.y + y) * srcStride + bounds.x * 4;
    const dstStart = y * dstStride;
    out.set(srcData.subarray(srcStart, srcStart + dstStride), dstStart);
  }
  return new ImageData(out, bounds.width, bounds.height);
}

export interface ProcessResult {
  imageData: ImageData;
  alphaPreviewData: ImageData;
  stats: ProcessStats;
}

/**
 * Faithful TypeScript port of remove_background() from Oriphi0311/bg-remover/remove_green.py
 * with optional unmix toggle, despill strength, contiguous-only flood fill, and manual override mask.
 */
export function processImageData(
  source: ImageData,
  settings: ProcessingSettings,
  manualMask?: Int8Array,
): ProcessResult {
  const { width, height, data: src } = source;
  const total = width * height;

  const bg: [number, number, number] =
    settings.bgSpec.trim().toLowerCase() === 'auto'
      ? sampleBorderBg(source)
      : (parseColorSpec(settings.bgSpec) ?? sampleBorderBg(source));

  const bgHex = rgbToHex(bg[0], bg[1], bg[2]);
  const pureGreen = isPureGreen(bg);
  const method: RemovalMethod = pureGreen ? 'green_excess' : 'color_dist';

  const autoLow = pureGreen ? 18.0 : 65.0;
  const autoHigh = pureGreen ? 95.0 : 165.0;
  const lt = settings.low === null ? autoLow : settings.low;
  const ht = settings.high === null ? autoHigh : settings.high;
  const span = Math.max(1.0, ht - lt);
  const edgeGamma = Math.max(0.1, settings.gamma);

  const effectiveDespill: EffectiveDespillMode =
    settings.despill === 'auto' ? detectDespillMode(bg) : settings.despill;
  const despillStrength = Math.max(0, Math.min(1, settings.despillStrength));
  const spillDistLimit = settings.high === null ? 220.0 : settings.high + 60.0;

  // Pass 1: Compute base alpha and weighted distance
  const alphas = new Float32Array(total);
  const dists = new Float32Array(total);
  const gExcessArr = pureGreen ? new Float32Array(total) : null;

  const bgR = bg[0];
  const bgG = bg[1];
  const bgB = bg[2];

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const r = src[p];
    const g = src[p + 1];
    const b = src[p + 2];

    const dr = r - bgR;
    const dg = g - bgG;
    const db = b - bgB;
    const dist = Math.sqrt(2.0 * dr * dr + 4.0 * dg * dg + 3.0 * db * db);
    dists[i] = dist;

    let a: number;
    if (pureGreen) {
      const maxRb = r > b ? r : b;
      const gExcess = g - maxRb;
      gExcessArr![i] = gExcess;
      a = (ht - gExcess) / span;
      if (a < 0) a = 0;
      else if (a > 1) a = 1;

      if (gExcess > 25.0) {
        let distAlpha = (dist - 120.0) / 140.0;
        if (distAlpha < 0) distAlpha = 0;
        else if (distAlpha > 1) distAlpha = 1;
        if (distAlpha < a) a = distAlpha;
      }
    } else {
      a = (dist - lt) / span;
      if (a < 0) a = 0;
      else if (a > 1) a = 1;
    }

    alphas[i] = a;
  }

  // Optional border-connected flood fill mask
  const connected = settings.contiguousOnly
    ? buildContiguousMask(alphas, width, height)
    : null;

  // Prepare working alpha array (with optional contiguous protection + edge shrink)
  let workingAlphas = alphas;
  if (connected || settings.edgeShrink > 0) {
    const combined = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      combined[i] = connected && !connected[i] ? 1.0 : alphas[i];
    }
    workingAlphas =
      settings.edgeShrink > 0
        ? erodeAlpha(combined, width, height, settings.edgeShrink)
        : combined;
  }

  // Pass 2: Gamma tightening, unmix, despill, manual mask override, bounds scan, and RGBA packing
  const out = new Uint8ClampedArray(total * 4);
  const alphaOut = new Uint8ClampedArray(total * 4);
  let transparentCount = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const r = src[p];
    const g = src[p + 1];
    const b = src[p + 2];
    const origA = src[p + 3] / 255.0;

    const override = manualMask ? manualMask[i] : 0;

    if (override === 1) {
      // Force keep original pixel intact
      out[p] = r;
      out[p + 1] = g;
      out[p + 2] = b;
      out[p + 3] = src[p + 3];

      const aByte = src[p + 3];
      alphaOut[p] = aByte;
      alphaOut[p + 1] = aByte;
      alphaOut[p + 2] = aByte;
      alphaOut[p + 3] = 255;
      if (aByte === 0) {
        transparentCount++;
      } else if (aByte > 4) {
        const x = i % width;
        const y = (i - x) / width;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      continue;
    }

    if (override === -1) {
      // Force erase pixel
      out[p] = 0;
      out[p + 1] = 0;
      out[p + 2] = 0;
      out[p + 3] = 0;

      alphaOut[p] = 0;
      alphaOut[p + 1] = 0;
      alphaOut[p + 2] = 0;
      alphaOut[p + 3] = 255;
      transparentCount++;
      continue;
    }

    let a = workingAlphas[i];
    const dist = dists[i];
    const gExcess = gExcessArr ? gExcessArr[i] : 0;

    if (a > 0.0 && a < 1.0) {
      a = Math.pow(a, edgeGamma);
    }

    let outR = r;
    let outG = g;
    let outB = b;

    const shouldUnmix =
      settings.unmix &&
      a > 0.0 &&
      a < 0.92 &&
      (!pureGreen || gExcess > 8.0);

    if (shouldUnmix) {
      const safeA = a > 0.15 ? a : 0.15;
      outR = clamp255((r - (1.0 - a) * bgR) / safeA);
      outG = clamp255((g - (1.0 - a) * bgG) / safeA);
      outB = clamp255((b - (1.0 - a) * bgB) / safeA);
    }

    if (effectiveDespill !== 'none' && despillStrength > 0.0) {
      const inSpillZone =
        effectiveDespill === 'green'
          ? !connected || connected[i] === 1 || a < 0.98
          : a < 0.98 || dist < spillDistLimit;

      if (inSpillZone) {
        const [dr, dg, db] = applyDespillPixel(outR, outG, outB, effectiveDespill);
        if (despillStrength >= 0.999) {
          outR = dr;
          outG = dg;
          outB = db;
        } else {
          const inv = 1.0 - despillStrength;
          outR = outR * inv + dr * despillStrength;
          outG = outG * inv + dg * despillStrength;
          outB = outB * inv + db * despillStrength;
        }
      }
    }

    const finalA = a * origA;

    if (finalA <= 0.004) {
      out[p] = 0;
      out[p + 1] = 0;
      out[p + 2] = 0;
      out[p + 3] = 0;
      alphaOut[p] = 0;
      alphaOut[p + 1] = 0;
      alphaOut[p + 2] = 0;
      alphaOut[p + 3] = 255;
      transparentCount++;
    } else {
      const aByte = Math.round(finalA * 255.0);
      out[p] = Math.round(clamp255(outR));
      out[p + 1] = Math.round(clamp255(outG));
      out[p + 2] = Math.round(clamp255(outB));
      out[p + 3] = aByte;
      alphaOut[p] = aByte;
      alphaOut[p + 1] = aByte;
      alphaOut[p + 2] = aByte;
      alphaOut[p + 3] = 255;
      if (aByte > 4) {
        const x = i % width;
        const y = (i - x) / width;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const contentBounds: CropBounds | null =
    maxX >= minX && maxY >= minY
      ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
      : null;

  return {
    imageData: new ImageData(out, width, height),
    alphaPreviewData: new ImageData(alphaOut, width, height),
    stats: {
      width,
      height,
      bgHex,
      bgRgb: [Math.round(bgR), Math.round(bgG), Math.round(bgB)],
      method,
      effectiveDespill,
      transparentPct: total > 0 ? (transparentCount / total) * 100 : 0,
      autoLow,
      autoHigh,
      contentBounds,
    },
  };
}

/** Load an image File or URL into an ImageData + thumbnail data URL */
export async function loadImageSource(
  input: File | string,
  maxThumbSize = 140,
): Promise<{
  width: number;
  height: number;
  sourceImageData: ImageData;
  thumbnailUrl: string;
}> {
  const url = typeof input === 'string' ? input : URL.createObjectURL(input);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('画像の読み込みに失敗しました'));
      el.src = url;
    });

    const width = img.naturalWidth;
    const height = img.naturalHeight;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D コンテキストを初期化できませんでした');
    ctx.drawImage(img, 0, 0);
    const sourceImageData = ctx.getImageData(0, 0, width, height);

    const scale = Math.min(1, maxThumbSize / Math.max(width, height));
    const tw = Math.max(1, Math.round(width * scale));
    const th = Math.max(1, Math.round(height * scale));
    const tCanvas = document.createElement('canvas');
    tCanvas.width = tw;
    tCanvas.height = th;
    const tCtx = tCanvas.getContext('2d');
    if (tCtx) {
      tCtx.drawImage(img, 0, 0, tw, th);
    }
    const thumbnailUrl = tCanvas.toDataURL('image/png');

    return { width, height, sourceImageData, thumbnailUrl };
  } finally {
    if (typeof input !== 'string') {
      URL.revokeObjectURL(url);
    }
  }
}

export function imageDataToPngBlob(imageData: ImageData): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = imageData.width;
    canvas.height = imageData.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('Canvas 2D コンテキストを作成できませんでした'));
      return;
    }
    ctx.putImageData(imageData, 0, 0);
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNGの書き出しに失敗しました'));
    }, 'image/png');
  });
}

export function getFileStem(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}
