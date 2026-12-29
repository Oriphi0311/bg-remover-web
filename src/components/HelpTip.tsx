import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle } from 'lucide-react';

interface HelpTipProps {
  title?: string;
  text: string;
  /** Preferred placement relative to the icon */
  side?: 'left' | 'bottom' | 'top';
}

export const HelpTip: React.FC<HelpTipProps> = ({
  title,
  text,
  side = 'left',
}) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    placement: 'left' | 'bottom' | 'top';
  }>({ top: 0, left: 0, placement: side });

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const tooltipW = 248;
    const estH = 100;
    const gap = 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let placement: 'left' | 'bottom' | 'top' = side;
    if (placement === 'left' && rect.left < tooltipW + gap + 12) {
      placement = rect.bottom + estH + gap < vh ? 'bottom' : 'top';
    }
    if (placement === 'bottom' && rect.bottom + estH + gap > vh) {
      placement = 'top';
    }

    let top = 0;
    let left = 0;

    if (placement === 'left') {
      left = Math.max(8, rect.left - tooltipW - gap);
      top = Math.min(Math.max(8, rect.top - 10), vh - estH - 12);
    } else if (placement === 'bottom') {
      left = Math.min(
        Math.max(8, rect.left + rect.width / 2 - tooltipW / 2),
        vw - tooltipW - 8,
      );
      top = rect.bottom + gap;
    } else {
      left = Math.min(
        Math.max(8, rect.left + rect.width / 2 - tooltipW / 2),
        vw - tooltipW - 8,
      );
      top = Math.max(8, rect.top - estH - gap);
    }

    setCoords({ top, left, placement });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const handleScrollOrResize = () => updatePosition();
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={title ? `${title} の説明` : '説明を表示'}
        onMouseEnter={() => {
          updatePosition();
          setOpen(true);
        }}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => {
          updatePosition();
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          updatePosition();
          setOpen((prev) => !prev);
        }}
        className="inline-flex items-center justify-center w-4 h-4 rounded-full text-[#64748b] hover:text-[#93c5fd] focus-visible:text-[#93c5fd] focus:outline-none transition-colors shrink-0 cursor-help"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      {open &&
        createPortal(
          <div
            role="tooltip"
            style={{ top: coords.top, left: coords.left, width: 248 }}
            className="fixed z-[100] rounded-md border border-[#333c4e] bg-[#171b24] px-3 py-2.5 shadow-xl pointer-events-none"
          >
            {title && (
              <div className="text-[11px] font-semibold text-[#f1f5f9] mb-1">
                {title}
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-[#cbd5e1]">{text}</p>
          </div>,
          document.body,
        )}
    </>
  );
};
