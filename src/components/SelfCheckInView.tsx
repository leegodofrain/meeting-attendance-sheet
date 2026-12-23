import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  CloudUpload,
  HelpCircle,
  ListOrdered,
  Lock,
  PenLine,
  PenTool,
  RefreshCw,
  Search,
  Smartphone,
  UserPlus,
  Utensils,
  WifiOff,
  X,
} from 'lucide-react';
import {
  getAttendeeStatus,
  type Attendee,
  type CheckInSyncResult,
  type MeetingDocument,
  type MeetingRecord,
  type ProxyCheckInInfo,
} from '../types/meeting';
import {
  evaluateDocAccessStatus,
  getEffectiveDocAccessPolicy,
} from '../utils/docStorage';
import {
  SignaturePad,
  useAutoSubmitCountdown,
  type SignaturePadHandle,
} from './SignaturePad';
import { ConfirmDialog } from './ConfirmDialog';
import {
  AgendaTimelinePanel,
  buildWatermarkText,
  DocumentsGatePanel,
  loadVerifiedReader,
  saveVerifiedReader,
  type VerifiedReader,
} from './MeetingMaterialsPanel';

const SecurePdfViewer = lazy(() =>
  import('./SecurePdfViewer').then((m) => ({ default: m.SecurePdfViewer }))
);
const QuickHelpModal = lazy(() =>
  import('./QuickHelpModal').then((m) => ({ default: m.QuickHelpModal }))
);

interface SelfCheckInViewProps {
  meeting: MeetingRecord | null;
  targetMeetingId: string;
  cloudEnabled: boolean;
  isOnline: boolean;
  pendingSyncCount: number;
  isFlushingQueue: boolean;
  isSyncing: boolean;
  isInitialLoading: boolean;
  initialLoadError?: string | null;
  lastSyncedAt: string | null;
  onCompleteCheckIn: (
    attendeeId: string,
    signatureDataUrl: string,
    proxy?: ProxyCheckInInfo
  ) => Promise<CheckInSyncResult>;
  onAddWalkIn: (name: string, unit: string, title?: string) => string;
  onLoadDocumentBytes: (doc: MeetingDocument) => Promise<ArrayBuffer>;
  onManualSync: () => void;
  onFlushOfflineQueue: () => void;
  onOpenPasscodeModal: () => void;
}

type SelfFilter = 'all' | 'pending' | 'checked_in';
type MobileSectionTab = 'checkin' | 'agenda' | 'docs';

interface CheckInReceipt {
  employeeId?: string;
  name: string;
  unit: string;
  title?: string;
  proxyName?: string;
  proxyTitle?: string;
  mealPreference?: string;
  checkedInAt: string;
  signatureDataUrl: string;
  queuedOffline?: boolean;
}

