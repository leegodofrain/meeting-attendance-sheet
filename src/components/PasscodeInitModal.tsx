import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, Cloud, Eye, EyeOff, KeyRound, RefreshCw, Settings2 } from 'lucide-react';
import type { CloudSyncConfig, MeetingRecord } from '../types/meeting';
import {
  fetchCloudState,
  hasEffectiveFlowUrls,
  normalizeCloudConfigForSave,
} from '../utils/cloudSync';
import { NativeDialog } from './NativeDialog';

interface PasscodeInitModalProps {
  open: boolean;
  config: CloudSyncConfig;
  initialError?: string | null;
  onConnected: (nextConfig: CloudSyncConfig, remoteMeetings: MeetingRecord[]) => void;
  onUseLocalMode: () => void;
  onOpenAdvancedSettings: () => void;
}

export function PasscodeInitModal({
  open,
  config,
  initialError = null,
  onConnected,
  onUseLocalMode,
  onOpenAdvancedSettings,
}: PasscodeInitModalProps) {
  const [passcode, setPasscode] = useState(config.passcode);
  const [showPasscode, setShowPasscode] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const titleId = useId();

  const urlsReady = hasEffectiveFlowUrls(config);

  useEffect(() => {
    if (!open) return;
    setPasscode(config.passcode);
    setError(initialError);
    setShowPasscode(false);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [open, config.passcode, initialError]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = passcode.trim();
    if (!trimmed) {
      setError('請輸入公司通行碼。');
      inputRef.current?.focus();
      return;
    }

    if (!urlsReady) {
      setError('尚未設定預設讀取與寫入流程網址，請先於程式碼常數、.env 或進階設定中填入。');
      return;
    }

    setIsVerifying(true);
    setError(null);
    try {
      const candidate = normalizeCloudConfigForSave({
        ...config,
        passcode: trimmed,
        enabled: true,
      });
      const remoteMeetings = await fetchCloudState(candidate);
      onConnected(candidate, remoteMeetings);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '驗證失敗，請確認公司通行碼與網路連線';
      setError(msg);
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <NativeDialog
      open={open}
      onClose={isVerifying ? undefined : onUseLocalMode}
      dismissible={!isVerifying}
      lightDismiss={false}
      ariaLabelledBy={titleId}
      className="w-full max-w-md"
    >
      <div className="w-full rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#1e3a5f]/10 text-[#1e3a5f]">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 id={titleId} className="text-base font-bold text-slate-900">
              輸入公司通行碼以啟用雲端同步
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              讀取與寫入流程已使用系統預設端點，只需輸入一次公司通行碼驗證身分，之後將自動記住於此裝置。
            </p>
          </div>
        </div>

        {!urlsReady && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <div className="space-y-1.5">
                <p className="font-semibold">尚未配置預設流程網址</p>
                <p className="text-amber-800">
                  請於 <code className="font-mono">src/utils/cloudSync.ts</code> 預設常數或{' '}
                  <code className="font-mono">.env</code>（<code className="font-mono">VITE_READ_FLOW_URL</code> /{' '}
                  <code className="font-mono">VITE_WRITE_FLOW_URL</code>）設定正式網址，或前往進階設定手動填入。
                </p>
                <button
                  type="button"
                  onClick={onOpenAdvancedSettings}
                  className="inline-flex items-center gap-1 font-semibold text-[#1e3a5f] hover:underline"
                >
                  <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                  前往雲端連線進階設定
                </button>
              </div>
            </div>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <div>
            <label htmlFor="init-company-passcode" className="block text-xs font-medium text-slate-700">
              公司通行碼
            </label>
            <div className="relative mt-1.5">
              <input
                ref={inputRef}
                id="init-company-passcode"
                type={showPasscode ? 'text' : 'password'}
                autoComplete="current-password"
                value={passcode}
                onChange={(e) => {
                  setPasscode(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="請輸入公司內部通行碼"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white py-2 pr-10 pl-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPasscode((v) => !v)}
                aria-label={showPasscode ? '隱藏通行碼' : '顯示通行碼'}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
              >
                {showPasscode ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs leading-relaxed text-red-800">
              {error}
            </div>
          )}

          <div className="flex flex-col-reverse gap-2.5 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={onUseLocalMode}
              disabled={isVerifying}
              className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              暫以本機模式使用
            </button>

            <button
              type="submit"
              disabled={isVerifying || !urlsReady}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#1e3a5f] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46] disabled:opacity-50 whitespace-nowrap"
            >
              {isVerifying ? (
                <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Cloud className="h-4 w-4" aria-hidden="true" />
              )}
              {isVerifying ? '驗證連線中…' : '驗證並啟用雲端同步'}
            </button>
          </div>
        </form>
      </div>
    </NativeDialog>
  );
}
