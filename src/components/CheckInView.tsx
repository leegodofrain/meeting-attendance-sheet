import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarOff,
  Check,
  Clock,
  FileText,
  Lock,
  PenLine,
  RotateCcw,
  Search,
  UserPlus,
  UserX,
  Utensils,
  X,
} from 'lucide-react';
import {
  getAttendeeStatus,
  type AttendanceStats,
  type Attendee,
  type CheckInFilter,
  type MeetingDocAccessPolicy,
  type MeetingDocument,
  type MeetingInfo,
  type ProxyCheckInInfo,
} from '../types/meeting';
import {
  formatLocalDateTimeLabel,
  parseLocalDateTimeMs,
  toLocalDateTimeInput,
} from '../utils/docStorage';
import {
  SignaturePad,
  useAutoSubmitCountdown,
  type SignaturePadHandle,
} from './SignaturePad';
import { ConfirmDialog } from './ConfirmDialog';
import { InfoTip } from './InfoTip';

interface CheckInViewProps {
  meeting: MeetingInfo;
  attendees: Attendee[];
  documents: MeetingDocument[];
  docAccess: MeetingDocAccessPolicy;
  stats: AttendanceStats;
  isAdminMode?: boolean;
  onCompleteCheckIn: (
    attendeeId: string,
    signatureDataUrl: string,
    proxy?: ProxyCheckInInfo
  ) => void;
  onMarkStatus: (attendeeId: string, status: 'leave' | 'absent', note?: string) => void;
  onUpdateStatusNote: (attendeeId: string, note: string) => void;
  onCancelCheckIn: (attendeeId: string) => void;
  onAddWalkIn: (name: string, unit: string, title?: string) => string;
  onUpdateDocAccess: (policy: MeetingDocAccessPolicy) => void;
  onNavigateToSetup: () => void;
}

const LEAVE_PRESETS = ['公假', '公差', '事假', '病假', '派員代理'];

type PendingConfirm =
  | { type: 'reset'; attendee: Attendee }
  | { type: 'leave'; attendee: Attendee }
  | { type: 'absent'; attendee: Attendee };