export function SelfCheckInView({
  meeting,
  targetMeetingId,
  cloudEnabled,
  isOnline,
  pendingSyncCount,
  isFlushingQueue,
  isSyncing,
  isInitialLoading,
  initialLoadError,
  lastSyncedAt,
  onCompleteCheckIn,
  onAddWalkIn,
  onLoadDocumentBytes,
  onManualSync,
  onFlushOfflineQueue,
  onOpenPasscodeModal,
}: SelfCheckInViewProps) {
  const [mobileTab, setMobileTab] = useState<MobileSectionTab>('checkin');
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<SelfFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isReSigning, setIsReSigning] = useState(false);
  const [confirmReSign, setConfirmReSign] = useState(false);
  const [hasInk, setHasInk] = useState(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const [strokeCount, setStrokeCount] = useState(0);
  const [autoSubmitPaused, setAutoSubmitPaused] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<CheckInReceipt | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  // Proxy check-in state
  const [isProxyMode, setIsProxyMode] = useState(false);
  const [proxyName, setProxyName] = useState('');
  const [proxyTitle, setProxyTitle] = useState('');

  // Meeting documents & verified reader state
  const [verifiedReader, setVerifiedReader] = useState<VerifiedReader | null>(() =>
    loadVerifiedReader(targetMeetingId)
  );
  const [activeDoc, setActiveDoc] = useState<MeetingDocument | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Walk-in registration drawer
  const [showWalkIn, setShowWalkIn] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInUnit, setWalkInUnit] = useState('');
  const [walkInTitle, setWalkInTitle] = useState('');

  const signaturePadRef = useRef<SignaturePadHandle>(null);

  const attendees = meeting?.attendees ?? [];
  const documents = meeting?.documents ?? [];
  const agendaItems = meeting?.info.agenda ?? [];

  // Periodic clock tick so document expiry updates live on screen
  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  // Re-validate verified reader if meeting changes or check-in was cancelled
  const activeVerifiedReader = useMemo(() => {
    if (!meeting || !verifiedReader || verifiedReader.meetingId !== meeting.id) return null;
    const matched = meeting.attendees.find((a) => a.id === verifiedReader.attendeeId);
    if (!matched || getAttendeeStatus(matched) !== 'checked_in') return null;
    return {
      meetingId: meeting.id,
      attendeeId: matched.id,
      name: matched.name,
      unit: matched.unit,
    };
  }, [meeting, verifiedReader]);

  const docPolicy = useMemo(
    () => (meeting ? getEffectiveDocAccessPolicy(meeting) : null),
    [meeting]
  );

  const docAccessEval = useMemo(
    () => (meeting ? evaluateDocAccessStatus(meeting, nowTick) : null),
    [meeting, nowTick]
  );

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

    setIsSubmitting(true);
    try {
      const result = await onCompleteCheckIn(selectedAttendee.id, dataUrl, proxy);
      if (result === 'synced' || result === 'queued') {
        const now = new Date();
        const checkedInAt = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
          now.getDate()
        ).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(
          now.getMinutes()
        ).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

        const readerDisplayName = proxy
          ? `${proxy.proxyName}（代 ${selectedAttendee.name}）`
          : selectedAttendee.name;
        const reader: VerifiedReader = {
          meetingId: meeting?.id ?? targetMeetingId,
          attendeeId: selectedAttendee.id,
          name: readerDisplayName,
          unit: selectedAttendee.unit,
        };
        saveVerifiedReader(reader);
        setVerifiedReader(reader);

        setReceipt({
          employeeId: selectedAttendee.employeeId,
          name: selectedAttendee.name,
          unit: selectedAttendee.unit,
          title: selectedAttendee.title,
          proxyName: proxy?.proxyName,
          proxyTitle: proxy?.proxyTitle,
          mealPreference: selectedAttendee.mealPreference,
          checkedInAt,
          signatureDataUrl: dataUrl,
          queuedOffline: result === 'queued',
        });
        setSelectedId(null);
        setIsReSigning(false);
        setHasInk(false);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const canAutoSubmit = Boolean(
    mobileTab === 'checkin' &&
      !receipt &&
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
    setSelectedId(newId);
  };

  const meetingMeta = meeting
    ? [meeting.info.date, meeting.info.time, meeting.info.location].filter(Boolean).join(' · ')
    : '';

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Compact Mobile Self-Check-In Header */}
      <header className="safe-top sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1e3a5f] text-white">
              <Smartphone className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-bold leading-tight text-slate-900">玄墨議錄 · 手機自助簽到</p>
              <p className={`text-[11px] ${!isOnline ? 'font-semibold text-amber-700' : 'text-slate-500'}`}>
                {!isOnline
                  ? '目前離線 · 簽名自動暫存本機'
                  : cloudEnabled
                    ? lastSyncedAt
                      ? `雲端已同步 · ${lastSyncedAt}`
                      : '雲端同步已連線'
                    : '尚未連線雲端'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowHelp(true)}
              aria-label="操作說明"
              title="查看 3 步驟操作說明"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-[#1e3a5f]"
            >
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
              說明
            </button>
            {cloudEnabled && pendingSyncCount > 0 && (
              <button
                type="button"
                onClick={onFlushOfflineQueue}
                disabled={isFlushingQueue || !isOnline}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-70 tabular-nums"
              >
                <CloudUpload
                  className={`h-3.5 w-3.5 ${isFlushingQueue ? 'animate-pulse' : ''}`}
                  aria-hidden="true"
                />
                {isFlushingQueue ? '補傳中…' : `待補傳 ${pendingSyncCount}`}
              </button>
            )}
            {cloudEnabled ? (
              <button
                type="button"
                onClick={onManualSync}
                disabled={isSyncing}
                aria-label="重新同步名單"
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                更新
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenPasscodeModal}
                className="inline-flex min-h-[36px] items-center rounded-lg bg-[#1e3a5f] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#152a46]"
              >
                輸入通行碼
              </button>
            )}
          </div>
        </div>
        {meeting && (
          <div className="mx-auto max-w-lg border-t border-slate-100 px-3 py-2">
            <div
              role="tablist"
              aria-label="會議功能切換"
              className="flex items-center gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === 'checkin'}
                onClick={() => setMobileTab('checkin')}
                className={`relative inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mobileTab === 'checkin'
                    ? 'bg-white text-[#1e3a5f] shadow-xs ring-1 ring-[#1e3a5f]/15'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <PenLine className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                手寫簽到
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === 'agenda'}
                onClick={() => setMobileTab('agenda')}
                className={`relative inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mobileTab === 'agenda'
                    ? 'bg-white text-[#1e3a5f] shadow-xs ring-1 ring-[#1e3a5f]/15'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ListOrdered className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                會議議程
                {agendaItems.length > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                      mobileTab === 'agenda'
                        ? 'bg-[#1e3a5f] text-white'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {agendaItems.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === 'docs'}
                onClick={() => setMobileTab('docs')}
                className={`relative inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mobileTab === 'docs'
                    ? 'bg-white text-[#1e3a5f] shadow-xs ring-1 ring-[#1e3a5f]/15'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                附件投影片
                {documents.length > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                      mobileTab === 'docs'
                        ? 'bg-[#1e3a5f] text-white'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {documents.length}
                  </span>
                )}
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-lg flex-1 px-4 py-5">
        {/* Loading State */}
        {isInitialLoading && !meeting ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center shadow-xs">
            <RefreshCw className="h-7 w-7 animate-spin text-[#1e3a5f]" aria-hidden="true" />
            <p className="mt-4 text-sm font-semibold text-slate-900">正在載入會議與名單…</p>
            <p className="mt-1 text-xs text-slate-500">請稍候片刻</p>
          </div>
        ) : !meeting ? (
          /* Meeting Not Found or Cloud Busy State */
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-xs">
            <p className="text-base font-bold text-slate-900">
              {initialLoadError ? '雲端暫時忙碌或連線逾時' : '找不到對應的會議資料'}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              {initialLoadError ? (
                <>
                  目前較多同仁同時掃碼或網路暫時不穩，尚未成功取得名單。
                  <br />
                  請稍候幾秒後點擊下方「重新載入名單」，或洽現場報到工作人員。
                </>
              ) : (
                <>
                  會議代碼（<code className="font-mono">{targetMeetingId}</code>）尚未同步至雲端或已移除。
                  請確認網路連線後重新整理，或洽現場報到工作人員。
                </>
              )}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {cloudEnabled ? (
                <button
                  type="button"
                  onClick={onManualSync}
                  disabled={isSyncing}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#152a46] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  {isSyncing ? '重新載入中…' : '重新載入名單'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenPasscodeModal}
                  className="inline-flex min-h-[42px] items-center rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#152a46]"
                >
                  輸入公司通行碼載入
                </button>
              )}
            </div>
          </div>
        ) : mobileTab === 'agenda' ? (
          /* Mobile Tab 2: Meeting Agenda (Text readable immediately; PDFs gated by check-in) */
          <div className="space-y-4">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h1 className="text-lg font-bold tracking-tight text-slate-900">
                    {meeting.info.title || '未命名會議'}
                  </h1>
                  {meetingMeta && <p className="mt-1 text-xs text-slate-500">{meetingMeta}</p>}
                  {(meeting.info.host || meeting.info.organizer) && (
                    <p className="mt-1 text-xs text-slate-500">
                      {[
                        meeting.info.host ? `主持人：${meeting.info.host}` : '',
                        meeting.info.organizer ? `主辦：${meeting.info.organizer}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>
              </div>
            </section>

            <AgendaTimelinePanel
              meeting={meeting}
              activeVerifiedReader={activeVerifiedReader}
              docAccessAllowed={Boolean(docAccessEval?.allowed)}
              onOpenDoc={setActiveDoc}
              onGoToDocsGate={() => setMobileTab('docs')}
            />
          </div>
        ) : mobileTab === 'docs' ? (
          /* Mobile Tab 3: Meeting Documents & Slides (Gated by Check-In & Access Window) */
          <div className="space-y-4">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h1 className="text-lg font-bold tracking-tight text-slate-900">
                    {meeting.info.title || '未命名會議'}
                  </h1>
                  {meetingMeta && <p className="mt-1 text-xs text-slate-500">{meetingMeta}</p>}
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  僅供線上閱讀
                </span>
              </div>
            </section>

            <DocumentsGatePanel
              meeting={meeting}
              attendees={attendees}
              documents={documents}
              docAccessEval={docAccessEval}
              activeVerifiedReader={activeVerifiedReader}
              onSelectVerifiedReader={(reader) => {
                saveVerifiedReader(reader);
                setVerifiedReader(reader);
              }}
              onGoToCheckIn={() => setMobileTab('checkin')}
              onOpenDoc={setActiveDoc}
            />
          </div>
        ) : receipt ? (
          /* Step 3: Check-In Success Receipt */
          <section className="rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-xs">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
            </div>
            <h1 className="mt-4 text-xl font-bold text-slate-900">簽到成功！</h1>
            <p className="mt-1 text-sm text-slate-600">
              感謝您出席「{meeting.info.title || '本場會議'}」
            </p>
            {receipt.queuedOffline && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-left text-xs text-amber-900">
                <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>
                  目前網路暫時中斷，您的簽名已安全暫存於本機，恢復連線後將自動補傳至雲端。
                </span>
              </div>
            )}

            <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left text-xs">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                <span className="text-slate-500">報到人員</span>
                <span className="text-sm font-bold text-slate-900">
                  {receipt.name}
                  {receipt.employeeId ? (
                    <span className="ml-1.5 font-mono text-xs font-medium text-slate-500">
                      ({receipt.employeeId})
                    </span>
                  ) : null}
                </span>
              </div>
              {receipt.proxyName && (
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500">代理出席</span>
                  <span className="font-semibold text-indigo-700">
                    {receipt.proxyName}
                    {receipt.proxyTitle ? `（${receipt.proxyTitle}）` : ''}
                  </span>
                </div>
              )}
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <span className="text-slate-500">所屬單位</span>
                <span className="font-medium text-slate-800">
                  {receipt.unit}
                  {receipt.title ? ` · ${receipt.title}` : ''}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-slate-500">簽到時間</span>
                <span className="font-mono text-slate-700 tabular-nums">{receipt.checkedInAt}</span>
              </div>
            </div>

            {(receipt.mealPreference || meeting.info.cateringInfo?.trim()) && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-left">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900">
                    <Utensils className="h-4 w-4 text-amber-700" aria-hidden="true" />
                    餐飲領取資訊
                  </span>
                  {receipt.mealPreference && (
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        receipt.mealPreference.includes('素')
                          ? 'bg-emerald-100 text-emerald-800'
                          : receipt.mealPreference.includes('不需')
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-amber-200/80 text-amber-950'
                      }`}
                    >
                      個人餐點：{receipt.mealPreference}
                    </span>
                  )}
                </div>
                {meeting.info.cateringInfo?.trim() && (
                  <p className="mt-2 text-xs leading-relaxed text-amber-950/90">
                    {meeting.info.cateringInfo.trim()}
                  </p>
                )}
              </div>
            )}

            <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
              <p className="mb-2 text-left text-[11px] font-medium text-slate-400">已送出之手寫簽名</p>
              <div className="flex h-32 items-center justify-center">
                <img
                  src={receipt.signatureDataUrl}
                  alt={`${receipt.name} 手寫簽名`}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2.5">
              {documents.length > 0 && docAccessEval?.allowed && (
                <button
                  type="button"
                  onClick={() => {
                    setReceipt(null);
                    setMobileTab('docs');
                  }}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#1e3a5f] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#152a46]"
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  閱讀會議附件與投影片（{documents.length} 份）
                </button>
              )}

              {agendaItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setReceipt(null);
                    setMobileTab('agenda');
                  }}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#1e3a5f] transition-colors hover:bg-slate-50"
                >
                  <ListOrdered className="h-4 w-4" aria-hidden="true" />
                  查看會議議程（{agendaItems.length} 項）
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setReceipt(null);
                  setSearchQuery('');
                  if (cloudEnabled) onManualSync();
                }}
                className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
              >
                返回會議名單
              </button>
            </div>
          </section>
        ) : selectedAttendee ? (
          /* Step 2: Signature Screen for Selected Attendee */
          <section className="space-y-4">
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              disabled={isSubmitting}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-200/60 hover:text-slate-900"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              返回名單重新選擇
            </button>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="border-b border-slate-200 pb-4">
                <p className="text-xs font-medium text-[#1e3a5f]">
                  {meeting.info.title || '未命名會議'}
                </p>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                      {selectedAttendee.name}
                      {selectedAttendee.employeeId && (
                        <span className="ml-2 font-mono text-sm font-medium text-slate-400">
                          {selectedAttendee.employeeId}
                        </span>
                      )}
                    </h1>
                    <p className="mt-0.5 text-sm text-slate-600">
                      {selectedAttendee.unit}
                      {selectedAttendee.title ? ` · ${selectedAttendee.title}` : ''}
                    </p>
                  </div>
                  {selectedStatus === 'checked_in' && (
                    <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
                      已報到
                    </span>
                  )}
                </div>
              </div>

              {selectedStatus === 'checked_in' && !isReSigning ? (
                <div className="mt-5 space-y-4">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-center">
                    <p className="text-sm font-semibold text-emerald-800">您已完成此場會議簽到</p>
                    {selectedAttendee.proxyName && (
                      <p className="mt-1 text-xs font-semibold text-indigo-700">
                        代理出席：{selectedAttendee.proxyName}
                        {selectedAttendee.proxyTitle ? `（${selectedAttendee.proxyTitle}）` : ''}
                      </p>
                    )}
                    {selectedAttendee.checkedInAt && (
                      <p className="mt-1 font-mono text-xs text-emerald-700 tabular-nums">
                        報到時間：{selectedAttendee.checkedInAt}
                      </p>
                    )}
                  </div>

                  {selectedAttendee.signatureDataUrl ? (
                    <div className="flex h-44 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <img
                        src={selectedAttendee.signatureDataUrl}
                        alt={`${selectedAttendee.name} 手寫簽名`}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-center text-xs text-slate-500">
                      基於隱私與效能保護，手機端僅顯示已報到狀態，不載入簽名圖檔。
                    </div>
                  )}

                  {(selectedAttendee.mealPreference || meeting.info.cateringInfo?.trim()) && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-left">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900">
                          <Utensils className="h-4 w-4 text-amber-700" aria-hidden="true" />
                          餐飲領取資訊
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
                            個人餐點：{selectedAttendee.mealPreference}
                          </span>
                        )}
                      </div>
                      {meeting.info.cateringInfo?.trim() && (
                        <p className="mt-2 text-xs leading-relaxed text-amber-950/90">
                          {meeting.info.cateringInfo.trim()}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex flex-col gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setConfirmReSign(true)}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <PenLine className="h-4 w-4" aria-hidden="true" />
                      需要重新簽名
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedId(null)}
                      className="min-h-[44px] w-full rounded-xl bg-[#1e3a5f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#152a46]"
                    >
                      返回名單
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-5 space-y-4">
                  {/* Mobile Proxy Attendance Switch */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={isProxyMode}
                        onChange={(e) => setIsProxyMode(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-[#1e3a5f] focus:ring-[#1e3a5f]"
                      />
                      我是代理出席（代 {selectedAttendee.name} 簽到）
                    </label>
                    {isProxyMode && (
                      <div className="mt-2.5 space-y-2">
                        <input
                          type="text"
                          value={proxyName}
                          onChange={(e) => setProxyName(e.target.value)}
                          placeholder="請輸入您的姓名（代理人）*"
                          className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={proxyTitle}
                          onChange={(e) => setProxyTitle(e.target.value)}
                          placeholder="代理人職稱／部門（選填）"
                          className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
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

                  <div className="flex flex-col gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleSubmitSignature()}
                      disabled={!hasInk || isSubmitting || (isProxyMode && !proxyName.trim())}
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#1e3a5f] px-5 py-3 text-base font-semibold text-white transition-colors hover:bg-[#152a46] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 tabular-nums"
                    >
                      {isSubmitting ? (
                        <RefreshCw className="h-5 w-5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Check className="h-5 w-5" aria-hidden="true" />
                      )}
                      {isSubmitting
                        ? '儲存簽名中…'
                        : isReSigning
                          ? `確認儲存新簽名${autoSubmitSec !== null ? `（${autoSubmitSec} 秒）` : ''}`
                          : isProxyMode
                            ? `確認送出代理簽到${autoSubmitSec !== null ? `（${autoSubmitSec} 秒）` : ''}`
                            : `確認送出簽名報到${autoSubmitSec !== null ? `（${autoSubmitSec} 秒）` : ''}`}
                    </button>

                    {autoSubmitSec !== null && !isSubmitting && (
                      <button
                        type="button"
                        onClick={() => setAutoSubmitPaused(true)}
                        className="min-h-[40px] w-full rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-800 hover:bg-amber-100"
                      >
                        取消自動送出（{autoSubmitSec} 秒後將自動完成報到）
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
                        className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      >
                        取消重簽
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>
        ) : (
          /* Step 1: Meeting Header + Find Your Name */
          <div className="space-y-4">
            {/* Meeting Summary Banner */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                {meeting.info.title || '未命名會議'}
              </h1>
              {meetingMeta && <p className="mt-1 text-xs text-slate-500">{meetingMeta}</p>}
            </section>

            {/* Search, Filters & Directory */}
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="space-y-3 border-b border-slate-200 p-4">
                {/* Search Input */}
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜尋您的姓名、員工編號或單位…"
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

                {/* Filter Tabs + Walk-in Toggle */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-1 items-center gap-1 rounded-lg bg-slate-100 p-1">
                    {(
                      [
                        { id: 'all', label: '全部', count: counts.all },
                        { id: 'pending', label: '待報到', count: counts.pending },
                        { id: 'checked_in', label: '已報到', count: counts.checked_in },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFilter(tab.id)}
                        className={`min-h-[34px] flex-1 rounded-md px-2 py-1 text-xs font-medium transition-colors tabular-nums whitespace-nowrap ${
                          filter === tab.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label} ({tab.count})
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowWalkIn((v) => !v)}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    {showWalkIn ? (
                      <>
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        收合
                      </>
                    ) : (
                      <>
                        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        現場補登
                      </>
                    )}
                  </button>
                </div>

                {/* Walk-in Self-Registration Form */}
                {showWalkIn && (
                  <form
                    onSubmit={handleWalkInSubmit}
                    className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
                  >
                    <p className="text-xs font-semibold text-slate-800">
                      名單中找不到自己？直接補登並簽名
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        required
                        value={walkInName}
                        onChange={(e) => setWalkInName(e.target.value)}
                        placeholder="您的姓名 *"
                        className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                      />
                      <input
                        type="text"
                        required
                        value={walkInUnit}
                        onChange={(e) => setWalkInUnit(e.target.value)}
                        placeholder="所屬單位／部門 *"
                        className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={walkInTitle}
                        onChange={(e) => setWalkInTitle(e.target.value)}
                        placeholder="職稱（選填）"
                        className="min-h-[42px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="min-h-[42px] rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#152a46] whitespace-nowrap shrink-0"
                      >
                        下一步簽名
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Attendee Cards */}
              <div className="divide-y divide-slate-100">
                {filteredAttendees.length === 0 ? (
                  <div className="px-6 py-12 text-center">
                    <p className="text-sm font-medium text-slate-700">找不到符合的人員</p>
                    <p className="mt-1 text-xs text-slate-500">
                      請調整搜尋字詞，或點選上方「現場補登」新增您的姓名。
                    </p>
                  </div>
                ) : (
                  filteredAttendees.map((person) => {
                    const st = getAttendeeStatus(person);
                    return (
                      <button
                        key={person.id}
                        type="button"
                        onClick={() => setSelectedId(person.id)}
                        className="flex min-h-[68px] w-full items-center justify-between gap-3 bg-white px-4 py-3.5 text-left transition-colors active:bg-slate-100 hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <div className="flex items-baseline gap-2">
                            <span className="truncate text-base font-semibold text-slate-900">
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
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#1e3a5f]/10 px-3 py-1 text-xs font-semibold text-[#1e3a5f]">
                              <PenLine className="h-3 w-3" aria-hidden="true" />
                              簽到
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        )}
      </main>

      <footer className="no-print safe-bottom mt-auto border-t border-slate-200/70 bg-white/60 py-2.5">
        <div className="mx-auto flex max-w-lg items-center justify-center gap-1.5 px-4 text-slate-400">
          <PenTool className="h-3 w-3 shrink-0 text-[#1e3a5f]/70" aria-hidden="true" />
          <span className="text-[11px] font-medium tracking-wide text-slate-400">玄墨</span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span
            className="text-[14px] leading-none text-slate-500"
            style={{ fontFamily: "'Dancing Script', 'Segoe Script', 'Bradley Hand', cursive" }}
          >
            Crafted by Lee YU CHUN
          </span>
        </div>
      </footer>

      <ConfirmDialog
        open={confirmReSign}
        title="確定要重新簽名？"
        description={
          selectedAttendee
            ? `「${selectedAttendee.name}」已有報到簽名紀錄，重新簽名送出後將覆蓋原本的簽名。`
            : ''
        }
        confirmLabel="確定重新簽名"
        onCancel={() => setConfirmReSign(false)}
        onConfirm={() => {
          setConfirmReSign(false);
          setIsReSigning(true);
        }}
      />

      {activeDoc && (
        <Suspense fallback={null}>
          <SecurePdfViewer
            open={Boolean(activeDoc)}
            doc={activeDoc}
            loadBytes={onLoadDocumentBytes}
            watermarkText={
              docPolicy?.watermarkEnabled && meeting
                ? buildWatermarkText(meeting, activeVerifiedReader)
                : null
            }
            accessAllowed={Boolean(docAccessEval?.allowed)}
            expiresAtMs={docAccessEval?.expiresAtMs ?? null}
            expiresAtLabel={docAccessEval?.expiresAtLabel ?? null}
            onClose={() => setActiveDoc(null)}
          />
        </Suspense>
      )}
      {showHelp && (
        <Suspense fallback={null}>
          <QuickHelpModal open={showHelp} mode="self_checkin" onClose={() => setShowHelp(false)} />
        </Suspense>
      )}
    </div>
  );
}
