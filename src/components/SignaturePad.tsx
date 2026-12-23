import { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import type { PenSettings } from '../types/meeting';

interface StrokePoint {
  x: number; // Normalized 0..1 relative to canvas CSS width
  y: number; // Normalized 0..1 relative to canvas CSS height
  t: number; // Timestamp ms for velocity-based width
}

interface Stroke {
  points: StrokePoint[];
  color: string;
  baseWidth: number;
}

export interface SignaturePadHandle {
  clear: () => void;
  undo: () => void;
  isEmpty: () => boolean;
  exportPngDataUrl: () => string | null;
}

interface SignaturePadProps {
  onStrokeChange?: (hasStrokes: boolean) => void;
  onDrawingStateChange?: (isDrawing: boolean, strokeCount: number) => void;
  disabled?: boolean;
}

/**
 * Counts down `seconds` after the user lifts their pen/finger and triggers
 * `onAutoSubmit` once when the countdown reaches 0. Automatically cancels
 * whenever the user resumes drawing, clears, pauses, or switches attendee.
 */
export function useAutoSubmitCountdown(options: {
  enabled: boolean;
  resetKey: string | number;
  seconds?: number;
  onAutoSubmit: () => void;
}): number | null {
  const { enabled, resetKey, seconds = 3, onAutoSubmit } = options;
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const submitRef = useRef(onAutoSubmit);
  submitRef.current = onAutoSubmit;

  useEffect(() => {
    if (!enabled) {
      setSecondsLeft(null);
      return;
    }

    setSecondsLeft(seconds);
    let remaining = seconds;
    const interval = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        window.clearInterval(interval);
        setSecondsLeft(null);
        submitRef.current();
      } else {
        setSecondsLeft(remaining);
      }
    }, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, [enabled, resetKey, seconds]);

  return secondsLeft;
}

const INK_COLORS = [
  { label: '墨黑', value: '#0f172a' },
  { label: '鋼筆藍', value: '#1e3a8a' },
];

const PEN_WIDTHS = [
  { label: '細', value: 2.4 },
  { label: '標準', value: 3.6 },
  { label: '粗', value: 5.0 },
];

