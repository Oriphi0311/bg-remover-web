import { processImageData } from '../lib/bgRemoverEngine';
import type { ProcessingSettings, ProcessStats } from '../types';

export interface WorkerRequest {
  requestId: number;
  itemId: string;
  /** Sent only when switching to a new item or when not yet cached in worker */
  sourceBuffer?: ArrayBuffer;
  width?: number;
  height?: number;
  settings: ProcessingSettings;
  maskBuffer?: ArrayBuffer | null;
}

export interface WorkerResponse {
  requestId: number;
  itemId: string;
  imageBuffer: ArrayBuffer;
  alphaBuffer: ArrayBuffer;
  width: number;
  height: number;
  stats: ProcessStats;
}

const sourceCache = new Map<string, ImageData>();

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { requestId, itemId, sourceBuffer, width, height, settings, maskBuffer } =
    event.data;

  if (sourceBuffer && width && height) {
    sourceCache.set(
      itemId,
      new ImageData(new Uint8ClampedArray(sourceBuffer), width, height),
    );
    // Keep cache bounded
    if (sourceCache.size > 4) {
      const oldestKey = sourceCache.keys().next().value;
      if (oldestKey && oldestKey !== itemId) {
        sourceCache.delete(oldestKey);
      }
    }
  }

  const source = sourceCache.get(itemId);
  if (!source) return;

  const mask = maskBuffer ? new Int8Array(maskBuffer) : undefined;
  const result = processImageData(source, settings, mask);

  const imageBuffer = result.imageData.data.buffer;
  const alphaBuffer = result.alphaPreviewData.data.buffer;

  const response: WorkerResponse = {
    requestId,
    itemId,
    imageBuffer,
    alphaBuffer,
    width: source.width,
    height: source.height,
    stats: result.stats,
  };

  // Transfer buffers back with zero copy
  (self as unknown as Worker).postMessage(response, [imageBuffer, alphaBuffer]);
};
