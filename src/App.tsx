import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import { X } from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type BackdropMode,
  type ProcessingSettings,
  type QueueItem,
  type ToolMode,
  type ViewMode,
} from './types';
import {
  computePaddedCropBounds,
  cropImageData,
  getFileStem,
  imageDataToPngBlob,
  loadImageSource,
  processImageData,
  type ProcessResult,
} from './lib/bgRemoverEngine';
import type { WorkerRequest, WorkerResponse } from './workers/bgRemover.worker';
import { CanvasStage } from './components/CanvasStage';
import { InspectorPanel } from './components/InspectorPanel';
import { QueueRail } from './components/QueueRail';
import sampleGreenImg from './assets/images/sample_green_character_1798566795349.jpg';
import sampleMagentaImg from './assets/images/sample_magenta_character_1798566798056.jpg';

const IMAGE_EXT_REGEX = /\.(png|jpe?g|webp|bmp|tiff?)$/i;

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function drawMaskLine(
  mask: Int8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  value: 1 | -1,
  radius: number,
): boolean {
  const r = Math.max(1, radius);
  const r2 = r * r;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(dist / Math.max(1, r * 0.35)));
  let changed = false;

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = x0 + dx * t;
    const cy = y0 + dy * t;
    const minX = Math.max(0, Math.floor(cx - r));
    const maxX = Math.min(width - 1, Math.ceil(cx + r));
    const minY = Math.max(0, Math.floor(cy - r));
    const maxY = Math.min(height - 1, Math.ceil(cy + r));

    for (let y = minY; y <= maxY; y++) {
      const oy = y - cy;
      const oy2 = oy * oy;
      const rowOffset = y * width;
      for (let x = minX; x <= maxX; x++) {
        const ox = x - cx;
        if (ox * ox + oy2 <= r2) {
          const idx = rowOffset + x;
          if (mask[idx] !== value) {
            mask[idx] = value;
            changed = true;
          }
        }
      }
    }
  }
  return changed;
}