export const SignaturePad = forwardRef<SignaturePadHandle, SignaturePadProps>(
  function SignaturePad({ onStrokeChange, onDrawingStateChange, disabled = false }, ref) {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const strokesRef = useRef<Stroke[]>([]);
    const activeStrokeRef = useRef<Stroke | null>(null);
    const isDrawingRef = useRef(false);

    const [strokeCount, setStrokeCount] = useState(0);
    const [pen, setPen] = useState<PenSettings>({
      color: '#0f172a',
      width: 3.6,
    });

    const drawStroke = useCallback(
      (ctx: CanvasRenderingContext2D, stroke: Stroke, cssWidth: number, cssHeight: number) => {
        const pts = stroke.points;
        if (pts.length === 0) return;

        ctx.strokeStyle = stroke.color;
        ctx.fillStyle = stroke.color;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (pts.length === 1) {
          const px = pts[0].x * cssWidth;
          const py = pts[0].y * cssHeight;
          ctx.beginPath();
          ctx.arc(px, py, stroke.baseWidth * 0.55, 0, Math.PI * 2);
          ctx.fill();
          return;
        }

        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const p0x = prev.x * cssWidth;
          const p0y = prev.y * cssHeight;
          const p1x = curr.x * cssWidth;
          const p1y = curr.y * cssHeight;

          // Subtle velocity-sensitive line width for natural pen feel
          const dt = Math.max(1, curr.t - prev.t);
          const dist = Math.hypot(p1x - p0x, p1y - p0y);
          const velocity = dist / dt; // px/ms
          const factor = Math.max(0.68, Math.min(1.15, 1.08 - velocity * 0.18));

          ctx.beginPath();
          ctx.lineWidth = stroke.baseWidth * factor;

          if (i === 1) {
            ctx.moveTo(p0x, p0y);
            ctx.lineTo(p1x, p1y);
          } else {
            const prevPrev = pts[i - 2];
            const mid1x = ((prevPrev.x + prev.x) / 2) * cssWidth;
            const mid1y = ((prevPrev.y + prev.y) / 2) * cssHeight;
            const mid2x = ((prev.x + curr.x) / 2) * cssWidth;
            const mid2y = ((prev.y + curr.y) / 2) * cssHeight;
            ctx.moveTo(mid1x, mid1y);
            ctx.quadraticCurveTo(p0x, p0y, mid2x, mid2y);
          }
          ctx.stroke();
        }
      },
      []
    );

    const redrawAll = useCallback(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);

      for (const stroke of strokesRef.current) {
        drawStroke(ctx, stroke, rect.width, rect.height);
      }
      if (activeStrokeRef.current) {
        drawStroke(ctx, activeStrokeRef.current, rect.width, rect.height);
      }
    }, [drawStroke]);

    const syncCanvasSize = useCallback(() => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;

      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      redrawAll();
    }, [redrawAll]);

    useEffect(() => {
      syncCanvasSize();
      const container = containerRef.current;
      if (!container || typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => {
        syncCanvasSize();
      });
      ro.observe(container);
      return () => ro.disconnect();
    }, [syncCanvasSize]);

    const clear = useCallback(() => {
      strokesRef.current = [];
      activeStrokeRef.current = null;
      isDrawingRef.current = false;
      setStrokeCount(0);
      onStrokeChange?.(false);
      onDrawingStateChange?.(false, 0);
      redrawAll();
    }, [onDrawingStateChange, onStrokeChange, redrawAll]);

    const undo = useCallback(() => {
      if (strokesRef.current.length === 0) return;
      strokesRef.current = strokesRef.current.slice(0, -1);
      const nextCount = strokesRef.current.length;
      setStrokeCount(nextCount);
      onStrokeChange?.(nextCount > 0);
      onDrawingStateChange?.(false, nextCount);
      redrawAll();
    }, [onDrawingStateChange, onStrokeChange, redrawAll]);

    const exportPngDataUrl = useCallback((): string | null => {
      if (strokesRef.current.length === 0) return null;

      // Preserve the exact live signing canvas aspect ratio so phone/tablet/desktop
      // signatures never get stretched horizontally or squished vertically.
      const liveRect = canvasRef.current?.getBoundingClientRect();
      const liveW = liveRect && liveRect.width > 40 ? liveRect.width : 600;
      const liveH = liveRect && liveRect.height > 40 ? liveRect.height : 250;
      const exportW = Math.min(1080, Math.max(720, Math.round(liveW * 2)));
      const exportH = Math.max(200, Math.round(exportW * (liveH / liveW)));

      const off = document.createElement('canvas');
      off.width = exportW;
      off.height = exportH;
      const ctx = off.getContext('2d');
      if (!ctx) return null;

      const scaleFactor = exportW / liveW;
      for (const stroke of strokesRef.current) {
        drawStroke(
          ctx,
          { ...stroke, baseWidth: stroke.baseWidth * scaleFactor },
          exportW,
          exportH
        );
      }

      // Compute tight ink bounding box so signature sits cleanly in receipts & PDF table
      const imgData = ctx.getImageData(0, 0, exportW, exportH).data;
      let minX = exportW;
      let minY = exportH;
      let maxX = 0;
      let maxY = 0;
      let found = false;

      for (let y = 0; y < exportH; y++) {
        for (let x = 0; x < exportW; x++) {
          const alpha = imgData[(y * exportW + x) * 4 + 3];
          if (alpha > 10) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            found = true;
          }
        }
      }

      if (!found) return null;

      const pad = 24;
      const cropX = Math.max(0, minX - pad);
      const cropY = Math.max(0, minY - pad);
      const cropW = Math.min(exportW - cropX, maxX - minX + pad * 2);
      const cropH = Math.min(exportH - cropY, maxY - minY + pad * 2);

      // Render at full unscaled crispness; only step down if an unusually dense drawing
      // approaches SharePoint's 63,999-character multi-line text field limit.
      const MAX_SP_DATAURL_CHARS = 58000;
      const renderAtScale = (scale: number): string | null => {
        const finalW = Math.max(1, Math.round(cropW * scale));
        const finalH = Math.max(1, Math.round(cropH * scale));
        const cropped = document.createElement('canvas');
        cropped.width = finalW;
        cropped.height = finalH;
        const cctx = cropped.getContext('2d');
        if (!cctx) return null;
        cctx.imageSmoothingEnabled = true;
        cctx.imageSmoothingQuality = 'high';
        cctx.drawImage(off, cropX, cropY, cropW, cropH, 0, 0, finalW, finalH);
        return cropped.toDataURL('image/png');
      };

      for (const scale of [1, 0.8, 0.65, 0.5]) {
        const dataUrl = renderAtScale(scale);
        if (!dataUrl) return null;
        if (dataUrl.length <= MAX_SP_DATAURL_CHARS || scale === 0.5) {
          return dataUrl;
        }
      }

      return null;
    }, [drawStroke]);

    useImperativeHandle(
      ref,
      () => ({
        clear,
        undo,
        isEmpty: () => strokesRef.current.length === 0,
        exportPngDataUrl,
      }),
      [clear, undo, exportPngDataUrl]
    );

    const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      return {
        x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
        y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
        t: performance.now(),
      };
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = getNormalizedPoint(e);
      if (!pt) return;

      isDrawingRef.current = true;
      onDrawingStateChange?.(true, strokesRef.current.length);
      activeStrokeRef.current = {
        points: [pt],
        color: pen.color,
        baseWidth: pen.width,
      };
      redrawAll();
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!isDrawingRef.current || !activeStrokeRef.current) return;
      e.preventDefault();
      const pt = getNormalizedPoint(e);
      if (!pt) return;

      const pts = activeStrokeRef.current.points;
      const last = pts[pts.length - 1];
      if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 0.0012) {
        return;
      }
      pts.push(pt);
      redrawAll();
    };

    const finishStroke = () => {
      if (!isDrawingRef.current || !activeStrokeRef.current) return;
      isDrawingRef.current = false;
      strokesRef.current = [...strokesRef.current, activeStrokeRef.current];
      activeStrokeRef.current = null;
      const nextCount = strokesRef.current.length;
      setStrokeCount(nextCount);
      onStrokeChange?.(nextCount > 0);
      onDrawingStateChange?.(false, nextCount);
      redrawAll();
    };

    const hasInk = strokeCount > 0;

    return (
      <div className="flex flex-col gap-3">
        {/* Pen Controls Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            {/* Ink Color Selector */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-500">墨色</span>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {INK_COLORS.map((item) => {
                  const active = pen.color === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setPen((p) => ({ ...p, color: item.value }))}
                      className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Pen Stroke Width Selector */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-500">筆觸</span>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {PEN_WIDTHS.map((item) => {
                  const active = pen.width === item.value;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => setPen((p) => ({ ...p, width: item.value }))}
                      className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Undo & Clear Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={undo}
              disabled={!hasInk || disabled}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              復原一筆
            </button>
            <button
              type="button"
              onClick={clear}
              disabled={!hasInk || disabled}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              清除重簽
            </button>
          </div>
        </div>

        {/* High-DPI Signature Canvas Surface */}
        <div
          ref={containerRef}
          className="relative h-[280px] w-full overflow-hidden rounded-xl border border-slate-300 bg-white transition-colors focus-within:border-[#1e3a5f] sm:h-[320px]"
        >
          {/* Subtle Paper Baseline Guide */}
          <div
            className="pointer-events-none absolute inset-x-8 bottom-14 border-b border-dashed border-slate-200"
            aria-hidden="true"
          />

          {/* Instructional Guide Prompt (disappears immediately when signing) */}
          {!hasInk && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-center">
              <p className="text-base font-medium text-slate-400">請於此框線內手寫簽名</p>
              <p className="text-xs text-slate-400">支援滑鼠、觸控螢幕或手寫筆書寫</p>
            </div>
          )}

          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
            className="signature-canvas block h-full w-full cursor-crosshair"
            aria-label="手寫簽名區域"
          />
        </div>
      </div>
    );
  }
);
