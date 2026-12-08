import { useMemo, useState } from 'react';
import {
  BookOpen,
  Clock,
  FileText,
  ListOrdered,
  Lock,
  Paperclip,
  PenLine,
  Presentation,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  DOCUMENT_CATEGORY_LABELS,
  getAttendeeStatus,
  type Attendee,
  type MeetingDocument,
  type MeetingDocumentCategory,
  type MeetingRecord,
} from '../types/meeting';
import {
  formatFileSize,
  type DocAccessEvaluation,
} from '../utils/docStorage';

export const SELF_IDENTITY_KEY = 'huiqiantong_self_identity_v1';

export interface VerifiedReader {
  meetingId: string;
  attendeeId: string;
  name: string;
  unit: string;
}

export function loadVerifiedReader(meetingId: string): VerifiedReader | null {
  try {
    const raw = sessionStorage.getItem(SELF_IDENTITY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VerifiedReader>;
    if (
      parsed.meetingId === meetingId &&
      parsed.attendeeId &&
      parsed.name &&
      parsed.unit
    ) {
      return parsed as VerifiedReader;
    }
  } catch {
    // Ignore sessionStorage errors
  }
  return null;
}

export function saveVerifiedReader(reader: VerifiedReader): void {
  try {
    sessionStorage.setItem(SELF_IDENTITY_KEY, JSON.stringify(reader));
  } catch {
    // Ignore sessionStorage errors
  }
}

export function clearVerifiedReader(): void {
  try {
    sessionStorage.removeItem(SELF_IDENTITY_KEY);
  } catch {
    // Ignore sessionStorage errors
  }
}

export function buildWatermarkText(
  meeting: MeetingRecord,
  reader: VerifiedReader | null
): string | null {
  if (!reader) return null;
  const matched = meeting.attendees.find((a) => a.id === reader.attendeeId);
  const displayName = matched?.proxyName
    ? `${matched.proxyName}（代 ${reader.name}）`
    : reader.name;
  return `僅供會議線上閱讀 · ${displayName}（${reader.unit}）· ${meeting.info.date || ''}`;
}

const CATEGORY_ORDER: MeetingDocumentCategory[] = ['agenda', 'slides', 'attachment'];

function CategoryIcon({ category, className }: { category: MeetingDocumentCategory; className?: string }) {
  if (category === 'slides') return <Presentation className={className} aria-hidden="true" />;
  if (category === 'agenda') return <ListOrdered className={className} aria-hidden="true" />;
  return <FileText className={className} aria-hidden="true" />;
}

function categoryBadgeStyle(category: MeetingDocumentCategory): string {
  if (category === 'slides') return 'bg-indigo-50 text-indigo-700';
  if (category === 'agenda') return 'bg-emerald-50 text-emerald-700';
  return 'bg-red-50 text-red-700';
}

interface AgendaTimelinePanelProps {
  meeting: MeetingRecord;
  activeVerifiedReader: VerifiedReader | null;
  docAccessAllowed: boolean;
  onOpenDoc: (doc: MeetingDocument) => void;
  onGoToDocsGate: () => void;
}

export function AgendaTimelinePanel({
  meeting,
  activeVerifiedReader,
  docAccessAllowed,
  onOpenDoc,
  onGoToDocsGate,
}: AgendaTimelinePanelProps) {
  const agendaItems = meeting.info.agenda ?? [];
  const documents = meeting.documents ?? [];
  const agendaPdfs = useMemo(
    () => documents.filter((d) => d.category === 'agenda'),
    [documents]
  );

  const handleOpenOrPrompt = (doc: MeetingDocument) => {
    if (activeVerifiedReader && docAccessAllowed) {
      onOpenDoc(doc);
    } else {
      onGoToDocsGate();
    }
  };

  return (
    <div className="space-y-4">
      {/* Structured Text Agenda (Readable without check-in) */}
      {agendaItems.length > 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <ListOrdered className="h-4 w-4 text-[#1e3a5f]" aria-hidden="true" />
              會議議程表
            </h2>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
              共 {agendaItems.length} 項
            </span>
          </div>

          <ol className="mt-4 space-y-3.5">
            {agendaItems.map((item, idx) => {
              const linkedDoc = item.linkedDocId
                ? documents.find((d) => d.id === item.linkedDocId)
                : undefined;

              return (
                <li
                  key={item.id}
                  className="relative flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3.5"
                >
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1e3a5f] font-mono text-xs font-bold text-white tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.time && (
                        <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1e3a5f] ring-1 ring-slate-200 tabular-nums">
                          {item.time}
                        </span>
                      )}
                      {item.presenter && (
                        <span className="text-xs font-medium text-slate-500">
                          {item.presenter}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm font-bold leading-snug text-slate-900">
                      {item.topic}
                    </p>
                    {item.description && (
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        {item.description}
                      </p>
                    )}
                    {linkedDoc && (
                      <button
                        type="button"
                        onClick={() => handleOpenOrPrompt(linkedDoc)}
                        className="mt-2.5 inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1e3a5f] transition-colors hover:bg-slate-100"
                      >
                        {activeVerifiedReader && docAccessAllowed ? (
                          <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                        )}
                        <span className="truncate">{linkedDoc.title}</span>
                        {!activeVerifiedReader && (
                          <span className="shrink-0 text-[11px] font-medium text-amber-700">
                            （簽名解鎖）
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>

          {meeting.info.notes?.trim() && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600">
              <span className="font-semibold text-slate-700">備註：</span>
              {meeting.info.notes.trim()}
            </div>
          )}
        </section>
      ) : agendaPdfs.length === 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-xs">
          <ListOrdered className="mx-auto h-9 w-9 text-slate-300" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-slate-800">本場會議尚未設定會議議程</p>
          {meeting.info.notes?.trim() && (
            <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-600">
              {meeting.info.notes.trim()}
            </p>
          )}
        </section>
      ) : null}

      {/* Agenda PDF Shortcut Card (Still gated by check-in & anti-download viewer) */}
      {agendaPdfs.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-emerald-50/60 px-4 py-3 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-900">
              <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
              會議議程 PDF（{agendaPdfs.length} 份）
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600">
              <Lock className="h-3 w-3" aria-hidden="true" />
              {activeVerifiedReader ? '已解鎖 · 僅供閱讀' : '簽名後解鎖'}
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {agendaPdfs.map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => handleOpenOrPrompt(doc)}
                className="flex min-h-[64px] w-full items-center justify-between gap-3 bg-white px-4 py-3 text-left transition-colors hover:bg-slate-50 active:bg-slate-100"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                    <ListOrdered className="h-4.5 w-4.5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-900">{doc.title}</p>
                    <p className="mt-0.5 truncate text-xs text-slate-500 tabular-nums">
                      {doc.fileSize > 0 ? formatFileSize(doc.fileSize) : 'PDF 文件'}
                      {doc.pageCount ? ` · ${doc.pageCount} 頁` : ''}
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                    activeVerifiedReader && docAccessAllowed
                      ? 'bg-[#1e3a5f] text-white'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {activeVerifiedReader && docAccessAllowed ? (
                    <>
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      閱讀
                    </>
                  ) : (
                    <>
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      簽名解鎖
                    </>
                  )}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

interface DocumentsGatePanelProps {
  meeting: MeetingRecord;
  attendees: Attendee[];
  documents: MeetingDocument[];
  docAccessEval: DocAccessEvaluation | null;
  activeVerifiedReader: VerifiedReader | null;
  onSelectVerifiedReader: (reader: VerifiedReader) => void;
  onSwitchReader?: () => void;
  onGoToCheckIn: () => void;
  onOpenDoc: (doc: MeetingDocument) => void;
}

export function DocumentsGatePanel({
  meeting,
  attendees,
  documents,
  docAccessEval,
  activeVerifiedReader,
  onSelectVerifiedReader,
  onSwitchReader,
  onGoToCheckIn,
  onOpenDoc,
}: DocumentsGatePanelProps) {
  const [showAlreadySignedPicker, setShowAlreadySignedPicker] = useState(false);
  const [unlockSearch, setUnlockSearch] = useState('');

  const checkedInAttendees = useMemo(() => {
    const q = unlockSearch.trim().toLowerCase();
    return attendees.filter((a) => {
      if (getAttendeeStatus(a) !== 'checked_in') return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        (a.employeeId?.toLowerCase().includes(q) ?? false) ||
        a.unit.toLowerCase().includes(q)
      );
    });
  }, [attendees, unlockSearch]);

  const groupedDocuments = useMemo(() => {
    const groups: Array<{ category: MeetingDocumentCategory; docs: MeetingDocument[] }> = [];
    for (const cat of CATEGORY_ORDER) {
      const matched = documents.filter((d) => (d.category ?? 'attachment') === cat);
      if (matched.length > 0) {
        groups.push({ category: cat, docs: matched });
      }
    }
    return groups;
  }, [documents]);

  return (
    <div className="space-y-4">
      {/* Access Status Strip */}
      {docAccessEval && documents.length > 0 && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            docAccessEval.allowed
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {docAccessEval.allowed
              ? docAccessEval.expiresAtLabel
                ? `開放線上閱讀至 ${docAccessEval.expiresAtLabel}（禁止下載列印）`
                : '開放線上閱讀中（禁止下載列印）'
              : docAccessEval.reason === 'disabled'
                ? '承辦人已關閉本場會議附件閱讀權限'
                : `本場會議附件閱讀期限已於 ${docAccessEval.expiresAtLabel ?? ''} 結束`}
          </span>
        </div>
      )}

      {/* Gate 1: No Documents Uploaded */}
      {documents.length === 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-xs">
          <FileText className="mx-auto h-9 w-9 text-slate-300" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-slate-800">本場會議尚未上傳附件或投影片</p>
        </section>
      ) : !docAccessEval?.allowed ? (
        /* Gate 2: Meeting Ended or Access Revoked */
        <section className="rounded-2xl border border-red-200 bg-white px-6 py-12 text-center shadow-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-3.5 text-base font-bold text-slate-900">目前已無文件存取權限</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
            {docAccessEval?.reason === 'disabled'
              ? '會議承辦人已關閉本場會議的線上閱讀權限。'
              : '本場會議閱讀期限已結束，系統已自動收回權限。'}
          </p>
        </section>
      ) : !activeVerifiedReader ? (
        /* Gate 3: Check-In Required Before Reading */
        <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#1e3a5f]/10 text-[#1e3a5f]">
            <UserCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-3.5 text-base font-bold text-slate-900">
            請先完成手寫簽名以解鎖附件與投影片
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
            完成簽名後即可於期限內線上閱讀本場 {documents.length} 份 PDF（含個人浮水印、禁止下載）。
          </p>

          <div className="mt-5 flex flex-col gap-2.5 sm:mx-auto sm:max-w-sm">
            <button
              type="button"
              onClick={onGoToCheckIn}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#1e3a5f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#152a46]"
            >
              <PenLine className="h-4 w-4" aria-hidden="true" />
              前往手寫簽到
            </button>

            {attendees.some((a) => getAttendeeStatus(a) === 'checked_in') && (
              <button
                type="button"
                onClick={() => setShowAlreadySignedPicker((v) => !v)}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {showAlreadySignedPicker
                  ? '收合已簽到名單'
                  : '已在現場／平板完成簽到？選取本人姓名解鎖'}
              </button>
            )}
          </div>

          {showAlreadySignedPicker && (
            <div className="mt-4 space-y-2.5 border-t border-slate-200 pt-4 text-left sm:mx-auto sm:max-w-md">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={unlockSearch}
                  onChange={(e) => setUnlockSearch(e.target.value)}
                  placeholder="搜尋已簽到的姓名、員編或單位…"
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-[#1e3a5f] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                {checkedInAttendees.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-slate-400">
                    查無符合的已簽到人員
                  </p>
                ) : (
                  checkedInAttendees.map((person) => (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => {
                        onSelectVerifiedReader({
                          meetingId: meeting.id,
                          attendeeId: person.id,
                          name: person.name,
                          unit: person.unit,
                        });
                        setShowAlreadySignedPicker(false);
                        setUnlockSearch('');
                      }}
                      className="flex min-h-[54px] w-full items-center justify-between gap-2 bg-white px-3.5 py-2.5 text-left hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {person.name}
                          {person.employeeId ? (
                            <span className="ml-1.5 font-mono text-xs font-normal text-slate-500">
                              {person.employeeId}
                            </span>
                          ) : null}
                        </p>
                        <p className="truncate text-xs text-slate-500">{person.unit}</p>
                      </div>
                      <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                        驗證解鎖
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </section>
      ) : (
        /* Unlocked Grouped Document List */
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-900">
              <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              已解鎖閱讀 · {activeVerifiedReader.name}（{activeVerifiedReader.unit}）
            </span>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-emerald-800 tabular-nums">
                共 {documents.length} 份 PDF
              </span>
              {onSwitchReader && (
                <button
                  type="button"
                  onClick={onSwitchReader}
                  className="rounded-md border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-50"
                >
                  切換身分
                </button>
              )}
            </div>
          </div>

          {groupedDocuments.map(({ category, docs }) => (
            <section
              key={category}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
            >
              <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-4 py-2.5 text-xs">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-800">
                  <CategoryIcon category={category} className="h-3.5 w-3.5 text-[#1e3a5f]" />
                  {DOCUMENT_CATEGORY_LABELS[category]}
                </span>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {docs.length} 份
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {docs.map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => onOpenDoc(doc)}
                    className="flex min-h-[70px] w-full items-center justify-between gap-3 bg-white px-4 py-3.5 text-left transition-colors hover:bg-slate-50 active:bg-slate-100"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${categoryBadgeStyle(
                          category
                        )}`}
                      >
                        <CategoryIcon category={category} className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900">{doc.title}</p>
                        <p className="mt-0.5 truncate text-xs text-slate-500 tabular-nums">
                          {doc.fileSize > 0 ? formatFileSize(doc.fileSize) : 'PDF 文件'}
                          {doc.pageCount ? ` · ${doc.pageCount} 頁` : ''}
                        </p>
                      </div>
                    </div>

                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#1e3a5f] px-3.5 py-1.5 text-xs font-semibold text-white">
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      閱讀
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
