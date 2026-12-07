import { useId } from 'react';
import {
  BookOpen,
  CheckCircle2,
  CloudUpload,
  HelpCircle,
  Lock,
  PenLine,
  QrCode,
  Search,
  Smartphone,
  Tablet,
  Utensils,
  WifiOff,
  X,
} from 'lucide-react';
import { NativeDialog } from './NativeDialog';

interface QuickHelpModalProps {
  open: boolean;
  mode: 'self_checkin' | 'tablet_kiosk';
  onClose: () => void;
}

export function QuickHelpModal({ open, mode, onClose }: QuickHelpModalProps) {
  const titleId = useId();
  const isMobile = mode === 'self_checkin';

  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      ariaLabelledBy={titleId}
      className="w-full max-w-lg"
    >
      <div className="w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-[#1e3a5f] px-5 py-4 text-white">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
            {isMobile ? (
              <Smartphone className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Tablet className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div>
            <h2 id={titleId} className="text-base font-bold leading-tight">
              {isMobile ? '手機自助簽到 · 3 步驟說明' : '公用平板簽到 · 操作說明'}
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-200">
              {isMobile
                ? '快速完成手寫報到、查看餐飲與線上閱讀文件'
                : '供現場與會貴賓輪流簽到，並支援斷網離線暫存'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="關閉操作說明"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/15 hover:text-white"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Modal Body */}
      <div className="max-h-[72dvh] space-y-3.5 overflow-y-auto p-5 text-xs text-slate-700">
        {isMobile ? (
          <>
            {/* Step 1 */}
            <div className="flex gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1e3a5f] font-mono text-xs font-bold text-white">
                1
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Search className="h-3.5 w-3.5 text-[#1e3a5f]" aria-hidden="true" />
                  搜尋姓名或員工編號
                </p>
                <p className="mt-1 leading-relaxed text-slate-600">
                  於上方搜尋欄輸入您的<strong>姓名</strong>、<strong>員工編號</strong>或<strong>單位</strong>，點選本人名字。若名單找不到自己，請點右上角「<strong>現場補登</strong>」立即加入。
                </p>
              </div>
            </div>

            {/* Step 2 */}
            <div className="flex gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1e3a5f] font-mono text-xs font-bold text-white">
                2
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <PenLine className="h-3.5 w-3.5 text-[#1e3a5f]" aria-hidden="true" />
                  手寫簽名（支援代理出席）
                </p>
                <p className="mt-1 leading-relaxed text-slate-600">
                  確認姓名無誤後，以手指在簽名框書寫姓名並按「<strong>確認送出簽名報到</strong>」。若代表主管或同仁出席，請先勾選「<strong>由他人代理出席</strong>」填入代理人姓名再簽名。
                </p>
              </div>
            </div>

            {/* Step 3 */}
            <div className="flex gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-700 font-mono text-xs font-bold text-white">
                3
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  查看餐飲資訊與會議文件
                </p>
                <p className="mt-1 leading-relaxed text-slate-600">
                  送出後畫面會顯示<strong>簽到成功回執</strong>：
                </p>
                <ul className="mt-1.5 space-y-1 text-slate-600">
                  <li className="flex items-center gap-1.5">
                    <Utensils className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                    <span>若本場會議有供餐，將自動顯示您的個人餐點與領取地點。</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#1e3a5f]" aria-hidden="true" />
                    <span>可點擊「<strong>前往線上閱讀會議文件</strong>」（含防外流浮水印，會後自動失效）。</span>
                  </li>
                </ul>
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Kiosk Step 1 */}
            <div className="flex gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1e3a5f] font-mono text-xs font-bold text-white">
                1
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Search className="h-3.5 w-3.5 text-[#1e3a5f]" aria-hidden="true" />
                  左側點選姓名（支援員工編號搜尋與現場補登）
                </p>
                <p className="mt-1 leading-relaxed text-slate-600">
                  請貴賓於左側搜尋姓名、員工編號或單位後點選本人姓名；名單上沒有時可按「<strong>現場補登</strong>」立即加入並簽名。
                </p>
              </div>
            </div>

            {/* Kiosk Step 2 */}
            <div className="flex gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1e3a5f] font-mono text-xs font-bold text-white">
                2
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <PenLine className="h-3.5 w-3.5 text-[#1e3a5f]" aria-hidden="true" />
                  右側手寫簽名，3 秒後自動換下一位
                </p>
                <p className="mt-1 leading-relaxed text-slate-600">
                  支援手指與觸控筆書寫（可勾選代理出席）。送出後顯示 3 秒完成提示並自動歸零待命；排隊人數較多時可按上方「<strong>手機掃碼 QR Code</strong>」讓同仁用手機分流簽到。
                </p>
              </div>
            </div>

            {/* Kiosk Step 3: Offline & Exit Lock */}
            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
              <p className="flex items-center gap-1.5 text-sm font-bold text-amber-950">
                <HelpCircle className="h-4 w-4 text-amber-700" aria-hidden="true" />
                現場工作人員注意事項
              </p>
              <ul className="space-y-1.5 leading-relaxed text-amber-950/90">
                <li className="flex items-start gap-2">
                  <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                  <span>
                    <strong>斷網不中斷</strong>：若場地 Wi-Fi 斷線，簽名會自動暫存於平板本機，頁首顯示「待補傳 N 筆」。
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CloudUpload className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                  <span>
                    <strong>連網自動補傳</strong>：網路恢復後系統將自動補傳至 SharePoint，亦可點「待補傳」手動觸發。
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <QrCode className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                  <span>
                    <strong>排隊分流</strong>：點上方「手機掃碼 QR Code」即可在平板直接出示掃碼視窗。
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                  <span>
                    <strong>安全退出</strong>：退出公用模式返回管理介面時，需輸入<strong>公司通行碼</strong>解鎖。
                  </span>
                </li>
              </ul>
            </div>
          </>
        )}
      </div>

      {/* Footer */}
      <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-5 py-3">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[40px] rounded-lg bg-[#1e3a5f] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46]"
        >
          我知道了，開始使用
        </button>
      </div>
      </div>
    </NativeDialog>
  );
}
