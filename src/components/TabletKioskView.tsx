import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CloudUpload,
  Eye,
  EyeOff,
  HelpCircle,
  Lock,
  LogOut,
  PenLine,
  QrCode,
  RefreshCw,
  Search,
  Tablet,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react';
import {
  getAttendeeStatus,
  type AttendanceStats,
  type Attendee,
  type CheckInSyncResult,
  type MeetingRecord,
  type ProxyCheckInInfo,
} from '../types/meeting';
import {
  SignaturePad,
  useAutoSubmitCountdown,
  type SignaturePadHandle,
} from './SignaturePad';
import { ConfirmDialog } from './ConfirmDialog';
import { NativeDialog } from './NativeDialog';

const QuickHelpModal = lazy(() =>
  import('./QuickHelpModal').then((m) => ({ default: m.QuickHelpModal }))
);

interface TabletKioskViewProps {
  meeting: MeetingRecord | null;
  targetMeetingId: string;
  stats: AttendanceStats;
  cloudEnabled: boolean;
  isOnline: boolean;
  pendingSyncCount: number;
  isFlushingQueue: boolean;
  isSyncing: boolean;
  isInitialLoading: boolean;
  lastSyncedAt: string | null;
  onCompleteCheckIn: (
    attendeeId: string,
    signatureDataUrl: string,
    proxy?: ProxyCheckInInfo
  ) => Promise<CheckInSyncResult>;
  onAddWalkIn: (name: string, unit: string, title?: string) => string;
  onManualSync: () => void;
  onFlushOfflineQueue: () => void;
  onOpenQrModal: () => void;
  onOpenPasscodeModal: () => void;
  exitPasscode?: string;
  onExitKiosk: () => void;
}

type KioskFilter = 'all' | 'pending' | 'checked_in';

