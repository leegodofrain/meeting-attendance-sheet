import { useEffect, useId, useState } from 'react';
import { Eye, EyeOff, Lock, RefreshCw, ShieldCheck, X } from 'lucide-react';
import type { CloudSyncConfig, MeetingRecord, TenantInfo } from '../types/meeting';
import {
  CloudAuthError,
  DEFAULT_ADMIN_PASSCODE,
  fetchCloudStateWithTenant,
  hasDedicatedAdminPasscode,
  hasEffectiveFlowUrls,
  normalizeCloudConfigForSave,
} from '../utils/cloudSync';
import { NativeDialog } from './NativeDialog';
import { InfoTip } from './InfoTip';

interface AdminUnlockModalProps {
  open: boolean;
  cloudConfig: CloudSyncConfig;
  onUnlocked: (verifiedCloud?: {
    config: CloudSyncConfig;
    remoteMeetings: MeetingRecord[];
    tenant: TenantInfo | null;
  }) => void;
  onClose: () => void;
}

export function AdminUnlockModal({
  open,
  cloudConfig,
  onUnlocked,
  onClose,
}: AdminUnlockModalProps) {
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!open) return;
    setPasscode('');
    setShowPasscode(false);
    setIsVerifying(false);
    setError(null);
  }, [open]);

  const dedicated = hasDedicatedAdminPasscode();
  const flowUrlsReady = hasEffectiveFlowUrls(cloudConfig);
  const requiresVerification = dedicated || Boolean(cloudConfig.passcode.trim()) || flowUrlsReady;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const input = passcode.trim();
    if (!input) {
      setError(dedicated ? '請輸入管理通行碼。' : '請輸入公司通行碼。');
      return;
    }

    // 1. Dedicated admin passcode configured via VITE_ADMIN_PASSCODE
    if (dedicated) {
      if (input !== DEFAULT_ADMIN_PASSCODE) {
        setError('管理通行碼不正確，請重新輸入。');
        return;
      }
      onUnlocked();
      return;
    }

    // 2. Cloud already connected: fast-path if matching active passcode; otherwise verify live to allow switching to super_admin or another department
    if (cloudConfig.enabled && cloudConfig.passcode.trim()) {
      if (input === cloudConfig.passcode.trim()) {
        onUnlocked();
        return;
      }
      if (!flowUrlsReady) {
        setError('公司通行碼不正確，無法進入管理模式。');
        return;
      }
    }

    // 3. Verify live against SharePoint Read Flow (initial connect OR switching to another unit / super_admin passcode)
    if (flowUrlsReady) {
      setIsVerifying(true);
      setError(null);
      try {
        const nextConfig = normalizeCloudConfigForSave({
          ...cloudConfig,
          passcode: input,
          enabled: true,
        });
        const { meetings: remoteMeetings, tenant } = await fetchCloudStateWithTenant(nextConfig);
        onUnlocked({ config: nextConfig, remoteMeetings, tenant });
      } catch (err) {
        if (err instanceof CloudAuthError) {
          setError('通行碼不正確，無法進入管理模式。');
        } else {
          setError(err instanceof Error ? err.message : '通行碼驗證失敗，請確認是否正確。');
        }
      } finally {
        setIsVerifying(false);
      }
      return;
    }

    // 4. Local-only environment with no cloud URLs configured
    onUnlocked();
  };

  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      ariaLabelledBy={titleId}
      ariaDescribedBy={descId}
      className="w-full max-w-md"
    >
      <div className="w-full rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 rounded-t-2xl border-b border-slate-200 bg-slate-50 px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1e3a5f] text-white">
            <Lock className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="flex items-center gap-1.5">
            <h2 id={titleId} className="text-base font-bold text-slate-900">
              進入管理模式
            </h2>
            <InfoTip text="解鎖後開啟會議設定、報表匯出與後臺管理（含雲端連線）；關閉分頁自動重新鎖定。" />
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="關閉視窗"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="p-6">
        <span id={descId} className="sr-only">
          {dedicated ? '請輸入管理專用通行碼以解鎖' : '請輸入公司通行碼以解鎖承辦與後臺功能'}
        </span>

        {requiresVerification ? (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div>
              <label htmlFor="admin-unlock-passcode" className="block text-xs font-medium text-slate-700">
                {dedicated ? '管理通行碼' : '公司通行碼'}
              </label>
              <div className="relative mt-1.5">
                <input
                  id="admin-unlock-passcode"
                  type={showPasscode ? 'text' : 'password'}
                  value={passcode}
                  onChange={(e) => {
                    setPasscode(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder={dedicated ? '請輸入管理通行碼' : '請輸入公司通行碼'}
                  autoFocus
                  disabled={isVerifying}
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white py-2 pr-10 pl-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none disabled:opacity-60"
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
              {error && (
                <p role="alert" className="mt-1.5 text-xs font-medium text-red-600">
                  {error}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={isVerifying}
                className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={isVerifying || !passcode.trim()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
              >
                {isVerifying ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {isVerifying ? '驗證中…' : '驗證並進入管理模式'}
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              目前尚未設定雲端流程端點與管理通行碼，可直接進入本機管理模式進行設定。
            </div>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => onUnlocked()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#152a46]"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                進入管理模式
              </button>
            </div>
          </div>
        )}
      </div>
      </div>
    </NativeDialog>
  );
}