export default function App() {
  const addInputRef = useRef<HTMLInputElement>(null);

  const [items, setItems] = useState<QueueItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tool, setTool] = useState<ToolMode>('pan');
  const [viewMode, setViewMode] = useState<ViewMode>('result');
  const [backdrop, setBackdrop] = useState<BackdropMode>('checker');
  const [brushSize, setBrushSize] = useState(32);
  const [suffix, setSuffix] = useState('_transparent');
  const [autoCrop, setAutoCrop] = useState(false);
  const [cropPadding, setCropPadding] = useState(12);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Version tick to trigger reprocessing when mutating mask Int8Array in-place during brush strokes
  const [maskVersion, setMaskVersion] = useState(0);
  const maskUndoRef = useRef<Map<string, Int8Array[]>>(new Map());
  const maskRedoRef = useRef<Map<string, Int8Array[]>>(new Map());
  const [historyTick, setHistoryTick] = useState(0);

  // Off-main-thread Web Worker state with latest-request coalescing
  const workerRef = useRef<Worker | null>(null);
  const workerUnavailableRef = useRef(false);
  const workerCachedIdsRef = useRef<Set<string>>(new Set());
  const latestRequestIdRef = useRef(0);
  const workerBusyRef = useRef(false);
  const pendingJobRef = useRef<{
    item: QueueItem;
    includeMask: boolean;
  } | null>(null);
  const [processedResult, setProcessedResult] = useState<ProcessResult | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const activeItem = useMemo(
    () => items.find((i) => i.id === activeId) ?? null,
    [items, activeId],
  );

  const dispatchNextWorkerJob = useCallback(() => {
    const worker = workerRef.current;
    const job = pendingJobRef.current;
    if (!worker || !job || workerBusyRef.current) return;
    pendingJobRef.current = null;
    workerBusyRef.current = true;

    const requestId = ++latestRequestIdRef.current;
    const { item, includeMask } = job;
    const needsSource = !workerCachedIdsRef.current.has(item.id);
    const transferList: Transferable[] = [];

    const payload: WorkerRequest = {
      requestId,
      itemId: item.id,
      settings: item.settings,
      maskBuffer: null,
    };

    if (needsSource) {
      const sourceCopy = item.sourceImageData.data.slice().buffer;
      payload.sourceBuffer = sourceCopy;
      payload.width = item.width;
      payload.height = item.height;
      transferList.push(sourceCopy);
      workerCachedIdsRef.current.add(item.id);
      if (workerCachedIdsRef.current.size > 4) {
        const oldest = workerCachedIdsRef.current.values().next().value;
        if (oldest && oldest !== item.id) {
          workerCachedIdsRef.current.delete(oldest);
        }
      }
    }

    if (includeMask) {
      const maskCopy = item.mask.slice().buffer;
      payload.maskBuffer = maskCopy;
      transferList.push(maskCopy);
    }

    worker.postMessage(payload, transferList);
  }, []);

  // Initialize Web Worker once (gracefully falls back to main thread if blocked)
  useEffect(() => {
    try {
      const worker = new Worker(
        new URL('./workers/bgRemover.worker.ts', import.meta.url),
        { type: 'module' },
      );
      workerRef.current = worker;

      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        workerBusyRef.current = false;
        const { requestId, itemId, imageBuffer, alphaBuffer, width, height, stats } =
          event.data;

        if (requestId === latestRequestIdRef.current) {
          const nextResult: ProcessResult = {
            imageData: new ImageData(new Uint8ClampedArray(imageBuffer), width, height),
            alphaPreviewData: new ImageData(new Uint8ClampedArray(alphaBuffer), width, height),
            stats,
          };
          setProcessedResult(nextResult);
          setItems((prev) =>
            prev.map((it) => {
              if (it.id !== itemId) return it;
              if (
                it.stats &&
                it.stats.transparentPct === stats.transparentPct &&
                it.stats.bgHex === stats.bgHex &&
                it.stats.method === stats.method &&
                it.stats.effectiveDespill === stats.effectiveDespill &&
                it.stats.contentBounds?.width === stats.contentBounds?.width &&
                it.stats.contentBounds?.height === stats.contentBounds?.height &&
                it.stats.contentBounds?.x === stats.contentBounds?.x &&
                it.stats.contentBounds?.y === stats.contentBounds?.y
              ) {
                return it;
              }
              return { ...it, stats };
            }),
          );
        }

        // Immediately run the latest queued update if one arrived during processing
        if (pendingJobRef.current) {
          dispatchNextWorkerJob();
        }
      };

      worker.onerror = () => {
        workerRef.current = null;
        workerBusyRef.current = false;
        workerUnavailableRef.current = true;
      };

      return () => {
        worker.terminate();
        workerRef.current = null;
        workerCachedIdsRef.current.clear();
      };
    } catch {
      workerUnavailableRef.current = true;
      return undefined;
    }
  }, [dispatchNextWorkerJob]);

  // Trigger background processing via Web Worker (or sync fallback) when active item/settings/mask change
  useEffect(() => {
    if (!activeItem) {
      setProcessedResult(null);
      return;
    }
    void maskVersion;

    if (workerRef.current && !workerUnavailableRef.current) {
      pendingJobRef.current = {
        item: activeItem,
        includeMask: activeItem.hasMask,
      };
      dispatchNextWorkerJob();
      return;
    }

    // Fallback: synchronous main-thread processing
    const res = processImageData(
      activeItem.sourceImageData,
      activeItem.settings,
      activeItem.hasMask ? activeItem.mask : undefined,
    );
    setProcessedResult(res);
  }, [
    activeItem?.id,
    activeItem?.settings,
    activeItem?.hasMask,
    maskVersion,
    dispatchNextWorkerJob,
  ]);

  const cropPreviewBounds = useMemo(() => {
    if (!autoCrop || !activeItem || !processedResult?.stats.contentBounds) {
      return null;
    }
    return computePaddedCropBounds(
      processedResult.stats.contentBounds,
      activeItem.width,
      activeItem.height,
      cropPadding,
    );
  }, [autoCrop, activeItem, processedResult?.stats.contentBounds, cropPadding]);

  const handleFilesSelected = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList).filter(
        (f) => f.type.startsWith('image/') || IMAGE_EXT_REGEX.test(f.name),
      );
      if (files.length === 0) {
        showToast('対応している画像ファイルが見つかりませんでした');
        return;
      }

      const loaded: QueueItem[] = [];
      for (const file of files) {
        try {
          const { width, height, sourceImageData, thumbnailUrl } =
            await loadImageSource(file);
          const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const initialSettings: ProcessingSettings = { ...DEFAULT_SETTINGS };
          const quickStats = processImageData(sourceImageData, initialSettings).stats;
          loaded.push({
            id,
            name: file.name,
            stem: getFileStem(file.name),
            width,
            height,
            sourceImageData,
            thumbnailUrl,
            settings: initialSettings,
            stats: quickStats,
            mask: new Int8Array(width * height),
            hasMask: false,
          });
        } catch {
          showToast(`${file.name} の読み込みに失敗しました`);
        }
      }

      if (loaded.length > 0) {
        setItems((prev) => [...prev, ...loaded]);
        setActiveId((prev) => prev ?? loaded[0].id);
        if (loaded.length > 1) {
          showToast(`${loaded.length} 枚の画像をキューに追加しました`);
        }
      }
    },
    [showToast],
  );

  const handleLoadSample = useCallback(
    async (url: string, fileName: string) => {
      try {
        const { width, height, sourceImageData, thumbnailUrl } =
          await loadImageSource(url);
        const id = `sample-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const initialSettings: ProcessingSettings = { ...DEFAULT_SETTINGS };
        const quickStats = processImageData(sourceImageData, initialSettings).stats;
        const newItem: QueueItem = {
          id,
          name: fileName,
          stem: getFileStem(fileName),
          width,
          height,
          sourceImageData,
          thumbnailUrl,
          settings: initialSettings,
          stats: quickStats,
          mask: new Int8Array(width * height),
          hasMask: false,
          isSample: true,
        };
        setItems((prev) => [...prev, newItem]);
        setActiveId(id);
        setViewMode('result');
      } catch {
        showToast('サンプル画像の読み込みに失敗しました');
      }
    },
    [showToast],
  );

  const handleRemoveItem = useCallback(
    (id: string) => {
      maskUndoRef.current.delete(id);
      maskRedoRef.current.delete(id);
      workerCachedIdsRef.current.delete(id);
      setItems((prev) => {
        const next = prev.filter((it) => it.id !== id);
        if (activeId === id) {
          setActiveId(next.length > 0 ? next[0].id : null);
        }
        return next;
      });
    },
    [activeId],
  );

  const handleChangeSettings = useCallback(
    (patch: Partial<ProcessingSettings>) => {
      if (!activeId) return;
      setItems((prev) =>
        prev.map((it) =>
          it.id === activeId ? { ...it, settings: { ...it.settings, ...patch } } : it,
        ),
      );
    },
    [activeId],
  );

  const handleResetSettings = useCallback(() => {
    if (!activeId) return;
    setItems((prev) =>
      prev.map((it) =>
        it.id === activeId ? { ...it, settings: { ...DEFAULT_SETTINGS } } : it,
      ),
    );
    showToast('設定を初期値に戻しました');
  }, [activeId, showToast]);

  const handleApplyToAll = useCallback(() => {
    if (!activeItem) return;
    const shared = { ...activeItem.settings };
    setItems((prev) =>
      prev.map((it) => {
        const nextStats = processImageData(
          it.sourceImageData,
          shared,
          it.hasMask ? it.mask : undefined,
        ).stats;
        return { ...it, settings: { ...shared }, stats: nextStats };
      }),
    );
    showToast(`現在の設定を全 ${items.length} 枚に適用しました`);
  }, [activeItem, items.length, showToast]);

  const handlePickColor = useCallback(
    (hex: string) => {
      handleChangeSettings({ bgSpec: hex });
      setTool('pan');
      showToast(`背景色を ${hex} に設定しました`);
    },
    [handleChangeSettings, showToast],
  );

  // Mask stroke undo/redo handlers
  const handleBeginMaskStroke = useCallback(() => {
    if (!activeItem) return;
    const stack = maskUndoRef.current.get(activeItem.id) ?? [];
    stack.push(new Int8Array(activeItem.mask));
    if (stack.length > 20) stack.shift();
    maskUndoRef.current.set(activeItem.id, stack);
    maskRedoRef.current.set(activeItem.id, []);
    setHistoryTick((t) => t + 1);
  }, [activeItem]);

  const handlePaintMaskSegment = useCallback(
    (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      value: 1 | -1,
      radius: number,
    ) => {
      if (!activeItem) return;
      const changed = drawMaskLine(
        activeItem.mask,
        activeItem.width,
        activeItem.height,
        x0,
        y0,
        x1,
        y1,
        value,
        radius,
      );
      if (changed) {
        if (!activeItem.hasMask) {
          activeItem.hasMask = true;
          setItems((prev) =>
            prev.map((it) => (it.id === activeItem.id ? { ...it, hasMask: true } : it)),
          );
        }
        setMaskVersion((v) => v + 1);
      }
    },
    [activeItem],
  );

  const handleEndMaskStroke = useCallback(() => {
    setMaskVersion((v) => v + 1);
  }, []);

  const handleUndo = useCallback(() => {
    if (!activeItem) return;
    const undoStack = maskUndoRef.current.get(activeItem.id);
    if (!undoStack || undoStack.length === 0) return;
    const redoStack = maskRedoRef.current.get(activeItem.id) ?? [];
    redoStack.push(new Int8Array(activeItem.mask));
    maskRedoRef.current.set(activeItem.id, redoStack);

    const prevMask = undoStack.pop()!;
    activeItem.mask.set(prevMask);
    const hasAny = prevMask.some((v) => v !== 0);
    activeItem.hasMask = hasAny;
    setItems((prev) =>
      prev.map((it) => (it.id === activeItem.id ? { ...it, hasMask: hasAny } : it)),
    );
    setMaskVersion((v) => v + 1);
    setHistoryTick((t) => t + 1);
  }, [activeItem]);

  const handleRedo = useCallback(() => {
    if (!activeItem) return;
    const redoStack = maskRedoRef.current.get(activeItem.id);
    if (!redoStack || redoStack.length === 0) return;
    const undoStack = maskUndoRef.current.get(activeItem.id) ?? [];
    undoStack.push(new Int8Array(activeItem.mask));
    maskUndoRef.current.set(activeItem.id, undoStack);

    const nextMask = redoStack.pop()!;
    activeItem.mask.set(nextMask);
    const hasAny = nextMask.some((v) => v !== 0);
    activeItem.hasMask = hasAny;
    setItems((prev) =>
      prev.map((it) => (it.id === activeItem.id ? { ...it, hasMask: hasAny } : it)),
    );
    setMaskVersion((v) => v + 1);
    setHistoryTick((t) => t + 1);
  }, [activeItem]);

  const handleClearMask = useCallback(() => {
    if (!activeItem || !activeItem.hasMask) return;
    handleBeginMaskStroke();
    activeItem.mask.fill(0);
    activeItem.hasMask = false;
    setItems((prev) =>
      prev.map((it) => (it.id === activeItem.id ? { ...it, hasMask: false } : it)),
    );
    setMaskVersion((v) => v + 1);
    showToast('手動マスクをクリアしました');
  }, [activeItem, handleBeginMaskStroke, showToast]);

  const handleCopyCurrent = useCallback(async () => {
    if (!activeItem || !processedResult) return;
    try {
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
        showToast('お使いのブラウザは画像コピーに未対応です');
        return;
      }
      const targetImage = autoCrop
        ? cropImageData(
            processedResult.imageData,
            processedResult.stats.contentBounds,
            cropPadding,
          )
        : processedResult.imageData;
      const blob = await imageDataToPngBlob(targetImage);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('透過PNGをクリップボードにコピーしました');
    } catch {
      showToast('コピーに失敗しました（ブラウザ権限をご確認ください）');
    }
  }, [activeItem, processedResult, autoCrop, cropPadding, showToast]);

  const handleDownloadCurrent = useCallback(async () => {
    if (!activeItem || !processedResult) return;
    try {
      const targetImage = autoCrop
        ? cropImageData(
            processedResult.imageData,
            processedResult.stats.contentBounds,
            cropPadding,
          )
        : processedResult.imageData;
      const blob = await imageDataToPngBlob(targetImage);
      const outName = `${activeItem.stem}${suffix || ''}.png`;
      triggerBlobDownload(blob, outName);
      showToast(`${outName} を保存しました`);
    } catch {
      showToast('PNGの保存に失敗しました');
    }
  }, [activeItem, processedResult, autoCrop, cropPadding, suffix, showToast]);

  const handleDownloadAllZip = useCallback(async () => {
    if (items.length === 0 || isExportingZip) return;
    setIsExportingZip(true);
    try {
      const zip = new JSZip();
      const usedNames = new Map<string, number>();

      for (const item of items) {
        const res = processImageData(
          item.sourceImageData,
          item.settings,
          item.hasMask ? item.mask : undefined,
        );
        const targetImage = autoCrop
          ? cropImageData(res.imageData, res.stats.contentBounds, cropPadding)
          : res.imageData;
        const blob = await imageDataToPngBlob(targetImage);
        const base = `${item.stem}${suffix || ''}`;
        const count = usedNames.get(base) ?? 0;
        usedNames.set(base, count + 1);
        const filename = count === 0 ? `${base}.png` : `${base}_${count + 1}.png`;
        zip.file(filename, blob);
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      triggerBlobDownload(zipBlob, 'bg_removed_images.zip');
      showToast(`${items.length} 枚をZIPで保存しました`);
    } catch {
      showToast('ZIPの作成に失敗しました');
    } finally {
      setIsExportingZip(false);
    }
  }, [items, isExportingZip, autoCrop, cropPadding, suffix, showToast]);

  // Global clipboard paste (Ctrl+V / Cmd+V) to import images directly
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
      ) {
        return;
      }
      const clipItems = e.clipboardData?.items;
      if (!clipItems) return;
      const pastedFiles: File[] = [];
      for (let i = 0; i < clipItems.length; i++) {
        const ci = clipItems[i];
        if (ci.type.startsWith('image/')) {
          const blob = ci.getAsFile();
          if (blob) {
            const ext = ci.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
            const stamp = new Date()
              .toISOString()
              .replace(/[-:T.]/g, '')
              .slice(0, 14);
            pastedFiles.push(
              new File([blob], `pasted_${stamp}.${ext}`, { type: ci.type }),
            );
          }
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        void handleFilesSelected(pastedFiles);
        showToast('クリップボードから画像を読み込みました');
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleFilesSelected, showToast]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      switch (e.key.toLowerCase()) {
        case 'v':
          setTool('pan');
          break;
        case 'i':
          setTool('eyedropper');
          break;
        case 'b':
          setTool('keep');
          break;
        case 'e':
          setTool('erase');
          break;
        case '[':
          setBrushSize((s) => Math.max(4, s - 6));
          break;
        case ']':
          setBrushSize((s) => Math.min(180, s + 6));
          break;
        case '1':
          setViewMode('result');
          break;
        case '2':
          setViewMode('split');
          break;
        case '3':
          setViewMode('original');
          break;
        case '4':
          setViewMode('alpha');
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const canUndo = Boolean(
    activeItem &&
      (historyTick >= 0) &&
      (maskUndoRef.current.get(activeItem.id)?.length ?? 0) > 0,
  );
  const canRedo = Boolean(
    activeItem &&
      (historyTick >= 0) &&
      (maskRedoRef.current.get(activeItem.id)?.length ?? 0) > 0,
  );

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0f1115] text-[#f1f5f9]">
      {/* Strict 3-zone Top Header */}
      <header className="h-12 px-5 flex items-center justify-between gap-8 border-b border-[#242934] bg-[#14171e] shrink-0">
        {/* Zone 1: Brand wordmark */}
        <div className="text-[15px] font-bold tracking-tight text-[#f8fafc] whitespace-nowrap shrink-0">
          BG Remover
        </div>

        {/* Zone 2: Minimal text navigation actions */}
        <nav className="hidden sm:flex items-center gap-6 text-xs font-medium text-[#94a3b8]">
          <button
            type="button"
            onClick={() => addInputRef.current?.click()}
            className="hover:text-[#f8fafc] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            画像を追加
          </button>
          <button
            type="button"
            onClick={() =>
              handleLoadSample(sampleGreenImg, 'sample_green_girl.jpg')
            }
            className="hover:text-[#f8fafc] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            緑背景サンプル
          </button>
          <button
            type="button"
            onClick={() =>
              handleLoadSample(sampleMagentaImg, 'sample_magenta_fairy.jpg')
            }
            className="hover:text-[#f8fafc] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            マゼンタサンプル
          </button>
          <button
            type="button"
            onClick={() => setShowHelp(true)}
            className="hover:text-[#f8fafc] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            使い方
          </button>
        </nav>

        {/* Zone 3: Primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            disabled={!activeItem}
            onClick={items.length > 1 ? handleDownloadAllZip : handleDownloadCurrent}
            className="px-4 py-1.5 text-xs font-medium text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-35 disabled:pointer-events-none rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {items.length > 1 ? `ZIP保存 (${items.length}枚)` : 'PNG保存'}
          </button>
        </div>
      </header>

      <input
        ref={addInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleFilesSelected(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Main Studio Workspace */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {items.length > 0 && (
          <QueueRail
            items={items}
            activeId={activeId}
            onSelect={setActiveId}
            onRemove={handleRemoveItem}
            onAddFiles={handleFilesSelected}
          />
        )}

        <CanvasStage
          item={activeItem}
          processedImageData={processedResult?.imageData ?? null}
          alphaPreviewData={processedResult?.alphaPreviewData ?? null}
          cropPreviewBounds={cropPreviewBounds}
          tool={tool}
          onToolChange={setTool}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          backdrop={backdrop}
          onBackdropChange={setBackdrop}
          brushSize={brushSize}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onPickColor={handlePickColor}
          onBeginMaskStroke={handleBeginMaskStroke}
          onPaintMaskSegment={handlePaintMaskSegment}
          onEndMaskStroke={handleEndMaskStroke}
          onFilesSelected={handleFilesSelected}
          onLoadSample={handleLoadSample}
        />

        <InspectorPanel
          hasItem={Boolean(activeItem)}
          settings={activeItem?.settings ?? DEFAULT_SETTINGS}
          stats={processedResult?.stats ?? null}
          cropPreviewBounds={cropPreviewBounds}
          suffix={suffix}
          autoCrop={autoCrop}
          cropPadding={cropPadding}
          tool={tool}
          brushSize={brushSize}
          hasMask={Boolean(activeItem?.hasMask)}
          queueCount={items.length}
          onChangeSettings={handleChangeSettings}
          onResetSettings={handleResetSettings}
          onChangeSuffix={setSuffix}
          onChangeAutoCrop={setAutoCrop}
          onChangeCropPadding={setCropPadding}
          onActivateEyedropper={() => setTool('eyedropper')}
          onChangeBrushSize={setBrushSize}
          onClearMask={handleClearMask}
          onApplyToAll={handleApplyToAll}
          onCopyCurrent={handleCopyCurrent}
          onDownloadCurrent={handleDownloadCurrent}
          onDownloadAllZip={handleDownloadAllZip}
          isExportingZip={isExportingZip}
        />
      </main>

      {/* Lightweight Toast */}
      {toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-md bg-[#1e2430] border border-[#333c4e] text-xs text-[#f8fafc] shadow-lg pointer-events-none">
          {toast}
        </div>
      )}

      {/* Help & Shortcuts Modal (only on click) */}
      {showHelp && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
          onClick={() => setShowHelp(false)}
        >
          <div
            className="w-full max-w-md rounded-lg border border-[#2c3444] bg-[#14171e] p-6 shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#f8fafc]">
                使い方とショートカット
              </h2>
              <button
                type="button"
                aria-label="閉じる"
                onClick={() => setShowHelp(false)}
                className="p-1 rounded text-[#94a3b8] hover:text-white hover:bg-[#242a38] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs text-[#cbd5e1] leading-relaxed">
              <p>
                画像はすべてブラウザ内だけで計算・書き出しされ、外部サーバーには一切送信されません。
              </p>
              <p>
                純緑背景では緑超過量マット、その他の単色背景では加重RGB距離マットを使用し、半透明エッジの混色分離（unmix）と色別デスピルを自動適用します。
              </p>
            </div>

            <div className="border-t border-[#242934] pt-4 space-y-1.5 text-xs">
              {[
                ['Ctrl+V', '画像をクリップボードから貼り付け'],
                ['V / Space長押し', '移動・パン'],
                ['マウスホイール', 'カーソル位置基準で拡大・縮小'],
                ['I', '背景色スポイト'],
                ['B / E', '残すブラシ / 消すブラシ'],
                ['[ / ]', 'ブラシサイズ縮小 / 拡大'],
                ['1 / 2 / 3 / 4', '透過後 / 比較 / 元画像 / アルファ表示'],
                ['Ctrl+Z / Ctrl+Shift+Z', 'マスクの取り消し / やり直し'],
              ].map(([key, desc]) => (
                <div key={key} className="flex items-center justify-between gap-4 py-1">
                  <span className="font-mono text-[11px] text-[#93c5fd]">{key}</span>
                  <span className="text-[#94a3b8] text-right">{desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