export function CheckInView({
  meeting,
  attendees,
  documents,
  docAccess,
  stats,
  isAdminMode = false,
  onCompleteCheckIn,
  onMarkStatus,
  onUpdateStatusNote,
  onCancelCheckIn,
  onAddWalkIn,
  onUpdateDocAccess,
  onNavigateToSetup,
}: CheckInViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<CheckInFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const firstPending = attendees.find((a) => getAttendeeStatus(a) === 'pending');
    return firstPending?.id ?? attendees[0]?.id ?? null;
  });
  const [isSigningMode, setIsSigningMode] = useState(false);
  const [hasInk, setHasInk] = useState(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const [strokeCount, setStrokeCount] = useState(0);
  const [autoSubmitPaused, setAutoSubmitPaused] = useState(false);

  // Proxy check-in state
  const [isProxyMode, setIsProxyMode] = useState(false);
  const [proxyName, setProxyName] = useState('');
  const [proxyTitle, setProxyTitle] = useState('');

  // Walk-in quick registration state
  const [showWalkInForm, setShowWalkInForm] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInUnit, setWalkInUnit] = useState('');
  const [walkInTitle, setWalkInTitle] = useState('');

  // Confirmation modal when overwriting an existing signature
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  const signaturePadRef = useRef<SignaturePadHandle>(null);

  const selectedAttendee = useMemo(
    () => attendees.find((a) => a.id === selectedId) ?? null,
    [attendees, selectedId]
  );

  const selectedStatus = selectedAttendee ? getAttendeeStatus(selectedAttendee) : null;

  // Keep selectedId valid if roster changes
  useEffect(() => {
    if (selectedId && !attendees.some((a) => a.id === selectedId)) {
      const next =
        attendees.find((a) => getAttendeeStatus(a) === 'pending') ?? attendees[0] ?? null;
      setSelectedId(next?.id ?? null);
    }
  }, [attendees, selectedId]);

  // Reset pad & proxy inputs when switching attendees
  useEffect(() => {
    setIsSigningMode(false);
    setHasInk(false);
    setIsDrawing(false);
    setStrokeCount(0);
    setAutoSubmitPaused(false);
    setIsProxyMode(Boolean(selectedAttendee?.proxyName));
    setProxyName(selectedAttendee?.proxyName ?? '');
    setProxyTitle(selectedAttendee?.proxyTitle ?? '');
    signaturePadRef.current?.clear();
  }, [selectedId, selectedAttendee?.proxyName, selectedAttendee?.proxyTitle]);

  const statusCounts = useMemo(() => {
    let pending = 0;
    let checked_in = 0;
    let leave = 0;
    let absent = 0;
    for (const a of attendees) {
      const st = getAttendeeStatus(a);
      if (st === 'pending') pending += 1;
      else if (st === 'checked_in') checked_in += 1;
      else if (st === 'leave') leave += 1;
      else if (st === 'absent') absent += 1;
    }
    return { all: attendees.length, pending, checked_in, leave, absent };
  }, [attendees]);

  const filteredAttendees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return attendees.filter((a) => {
      const st = getAttendeeStatus(a);
      if (filter !== 'all' && st !== filter) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        (a.employeeId?.toLowerCase().includes(q) ?? false) ||
        a.unit.toLowerCase().includes(q) ||
        (a.title?.toLowerCase().includes(q) ?? false) ||
        (a.proxyName?.toLowerCase().includes(q) ?? false) ||
        (a.statusNote?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [attendees, filter, searchQuery]);

  const nextPendingAttendee = useMemo(() => {
    return (
      attendees.find((a) => getAttendeeStatus(a) === 'pending' && a.id !== selectedId) ?? null
    );
  }, [attendees, selectedId]);

  const handleConfirmSignature = () => {
    if (!selectedAttendee) return;
    if (isProxyMode && !proxyName.trim()) return;
    const dataUrl = signaturePadRef.current?.exportPngDataUrl();
    if (!dataUrl) return;
    const proxy: ProxyCheckInInfo | undefined = isProxyMode
      ? {
          proxyName: proxyName.trim(),
          proxyTitle: proxyTitle.trim() || undefined,
        }
      : undefined;
    onCompleteCheckIn(selectedAttendee.id, dataUrl, proxy);
    setIsSigningMode(false);
    setHasInk(false);
    setIsDrawing(false);
    setStrokeCount(0);
    setAutoSubmitPaused(false);
  };

  const handleRequestStatusChange = (targetStatus: 'leave' | 'absent') => {
    if (!selectedAttendee) return;
    const currentStatus = getAttendeeStatus(selectedAttendee);
    if (currentStatus === targetStatus) return;
    // Always ask for confirmation before marking leave or absent to prevent accidental taps
    setPendingConfirm({ type: targetStatus, attendee: selectedAttendee });
  };

  const handleWalkInSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = walkInName.trim();
    const trimmedUnit = walkInUnit.trim();
    if (!trimmedName || !trimmedUnit) return;
    const newId = onAddWalkIn(trimmedName, trimmedUnit, walkInTitle.trim() || undefined);
    setWalkInName('');
    setWalkInUnit('');
    setWalkInTitle('');
    setShowWalkInForm(false);
    setFilter('all');
    setSearchQuery('');
    setSelectedId(newId);
  };

  const formatTimeOnly = (ts?: string) => {
    if (!ts) return '';
    const parts = ts.split(' ');
    return parts.length > 1 ? parts[1].slice(0, 5) : ts;
  };

  const showPad = Boolean(
    selectedAttendee && (selectedStatus === 'pending' || isSigningMode)
  );

  const autoSubmitSec = useAutoSubmitCountdown({
    enabled:
      showPad &&
      hasInk &&
      !isDrawing &&
      !autoSubmitPaused &&
      !pendingConfirm &&
      (!isProxyMode || proxyName.trim().length > 0),
    resetKey: `${selectedId ?? ''}:${strokeCount}:${isProxyMode ? proxyName.trim() : ''}`,
    seconds: 3,
    onAutoSubmit: handleConfirmSignature,
  });

  return (
    <div className="space-y-6">
      {/* Meeting Context & Attendance KPI Strip */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-4 border-b border-slate-200 px-6 py-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl [text-wrap:balance]">
              {meeting.title || '未命名會議'}
            </h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-slate-500">
              {meeting.date && <span className="tabular-nums">{meeting.date}</span>}
              {meeting.time && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{meeting.time}</span>
                </>
              )}
              {meeting.location && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{meeting.location}</span>
                </>
              )}
              {meeting.host && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>主持人：{meeting.host}</span>
                </>
              )}
            </div>
          </div>

          {/* Minimal Attendance Progress Bar */}
          <div className="w-full shrink-0 lg:w-64">
            <div className="flex items-baseline justify-between text-xs">
              <span className="font-medium text-slate-500">即時出席進度</span>
              <span className="font-mono font-semibold text-[#1e3a5f] tabular-nums">
                {stats.attended} / {stats.expected} 人 ({stats.rate.toFixed(1)}%)
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full origin-left rounded-full bg-[#1e3a5f] transition-transform duration-300 ease-out"
                style={{
                  transform: `scaleX(${stats.expected > 0 ? stats.attended / stats.expected : 0})`,
                }}
              />
            </div>
          </div>
        </div>

        {/* 5-Column Hairline KPI Row */}
        <div className="grid grid-cols-2 divide-y divide-slate-200 sm:grid-cols-5 sm:divide-x sm:divide-y-0">
          <div className="px-5 py-4">
            <p className="text-xs font-medium text-slate-500">應到人數</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {stats.expected}
              <span className="ml-1 font-sans text-xs font-normal text-slate-400">人</span>
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-xs font-medium text-slate-500">實到人數</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
              {stats.attended}
              <span className="ml-1 font-sans text-xs font-normal text-slate-400">人</span>
            </p>
            {stats.proxyCount > 0 && (
              <p className="mt-0.5 text-[11px] font-medium text-indigo-700 tabular-nums">
                含代理 {stats.proxyCount} 人
              </p>
            )}
          </div>
          <div className="px-5 py-4">
            <p className="text-xs font-medium text-slate-500">請假人數</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-blue-700 tabular-nums">
              {stats.leave}
              <span className="ml-1 font-sans text-xs font-normal text-slate-400">人</span>
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-xs font-medium text-slate-500">未到人數</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-amber-700 tabular-nums">
              {stats.absent}
              <span className="ml-1 font-sans text-xs font-normal text-slate-400">人</span>
            </p>
          </div>
          <div className="col-span-2 px-5 py-4 sm:col-span-1">
            <p className="text-xs font-medium text-slate-500">出席率</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-[#1e3a5f] tabular-nums">
              {stats.rate.toFixed(1)}
              <span className="ml-0.5 font-sans text-sm font-medium text-slate-500">%</span>
            </p>
          </div>
        </div>

        {/* Live Meeting Documents Quick Access Strip */}
        {documents.length > 0 && (() => {
          const endMs = parseLocalDateTimeMs(docAccess.accessEnd);
          const isExpired = endMs !== null && Date.now() > endMs;
          const isActive = docAccess.enabled && !isExpired;
          const endLabel = formatLocalDateTimeLabel(docAccess.accessEnd);

          const extend30Min = () => {
            const base = endMs && endMs > Date.now() ? new Date(endMs) : new Date();
            base.setMinutes(base.getMinutes() + 30);
            onUpdateDocAccess({
              ...docAccess,
              enabled: true,
              accessEnd: toLocalDateTimeInput(base),
            });
          };

          return (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-slate-700">
                <FileText className="h-3.5 w-3.5 text-[#1e3a5f]" aria-hidden="true" />
                <span className="font-semibold">會議文件：{documents.length} 份 PDF</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                    isActive
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {isActive ? (
                    <>
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      開放閱讀至 {endLabel ?? '手動關閉'}
                    </>
                  ) : (
                    <>
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      {!docAccess.enabled ? '已手動關閉存取' : '已逾時鎖定'}
                    </>
                  )}
                </span>
              </div>

              {isAdminMode && (
                <div className="flex flex-wrap items-center gap-2">
                  {isActive ? (
                    <>
                      <button
                        type="button"
                        onClick={extend30Min}
                        className="min-h-[30px] rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                      >
                        延長 30 分鐘
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateDocAccess({ ...docAccess, enabled: false })}
                        className="min-h-[30px] rounded-md border border-red-200 bg-white px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
                      >
                        立即關閉文件存取
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={extend30Min}
                      className="min-h-[30px] rounded-md bg-[#1e3a5f] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#152a46] whitespace-nowrap"
                    >
                      重新開放（+30 分鐘）
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </section>

      {/* Main 2-Column Live Check-in Split */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        {/* Left Column: Attendee Directory */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-5">
          <div className="space-y-3 border-b border-slate-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">與會人員名單</h2>
              <button
                type="button"
                onClick={() => setShowWalkInForm((v) => !v)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {showWalkInForm ? (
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

            {/* Inline Walk-In Registration Drawer */}
            {showWalkInForm && (
              <form
                onSubmit={handleWalkInSubmit}
                className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3"
              >
                <p className="text-xs font-medium text-slate-700">現場新增與會人員</p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={walkInName}
                    onChange={(e) => setWalkInName(e.target.value)}
                    placeholder="姓名 *"
                    className="min-h-[38px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    value={walkInUnit}
                    onChange={(e) => setWalkInUnit(e.target.value)}
                    placeholder="單位 *"
                    className="min-h-[38px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={walkInTitle}
                    onChange={(e) => setWalkInTitle(e.target.value)}
                    placeholder="職稱（選填）"
                    className="min-h-[38px] flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="min-h-[38px] rounded-md bg-[#1e3a5f] px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#152a46] whitespace-nowrap shrink-0"
                  >
                    加入並簽名
                  </button>
                </div>
              </form>
            )}

            {/* Search Bar */}
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜尋姓名、員工編號、單位或職稱…"
                className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#1e3a5f] focus:bg-white focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="清除搜尋"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Segmented Filter Control (5 statuses, single-line scrollable fallback) */}
            <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'all', label: '全部', count: statusCounts.all },
                  { id: 'pending', label: '待報到', count: statusCounts.pending },
                  { id: 'checked_in', label: '已報到', count: statusCounts.checked_in },
                  { id: 'leave', label: '請假', count: statusCounts.leave },
                  { id: 'absent', label: '未到', count: statusCounts.absent },
                ] as const
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`min-h-[34px] flex-1 rounded-md px-2 py-1 text-xs font-medium transition-colors tabular-nums whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scrollable Attendee List */}
          <div className="max-h-[540px] flex-1 divide-y divide-slate-100 overflow-y-auto">
            {attendees.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <p className="text-sm font-medium text-slate-900">尚未匯入任何與會人員</p>
                <p className="mt-1 text-xs text-slate-500">
                  {isAdminMode
                    ? '請先前往設定頁面匯入 Excel / CSV 名單，或點擊上方「現場補登」新增。'
                    : '請洽承辦人進入管理模式匯入名單，或點擊上方「現場補登」直接新增與會人員。'}
                </p>
                {isAdminMode && (
                  <button
                    type="button"
                    onClick={onNavigateToSetup}
                    className="mt-4 min-h-[40px] rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#152a46] whitespace-nowrap shrink-0"
                  >
                    前往匯入名單
                  </button>
                )}
              </div>
            ) : filteredAttendees.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <p className="text-sm font-medium text-slate-700">找不到符合條件的人員</p>
                <p className="mt-1 text-xs text-slate-500">請調整搜尋關鍵字或切換篩選狀態。</p>
              </div>
            ) : (
              filteredAttendees.map((person) => {
                const originalIndex = attendees.findIndex((a) => a.id === person.id) + 1;
                const isSelected = person.id === selectedId;
                const st = getAttendeeStatus(person);

                return (
                  <button
                    key={person.id}
                    type="button"
                    onClick={() => setSelectedId(person.id)}
                    className={`flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                      isSelected ? 'bg-slate-900/[0.045]' : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`w-6 shrink-0 font-mono text-xs tabular-nums ${
                          isSelected ? 'font-semibold text-[#1e3a5f]' : 'text-slate-400'
                        }`}
                      >
                        {String(originalIndex).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-2">
                          <span
                            className={`truncate text-sm font-semibold ${
                              isSelected ? 'text-[#1e3a5f]' : 'text-slate-900'
                            }`}
                          >
                            {person.name}
                          </span>
                          {person.employeeId && (
                            <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                              {person.employeeId}
                            </span>
                          )}
                          {person.title && (
                            <span className="truncate text-xs text-slate-500">{person.title}</span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-500">
                          {person.unit}
                          {person.mealPreference ? ` · ${person.mealPreference}` : ''}
                          {person.isWalkIn ? ' · 現場補登' : ''}
                          {st === 'checked_in' && person.proxyName
                            ? ` · 代理：${person.proxyName}`
                            : ''}
                          {person.statusNote && (st === 'leave' || st === 'absent')
                            ? ` · ${person.statusNote}`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      {st === 'checked_in' && person.signatureDataUrl && (
                        <img
                          src={person.signatureDataUrl}
                          alt={`${person.name} 的簽名縮圖`}
                          className="hidden h-7 w-16 object-contain opacity-80 sm:block"
                        />
                      )}
                      <div className="text-right">
                        {st === 'checked_in' ? (
                          <div className="flex flex-col items-end">
                            <span className="text-xs font-semibold text-emerald-700">已報到</span>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {formatTimeOnly(person.checkedInAt)}
                            </span>
                          </div>
                        ) : st === 'leave' ? (
                          <div className="flex flex-col items-end">
                            <span className="text-xs font-semibold text-blue-700">請假</span>
                            {person.checkedInAt && (
                              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                                {formatTimeOnly(person.checkedInAt)}
                              </span>
                            )}
                          </div>
                        ) : st === 'absent' ? (
                          <div className="flex flex-col items-end">
                            <span className="text-xs font-semibold text-red-700">未到</span>
                            {person.checkedInAt && (
                              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                                {formatTimeOnly(person.checkedInAt)}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs font-medium text-slate-400">待報到</span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Column: Dominant Handwritten Signature & Status Desk */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          {!selectedAttendee ? (
            <div className="flex flex-1 flex-col items-center justify-center py-20 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500">
                <PenLine className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-slate-900">
                請從左側點選姓名
              </h2>
            </div>
          ) : (
            <div className="flex flex-1 flex-col justify-between gap-6">
              {/* Selected Attendee Header + Quick Status Segmented Switch */}
              <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-500">目前選取之報到人員</p>
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                      {selectedAttendee.name}
                    </h2>
                    <span className="text-sm font-medium text-slate-600">
                      {selectedAttendee.employeeId ? `${selectedAttendee.employeeId} · ` : ''}
                      {selectedAttendee.unit}
                      {selectedAttendee.title ? ` · ${selectedAttendee.title}` : ''}
                    </span>
                  </div>
                </div>

                {/* Right-side Status Readout & Direct Leave/Absent Actions */}
                <div className="flex flex-col items-start gap-2 sm:items-end">
                  <div className="text-left sm:text-right">
                    {selectedStatus === 'checked_in' ? (
                      <div>
                        <p className="text-sm font-semibold text-emerald-700">已報到</p>
                        <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                          {selectedAttendee.checkedInAt}
                        </p>
                      </div>
                    ) : selectedStatus === 'leave' ? (
                      <div>
                        <p className="text-sm font-semibold text-blue-700">已登記請假</p>
                        {selectedAttendee.checkedInAt && (
                          <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                            {selectedAttendee.checkedInAt}
                          </p>
                        )}
                      </div>
                    ) : selectedStatus === 'absent' ? (
                      <div>
                        <p className="text-sm font-semibold text-red-700">已標記未到</p>
                        {selectedAttendee.checkedInAt && (
                          <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                            {selectedAttendee.checkedInAt}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-sm font-medium text-amber-700">待報到</p>
                    )}
                  </div>

                  {/* Direct 3-way Desk Status Switcher: 簽名報到 / 請假 / 未到 */}
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedStatus !== 'checked_in') {
                          setIsSigningMode(true);
                        } else {
                          setIsSigningMode(false);
                        }
                      }}
                      className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        selectedStatus === 'checked_in' || showPad
                          ? 'bg-white text-[#1e3a5f] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      已報到／簽名
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRequestStatusChange('leave')}
                      className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        selectedStatus === 'leave' && !isSigningMode
                          ? 'bg-white text-blue-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      請假
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRequestStatusChange('absent')}
                      className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        selectedStatus === 'absent' && !isSigningMode
                          ? 'bg-white text-red-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      未到
                    </button>
                  </div>
                </div>
              </div>

              {/* Body Area: Signature Pad OR Checked-In Preview OR Leave/Absent Desk Panel */}
              {showPad ? (
                <div className="flex flex-1 flex-col justify-between gap-5">
                  {/* Proxy Check-In Toggle & Inputs */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                    <div className="flex items-center gap-1.5">
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                        <input
                          type="checkbox"
                          checked={isProxyMode}
                          onChange={(e) => setIsProxyMode(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-[#1e3a5f] focus:ring-[#1e3a5f]"
                        />
                        由他人代理出席
                      </label>
                      <InfoTip text="代理出席仍計入實到人數，並會於 PDF 簽到冊與 Excel 報表標註代理人姓名。" />
                    </div>

                    {isProxyMode && (
                      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <input
                          type="text"
                          value={proxyName}
                          onChange={(e) => setProxyName(e.target.value)}
                          placeholder="代理人姓名 *"
                          className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={proxyTitle}
                          onChange={(e) => setProxyTitle(e.target.value)}
                          placeholder="代理人職稱／部門（選填）"
                          className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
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
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleRequestStatusChange('leave')}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-50 whitespace-nowrap shrink-0"
                      >
                        <CalendarOff className="h-3.5 w-3.5" aria-hidden="true" />
                        登記請假
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRequestStatusChange('absent')}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-red-700 transition-colors hover:bg-red-50 whitespace-nowrap shrink-0"
                      >
                        <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                        標記未到
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      {autoSubmitSec !== null && (
                        <button
                          type="button"
                          onClick={() => setAutoSubmitPaused(true)}
                          className="min-h-[40px] rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-100 whitespace-nowrap shrink-0"
                        >
                          取消自動送出
                        </button>
                      )}
                      {isSigningMode && selectedStatus !== 'pending' && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsSigningMode(false);
                            setHasInk(false);
                          }}
                          className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          返回原狀態
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleConfirmSignature}
                        disabled={!hasInk || (isProxyMode && !proxyName.trim())}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#1e3a5f] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#152a46] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1e3a5f] whitespace-nowrap shrink-0 tabular-nums"
                      >
                        <Check className="h-4 w-4" aria-hidden="true" />
                        {selectedStatus === 'checked_in'
                          ? '儲存新簽名'
                          : isProxyMode
                            ? '完成代理報到'
                            : '完成報到'}
                        {autoSubmitSec !== null ? `（${autoSubmitSec} 秒）` : ''}
                      </button>
                    </div>
                  </div>
                </div>
              ) : selectedStatus === 'checked_in' ? (
                <div className="flex flex-1 flex-col justify-between gap-6">
                  {/* Saved Signature Preview Box */}
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>已歸檔手寫簽名</span>
                        {selectedAttendee.proxyName && (
                          <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                            代理出席：{selectedAttendee.proxyName}
                            {selectedAttendee.proxyTitle ? `（${selectedAttendee.proxyTitle}）` : ''}
                          </span>
                        )}
                      </div>
                      <span className="font-mono tabular-nums">
                        報到時間：{selectedAttendee.checkedInAt}
                      </span>
                    </div>
                    <div className="flex h-[280px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50/70 p-6 sm:h-[320px]">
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

                    {(selectedAttendee.mealPreference || meeting.cateringInfo?.trim()) && (
                      <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900">
                            <Utensils className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                            餐飲資訊提醒
                          </span>
                          {selectedAttendee.mealPreference && (
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                selectedAttendee.mealPreference.includes('素')
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : selectedAttendee.mealPreference.includes('不需')
                                    ? 'bg-slate-200 text-slate-700'
                                    : 'bg-amber-200/80 text-amber-950'
                              }`}
                            >
                              餐點：{selectedAttendee.mealPreference}
                            </span>
                          )}
                        </div>
                        {meeting.cateringInfo?.trim() && (
                          <p className="mt-1.5 text-xs leading-relaxed text-amber-950/90">
                            {meeting.cateringInfo.trim()}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Post-Check-in Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsSigningMode(true)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
                        重新簽名
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({ type: 'reset', attendee: selectedAttendee })
                        }
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-red-700 transition-colors hover:bg-red-50 whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        取消報到
                      </button>
                    </div>

                    {nextPendingAttendee ? (
                      <button
                        type="button"
                        onClick={() => setSelectedId(nextPendingAttendee.id)}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#1e3a5f] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#152a46] whitespace-nowrap shrink-0"
                      >
                        下一位：{nextPendingAttendee.name}
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : (
                      <span className="text-sm font-medium text-emerald-700">
                        所有待報到人員均已處理完成
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                /* Leave or Absent Dedicated Status Surface */
                <div className="flex flex-1 flex-col justify-between gap-6">
                  <div className="flex flex-1 flex-col justify-center rounded-xl border border-slate-200 bg-slate-50/70 p-6 sm:p-8">
                    <div className="mx-auto w-full max-w-md space-y-5">
                      <div className="text-center">
                        <div
                          className={`mx-auto flex h-12 w-12 items-center justify-center rounded-xl border bg-white ${
                            selectedStatus === 'leave'
                              ? 'border-blue-200 text-blue-700'
                              : 'border-red-200 text-red-700'
                          }`}
                        >
                          {selectedStatus === 'leave' ? (
                            <CalendarOff className="h-5 w-5" aria-hidden="true" />
                          ) : (
                            <UserX className="h-5 w-5" aria-hidden="true" />
                          )}
                        </div>
                        <h3 className="mt-3 text-base font-semibold text-slate-900">
                          {selectedStatus === 'leave'
                            ? `${selectedAttendee.name} 已登記為「請假」`
                            : `${selectedAttendee.name} 已標記為「未到」`}
                        </h3>
                        <p className="mt-1 text-xs text-slate-500">
                          {selectedStatus === 'leave'
                            ? '將自動納入請假人數統計，並於 PDF 簽到冊及 Excel 名冊中標註請假紀錄。'
                            : '將標記為未到缺席，並於 PDF 簽到冊及 Excel 名冊中註記未到。'}
                        </p>
                      </div>

                      {/* Optional Reason / Note Input */}
                      <div className="space-y-2.5">
                        <label
                          htmlFor="status-note-input"
                          className="block text-xs font-medium text-slate-700"
                        >
                          {selectedStatus === 'leave' ? '請假事由／備註（選填）' : '未到備註（選填）'}
                        </label>
                        <input
                          id="status-note-input"
                          type="text"
                          value={selectedAttendee.statusNote ?? ''}
                          onChange={(e) =>
                            onUpdateStatusNote(selectedAttendee.id, e.target.value)
                          }
                          placeholder={
                            selectedStatus === 'leave'
                              ? '例如：公差、病假、由王專員代理…'
                              : '例如：臨時有事未出席、未聯繫上…'
                          }
                          className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                        />
                        {selectedStatus === 'leave' && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {LEAVE_PRESETS.map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => onUpdateStatusNote(selectedAttendee.id, preset)}
                                className={`min-h-[30px] rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                                  selectedAttendee.statusNote === preset
                                    ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                                }`}
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Footer Actions for Leave / Absent */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsSigningMode(true)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-[#1e3a5f] transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
                        改為手寫簽名報到
                      </button>
                      <button
                        type="button"
                        onClick={() => onCancelCheckIn(selectedAttendee.id)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        重設為待報到
                      </button>
                    </div>

                    {nextPendingAttendee ? (
                      <button
                        type="button"
                        onClick={() => setSelectedId(nextPendingAttendee.id)}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#1e3a5f] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#152a46] whitespace-nowrap shrink-0"
                      >
                        下一位：{nextPendingAttendee.name}
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : (
                      <span className="text-sm font-medium text-emerald-700">
                        所有待報到人員均已處理完成
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={
          pendingConfirm?.type === 'leave'
            ? '確定標記為「請假」？'
            : pendingConfirm?.type === 'absent'
            ? '確定標記為「未到」？'
            : '確定要取消報到紀錄？'
        }
        description={
          pendingConfirm
            ? getAttendeeStatus(pendingConfirm.attendee) === 'checked_in'
              ? `「${pendingConfirm.attendee.name}（${pendingConfirm.attendee.unit}）」目前已完成手寫簽名報到。更改狀態將會清除其已儲存的手寫簽名影像，此動作無法復原。`
              : `確定要將「${pendingConfirm.attendee.name}（${pendingConfirm.attendee.unit}）」標記為「${
                  pendingConfirm.type === 'leave' ? '請假' : '未到'
                }」嗎？`
            : ''
        }
        confirmLabel={
          pendingConfirm?.type === 'leave'
            ? '確定標記請假'
            : pendingConfirm?.type === 'absent'
            ? '確定標記未到'
            : '確定取消報到'
        }
        destructive={
          !pendingConfirm ||
          pendingConfirm.type === 'reset' ||
          getAttendeeStatus(pendingConfirm.attendee) === 'checked_in'
        }
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (pendingConfirm) {
            if (pendingConfirm.type === 'reset') {
              onCancelCheckIn(pendingConfirm.attendee.id);
            } else {
              onMarkStatus(pendingConfirm.attendee.id, pendingConfirm.type);
            }
            setIsSigningMode(false);
            setHasInk(false);
          }
          setPendingConfirm(null);
        }}
      />
    </div>
  );
}
