import { useState } from 'react';
import {
  Building2,
  Cloud,
  CloudUpload,
  Copy,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Tablet,
  Trash2,
  WifiOff,
} from 'lucide-react';
import type { MeetingRecord, TenantInfo } from '../types/meeting';
import { ConfirmDialog } from './ConfirmDialog';

interface MeetingSwitcherBarProps {
  meetings: MeetingRecord[];
  activeMeetingId: string;
  isAdminMode?: boolean;
  tenantInfo?: TenantInfo | null;
  departmentFilter?: string;
  availableDepartments?: string[];
  onChangeDepartmentFilter?: (dept: string) => void;
  cloudEnabled: boolean;
  autoSyncPaused?: boolean;
  isOnline?: boolean;
  pendingSyncCount?: number;
  isFlushingQueue?: boolean;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  onSelectMeeting: (id: string) => void;
  onCreateMeeting: () => void;
  onCloneMeeting: () => void;
  onDeleteMeeting: (id: string) => void;
  onOpenMeetingQr: () => void;
  onEnterTabletKiosk: () => void;
  onManualSync: () => void;
  onFlushOfflineQueue?: () => void;
  onOpenCloudSettings: () => void;
}

export function MeetingSwitcherBar({
  meetings,
  activeMeetingId,
  isAdminMode = false,
  tenantInfo = null,
  departmentFilter = 'ALL',
  availableDepartments = [],
  onChangeDepartmentFilter,
  cloudEnabled,
  autoSyncPaused = false,
  isOnline = true,
  pendingSyncCount = 0,
  isFlushingQueue = false,
  isSyncing,
  lastSyncedAt,
  onSelectMeeting,
  onCreateMeeting,
  onCloneMeeting,
  onDeleteMeeting,
  onOpenMeetingQr,
  onEnterTabletKiosk,
  onManualSync,
  onFlushOfflineQueue,
  onOpenCloudSettings,
}: MeetingSwitcherBarProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  const activeMeeting = meetings.find((m) => m.id === activeMeetingId);
  const isSuperAdmin = tenantInfo?.role === 'super_admin';
  // Show non-archived meetings in daily selector, plus current meeting if user opened an archived one
  const visibleMeetings = meetings.filter((m) => {
    const statusMatch = m.status !== 'archived' || m.id === activeMeetingId;
    if (!statusMatch) return false;
    if (isSuperAdmin && departmentFilter !== 'ALL' && m.id !== activeMeetingId) {
      return (m.department || '法務室') === departmentFilter;
    }
    return true;
  });

  return (
    <div className="no-print mb-5 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      {/* Left: Multi-Meeting Selector (Admin Mode) OR Locked Current Meeting (Compact Mode) */}
      <div className="flex flex-wrap items-center gap-2.5">
        {tenantInfo && (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
              isSuperAdmin
                ? 'border border-amber-300 bg-amber-50 text-amber-900'
                : 'border border-[#1e3a5f]/20 bg-[#1e3a5f]/[0.06] text-[#1e3a5f]'
            }`}
          >
            {isSuperAdmin ? (
              <ShieldCheck className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
            ) : (
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {isSuperAdmin ? '總管理員' : tenantInfo.label}
          </span>
        )}

        {isAdminMode ? (
          <>
            {isSuperAdmin && availableDepartments.length > 1 && onChangeDepartmentFilter && (
              <select
                aria-label="篩選單位"
                value={departmentFilter}
                onChange={(e) => onChangeDepartmentFilter(e.target.value)}
                className="min-h-[38px] rounded-lg border border-amber-300 bg-amber-50/50 px-2.5 py-1.5 text-xs font-semibold text-amber-950 focus:border-[#1e3a5f] focus:outline-none"
              >
                <option value="ALL">全部單位（{availableDepartments.length}）</option>
                {availableDepartments.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            )}

            <label
              htmlFor="active-meeting-select"
              className="text-xs font-medium text-slate-500 whitespace-nowrap"
            >
              目前會議
            </label>
            <select
              id="active-meeting-select"
              value={activeMeetingId}
              onChange={(e) => onSelectMeeting(e.target.value)}
              className="min-h-[38px] max-w-[260px] truncate rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-[#1e3a5f] focus:outline-none sm:max-w-[360px]"
            >
              {visibleMeetings.map((m) => (
                <option key={m.id} value={m.id}>
                  {isSuperAdmin && m.department ? `【${m.department}】` : ''}
                  {m.status === 'archived' ? '[已封存] ' : ''}
                  {m.info.date ? `[${m.info.date}] ` : ''}
                  {m.info.title || '未命名會議'}（{m.attendees.length} 人）
                </option>
              ))}
            </select>
          </>
        ) : (
          <div className="inline-flex min-h-[38px] max-w-[300px] items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 sm:max-w-[420px]">
            <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="truncate text-sm font-semibold text-slate-900">
              {activeMeeting?.info.date ? `[${activeMeeting.info.date}] ` : ''}
              {activeMeeting?.info.title || '未命名會議'}
            </span>
          </div>
        )}

        {isAdminMode && (
          <>
            <button
              type="button"
              onClick={onCreateMeeting}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              新建會議
            </button>

            <button
              type="button"
              onClick={onCloneMeeting}
              title="複製目前會議資訊與名單建立新場次"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              複製會議
            </button>
          </>
        )}

        <button
          type="button"
          onClick={onOpenMeetingQr}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#1e3a5f]/30 bg-[#1e3a5f]/[0.05] px-3 py-1.5 text-xs font-semibold text-[#1e3a5f] transition-colors hover:bg-[#1e3a5f]/10 whitespace-nowrap shrink-0"
        >
          <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
          會議 QR Code
        </button>

        <button
          type="button"
          onClick={onEnterTabletKiosk}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Tablet className="h-3.5 w-3.5" aria-hidden="true" />
          公用平板模式
        </button>

        {isAdminMode && meetings.length > 1 && activeMeeting && (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            aria-label="刪除此會議"
            title="刪除此會議"
            className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Right: Real Data Sync Controls */}
      <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
        {!isOnline && (
          <span
            role="status"
            className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 whitespace-nowrap"
          >
            <WifiOff className="h-3 w-3" aria-hidden="true" />
            離線暫存中
          </span>
        )}
        {cloudEnabled && pendingSyncCount > 0 && (
          <button
            type="button"
            onClick={onFlushOfflineQueue}
            disabled={isFlushingQueue || !isOnline}
            title={isOnline ? '點擊立即補傳離線暫存紀錄' : '目前離線，恢復連線後自動補傳'}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-70 whitespace-nowrap shrink-0 tabular-nums"
          >
            <CloudUpload
              className={`h-3.5 w-3.5 ${isFlushingQueue ? 'animate-pulse' : ''}`}
              aria-hidden="true"
            />
            {isFlushingQueue ? `補傳中 (${pendingSyncCount})…` : `待補傳 ${pendingSyncCount} 筆`}
          </button>
        )}
        {cloudEnabled ? (
          <>
            {isAdminMode ? (
              <span className="tabular-nums">
                {autoSyncPaused ? '編輯中已暫停自動刷新' : '已連線'}
                {lastSyncedAt ? ` · ${lastSyncedAt}` : ''}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                {lastSyncedAt ? lastSyncedAt : '已同步'}
              </span>
            )}
            <button
              type="button"
              onClick={onManualSync}
              disabled={isSyncing}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {isSyncing ? '同步中…' : '同步'}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onOpenCloudSettings}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-[#1e3a5f] hover:text-[#1e3a5f] whitespace-nowrap shrink-0"
          >
            <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
            {isAdminMode ? '本機模式 · 輸入通行碼連線' : '連線雲端'}
          </button>
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="確定要刪除這場會議？"
        description={
          activeMeeting
            ? `即將刪除「${activeMeeting.info.title || '未命名會議'}」及其底下的 ${activeMeeting.attendees.length} 筆人員紀錄，此動作無法復原。`
            : ''
        }
        confirmLabel="確定刪除會議"
        destructive
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          onDeleteMeeting(activeMeetingId);
          setConfirmDelete(false);
        }}
      />
    </div>
  );
}
