import { useEffect, useId, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Maximize2,
  Minimize2,
  QrCode,
  Smartphone,
  Tablet,
  X,
} from 'lucide-react';
import type { CloudSyncConfig, MeetingRecord, TenantRole } from '../types/meeting';
import { buildMeetingShareUrl } from '../utils/cloudSync';
import { NativeDialog } from './NativeDialog';
import { InfoTip } from './InfoTip';

interface MeetingQrModalProps {
  open: boolean;
  meeting: MeetingRecord;
  cloudConfig: CloudSyncConfig;
  tenantRole?: TenantRole;
  initialMode?: 'self_checkin' | 'tablet_kiosk';
  hideModeSwitch?: boolean;
  onClose: () => void;
  onEnterTabletKiosk?: () => void;
  onOpenCloudSettings?: () => void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const lines: string[] = [];
  let current = '';
  for (const ch of Array.from(text)) {
    const next = current + ch;
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = ch;
      if (lines.length >= maxLines) break;
    } else {
      current = next;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

export function MeetingQrModal({
  open,
  meeting,
  cloudConfig,
  tenantRole,
  initialMode = 'self_checkin',
  hideModeSwitch = false,
  onClose,
  onEnterTabletKiosk,
  onOpenCloudSettings,
  onNotify,
}: MeetingQrModalProps) {
  const isSuperAdmin = tenantRole === 'super_admin';
  const [qrMode, setQrMode] = useState<'self_checkin' | 'tablet_kiosk'>(initialMode);
  const [includePasscode, setIncludePasscode] = useState(!isSuperAdmin);
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isProjectorMode, setIsProjectorMode] = useState(false);
  const titleId = useId();

  const isLocalhost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  useEffect(() => {
    if (!open) return;
    setQrMode(initialMode);
    setIncludePasscode(!isSuperAdmin);
    setIsProjectorMode(false);
    setCopied(false);
  }, [open, initialMode, isSuperAdmin]);

  const shareUrl = useMemo(() => {
    if (!open) return '';
    return buildMeetingShareUrl(qrMode, meeting.id, cloudConfig, {
      includePasscode: !isSuperAdmin && includePasscode && Boolean(cloudConfig.passcode.trim()),
      baseUrl: customBaseUrl.trim() || undefined,
    });
  }, [open, qrMode, meeting.id, cloudConfig, isSuperAdmin, includePasscode, customBaseUrl]);

  useEffect(() => {
    if (!open || !shareUrl) return;
    let cancelled = false;
    void QRCode.toDataURL(shareUrl, {
      width: 560,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, shareUrl]);

  if (!open) return null;

  const meetingMetaText = [meeting.info.date, meeting.info.time, meeting.info.location]
    .filter(Boolean)
    .join(' · ');

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onNotify(
        qrMode === 'self_checkin' ? '已複製手機自助簽到連結' : '已複製公用平板簽到連結'
      );
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify('瀏覽器不支援自動複製，請手動複製網址', 'error');
    }
  };

  const handleDownloadPoster = async () => {
    if (!qrDataUrl) return;
    try {
      const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = qrDataUrl;
      });

      const w = 960;
      const h = 1240;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);

      // Top brand accent strip
      ctx.fillStyle = '#1e3a5f';
      ctx.fillRect(0, 0, w, 24);

