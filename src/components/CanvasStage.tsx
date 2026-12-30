import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Eraser,
  Hand,
  Maximize2,
  Paintbrush,
  Pipette,
  Redo2,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { BackdropMode, CropBounds, QueueItem, ToolMode, ViewMode } from '../types';
import { rgbToHex } from '../lib/bgRemoverEngine';
import sampleGreenImg from '../assets/images/sample_green_character_1798566795349.jpg';
import sampleMagentaImg from '../assets/images/sample_magenta_character_1798566798056.jpg';
import { HelpTip } from './HelpTip';

interface CanvasStageProps {
  item: QueueItem | null;
  processedImageData: ImageData | null;
  alphaPreviewData: ImageData | null;
  cropPreviewBounds: CropBounds | null;
  tool: ToolMode;
  onToolChange: (tool: ToolMode) => void;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  backdrop: BackdropMode;
  onBackdropChange: (mode: BackdropMode) => void;
  brushSize: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onPickColor: (hex: string) => void;
  onBeginMaskStroke: () => void;
  onPaintMaskSegment: (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    value: 1 | -1,
    radius: number,
  ) => void;
  onEndMaskStroke: () => void;
  onFilesSelected: (files: FileList | File[]) => void;
  onLoadSample: (url: string, fileName: string) => void;
}

const BACKDROP_OPTIONS: { id: BackdropMode; label: string; className: string }[] = [
  { id: 'checker', label: '市松模様', className: 'checkerboard-bg-sm' },
  { id: 'dark', label: 'ダーク', className: 'bg-[#181b22]' },
  { id: 'black', label: '黒', className: 'bg-[#000000]' },
  { id: 'white', label: '白', className: 'bg-[#f8fafc]' },
  { id: 'red', label: '赤（フチ確認）', className: 'bg-[#dc2626]' },
];

