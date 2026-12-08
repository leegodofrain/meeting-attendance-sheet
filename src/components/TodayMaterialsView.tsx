import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  ListOrdered,
  Lock,
  MapPin,
  PenLine,
  Users,
} from 'lucide-react';
import {
  getAttendeeStatus,
  type MeetingDocument,
  type MeetingRecord,
} from '../types/meeting';
import {
  evaluateDocAccessStatus,
  getEffectiveDocAccessPolicy,
} from '../utils/docStorage';
import {
  AgendaTimelinePanel,
  buildWatermarkText,
  clearVerifiedReader,
  DocumentsGatePanel,
  loadVerifiedReader,
  saveVerifiedReader,
  type VerifiedReader,
} from './MeetingMaterialsPanel';

const SecurePdfViewer = lazy(() =>
  import('./SecurePdfViewer').then((m) => ({ default: m.SecurePdfViewer }))
);

function getTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

interface TodayMaterialsViewProps {
  meetings: MeetingRecord[];
  activeMeetingId: string;
  onSelectMeeting: (id: string) => void;
  onGoToCheckIn: (meetingId: string) => void;
  onLoadDocumentBytes: (meeting: MeetingRecord, doc: MeetingDocument) => Promise<ArrayBuffer>;
}

type MaterialSubTab = 'agenda' | 'docs';

