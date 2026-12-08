import { useCallback, useEffect, useId, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Lock,
  Maximize2,
  Minimize2,
  RefreshCw,
  ShieldAlert,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  DOCUMENT_CATEGORY_LABELS,
  type MeetingDocument,
} from '../types/meeting';
import { NativeDialog } from './NativeDialog';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/**
 * Inspects a PDF ArrayBuffer to determine its page count upon upload.
 */
export async function inspectPdfPageCount(bytes: ArrayBuffer): Promise<number | undefined> {
  let task: pdfjsLib.PDFDocumentLoadingTask | null = null;
  try {
    task = pdfjsLib.getDocument({ data: new Uint8Array(bytes.slice(0)) });
    const doc = await task.promise;
    const count = doc.numPages;
    await task.destroy();
    return count;
  } catch {
    if (task) {
      void task.destroy();
    }
    return undefined;
  }
}

interface SecurePdfViewerProps {
  open: boolean;
  doc: MeetingDocument | null;
  loadBytes: (doc: MeetingDocument) => Promise<ArrayBuffer>;
  watermarkText?: string | null;
  accessAllowed: boolean;
  expiresAtMs: number | null;
  expiresAtLabel: string | null;
  bypassExpiry?: boolean; // True when organizer previews in SetupView
  onClose: () => void;
}

function drawCanvasWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  text: string
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(30, 58, 95, 0.13)';
  const fontSize = Math.max(14, Math.round(Math.min(width, height) * 0.024));
  ctx.font = `600 ${fontSize}px "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const stepX = Math.max(260, Math.round(ctx.measureText(text).width * 1.45));
  const stepY = Math.max(150, fontSize * 6.5);

  ctx.translate(width / 2, height / 2);
  ctx.rotate((-28 * Math.PI) / 180);

  const diag = Math.hypot(width, height);
  for (let y = -diag; y <= diag; y += stepY) {
    for (let x = -diag; x <= diag; x += stepX) {
      ctx.fillText(text, x, y);
    }
  }
  ctx.restore();
}

export function SecurePdfViewer({
  open,
  doc,
  loadBytes,
  watermarkText = null,
  accessAllowed,
  expiresAtMs,
  expiresAtLabel,
  bypassExpiry = false,
  onClose,
}: SecurePdfViewerProps) {
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [fitMode, setFitMode] = useState<'width' | 'page'>('width');
  const [isLoading, setIsLoading] = useState(false);
  const [isRenderingPage, setIsRenderingPage] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isRevoked, setIsRevoked] = useState(false);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const loadBytesRef = useRef(loadBytes);
  loadBytesRef.current = loadBytes;
  const docRef = useRef(doc);
  docRef.current = doc;
  const accessStateRef = useRef({ accessAllowed, expiresAtMs });
  accessStateRef.current = { accessAllowed, expiresAtMs };
  const docId = doc?.id ?? null;
  const titleId = useId();

  const wipeCanvasAndDoc = useCallback(() => {
    if (renderTaskRef.current) {
      renderTaskRef.current.cancel();
      renderTaskRef.current = null;
    }
    if (loadingTaskRef.current) {
      void loadingTaskRef.current.destroy();
      loadingTaskRef.current = null;
    }
    setPdfDoc(null);
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      canvas.width = 1;
      canvas.height = 1;
    }
  }, []);

  // Measure viewport width & height for responsive fit-to-width / slide fit-to-page rendering
  useEffect(() => {
    if (!open) return;
    const el = viewportRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerSize({
          width: Math.floor(rect.width - 24),
          height: Math.floor(rect.height - 32),
        });
      }
    };
    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  // Block Save / Print / Copy keyboard shortcuts while viewer is open (Esc is handled natively by <dialog>)
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'c'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        setPageNumber((p) => (totalPages > 0 ? Math.min(totalPages, p + 1) : p));
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        setPageNumber((p) => Math.max(1, p - 1));
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, totalPages]);

  // Real-time expiration & revocation watcher
  useEffect(() => {
    if (!open || bypassExpiry) {
      setIsRevoked(false);
      return;
    }

    const checkExpiry = () => {
      const expiredByClock = expiresAtMs !== null && Date.now() > expiresAtMs;
      if (!accessAllowed || expiredByClock) {
        setIsRevoked(true);
        wipeCanvasAndDoc();
      } else {
        setIsRevoked(false);
      }
    };

    checkExpiry();
    const timer = window.setInterval(checkExpiry, 1000);
    return () => window.clearInterval(timer);
  }, [open, bypassExpiry, accessAllowed, expiresAtMs, wipeCanvasAndDoc]);

  // Load PDF bytes into pdfjs ONCE per (open, doc.id) so background polling / re-renders never cancel in-flight fetches
  useEffect(() => {
    const currentDoc = docRef.current;
    if (!open || !docId || !currentDoc) {
      wipeCanvasAndDoc();
      return;
    }

    const { accessAllowed: allowedNow, expiresAtMs: expNow } = accessStateRef.current;
    if (!bypassExpiry && (!allowedNow || (expNow !== null && Date.now() > expNow))) {
      setIsRevoked(true);
      wipeCanvasAndDoc();
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setErrorMessage(null);
    setPageNumber(1);
    setTotalPages(0);
    setZoom(1);
    setFitMode(currentDoc.category === 'slides' ? 'page' : 'width');

    void (async () => {
      try {
        const buffer = await loadBytesRef.current(currentDoc);
        if (cancelled) return;
        const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) });
        loadingTaskRef.current = loadingTask;
        const loaded = await loadingTask.promise;
        if (cancelled) {
          void loadingTask.destroy();
          return;
        }
        setPdfDoc(loaded);
        setTotalPages(loaded.numPages);
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '無法載入此 PDF 文件';
        if (!bypassExpiry && (msg.includes('存取權限已關閉') || msg.includes('超過期限'))) {
          setIsRevoked(true);
        } else {
          setErrorMessage(msg);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      wipeCanvasAndDoc();
    };
  }, [open, docId, bypassExpiry, wipeCanvasAndDoc]);

  // Render active page onto Canvas with HiDPI scaling + baked watermark
  useEffect(() => {
    if (!open || !pdfDoc || isRevoked || !canvasRef.current) return;

    let cancelled = false;
    setIsRenderingPage(true);

    void (async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const availW = containerSize.width > 0 ? containerSize.width : 760;
        const availH = containerSize.height > 0 ? containerSize.height : 560;
        const targetCssWidth = Math.max(
          260,
          Math.min(availW, fitMode === 'page' ? 1120 : 960)
        );
        const widthFitScale = targetCssWidth / baseViewport.width;
        const heightFitScale = Math.max(200, availH) / baseViewport.height;
        const fitScale =
          fitMode === 'page' ? Math.min(widthFitScale, heightFitScale) : widthFitScale;
        const effectiveScale = fitScale * zoom;
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

        const renderViewport = page.getViewport({ scale: effectiveScale * dpr });
        const cssViewport = page.getViewport({ scale: effectiveScale });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
        }

        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = `${Math.floor(cssViewport.width)}px`;
        canvas.style.height = `${Math.floor(cssViewport.height)}px`;

        const task = page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        });
        renderTaskRef.current = task;
        await task.promise;

        if (!cancelled && watermarkText) {
          drawCanvasWatermark(ctx, canvas.width, canvas.height, watermarkText);
        }
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : '';
        if (name !== 'RenderingCancelledException') {
          setErrorMessage('頁面繪製失敗，請重試或調整縮放比例。');
        }
      } finally {
        if (!cancelled) setIsRenderingPage(false);
      }
    })();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
    };
  }, [open, pdfDoc, pageNumber, zoom, fitMode, containerSize, isRevoked, watermarkText]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1 || zoom > 1.05) {
      touchStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || e.changedTouches.length !== 1 || totalPages <= 1) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const elapsed = Date.now() - start.time;
    if (elapsed > 650) return;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) {
        setPageNumber((p) => Math.min(totalPages, p + 1));
      } else {
        setPageNumber((p) => Math.max(1, p - 1));
      }
    }
  };

  if (!open || !doc) return null;

  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      fullscreen
      ariaLabelledBy={titleId}
      className="no-print secure-doc-surface"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <div className="flex h-full w-full flex-col bg-slate-900 text-white">
        {/* Top Bar */}
        <header className="safe-top flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-700/80 bg-slate-950 px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                <Lock className="h-3 w-3" aria-hidden="true" />
                僅供線上閱讀 · 禁止下載列印
              </span>
              {doc.category && (
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-slate-200">
                  {DOCUMENT_CATEGORY_LABELS[doc.category]}
                </span>
              )}
              {!bypassExpiry && expiresAtLabel && (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 tabular-nums">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  開放至 {expiresAtLabel}
                </span>
              )}
              {bypassExpiry && (
                <span className="rounded-full bg-blue-500/20 px-2.5 py-0.5 text-[11px] font-medium text-blue-200">
                  承辦人預覽模式
                </span>
              )}
            </div>
            <h1 id={titleId} className="mt-1 truncate text-sm font-bold text-white sm:text-base">
              {doc.title}
            </h1>
          </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="關閉文件閱讀器"
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          關閉閱讀
        </button>
      </header>

      {/* Main Canvas Viewport */}
      <div
        ref={viewportRef}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="flex flex-1 flex-col items-center overflow-auto px-3 py-4 sm:px-6"
      >
        {isRevoked ? (
          <div className="my-auto max-w-md rounded-2xl border border-red-500/30 bg-slate-800/90 p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-500/15 text-red-400">
              <ShieldAlert className="h-6 w-6" aria-hidden="true" />
            </div>
            <h3 className="mt-4 text-base font-bold text-white">會議文件存取權限已關閉</h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              本場會議已結束或承辦人已停止開放文件閱讀，系統已自動清除本機檢視畫面。
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-5 min-h-[40px] rounded-lg bg-white px-5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-200"
            >
              返回會議頁面
            </button>
          </div>
        ) : isLoading ? (
          <div className="my-auto flex flex-col items-center gap-3 text-slate-300">
            <RefreshCw className="h-7 w-7 animate-spin text-sky-400" aria-hidden="true" />
            <p className="text-sm font-medium">正在載入會議文件…</p>
          </div>
        ) : errorMessage ? (
          <div className="my-auto max-w-md rounded-2xl border border-amber-500/30 bg-slate-800/90 p-7 text-center">
            <p className="text-sm font-semibold text-amber-300">無法開啟文件</p>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">{errorMessage}</p>
            <button
              type="button"
              onClick={onClose}
              className="mt-5 min-h-[40px] rounded-lg bg-white px-5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-200"
            >
              關閉
            </button>
          </div>
        ) : (
          <div className="relative my-auto flex flex-col items-center">
            <div className="relative overflow-hidden rounded-lg bg-white shadow-2xl">
              <canvas
                ref={canvasRef}
                className="block"
                onContextMenu={(e) => e.preventDefault()}
              />
              {isRenderingPage && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/20">
                  <RefreshCw className="h-6 w-6 animate-spin text-[#1e3a5f]" aria-hidden="true" />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Reading Controls */}
      {!isRevoked && !errorMessage && totalPages > 0 && (
        <footer className="safe-bottom flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-700/80 bg-slate-950 px-4 py-3">
          {/* Page Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              disabled={pageNumber <= 1}
              aria-label="上一頁"
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              上一頁
            </button>
            <span className="min-w-[76px] text-center font-mono text-xs text-slate-200 tabular-nums">
              {pageNumber} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPageNumber((p) => Math.min(totalPages, p + 1))}
              disabled={pageNumber >= totalPages}
              aria-label="下一頁"
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-40"
            >
              下一頁
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Fit Mode + Zoom Controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setFitMode((m) => (m === 'page' ? 'width' : 'page'));
                setZoom(1);
              }}
              title={fitMode === 'page' ? '切換為適應寬度捲動' : '切換為投影片整頁適應'}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-xs font-medium text-slate-200 hover:bg-slate-700 whitespace-nowrap"
            >
              {fitMode === 'page' ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">整頁適應</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">適應寬度</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.25) * 100) / 100))}
              disabled={zoom <= 0.75}
              aria-label="縮小"
              className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <ZoomOut className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="min-h-[38px] min-w-[54px] rounded-lg border border-slate-700 bg-slate-800 px-2.5 font-mono text-xs text-slate-200 hover:bg-slate-700 tabular-nums"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.25, Math.round((z + 0.25) * 100) / 100))}
              disabled={zoom >= 2.25}
              aria-label="放大"
              className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <ZoomIn className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </footer>
      )}
      </div>
    </NativeDialog>
  );
}