export function TabletKioskView({
  meeting,
  targetMeetingId,
  stats,
  cloudEnabled,
  isOnline,
  pendingSyncCount,
  isFlushingQueue,
  isSyncing,
  isInitialLoading,
  lastSyncedAt,
  onCompleteCheckIn,
  onAddWalkIn,
  onManualSync,
  onFlushOfflineQueue,
  onOpenQrModal,
  onOpenPasscodeModal,
  exitPasscode,
  onExitKiosk,
}: TabletKioskViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<KioskFilter>('pending');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isReSigning, setIsReSigning] = useState(false);
  const [confirmReSign, setConfirmReSign] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [exitInput, setExitInput] = useState('');
  const [showExitPasscode, setShowExitPasscode] = useState(false);
  const [exitError, setExitError] = useState<string | null>(null);
  const [hasInk, setHasInk] = useState(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const [strokeCount, setStrokeCount] = useState(0);
  const [autoSubmitPaused, setAutoSubmitPaused] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [justSignedName, setJustSignedName] = useState<string | null>(null);
  const [justSignedOffline, setJustSignedOffline] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const exitTitleId = useId();
  const exitDescId = useId();

  const requiresExitPasscode = Boolean(exitPasscode?.trim());

  const openExitModal = () => {
    setExitInput('');
    setExitError(null);
    setShowExitPasscode(false);
    setConfirmExit(true);
  };

  const handleVerifyExit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requiresExitPasscode) {
      setConfirmExit(false);
      onExitKiosk();
      return;
    }
    if (exitInput.trim() !== exitPasscode?.trim()) {
      setExitError('公司通行碼不正確，無法退出公用平板模式。');
      return;
    }
    setConfirmExit(false);
    setExitInput('');
    setExitError(null);
    onExitKiosk();
  };

  // Proxy check-in state
  const [isProxyMode, setIsProxyMode] = useState(false);
  const [proxyName, setProxyName] = useState('');
  const [proxyTitle, setProxyTitle] = useState('');

  // Walk-in registration drawer
  const [showWalkIn, setShowWalkIn] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInUnit, setWalkInUnit] = useState('');
  const [walkInTitle, setWalkInTitle] = useState('');

  const signaturePadRef = useRef<SignaturePadHandle>(null);

  const attendees = meeting?.attendees ?? [];

  const selectedAttendee: Attendee | null = useMemo(() => {
    if (!selectedId) return null;
    return attendees.find((a) => a.id === selectedId) ?? null;
  }, [attendees, selectedId]);

  const selectedStatus = selectedAttendee ? getAttendeeStatus(selectedAttendee) : null;

  useEffect(() => {
    setIsReSigning(false);
    setHasInk(false);
    setIsDrawing(false);
    setStrokeCount(0);
    setAutoSubmitPaused(false);
    setIsProxyMode(Boolean(selectedAttendee?.proxyName));
    setProxyName(selectedAttendee?.proxyName ?? '');
    setProxyTitle(selectedAttendee?.proxyTitle ?? '');
    signaturePadRef.current?.clear();
  }, [selectedId, selectedAttendee?.proxyName, selectedAttendee?.proxyTitle]);

  // Clear "just signed" celebration banner automatically after 3 seconds
  useEffect(() => {
    if (!justSignedName) return;
    const timer = window.setTimeout(() => setJustSignedName(null), 3000);
    return () => window.clearTimeout(timer);
  }, [justSignedName]);

  const counts = useMemo(() => {
    let pending = 0;
    let checked_in = 0;
    for (const a of attendees) {
      const st = getAttendeeStatus(a);
      if (st === 'checked_in') checked_in += 1;
      else if (st === 'pending') pending += 1;
    }
    return { all: attendees.length, pending, checked_in };
  }, [attendees]);

  // If all pending attendees are checked in and user is on 'pending' filter with no search, show 'all'
  useEffect(() => {
    if (filter === 'pending' && counts.pending === 0 && counts.all > 0 && !searchQuery) {
      setFilter('all');
    }
  }, [counts.all, counts.pending, filter, searchQuery]);

  const filteredAttendees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return attendees.filter((a) => {
      const st = getAttendeeStatus(a);
      if (filter === 'pending' && st !== 'pending') return false;
      if (filter === 'checked_in' && st !== 'checked_in') return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        (a.employeeId?.toLowerCase().includes(q) ?? false) ||
        a.unit.toLowerCase().includes(q) ||
        (a.title?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [attendees, filter, searchQuery]);

  const formatTimeOnly = (ts?: string) => {
    if (!ts) return '';
    const parts = ts.split(' ');
    return parts.length > 1 ? parts[1].slice(0, 5) : ts;
  };

  const handleSubmitSignature = async () => {
    if (!selectedAttendee || isSubmitting) return;
    if (isProxyMode && !proxyName.trim()) return;
    const dataUrl = signaturePadRef.current?.exportPngDataUrl();
    if (!dataUrl) return;

    const proxy: ProxyCheckInInfo | undefined = isProxyMode
      ? {
          proxyName: proxyName.trim(),
          proxyTitle: proxyTitle.trim() || undefined,
        }
      : undefined;

    const displayName = proxy
      ? `${proxy.proxyName}（代 ${selectedAttendee.name}）`
      : selectedAttendee.name;
    setIsSubmitting(true);
    try {
      const result = await onCompleteCheckIn(selectedAttendee.id, dataUrl, proxy);
      if (result === 'synced' || result === 'queued') {
        setJustSignedName(displayName);
        setJustSignedOffline(result === 'queued');
        setSelectedId(null);
        setIsReSigning(false);
        setHasInk(false);
        setSearchQuery('');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const canAutoSubmit = Boolean(
    selectedAttendee &&
      (selectedStatus !== 'checked_in' || isReSigning) &&
      hasInk &&
      !isDrawing &&
      !isSubmitting &&
      !autoSubmitPaused &&
      (!isProxyMode || proxyName.trim().length > 0)
  );

  const autoSubmitSec = useAutoSubmitCountdown({
    enabled: canAutoSubmit,
    resetKey: `${selectedId ?? ''}:${strokeCount}:${isProxyMode ? proxyName.trim() : ''}`,
    seconds: 3,
    onAutoSubmit: () => {
      void handleSubmitSignature();
    },
  });

  const handleWalkInSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = walkInName.trim();
    const unit = walkInUnit.trim();
    if (!name || !unit) return;
    const newId = onAddWalkIn(name, unit, walkInTitle.trim() || undefined);
    setWalkInName('');
    setWalkInUnit('');
    setWalkInTitle('');
    setShowWalkIn(false);
    setSearchQuery('');
    setFilter('all');
    setJustSignedName(null);
    setSelectedId(newId);
  };

  const meetingMeta = meeting
    ? [meeting.info.date, meeting.info.time, meeting.info.location].filter(Boolean).join(' · ')
    : '';

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Dedicated Public Tablet Kiosk Header */}
      <header className="safe-top sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1e3a5f] text-white">
              <Tablet className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-[#1e3a5f]/10 px-2 py-0.5 text-[11px] font-semibold text-[#1e3a5f]">
                  公用平板簽到模式
                </span>
                {!isOnline && (
                  <span
                    role="status"
                    className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800"
                  >
                    <WifiOff className="h-3 w-3" aria-hidden="true" />
                    目前離線 · 自動暫存
                  </span>
                )}
                {meeting && (
                  <span className="font-mono text-xs font-medium text-emerald-700 tabular-nums">
                    已報到 {stats.attended} / {stats.expected} 人
                  </span>
                )}
              </div>
              <h1 className="mt-0.5 truncate text-base font-bold text-slate-900 sm:text-lg">
                {meeting?.info.title || '載入會議中…'}
              </h1>
              {meetingMeta && <p className="truncate text-xs text-slate-500">{meetingMeta}</p>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {meeting && (
              <button
                type="button"
                onClick={onOpenQrModal}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#1e3a5f]/30 bg-[#1e3a5f]/[0.05] px-3.5 py-2 text-xs font-semibold text-[#1e3a5f] transition-colors hover:bg-[#1e3a5f]/10 whitespace-nowrap"
              >
                <QrCode className="h-4 w-4" aria-hidden="true" />
                手機掃碼 QR Code
              </button>
            )}

            {cloudEnabled && pendingSyncCount > 0 && (
              <button
                type="button"
                onClick={onFlushOfflineQueue}
                disabled={isFlushingQueue || !isOnline}
                title={isOnline ? '點擊立即補傳離線暫存紀錄' : '目前離線，恢復連線後將自動補傳'}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-70 whitespace-nowrap tabular-nums"
              >
                <CloudUpload
                  className={`h-3.5 w-3.5 ${isFlushingQueue ? 'animate-pulse' : ''}`}
                  aria-hidden="true"
                />
                {isFlushingQueue
                  ? `補傳中（剩 ${pendingSyncCount} 筆）…`
                  : `待補傳 ${pendingSyncCount} 筆`}
              </button>
            )}

            {cloudEnabled ? (
              <button
                type="button"
                onClick={onManualSync}
                disabled={isSyncing}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {lastSyncedAt ? `同步 ${lastSyncedAt}` : '立即同步'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenPasscodeModal}
                className="inline-flex min-h-[40px] items-center rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 whitespace-nowrap"
              >
                輸入通行碼啟用雲端
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowHelp(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-[#1e3a5f] whitespace-nowrap"
            >
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
              操作說明
            </button>

            <button
              type="button"
              onClick={openExitModal}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              退出公用模式
            </button>
          </div>
        </div>
      </header>

      {/* Main Public Tablet Workspace */}
      <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {isInitialLoading && !meeting ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-24 text-center">
            <RefreshCw className="h-8 w-8 animate-spin text-[#1e3a5f]" aria-hidden="true" />
            <p className="mt-4 text-base font-semibold text-slate-900">正在同步會議與人員名單…</p>
          </div>
        ) : !meeting ? (
          <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center">
            <p className="text-base font-bold text-slate-900">找不到此場會議資料</p>
            <p className="mt-1.5 text-xs text-slate-500">
              會議代碼：<code className="font-mono">{targetMeetingId}</code>
            </p>
            <div className="mt-5 flex justify-center gap-2.5">
              {cloudEnabled && (
                <button
                  type="button"
                  onClick={onManualSync}
                  className="min-h-[42px] rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#152a46]"
                >
                  重新同步
                </button>
              )}
              <button
                type="button"
                onClick={openExitModal}
                className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                返回管理模式
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
            {/* Left Column: Touch-Friendly Attendee Finder */}
            <section className="flex flex-col rounded-2xl border border-slate-200 bg-white lg:col-span-5">
              <div className="space-y-3 border-b border-slate-200 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900">1. 點選您的姓名</h2>
                  <button
                    type="button"
                    onClick={() => setShowWalkIn((v) => !v)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    {showWalkIn ? (
                      <>
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        收合新增
                      </>
                    ) : (
                      <>
                        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        現場補登
                      </>
                    )}
                  </button>
                </div>

                {showWalkIn && (
                  <form
                    onSubmit={handleWalkInSubmit}
                    className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
                  >
                    <p className="text-xs font-semibold text-slate-800">現場新增與會人員</p>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={walkInName}
                        onChange={(e) => setWalkInName(e.target.value)}
                        placeholder="姓名 *"
                        className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1e3a5f] focus:outline-none"
                      />
                      <input
                        type="text"
                        required
                        value={walkInUnit}
                        onChange={(e) => setWalkInUnit(e.target.value)}
                        placeholder="單位 *"
                        className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1e3a5f] focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={walkInTitle}
                        onChange={(e) => setWalkInTitle(e.target.value)}
                        placeholder="職稱（選填）"
                        className="min-h-[42px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1e3a5f] focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="min-h-[42px] rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#152a46] whitespace-nowrap"
                      >
                        加入並簽名
                      </button>
                    </div>
                  </form>
                )}

                {/* Large Touch Search Input */}
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜尋姓名、員工編號或單位…"
                    className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-10 pr-9 text-base text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:bg-white focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="清除搜尋"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:text-slate-700"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {/* Simple 3-way filter */}
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  {(
                    [
                      { id: 'pending', label: '待報到', count: counts.pending },
                      { id: 'all', label: '全部名單', count: counts.all },
                      { id: 'checked_in', label: '已報到', count: counts.checked_in },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilter(tab.id)}
                      className={`min-h-[38px] flex-1 rounded-md px-2 py-1 text-xs font-semibold transition-colors tabular-nums whitespace-nowrap ${
                        filter === tab.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label} ({tab.count})
                    </button>
                  ))}
                </div>
              </div>

              {/* Scrollable Attendee List */}
              <div className="max-h-[580px] flex-1 divide-y divide-slate-100 overflow-y-auto">
                {filteredAttendees.length === 0 ? (
                  <div className="px-6 py-16 text-center">
                    <p className="text-sm font-medium text-slate-700">找不到符合條件的人員</p>
                    <p className="mt-1 text-xs text-slate-500">
                      請調整搜尋關鍵字、切換「全部名單」，或點選上方「現場補登」。
                    </p>
                  </div>
                ) : (
                  filteredAttendees.map((person) => {
                    const st = getAttendeeStatus(person);
                    const isSelected = person.id === selectedId;
                    return (
                      <button
                        key={person.id}
                        type="button"
                        onClick={() => {
                          setJustSignedName(null);
                          setSelectedId(person.id);
                        }}
                        className={`flex min-h-[72px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors ${
                          isSelected
                            ? 'bg-[#1e3a5f]/[0.08]'
                            : 'bg-white hover:bg-slate-50 active:bg-slate-100'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-baseline gap-2">
                            <span
                              className={`truncate text-base font-bold ${
                                isSelected ? 'text-[#1e3a5f]' : 'text-slate-900'
                              }`}
                            >
                              {person.name}
                            </span>
                            {person.employeeId && (
                              <span className="shrink-0 font-mono text-xs text-slate-400 tabular-nums">
                                {person.employeeId}
                              </span>
                            )}
                            {person.title && (
                              <span className="truncate text-xs text-slate-500">{person.title}</span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-xs text-slate-500">
                            {person.unit}
                            {person.isWalkIn ? ' · 現場補登' : ''}
                            {st === 'checked_in' && person.proxyName
                              ? ` · 代理：${person.proxyName}`
                              : ''}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          {st === 'checked_in' ? (
                            <div className="flex flex-col items-end">
                              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                                已報到
                              </span>
                              {person.checkedInAt && (
                                <span className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                                  {formatTimeOnly(person.checkedInAt)}
                                </span>
                              )}
                            </div>
                          ) : st === 'leave' ? (
                            <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700">
                              請假
                            </span>
                          ) : (
                            <span
                              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                                isSelected
                                  ? 'bg-[#1e3a5f] text-white'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              待報到
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* Right Column: Large Public Signature Station */}
            <section className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-7">
              {!selectedAttendee ? (
                <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
                  {justSignedName ? (
                    <>
                      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                        <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
                      </div>
                      <h2 className="mt-4 text-2xl font-bold text-slate-900">
                        {justSignedName} 已完成簽到！
                      </h2>
                      {justSignedOffline && (
                        <p className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
                          <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                          已安全暫存於本機，恢復連線後將自動補傳至雲端
                        </p>
                      )}
                      <p className="mt-2 text-sm text-slate-500">請下一位點選左側姓名簽到</p>
                    </>
                  ) : (
                    <>
                      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-[#1e3a5f]">
                        <PenLine className="h-6 w-6" aria-hidden="true" />
                      </div>
                      <h2 className="mt-4 text-xl font-bold text-slate-900">
                        請點選左側姓名開始簽到
                      </h2>
                    </>
                  )}
                </div>
              ) : (
                <div className="flex flex-1 flex-col justify-between gap-6">
                  {/* Selected Attendee Banner */}
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                    <div>
                      <p className="text-xs font-semibold text-[#1e3a5f]">2. 請確認姓名並手寫簽名</p>
                      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h2 className="text-3xl font-bold tracking-tight text-slate-900">
                          {selectedAttendee.name}
                        </h2>
                        <span className="text-base font-medium text-slate-600">
                          {selectedAttendee.employeeId ? `${selectedAttendee.employeeId} · ` : ''}
                          {selectedAttendee.unit}
                          {selectedAttendee.title ? ` · ${selectedAttendee.title}` : ''}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedId(null)}
                      disabled={isSubmitting}
                      className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    >
                      改選其他人
                    </button>
                  </div>

                  {selectedStatus === 'checked_in' && !isReSigning ? (
                    <div className="flex flex-1 flex-col justify-between gap-6">
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-emerald-700">✓ 此位貴賓已完成報到</span>
                            {selectedAttendee.proxyName && (
                              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                                代理出席：{selectedAttendee.proxyName}
                                {selectedAttendee.proxyTitle ? `（${selectedAttendee.proxyTitle}）` : ''}
                              </span>
                            )}
                          </div>
                          <span className="font-mono tabular-nums">
                            {selectedAttendee.checkedInAt}
                          </span>
                        </div>
                        <div className="flex h-[280px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-6 sm:h-[320px]">
                          {selectedAttendee.signatureDataUrl ? (
                            <img
                              src={selectedAttendee.signatureDataUrl}
                              alt={`${selectedAttendee.name} 手寫簽名`}
                              className="max-h-full max-w-full object-contain"
                            />
                          ) : (
                            <p className="text-sm text-slate-400">（無簽名影像）</p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                        <button
                          type="button"
                          onClick={() => setConfirmReSign(true)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <PenLine className="h-4 w-4" aria-hidden="true" />
                          重新簽名
                        </button>

                        <button
                          type="button"
                          onClick={() => setSelectedId(null)}
                          className="min-h-[44px] rounded-xl bg-[#1e3a5f] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#152a46]"
                        >
                          確認，換下一位
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-1 flex-col justify-between gap-5">
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                        <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-slate-800">
                          <input
                            type="checkbox"
                            checked={isProxyMode}
                            onChange={(e) => setIsProxyMode(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-[#1e3a5f] focus:ring-[#1e3a5f]"
                          />
                          由他人代理出席（代 {selectedAttendee.name} 簽到）
                        </label>
                        {isProxyMode && (
                          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <input
                              type="text"
                              value={proxyName}
                              onChange={(e) => setProxyName(e.target.value)}
                              placeholder="代理人姓名 *"
                              className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                            />
                            <input
                              type="text"
                              value={proxyTitle}
                              onChange={(e) => setProxyTitle(e.target.value)}
                              placeholder="代理人職稱／部門（選填）"
                              className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                            />
                          </div>
                        )}
                      </div>

                      <SignaturePad
                        ref={signaturePadRef}
                        onStrokeChange={setHasInk}
                        onDrawingStateChange={(drawing, count) => {
                          setIsDrawing(drawing);
                          setStrokeCount(count);
                          if (count === 0) setAutoSubmitPaused(false);
                        }}
                        disabled={isSubmitting}
                      />

                      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4">
                        {autoSubmitSec !== null && !isSubmitting && (
                          <button
                            type="button"
                            onClick={() => setAutoSubmitPaused(true)}
                            className="min-h-[46px] rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                          >
                            取消自動送出
                          </button>
                        )}
                        {isReSigning && (
                          <button
                            type="button"
                            onClick={() => {
                              setIsReSigning(false);
                              setHasInk(false);
                            }}
                            disabled={isSubmitting}
                            className="min-h-[48px] rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                          >
                            取消重簽
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleSubmitSignature()}
                          disabled={!hasInk || isSubmitting || (isProxyMode && !proxyName.trim())}
                          className="inline-flex min-h-[50px] min-w-[200px] items-center justify-center gap-2 rounded-xl bg-[#1e3a5f] px-7 py-3 text-base font-semibold text-white transition-colors hover:bg-[#152a46] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 tabular-nums"
                        >
                          {isSubmitting ? (
                            <RefreshCw className="h-5 w-5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Check className="h-5 w-5" aria-hidden="true" />
                          )}
                          {isSubmitting
                            ? '儲存簽名中…'
                            : isReSigning
                              ? `儲存新簽名${autoSubmitSec !== null ? `（${autoSubmitSec} 秒）` : ''}`
                              : isProxyMode
                                ? `確認完成代理簽到${autoSubmitSec !== null ? `（${autoSubmitSec} 秒）` : ''}`
                                : `確認完成簽到${autoSubmitSec !== null ? `（${autoSubmitSec} 秒）` : ''}`}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <ConfirmDialog
        open={confirmReSign}
        title="確定要重新簽名？"
        description={
          selectedAttendee
            ? `「${selectedAttendee.name}」已有簽名紀錄，重新簽名並送出後將覆蓋原本的簽名。`
            : ''
        }
        confirmLabel="確定重新簽名"
        onCancel={() => setConfirmReSign(false)}
        onConfirm={() => {
          setConfirmReSign(false);
          setIsReSigning(true);
        }}
      />

      {requiresExitPasscode ? (
        <NativeDialog
          open={confirmExit}
          onClose={() => setConfirmExit(false)}
          ariaLabelledBy={exitTitleId}
          ariaDescribedBy={exitDescId}
          className="w-full max-w-md"
        >
          <div className="w-full rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1e3a5f]/10 text-[#1e3a5f]">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id={exitTitleId} className="text-base font-bold text-slate-900">
                輸入公司通行碼以退出公用模式
              </h2>
              <p id={exitDescId} className="mt-1 text-xs leading-relaxed text-slate-600">
                為保護其他場次會議名單與管理設定，請由工作人員輸入公司通行碼方可返回完整管理介面。
              </p>
            </div>
          </div>

          {pendingSyncCount > 0 && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                目前尚有 {pendingSyncCount} 筆離線簽到紀錄等待補傳。退出後紀錄仍保留於本機佇列，但建議恢復連線並完成補傳後再關閉瀏覽器。
              </span>
            </div>
          )}

          <form onSubmit={handleVerifyExit} className="mt-4 space-y-3">
            <div>
              <label htmlFor="kiosk-exit-passcode" className="block text-xs font-medium text-slate-700">
                公司通行碼
              </label>
              <div className="relative mt-1.5">
                <input
                  id="kiosk-exit-passcode"
                  type={showExitPasscode ? 'text' : 'password'}
                  value={exitInput}
                  onChange={(e) => {
                    setExitInput(e.target.value);
                    if (exitError) setExitError(null);
                  }}
                  placeholder="請輸入公司通行碼"
                  autoFocus
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white py-2 pr-10 pl-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowExitPasscode((v) => !v)}
                  aria-label={showExitPasscode ? '隱藏通行碼' : '顯示通行碼'}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
                >
                  {showExitPasscode ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {exitError && (
                <p role="alert" className="mt-1.5 text-xs font-medium text-red-600">
                  {exitError}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmExit(false)}
                className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={!exitInput.trim()}
                className="min-h-[40px] rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#152a46] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
              >
                驗證並返回管理介面
              </button>
            </div>
          </form>
          </div>
        </NativeDialog>
      ) : (
        <ConfirmDialog
          open={confirmExit}
          title="退出公用平板簽到模式？"
          description={
            pendingSyncCount > 0
              ? `目前尚有 ${pendingSyncCount} 筆離線簽到紀錄等待補傳。退出後紀錄仍會保留於本機佇列，但建議恢復連線並完成補傳後再關閉瀏覽器。`
              : '將返回完整管理介面（包含會議切換、名單設定與報表匯出功能）。'
          }
          confirmLabel="退出並返回管理介面"
          onCancel={() => setConfirmExit(false)}
          onConfirm={() => {
            setConfirmExit(false);
            onExitKiosk();
          }}
        />
      )}
      {showHelp && (
        <Suspense fallback={null}>
          <QuickHelpModal open={showHelp} mode="tablet_kiosk" onClose={() => setShowHelp(false)} />
        </Suspense>
      )}
    </div>
  );
}
