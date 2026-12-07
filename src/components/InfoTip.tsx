import { useEffect, useId, useRef, useState } from 'react';
import { Info } from 'lucide-react';

interface InfoTipProps {
  text: string;
  align?: 'left' | 'center' | 'right';
  label?: string;
}

/**
 * Compact hover/focus info tooltip that keeps interfaces clutter-free
 * while keeping contextual guidance one hover (or tap on touch devices) away.
 */
export function InfoTip({ text, align = 'left', label = '檢視說明' }: InfoTipProps) {
  const [pinned, setPinned] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const tipId = useId();

  useEffect(() => {
    if (!pinned) return;
    const handleOutside = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setPinned(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [pinned]);

  const positionClass =
    align === 'right'
      ? 'right-0'
      : align === 'center'
        ? 'left-1/2 -translate-x-1/2'
        : 'left-0';

  return (
    <span ref={rootRef} className="group relative inline-flex items-center align-middle">
      <button
        type="button"
        aria-label={label}
        aria-describedby={tipId}
        onClick={(e) => {
          e.stopPropagation();
          setPinned((v) => !v);
        }}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#1e3a5f] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1e3a5f]"
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <span
        id={tipId}
        role="tooltip"
        className={`pointer-events-none absolute top-full z-40 mt-1.5 w-max max-w-[260px] rounded-lg bg-slate-900 px-3 py-2 text-left text-[11px] font-normal leading-relaxed whitespace-normal text-white shadow-lg transition-opacity duration-150 ${positionClass} ${
          pinned
            ? 'visible opacity-100'
            : 'invisible opacity-0 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100'
        }`}
      >
        {text}
      </span>
    </span>
  );
}