export const CanvasStage: React.FC<CanvasStageProps> = ({
  item,
  processedImageData,
  alphaPreviewData,
  cropPreviewBounds,
  tool,
  onToolChange,
  viewMode,
  onViewModeChange,
  backdrop,
  onBackdropChange,
  brushSize,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onPickColor,
  onBeginMaskStroke,
  onPaintMaskSegment,
  onEndMaskStroke,
  onFilesSelected,
  onLoadSample,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resultCanvasRef = useRef<HTMLCanvasElement>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [splitPct, setSplitPct] = useState(50);
  const [spacePressed, setSpacePressed] = useState(false);

  const [isPanning, setIsPanning] = useState(false);
  const [isPainting, setIsPainting] = useState(false);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const panStartRef = useRef({ x: 0, y: 0, origX: 0, origY: 0 });
  const lastPaintPtRef = useRef<{ x: number; y: number } | null>(null);

  const [cursorInfo, setCursorInfo] = useState<{
    screenX: number;
    screenY: number;
    imgX: number;
    imgY: number;
    hex: string | null;
    visible: boolean;
  }>({
    screenX: 0,
    screenY: 0,
    imgX: 0,
    imgY: 0,
    hex: null,
    visible: false,
  });

  const activeItemIdRef = useRef<string | null>(null);

  // Fit active image to viewport when switching images
  const fitToView = useCallback(() => {
    const container = containerRef.current;
    if (!container || !item) return;
    const rect = container.getBoundingClientRect();
    const padding = 48;
    const availW = Math.max(120, rect.width - padding * 2);
    const availH = Math.max(120, rect.height - padding * 2);
    const nextZoom = Math.min(availW / item.width, availH / item.height, 2.0);
    setZoom(Math.max(0.08, nextZoom));
    setPan({ x: 0, y: 0 });
  }, [item]);

  useEffect(() => {
    if (!item) {
      activeItemIdRef.current = null;
      return;
    }
    if (activeItemIdRef.current !== item.id) {
      activeItemIdRef.current = item.id;
      requestAnimationFrame(() => fitToView());
    }
  }, [item, fitToView]);

  // Spacebar temporary pan
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
        setIsPanning(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Draw processed (or alpha preview) image onto main canvas
  useEffect(() => {
    const canvas = resultCanvasRef.current;
    if (!canvas || !item) return;
    const targetData =
      viewMode === 'alpha'
        ? alphaPreviewData
        : viewMode === 'original'
          ? item.sourceImageData
          : processedImageData;
    if (!targetData) return;

    if (canvas.width !== targetData.width || canvas.height !== targetData.height) {
      canvas.width = targetData.width;
      canvas.height = targetData.height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(targetData, 0, 0);
  }, [item, processedImageData, alphaPreviewData, viewMode]);

  // Draw original image onto split comparison overlay canvas
  useEffect(() => {
    const canvas = originalCanvasRef.current;
    if (!canvas || !item || viewMode !== 'split') return;
    if (canvas.width !== item.width || canvas.height !== item.height) {
      canvas.width = item.width;
      canvas.height = item.height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(item.sourceImageData, 0, 0);
  }, [item, viewMode]);

  const screenToImageCoords = useCallback(
    (clientX: number, clientY: number) => {
      const container = containerRef.current;
      if (!container || !item) return null;
      const rect = container.getBoundingClientRect();
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      const imgX = (localX - cx - pan.x) / zoom + item.width / 2;
      const imgY = (localY - cy - pan.y) / zoom + item.height / 2;
      return { localX, localY, imgX, imgY };
    },
    [item, pan, zoom],
  );

  const sampleSourceHex = useCallback(
    (imgX: number, imgY: number): string | null => {
      if (!item) return null;
      const x = Math.floor(imgX);
      const y = Math.floor(imgY);
      if (x < 0 || y < 0 || x >= item.width || y >= item.height) return null;
      const idx = (y * item.width + x) * 4;
      const d = item.sourceImageData.data;
      return rgbToHex(d[idx], d[idx + 1], d[idx + 2]);
    },
    [item],
  );

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!item) return;
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const mx = e.clientX - rect.left - rect.width / 2;
    const my = e.clientY - rect.top - rect.height / 2;

    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextZoom = Math.min(8, Math.max(0.08, zoom * factor));
    const ratio = nextZoom / zoom;

    setZoom(nextZoom);
    setPan({
      x: mx - (mx - pan.x) * ratio,
      y: my - (my - pan.y) * ratio,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!item) return;
    const effectiveTool: ToolMode = spacePressed || e.button === 1 ? 'pan' : tool;

    if (effectiveTool === 'pan') {
      setIsPanning(true);
      panStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        origX: pan.x,
        origY: pan.y,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    const pt = screenToImageCoords(e.clientX, e.clientY);
    if (!pt) return;

    if (effectiveTool === 'eyedropper') {
      const hex = sampleSourceHex(pt.imgX, pt.imgY);
      if (hex) {
        onPickColor(hex);
      }
      return;
    }

    if (effectiveTool === 'keep' || effectiveTool === 'erase') {
      const val: 1 | -1 = effectiveTool === 'keep' ? 1 : -1;
      onBeginMaskStroke();
      onPaintMaskSegment(pt.imgX, pt.imgY, pt.imgX, pt.imgY, val, brushSize / 2);
      lastPaintPtRef.current = { x: pt.imgX, y: pt.imgY };
      setIsPainting(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!item) return;

    if (isPanning) {
      setPan({
        x: panStartRef.current.origX + (e.clientX - panStartRef.current.x),
        y: panStartRef.current.origY + (e.clientY - panStartRef.current.y),
      });
      return;
    }

    const pt = screenToImageCoords(e.clientX, e.clientY);
    if (!pt) return;

    if (isDraggingSplit) {
      const clampedX = Math.max(0, Math.min(item.width, pt.imgX));
      setSplitPct((clampedX / item.width) * 100);
      return;
    }

    const hex = sampleSourceHex(pt.imgX, pt.imgY);
    setCursorInfo({
      screenX: pt.localX,
      screenY: pt.localY,
      imgX: pt.imgX,
      imgY: pt.imgY,
      hex,
      visible: true,
    });

    if (isPainting && (tool === 'keep' || tool === 'erase')) {
      const prev = lastPaintPtRef.current ?? { x: pt.imgX, y: pt.imgY };
      const val: 1 | -1 = tool === 'keep' ? 1 : -1;
      onPaintMaskSegment(prev.x, prev.y, pt.imgX, pt.imgY, val, brushSize / 2);
      lastPaintPtRef.current = { x: pt.imgX, y: pt.imgY };
    }
  };

  const handlePointerUp = () => {
    if (isPanning) setIsPanning(false);
    if (isDraggingSplit) setIsDraggingSplit(false);
    if (isPainting) {
      setIsPainting(false);
      lastPaintPtRef.current = null;
      onEndMaskStroke();
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onFilesSelected(e.dataTransfer.files);
    }
  };

  const stageBackdropClass =
    backdrop === 'checker'
      ? 'checkerboard-bg'
      : backdrop === 'dark'
        ? 'bg-[#181b22]'
        : backdrop === 'black'
          ? 'bg-[#000000]'
          : backdrop === 'white'
            ? 'bg-[#f8fafc]'
            : 'bg-[#dc2626]';

  const effectiveTool: ToolMode = spacePressed ? 'pan' : tool;
  const cursorClass =
    effectiveTool === 'pan'
      ? isPanning
        ? 'cursor-grabbing'
        : 'cursor-grab'
      : effectiveTool === 'eyedropper'
        ? 'cursor-crosshair'
        : 'cursor-none';

  return (
    <div
      className="flex flex-col flex-1 min-w-0 min-h-[260px] h-full bg-[#0f1115] relative"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Canvas Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[#242934] bg-[#14171e] shrink-0">
        {/* Interactive tool switcher */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-1 bg-[#0f1115] p-0.5 rounded-md border border-[#242934]">
            <ToolButton
              active={tool === 'pan'}
              onClick={() => onToolChange('pan')}
              title="移動 / ズーム (V / Space長押し)"
              label="移動"
              icon={<Hand className="w-3.5 h-3.5" />}
            />
            <ToolButton
              active={tool === 'eyedropper'}
              onClick={() => onToolChange('eyedropper')}
              title="背景色スポイト (I)"
              label="スポイト"
              icon={<Pipette className="w-3.5 h-3.5" />}
            />
            <ToolButton
              active={tool === 'keep'}
              onClick={() => onToolChange('keep')}
              title="残すブラシ — 抜けすぎた部分を復元 (B)"
              label="残す"
              icon={<Paintbrush className="w-3.5 h-3.5" />}
            />
            <ToolButton
              active={tool === 'erase'}
              onClick={() => onToolChange('erase')}
              title="消すブラシ — 残った背景を透過 (E)"
              label="消す"
              icon={<Eraser className="w-3.5 h-3.5" />}
            />
          </div>
          <HelpTip
            side="bottom"
            title="操作ツール"
            text="移動(V): ドラッグで画面移動・ホイールで拡大縮小。スポイト(I): クリックした色を背景色に設定。残す(B) / 消す(E): なぞって手動で復元・透過します。"
          />
        </div>

        {/* View Mode segmented buttons */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-1 bg-[#0f1115] p-0.5 rounded-md border border-[#242934]">
            {(
              [
                { id: 'result', label: '透過後' },
                { id: 'split', label: '比較' },
                { id: 'original', label: '元画像' },
                { id: 'alpha', label: 'アルファ' },
              ] as { id: ViewMode; label: string }[]
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onViewModeChange(m.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === m.id
                    ? 'bg-[#252c3b] text-[#f8fafc]'
                    : 'text-[#94a3b8] hover:text-[#e2e8f0]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <HelpTip
            side="bottom"
            title="表示モード"
            text="透過後(1): 仕上がり確認。比較(2): 中央の線をドラッグして元画像と左右比較。元画像(3): 透過前の確認。アルファ(4): 白＝残る、黒＝透明、灰＝半透明でエッジの抜け方を確認できます。"
          />
        </div>

        {/* Backdrop & Zoom */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-1" role="group" aria-label="プレビュー背景色">
              {BACKDROP_OPTIONS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  title={`プレビュー背景: ${b.label}`}
                  onClick={() => onBackdropChange(b.id)}
                  className={`w-5 h-5 rounded-sm border transition-transform cursor-pointer ${b.className} ${
                    backdrop === b.id
                      ? 'border-[#3b82f6] ring-1 ring-[#3b82f6] scale-105'
                      : 'border-[#333b4a] hover:border-[#64748b]'
                  }`}
                />
              ))}
            </div>
            <HelpTip
              side="bottom"
              title="プレビュー背景色"
              text="書き出しには影響しない確認用の下地です。黒・白・赤に切り替えると、市松模様だけでは見えにくい薄い緑や白のフチ（モヤ）を見つけやすくなります。"
            />
          </div>

          <div className="h-4 w-px bg-[#242934]" aria-hidden="true" />

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!item || !canUndo}
              onClick={onUndo}
              title="マスクを元に戻す (Ctrl+Z)"
              className="p-1.5 rounded text-[#94a3b8] hover:text-[#f8fafc] hover:bg-[#222733] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!item || !canRedo}
              onClick={onRedo}
              title="マスクをやり直す (Ctrl+Shift+Z)"
              className="p-1.5 rounded text-[#94a3b8] hover:text-[#f8fafc] hover:bg-[#222733] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {item && (
            <>
              <div className="h-4 w-px bg-[#242934]" aria-hidden="true" />
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.08, z / 1.25))}
                  title="縮小"
                  className="p-1.5 rounded text-[#94a3b8] hover:text-[#f8fafc] hover:bg-[#222733] cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  title="100%表示"
                  className="px-1.5 py-0.5 text-xs font-mono tabular-nums text-[#cbd5e1] hover:bg-[#222733] rounded min-w-[46px] text-center cursor-pointer"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(8, z * 1.25))}
                  title="拡大"
                  className="p-1.5 rounded text-[#94a3b8] hover:text-[#f8fafc] hover:bg-[#222733] cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={fitToView}
                  title="画面に合わせる"
                  className="p-1.5 rounded text-[#94a3b8] hover:text-[#f8fafc] hover:bg-[#222733] cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Main Viewport Area */}
      {!item ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 overflow-y-auto">
          <div
            className={`w-full max-w-2xl rounded-lg border border-dashed p-10 flex flex-col items-center text-center transition-colors ${
              isDragOver
                ? 'border-[#3b82f6] bg-[#3b82f6]/10'
                : 'border-[#313847] bg-[#14171e]'
            }`}
          >
            <div className="w-12 h-12 rounded-md bg-[#1e232e] border border-[#2b3242] flex items-center justify-center mb-5">
              <Upload className="w-5 h-5 text-[#93c5fd]" />
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-[#f8fafc] mb-2">
              単色背景を、髪の隙間まで綺麗に透過
            </h1>
            <p className="text-sm text-[#94a3b8] max-w-md mb-6 leading-relaxed">
              グリーンバックやマゼンタ背景のイラストをドラッグ＆ドロップしてください。画像はサーバーへ送信されず、ブラウザ内だけで処理・保存されます。
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-5 py-2.5 text-sm font-medium text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                画像を選択（複数可）
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onFilesSelected(e.target.files);
                  e.target.value = '';
                }
              }}
            />

            <p className="text-xs text-[#64748b] mt-5">
              対応形式: PNG / JPG / WebP / BMP · Ctrl+V で画像を直接貼り付け可能
            </p>
          </div>

          {/* Sample test artwork section */}
          <div className="w-full max-w-2xl mt-8">
            <div className="text-xs font-medium text-[#94a3b8] mb-3">
              サンプル画像で今すぐ試す
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => onLoadSample(sampleGreenImg, 'sample_green_girl.jpg')}
                className="group flex items-center gap-4 p-3 rounded-lg border border-[#242934] bg-[#14171e] hover:border-[#3b82f6]/60 hover:bg-[#181c25] transition-colors text-left cursor-pointer"
              >
                <div className="w-16 h-16 rounded overflow-hidden shrink-0 bg-[#00ff00] border border-[#2a3140]">
                  <img
                    src={sampleGreenImg}
                    alt="純緑背景のキャラクターサンプル"
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#f1f5f9] group-hover:text-white truncate">
                    純緑背景・キャラクター
                  </div>
                  <div className="text-xs text-[#64748b] mt-0.5 leading-snug">
                    緑超過量マット・瞳の保護マスク検証向け
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onLoadSample(sampleMagentaImg, 'sample_magenta_fairy.jpg')}
                className="group flex items-center gap-4 p-3 rounded-lg border border-[#242934] bg-[#14171e] hover:border-[#3b82f6]/60 hover:bg-[#181c25] transition-colors text-left cursor-pointer"
              >
                <div className="w-16 h-16 rounded overflow-hidden shrink-0 bg-[#ff00aa] border border-[#2a3140]">
                  <img
                    src={sampleMagentaImg}
                    alt="マゼンタ背景の妖精サンプル"
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#f1f5f9] group-hover:text-white truncate">
                    マゼンタ背景・半透明羽根
                  </div>
                  <div className="text-xs text-[#64748b] mt-0.5 leading-snug">
                    unmix・デスピル・緑衣装の透過検証向け
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          ref={containerRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() =>
            setCursorInfo((prev) => ({ ...prev, visible: false }))
          }
          className={`flex-1 relative overflow-hidden select-none touch-none ${cursorClass} ${
            viewMode === 'alpha' ? 'bg-[#0b0d11]' : stageBackdropClass
          }`}
        >
          {/* Centered transform stage */}
          <div
            className="absolute left-1/2 top-1/2 origin-center will-change-transform"
            style={{
              width: item.width,
              height: item.height,
              transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) scale(${zoom})`,
            }}
          >
            {/* Primary rendered canvas */}
            <canvas
              ref={resultCanvasRef}
              width={item.width}
              height={item.height}
              className="block w-full h-full pointer-events-none"
              style={{
                imageRendering: zoom >= 2.5 ? 'pixelated' : 'auto',
              }}
            />

            {/* Split comparison original overlay */}
            {viewMode === 'split' && (
              <>
                <div
                  className="absolute inset-0 overflow-hidden pointer-events-none"
                  style={{
                    clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
                  }}
                >
                  <canvas
                    ref={originalCanvasRef}
                    width={item.width}
                    height={item.height}
                    className="block w-full h-full"
                    style={{
                      imageRendering: zoom >= 2.5 ? 'pixelated' : 'auto',
                    }}
                  />
                </div>
                <div
                  className="absolute top-0 bottom-0 z-10 cursor-ew-resize"
                  style={{
                    left: `${splitPct}%`,
                    width: `${Math.max(18 / zoom, 4)}px`,
                    transform: 'translateX(-50%)',
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setIsDraggingSplit(true);
                    containerRef.current?.setPointerCapture(e.pointerId);
                  }}
                >
                  <div
                    className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 bg-white shadow-[0_0_6px_rgba(0,0,0,0.65)]"
                    style={{ width: `${Math.max(1.5 / zoom, 1)}px` }}
                  />
                </div>
              </>
            )}

            {/* Auto-crop boundary preview */}
            {cropPreviewBounds && (
              <div
                className="absolute pointer-events-none z-10"
                style={{
                  left: cropPreviewBounds.x,
                  top: cropPreviewBounds.y,
                  width: cropPreviewBounds.width,
                  height: cropPreviewBounds.height,
                  border: `${Math.max(1.5 / zoom, 1)}px dashed #60a5fa`,
                  boxShadow: `0 0 0 9999px rgba(0, 0, 0, 0.25)`,
                }}
              />
            )}
          </div>

          {/* Split corner labels */}
          {viewMode === 'split' && (
            <>
              <span className="absolute left-3 bottom-3 px-2 py-1 text-xs font-medium bg-[#0f1115]/85 text-[#f1f5f9] rounded pointer-events-none">
                左: 元画像
              </span>
              <span className="absolute right-3 bottom-3 px-2 py-1 text-xs font-medium bg-[#0f1115]/85 text-[#f1f5f9] rounded pointer-events-none">
                右: 透過後
              </span>
            </>
          )}

          {/* Drag-over overlay when image already open */}
          {isDragOver && (
            <div className="absolute inset-0 bg-[#0f1115]/80 border-2 border-dashed border-[#3b82f6] flex items-center justify-center z-30 pointer-events-none">
              <div className="text-base font-medium text-[#f8fafc]">
                画像をドロップしてキューに追加
              </div>
            </div>
          )}

          {/* Brush ring preview */}
          {cursorInfo.visible &&
            !spacePressed &&
            (tool === 'keep' || tool === 'erase') && (
              <div
                className="pointer-events-none absolute rounded-full z-20"
                style={{
                  left: cursorInfo.screenX,
                  top: cursorInfo.screenY,
                  width: brushSize * zoom,
                  height: brushSize * zoom,
                  transform: 'translate(-50%, -50%)',
                  border:
                    tool === 'keep'
                      ? '1.5px solid #22c55e'
                      : '1.5px solid #f43f5e',
                  backgroundColor:
                    tool === 'keep'
                      ? 'rgba(34, 197, 94, 0.14)'
                      : 'rgba(244, 63, 94, 0.14)',
                }}
              />
            )}

          {/* Eyedropper live color readout */}
          {cursorInfo.visible &&
            !spacePressed &&
            tool === 'eyedropper' &&
            cursorInfo.hex && (
              <div
                className="pointer-events-none absolute z-20 flex items-center gap-2 px-2 py-1 rounded bg-[#0f1115]/95 border border-[#333b4a] text-xs font-mono tabular-nums text-[#f8fafc] shadow-md"
                style={{
                  left: cursorInfo.screenX + 16,
                  top: cursorInfo.screenY + 16,
                }}
              >
                <span
                  className="w-3 h-3 rounded-sm border border-white/30"
                  style={{ backgroundColor: cursorInfo.hex }}
                />
                <span>{cursorInfo.hex}</span>
              </div>
            )}
        </div>
      )}
    </div>
  );
};

interface ToolButtonProps {
  active: boolean;
  onClick: () => void;
  title: string;
  label: string;
  icon: React.ReactNode;
}

const ToolButton: React.FC<ToolButtonProps> = ({
  active,
  onClick,
  title,
  label,
  icon,
}) => (
  <button
    type="button"
    title={title}
    onClick={onClick}
    className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
      active
        ? 'bg-[#2563eb] text-white'
        : 'text-[#94a3b8] hover:text-[#e2e8f0] hover:bg-[#1a1f29]'
    }`}
  >
    {icon}
    <span>{label}</span>
  </button>
);
