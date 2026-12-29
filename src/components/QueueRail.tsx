import React, { useRef } from 'react';
import { Plus, X } from 'lucide-react';
import type { QueueItem } from '../types';

interface QueueRailProps {
  items: QueueItem[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onAddFiles: (files: FileList | File[]) => void;
}

export const QueueRail: React.FC<QueueRailProps> = ({
  items,
  activeId,
  onSelect,
  onRemove,
  onAddFiles,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <aside className="hidden md:flex flex-col w-[184px] shrink-0 border-r border-[#242934] bg-[#14171e] h-full overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-[#242934] shrink-0">
        <span className="text-xs font-semibold text-[#e2e8f0]">
          画像キュー
          {items.length > 0 && (
            <span className="ml-1.5 font-mono tabular-nums font-normal text-[#64748b]">
              {items.length}
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          title="画像を追加"
          className="p-1 rounded text-[#94a3b8] hover:text-[#f8fafc] hover:bg-[#222733] cursor-pointer"
        >
          <Plus className="w-4 h-4" />
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onAddFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {items.map((item) => {
          const isActive = item.id === activeId;
          return (
            <div
              key={item.id}
              onClick={() => onSelect(item.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(item.id);
                }
              }}
              className={`group relative rounded-md border p-1.5 transition-colors cursor-pointer ${
                isActive
                  ? 'border-[#3b82f6] bg-[#1d2536]'
                  : 'border-[#242934] bg-[#0f1115] hover:border-[#394254]'
              }`}
            >
              <button
                type="button"
                aria-label={`${item.name} を削除`}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(item.id);
                }}
                className="absolute top-1 right-1 z-10 w-5 h-5 rounded bg-[#0f1115]/85 text-[#94a3b8] hover:text-white hover:bg-[#dc2626] flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>

              <div className="aspect-square w-full rounded-sm overflow-hidden checkerboard-bg-sm mb-1.5">
                <img
                  src={item.thumbnailUrl}
                  alt={item.name}
                  className="w-full h-full object-contain"
                  referrerPolicy="no-referrer"
                />
              </div>

              <div className="text-[11px] font-medium text-[#e2e8f0] truncate px-0.5">
                {item.name}
              </div>
              <div className="flex items-center justify-between px-0.5 mt-0.5 text-[10px] font-mono tabular-nums text-[#64748b]">
                <span>
                  {item.width}×{item.height}
                </span>
                {item.stats && <span>{item.stats.transparentPct.toFixed(0)}%</span>}
              </div>
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="w-full py-3 rounded-md border border-dashed border-[#2d3444] hover:border-[#3b82f6]/60 text-xs text-[#64748b] hover:text-[#cbd5e1] flex items-center justify-center gap-1 transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          画像を追加
        </button>
      </div>
    </aside>
  );
};
