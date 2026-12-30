export type DespillOption =
  | 'auto'
  | 'none'
  | 'green'
  | 'magenta'
  | 'blue'
  | 'cyan'
  | 'red';

export type EffectiveDespillMode =
  | 'none'
  | 'green'
  | 'magenta'
  | 'blue'
  | 'cyan'
  | 'red';

export type RemovalMethod = 'green_excess' | 'color_dist';

export type ToolMode = 'pan' | 'eyedropper' | 'keep' | 'erase';

export type ViewMode = 'result' | 'original' | 'split' | 'alpha';

export type BackdropMode = 'checker' | 'dark' | 'white' | 'black' | 'red';

export interface ProcessingSettings {
  /** 'auto' (sample image borders) or named color or '#RRGGBB' */
  bgSpec: string;
  /** null = auto (18 for green_excess, 65 for color_dist) */
  low: number | null;
  /** null = auto (95 for green_excess, 165 for color_dist) */
  high: number | null;
  /** Semi-transparent edge tightening gamma (default: 1.25) */
  gamma: number;
  /** Edge color unmixing (default: true, matches remove_green.py) */
  unmix: boolean;
  /** Despill mode (default: 'auto') */
  despill: DespillOption;
  /** Despill strength 0..1 (default: 1.0, matches remove_green.py) */
  despillStrength: number;
  /** Only erase background regions connected to image borders */
  contiguousOnly: boolean;
  /** Morphological alpha edge shrink radius in pixels (0 = off, 1-4px) */
  edgeShrink: number;
}

export interface CropBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ProcessStats {
  width: number;
  height: number;
  bgHex: string;
  bgRgb: [number, number, number];
  method: RemovalMethod;
  effectiveDespill: EffectiveDespillMode;
  transparentPct: number;
  autoLow: number;
  autoHigh: number;
  /** Tight bounding box around non-transparent pixels (alpha > 4) */
  contentBounds: CropBounds | null;
}

export interface QueueItem {
  id: string;
  name: string;
  stem: string;
  width: number;
  height: number;
  /** Source RGBA ImageData cached in memory for zero-latency re-processing */
  sourceImageData: ImageData;
  /** Thumbnail data URL for the queue strip */
  thumbnailUrl: string;
  /** Per-item processing parameters */
  settings: ProcessingSettings;
  /** Last computed stats */
  stats: ProcessStats | null;
  /** Optional manual override mask: 0 = auto, 1 = keep (opaque), -1 = erase (transparent) */
  mask: Int8Array;
  /** True if user has painted on mask */
  hasMask: boolean;
  /** True for bundled showcase artwork */
  isSample?: boolean;
}

export const DEFAULT_SETTINGS: ProcessingSettings = {
  bgSpec: 'auto',
  low: null,
  high: null,
  gamma: 1.25,
  unmix: true,
  despill: 'auto',
  despillStrength: 1.0,
  contiguousOnly: false,
  edgeShrink: 0,
};