export function TodayMaterialsView({
  meetings,
  activeMeetingId,
  onSelectMeeting,
  onGoToCheckIn,
  onLoadDocumentBytes,
}: TodayMaterialsViewProps) {
  const todayIso = useMemo(() => getTodayIso(), []);
  const activeMeetings = useMemo(
    () => meetings.filter((m) => m.status !== 'archived'),
    [meetings]
  );
  const todayMeetings = useMemo(
    () => activeMeetings.filter((m) => m.info.date?.trim() === todayIso),
    [activeMeetings, todayIso]
  );

  // Default to the active meeting if it is today's meeting, otherwise first today meeting, otherwise active meeting
  const [selectedId, setSelectedId] = useState<string>(() => {
    if (todayMeetings.some((m) => m.id === activeMeetingId)) return activeMeetingId;
    if (todayMeetings.length > 0) return todayMeetings[0].id;
    return activeMeetingId;
  });

  // Sync if meetings list changes and selectedId disappears
  const targetMeeting = useMemo(() => {
    const pool = activeMeetings.length > 0 ? activeMeetings : meetings;
    return (
      pool.find((m) => m.id === selectedId) ??
      pool.find((m) => m.id === activeMeetingId) ??
      pool[0] ??
      null
    );
  }, [activeMeetings, meetings, selectedId, activeMeetingId]);

  const [subTab, setSubTab] = useState<MaterialSubTab>('agenda');
  const [verifiedReader, setVerifiedReader] = useState<VerifiedReader | null>(() =>
    targetMeeting ? loadVerifiedReader(targetMeeting.id) : null
  );
  const [activeDoc, setActiveDoc] = useState<MeetingDocument | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    if (!targetMeeting) return;
    setVerifiedReader(loadVerifiedReader(targetMeeting.id));
    setActiveDoc(null);
  }, [targetMeeting?.id]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  const activeVerifiedReader = useMemo(() => {
    if (!targetMeeting || !verifiedReader || verifiedReader.meetingId !== targetMeeting.id) {
      return null;
    }
    const matched = targetMeeting.attendees.find((a) => a.id === verifiedReader.attendeeId);
    if (!matched || getAttendeeStatus(matched) !== 'checked_in') return null;
    return {
      meetingId: targetMeeting.id,
      attendeeId: matched.id,
      name: matched.name,
      unit: matched.unit,
    };
  }, [targetMeeting, verifiedReader]);

  const docPolicy = useMemo(
    () => (targetMeeting ? getEffectiveDocAccessPolicy(targetMeeting) : null),
    [targetMeeting]
  );
  const docAccessEval = useMemo(
    () => (targetMeeting ? evaluateDocAccessStatus(targetMeeting, nowTick) : null),
    [targetMeeting, nowTick]
  );

  if (!targetMeeting) {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center">
        <CalendarDays className="mx-auto h-10 w-10 text-slate-300" aria-hidden="true" />
        <p className="mt-3 text-base font-bold text-slate-900">目前尚無會議資料</p>
      </section>
    );
  }

  const agendaItems = targetMeeting.info.agenda ?? [];
  const documents = targetMeeting.documents ?? [];
  const isToday = targetMeeting.info.date?.trim() === todayIso;

  const handlePickMeeting = (id: string) => {
    setSelectedId(id);
    onSelectMeeting(id);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Today Meetings Banner / Switcher */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  isToday
                    ? 'bg-emerald-50 text-emerald-800'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                <CalendarDays className="h-3 w-3" aria-hidden="true" />
                {isToday ? `今日會議 · ${todayIso}` : `會議日期 · ${targetMeeting.info.date || '未指定'}`}
              </span>
              {todayMeetings.length > 1 && (
                <span className="text-[11px] font-medium text-slate-500">
                  今日共 {todayMeetings.length} 場會議
                </span>
              )}
            </div>
            <h1 className="mt-2 text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
              {targetMeeting.info.title || '未命名會議'}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              {targetMeeting.info.time && <span>{targetMeeting.info.time}</span>}
              {targetMeeting.info.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  {targetMeeting.info.location}
                </span>
              )}
              {targetMeeting.info.host && (
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  主持人：{targetMeeting.info.host}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onGoToCheckIn(targetMeeting.id)}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46] whitespace-nowrap shrink-0"
          >
            <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
            前往簽到
          </button>
        </div>

        {/* Meeting Picker when multiple active meetings exist */}
        {activeMeetings.length > 1 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3.5">
            <label
              htmlFor="today-materials-meeting-select"
              className="text-xs font-medium text-slate-600 shrink-0"
            >
              切換會議場次：
            </label>
            <select
              id="today-materials-meeting-select"
              value={targetMeeting.id}
              onChange={(e) => handlePickMeeting(e.target.value)}
              className="min-h-[38px] max-w-full flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#1e3a5f] focus:bg-white focus:outline-none sm:max-w-md"
            >
              {todayMeetings.length > 0 && (
                <optgroup label={`今日會議（${todayIso}）`}>
                  {todayMeetings.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.info.time ? `[${m.info.time}] ` : ''}
                      {m.info.title || '未命名會議'}
                    </option>
                  ))}
                </optgroup>
              )}
              {activeMeetings.some((m) => m.info.date?.trim() !== todayIso) && (
                <optgroup label="其他進行中會議">
                  {activeMeetings
                    .filter((m) => m.info.date?.trim() !== todayIso)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        [{m.info.date || '未定日期'}] {m.info.title || '未命名會議'}
                      </option>
                    ))}
                </optgroup>
              )}
            </select>
          </div>
        )}

        {/* Sub-Tabs: Agenda (open) vs Attachments & Slides (signed-in only) */}
        <div
          role="tablist"
          aria-label="議程與附件切換"
          className="mt-4 flex items-center gap-1 rounded-xl bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'agenda'}
            onClick={() => setSubTab('agenda')}
            className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'agenda'
                ? 'bg-white text-[#1e3a5f] shadow-xs ring-1 ring-[#1e3a5f]/15'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ListOrdered className="h-4 w-4 shrink-0" aria-hidden="true" />
            會議議程
            {agendaItems.length > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                  subTab === 'agenda'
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
            aria-selected={subTab === 'docs'}
            onClick={() => setSubTab('docs')}
            className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'docs'
                ? 'bg-white text-[#1e3a5f] shadow-xs ring-1 ring-[#1e3a5f]/15'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {activeVerifiedReader ? (
              <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            附件與投影片
            {documents.length > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                  subTab === 'docs'
                    ? 'bg-[#1e3a5f] text-white'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {documents.length}
              </span>
            )}
          </button>
        </div>
      </section>

      {/* Panel Body */}
      {subTab === 'agenda' ? (
        <AgendaTimelinePanel
          meeting={targetMeeting}
          activeVerifiedReader={activeVerifiedReader}
          docAccessAllowed={Boolean(docAccessEval?.allowed)}
          onOpenDoc={setActiveDoc}
          onGoToDocsGate={() => setSubTab('docs')}
        />
      ) : (
        <DocumentsGatePanel
          meeting={targetMeeting}
          attendees={targetMeeting.attendees}
          documents={documents}
          docAccessEval={docAccessEval}
          activeVerifiedReader={activeVerifiedReader}
          onSelectVerifiedReader={(reader) => {
            saveVerifiedReader(reader);
            setVerifiedReader(reader);
          }}
          onSwitchReader={() => {
            clearVerifiedReader();
            setVerifiedReader(null);
          }}
          onGoToCheckIn={() => onGoToCheckIn(targetMeeting.id)}
          onOpenDoc={setActiveDoc}
        />
      )}

      {activeDoc && (
        <Suspense fallback={null}>
          <SecurePdfViewer
            open={Boolean(activeDoc)}
            doc={activeDoc}
            loadBytes={(d) => onLoadDocumentBytes(targetMeeting, d)}
            watermarkText={
              docPolicy?.watermarkEnabled
                ? buildWatermarkText(targetMeeting, activeVerifiedReader)
                : null
            }
            accessAllowed={Boolean(docAccessEval?.allowed)}
            expiresAtMs={docAccessEval?.expiresAtMs ?? null}
            expiresAtLabel={docAccessEval?.expiresAtLabel ?? null}
            onClose={() => setActiveDoc(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