      // Badge text
      ctx.fillStyle = '#1e3a5f';
      ctx.font = '600 28px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        qrMode === 'self_checkin' ? '玄墨議錄 · 手機掃碼自助簽到' : '玄墨議錄 · 公用平板簽到模式',
        w / 2,
        104
      );

      // Meeting title (wrapped up to 2 lines)
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 44px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
      const titleLines = wrapCanvasText(ctx, meeting.info.title || '未命名會議', 820, 2);
      titleLines.forEach((line, idx) => {
        ctx.fillText(line, w / 2, 180 + idx * 58);
      });

      // Meta subtitle
      const metaY = 180 + titleLines.length * 58 + 18;
      if (meetingMetaText) {
        ctx.fillStyle = '#64748b';
        ctx.font = '400 26px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
        const metaLines = wrapCanvasText(ctx, meetingMetaText, 820, 2);
        metaLines.forEach((line, idx) => {
          ctx.fillText(line, w / 2, metaY + idx * 36);
        });
      }

      // QR card border
      const qrSize = 540;
      const qrX = (w - qrSize) / 2;
      const qrY = 390;
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 4;
      ctx.strokeRect(qrX - 24, qrY - 24, qrSize + 48, qrSize + 48);
      ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

      // Instructions
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 32px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
      ctx.fillText(
        qrMode === 'self_checkin'
          ? '請以手機相機掃描上方 QR Code'
          : '請以公用平板掃描開啟現場簽到畫面',
        w / 2,
        1045
      );

      ctx.fillStyle = '#475569';
      ctx.font = '400 26px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
      const hasDocs = (meeting.documents?.length ?? 0) > 0;
      ctx.fillText(
        qrMode === 'self_checkin'
          ? hasDocs
            ? '尋找姓名 → 手寫簽名 → 線上閱讀會議文件'
            : '搜尋並點選您的姓名 → 手寫簽名 → 完成報到'
          : '免切換管理功能，與會人員可直接輪流手寫簽到',
        w / 2,
        1100
      );

      // Subtle footer
      ctx.fillStyle = '#94a3b8';
      ctx.font = '400 20px monospace';
      ctx.fillText(`Meeting ID: ${meeting.id}`, w / 2, 1185);

      const link = document.createElement('a');
      const safeTitle = (meeting.info.title || meeting.id).replace(/[\\/:*?"<>|]/g, '_');
      link.download = `${safeTitle}_${qrMode === 'self_checkin' ? '手機簽到' : '公用平板'}_QRCode.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      onNotify('已下載簽到 QR Code 海報圖檔');
    } catch {
      onNotify('海報圖檔產生失敗，請稍後再試', 'error');
    }
  };

  // Fullscreen projector layout for conference room screen
  if (isProjectorMode) {
    return (
      <NativeDialog
        open={open}
        onClose={() => setIsProjectorMode(false)}
        fullscreen
        ariaLabel="全螢幕投影簽到 QR Code"
      >
        <div className="safe-top safe-bottom flex h-full w-full flex-col items-center justify-between overflow-auto bg-white px-6 py-8 text-center">
        <div className="flex w-full max-w-4xl items-center justify-between">
          <span className="inline-flex items-center gap-2 rounded-full bg-[#1e3a5f]/10 px-3.5 py-1.5 text-xs font-semibold text-[#1e3a5f]">
            {qrMode === 'self_checkin' ? (
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Tablet className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {qrMode === 'self_checkin' ? '手機掃碼自助簽到' : '公用平板簽到模式'}
          </span>
          <button
            type="button"
            onClick={() => setIsProjectorMode(false)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Minimize2 className="h-4 w-4" aria-hidden="true" />
            結束全螢幕（ESC）
          </button>
        </div>

        <div className="my-auto flex flex-col items-center gap-6 py-6">
          <div>
            <h2 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              {meeting.info.title || '未命名會議'}
            </h2>
            {meetingMetaText && (
              <p className="mt-2 text-base text-slate-500 sm:text-lg">{meetingMetaText}</p>
            )}
          </div>

          <div className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-md">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="會議簽到 QR Code"
                className="h-72 w-72 sm:h-96 sm:w-96"
              />
            ) : (
              <div className="flex h-72 w-72 items-center justify-center text-sm text-slate-400 sm:h-96 sm:w-96">
                產生 QR Code 中…
              </div>
            )}
          </div>

          <div className="space-y-1">
            <p className="text-xl font-bold text-[#1e3a5f]">
              {qrMode === 'self_checkin'
                ? '請以手機掃描 QR Code 進行手寫簽到'
                : '請以公用平板掃描開啟現場簽到畫面'}
            </p>
            <p className="text-sm text-slate-500">
              {qrMode === 'self_checkin'
                ? '1. 掃描 QR Code　→　2. 找到自己的名字　→　3. 手寫簽名完成報到'
                : '與會人員可於公用平板輪流點選姓名並手寫簽名'}
            </p>
          </div>
        </div>

        <p className="font-mono text-xs text-slate-400">玄墨議錄 · {meeting.id}</p>
        </div>
      </NativeDialog>
    );
  }

  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      ariaLabelledBy={titleId}
      className="w-full max-w-xl"
    >
      <div className="max-h-[90dvh] w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#1e3a5f]/10 text-[#1e3a5f]">
              <QrCode className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 id={titleId} className="text-base font-bold text-slate-900">
                會議簽到 QR Code
              </h1>
              <p className="mt-0.5 truncate text-xs text-slate-500">
                {meeting.info.title || '未命名會議'}
                {meeting.info.date ? `（${meeting.info.date}）` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉視窗"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Switcher: Mobile Self-Check-In vs Public Tablet Kiosk */}
        {!hideModeSwitch && (
          <div className="mt-4 flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setQrMode('self_checkin')}
              className={`inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                qrMode === 'self_checkin'
                  ? 'bg-white text-[#1e3a5f] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              手機自助簽到
            </button>
            <button
              type="button"
              onClick={() => setQrMode('tablet_kiosk')}
              className={`inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                qrMode === 'tablet_kiosk'
                  ? 'bg-white text-[#1e3a5f] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Tablet className="h-3.5 w-3.5" aria-hidden="true" />
              公用平板模式
            </button>
          </div>
        )}

        {/* Cloud sync reminder when still in local mode */}
        {!cloudConfig.enabled && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <div>
                <p className="font-semibold">目前為本機單機模式</p>
                <p className="mt-0.5 text-amber-800">
                  手機或公用平板跨裝置掃碼簽到前，請先啟用 SharePoint 雲端同步，才能即時同步名單與手寫簽名。
                </p>
                {onOpenCloudSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenCloudSettings();
                    }}
                    className="mt-1 font-semibold text-[#1e3a5f] hover:underline"
                  >
                    立即輸入通行碼啟用雲端同步 →
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* QR Code Preview Card */}
        <div className="mt-4 flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50/70 p-5 text-center">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="會議簽到 QR Code" className="h-52 w-52 sm:h-56 sm:w-56" />
            ) : (
              <div className="flex h-52 w-52 items-center justify-center text-xs text-slate-400 sm:h-56 sm:w-56">
                產生中…
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center justify-center gap-1.5">
            <p className="text-sm font-semibold text-slate-900">
              {qrMode === 'self_checkin' ? '手機掃碼自助簽到' : '公用平板簽到模式'}
            </p>
            <InfoTip
              align="center"
              text={
                qrMode === 'self_checkin'
                  ? (meeting.documents?.length ?? 0) > 0
                    ? `與會人員掃碼即可手寫簽到並線上閱讀 ${meeting.documents?.length} 份會議文件。`
                    : '與會人員掃碼後尋找姓名或員工編號即可手寫簽到。'
                  : '報到處公用平板掃描後直接進入鎖定單場會議的專用簽到畫面。'
              }
            />
          </div>
          {meetingMetaText && <p className="mt-1 text-xs text-slate-500">{meetingMetaText}</p>}

          {/* Quick Actions */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setIsProjectorMode(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46] whitespace-nowrap"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              全螢幕投影
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPoster()}
              disabled={!qrDataUrl}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              下載海報 PNG
            </button>
            <button
              type="button"
              onClick={() => void handleCopyUrl()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copied ? '已複製連結' : '複製連結'}
            </button>
            <a
              href={shareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              開新分頁預覽
            </a>
          </div>
        </div>

        {/* Direct Switch to Tablet Kiosk on Current Device */}
        {qrMode === 'tablet_kiosk' && onEnterTabletKiosk && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1e3a5f]/20 bg-[#1e3a5f]/[0.04] px-4 py-3">
            <div className="text-xs">
              <p className="font-semibold text-slate-900">這台裝置就是公用平板嗎？</p>
              <p className="mt-0.5 text-slate-600">
                一鍵切換為精簡全螢幕簽到畫面，隱藏管理選單並支援多人輪流手寫簽到。
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onEnterTabletKiosk();
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46] whitespace-nowrap shrink-0"
            >
              <Tablet className="h-3.5 w-3.5" aria-hidden="true" />
              立即切換公用平板模式
            </button>
          </div>
        )}

        {/* Options */}
        <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 text-xs">
          {isSuperAdmin && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                <div>
                  <p className="font-semibold">總管理員安全保護：已停用自動嵌入通行碼</p>
                  <p className="mt-0.5 text-amber-800">
                    為避免總管理員通行碼隨 QR Code 外流，系統不會將總管理員通行碼寫入連結。若需讓與會同仁掃碼免輸入通行碼，請改用「該單位專屬通行碼」登入後再產生 QR Code。
                  </p>
                </div>
              </div>
            </div>
          )}

          {cloudConfig.passcode.trim() && !isSuperAdmin && (
            <label className="flex cursor-pointer items-start gap-2.5 text-slate-700">
              <input
                type="checkbox"
                checked={includePasscode}
                onChange={(e) => setIncludePasscode(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1e3a5f] focus:ring-[#1e3a5f]"
              />
              <span>
                <span className="font-medium text-slate-900">
                  連結內含公司通行碼（推薦：掃碼後免輸通行碼直接簽到）
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-500">
                  通行碼僅存於網址 # 雜湊片段，開啟後會自動自網址列移除；若需加強控管可取消勾選。
                </span>
              </span>
            </label>
          )}

          {isLocalhost && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <label htmlFor="qr-base-url" className="block text-[11px] font-medium text-slate-700">
                本機開發提示：手機無法掃描 localhost，若要實機掃碼請填入區網 IP 或 GitHub Pages 網址
              </label>
              <input
                id="qr-base-url"
                type="url"
                value={customBaseUrl}
                onChange={(e) => setCustomBaseUrl(e.target.value)}
                placeholder="例如：http://192.168.x.x:3000/ 或 https://<帳號>.github.io/<專案名>/"
                className="mt-1.5 min-h-[36px] w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
              />
            </div>
          )}
        </div>
      </div>
    </NativeDialog>
  );
}
