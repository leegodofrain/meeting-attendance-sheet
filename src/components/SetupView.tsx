import { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  ListOrdered,
  Lock,
  Paperclip,
  Plus,
  Presentation,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  Utensils,
} from 'lucide-react';
import {
  DOCUMENT_CATEGORY_LABELS,
  getAttendeeStatus,
  type AgendaItem,
  type Attendee,
  type MeetingDocAccessPolicy,
  type MeetingDocument,
  type MeetingDocumentCategory,
  type MeetingInfo,
} from '../types/meeting';
import { computeMealStats } from '../utils/attendanceStats';
import {
  deriveDefaultDocAccessEnd,
  formatFileSize,
  formatLocalDateTimeLabel,
  MAX_PDF_SIZE_BYTES,
  parseLocalDateTimeMs,
  toLocalDateTimeInput,
} from '../utils/docStorage';
import { ConfirmDialog } from './ConfirmDialog';
import { InfoTip } from './InfoTip';

interface SetupViewProps {
  meeting: MeetingInfo;
  meetingDepartment?: string;
  isSuperAdmin?: boolean;
  availableDepartments?: string[];
  attendees: Attendee[];
  documents: MeetingDocument[];
  docAccess: MeetingDocAccessPolicy;
  onUpdateMeeting: (meeting: MeetingInfo) => void;
  onUpdateMeetingDepartment?: (department: string) => void;
  onImportRoster: (
    rows: Array<{
      name: string;
      employeeId?: string;
      unit: string;
      title?: string;
      mealPreference?: string;
    }>,
    mode: 'replace' | 'append',
    importedMeeting?: Partial<MeetingInfo>
  ) => void;
  onAddAttendee: (
    name: string,
    unit: string,
    title?: string,
    mealPreference?: string,
    employeeId?: string
  ) => void;
  onUpdateAttendee: (
    id: string,
    patch: Partial<Pick<Attendee, 'employeeId' | 'name' | 'unit' | 'title' | 'mealPreference'>>
  ) => void;
  onDeleteAttendee: (id: string) => void;
  onUploadDocument: (file: File, category: MeetingDocumentCategory) => Promise<void>;
  onUpdateDocumentCategory: (docId: string, category: MeetingDocumentCategory) => void;
  onDeleteDocument: (docId: string) => void;
  onUpdateDocAccess: (policy: MeetingDocAccessPolicy) => void;
  onPreviewDocument: (doc: MeetingDocument) => void;
  onClearAllSignatures: () => void;
  onResetSampleData: () => void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

export function SetupView({
  meeting,
  meetingDepartment,
  isSuperAdmin = false,
  availableDepartments = [],
  attendees,
  documents,
  docAccess,
  onUpdateMeeting,
  onUpdateMeetingDepartment,
  onImportRoster,
  onAddAttendee,
  onUpdateAttendee,
  onDeleteAttendee,
  onUploadDocument,
  onUpdateDocumentCategory,
  onDeleteDocument,
  onUpdateDocAccess,
  onPreviewDocument,
  onClearAllSignatures,
  onResetSampleData,
  onNotify,
}: SetupViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [isDragging, setIsDragging] = useState(false);
  const [isDraggingPdf, setIsDraggingPdf] = useState(false);
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);
  const [uploadCategory, setUploadCategory] = useState<MeetingDocumentCategory>('slides');

  // Structured agenda add/edit state
  const [newAgendaTime, setNewAgendaTime] = useState('');
  const [newAgendaTopic, setNewAgendaTopic] = useState('');
  const [newAgendaPresenter, setNewAgendaPresenter] = useState('');
  const [newAgendaDesc, setNewAgendaDesc] = useState('');
  const [newAgendaDocId, setNewAgendaDocId] = useState('');
  const [editingAgendaId, setEditingAgendaId] = useState<string | null>(null);
  const [agendaDraft, setAgendaDraft] = useState<{
    time: string;
    topic: string;
    presenter: string;
    description: string;
    linkedDocId: string;
  }>({ time: '', topic: '', presenter: '', description: '', linkedDocId: '' });

  const agendaItems = meeting.agenda ?? [];

  // Bulk paste text area
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkText, setBulkText] = useState('');

  // Quick manual add
  const [newName, setNewName] = useState('');
  const [newEmployeeId, setNewEmployeeId] = useState('');
  const [newUnit, setNewUnit] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newMeal, setNewMeal] = useState('');

  // Inline editing state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({
    employeeId: '',
    name: '',
    unit: '',
    title: '',
    mealPreference: '',
  });

  const mealStats = useMemo(() => computeMealStats(attendees), [attendees]);

  // Confirmation dialogs
  const [confirmAction, setConfirmAction] = useState<'clearSignatures' | 'resetSample' | null>(null);

  const handleFileProcess = async (file: File) => {
    try {
      const { parseImportFile } = await import('../utils/excelUtils');
      const parsed = await parseImportFile(file);
      if (parsed.attendees.length === 0 && !parsed.meeting) {
        onNotify('檔案中未偵測到有效的姓名或單位欄位，建議先下載匯入範本。', 'error');
        return;
      }
      onImportRoster(parsed.attendees, importMode, parsed.meeting);
      const msgParts: string[] = [];
      if (parsed.meeting) msgParts.push('會議資訊已更新');
      if (parsed.attendees.length > 0) {
        msgParts.push(
          `${importMode === 'replace' ? '已匯入' : '已追加'} ${parsed.attendees.length} 位與會人員`
        );
      }
      onNotify(msgParts.join('，'), 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : '檔案讀取失敗，請確認格式為 .xlsx 或 .csv。',
        'error'
      );
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleBulkImport = async () => {
    const { parseBulkText } = await import('../utils/excelUtils');
    const parsed = parseBulkText(bulkText);
    if (parsed.length === 0) {
      onNotify('請輸入至少一筆「姓名, 單位」格式資料。', 'error');
      return;
    }
    onImportRoster(parsed, importMode);
    setBulkText('');
    setShowBulkPaste(false);
    onNotify(
      `${importMode === 'replace' ? '已匯入' : '已追加'} ${parsed.length} 位與會人員`,
      'success'
    );
  };

  const handleDownloadTemplate = async () => {
    try {
      const { downloadImportTemplate } = await import('../utils/excelUtils');
      await downloadImportTemplate();
    } catch {
      onNotify('下載匯入範本失敗，請稍後再試。', 'error');
    }
  };

  const handleManualAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    const unit = newUnit.trim();
    if (!name || !unit) return;
    onAddAttendee(
      name,
      unit,
      newTitle.trim() || undefined,
      newMeal.trim() || undefined,
      newEmployeeId.trim() || undefined
    );
    setNewName('');
    setNewEmployeeId('');
    setNewUnit('');
    setNewTitle('');
    setNewMeal('');
    onNotify(`已新增與會人員「${name}」`, 'success');
  };

  const startEdit = (att: Attendee) => {
    setEditingId(att.id);
    setEditDraft({
      employeeId: att.employeeId ?? '',
      name: att.name,
      unit: att.unit,
      title: att.title ?? '',
      mealPreference: att.mealPreference ?? '',
    });
  };

  const saveEdit = () => {
    if (!editingId) return;
    if (!editDraft.name.trim() || !editDraft.unit.trim()) return;
    onUpdateAttendee(editingId, {
      employeeId: editDraft.employeeId.trim() || undefined,
      name: editDraft.name.trim(),
      unit: editDraft.unit.trim(),
      title: editDraft.title.trim() || undefined,
      mealPreference: editDraft.mealPreference.trim() || undefined,
    });
    setEditingId(null);
  };

  const handlePdfUploadFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setIsUploadingPdf(true);
    try {
      for (const file of files) {
        const isPdf =
          file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        if (!isPdf) {
          onNotify(`「${file.name}」不是 PDF 檔案，目前僅支援上傳 .pdf 文件`, 'error');
          continue;
        }
        if (file.size > MAX_PDF_SIZE_BYTES) {
          onNotify(
            `「${file.name}」超過 15 MB 上限（目前 ${formatFileSize(file.size)}），請壓縮後再上傳`,
            'error'
          );
          continue;
        }
        await onUploadDocument(file, uploadCategory);
      }
    } finally {
      setIsUploadingPdf(false);
      if (pdfInputRef.current) {
        pdfInputRef.current.value = '';
      }
    }
  };

  const handleAddAgendaItem = (e: React.FormEvent) => {
    e.preventDefault();
    const topic = newAgendaTopic.trim();
    if (!topic) return;
    const item: AgendaItem = {
      id: `ag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: newAgendaTime.trim() || undefined,
      topic,
      presenter: newAgendaPresenter.trim() || undefined,
      description: newAgendaDesc.trim() || undefined,
      linkedDocId: newAgendaDocId || undefined,
    };
    onUpdateMeeting({ ...meeting, agenda: [...agendaItems, item] });
    setNewAgendaTime('');
    setNewAgendaTopic('');
    setNewAgendaPresenter('');
    setNewAgendaDesc('');
    setNewAgendaDocId('');
  };

  const handleMoveAgenda = (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= agendaItems.length) return;
    const next = [...agendaItems];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    onUpdateMeeting({ ...meeting, agenda: next });
  };

  const handleDeleteAgenda = (id: string) => {
    const next = agendaItems.filter((item) => item.id !== id);
    onUpdateMeeting({ ...meeting, agenda: next.length > 0 ? next : undefined });
    if (editingAgendaId === id) setEditingAgendaId(null);
  };

  const startEditAgenda = (item: AgendaItem) => {
    setEditingAgendaId(item.id);
    setAgendaDraft({
      time: item.time ?? '',
      topic: item.topic,
      presenter: item.presenter ?? '',
      description: item.description ?? '',
      linkedDocId: item.linkedDocId ?? '',
    });
  };

  const saveEditAgenda = () => {
    if (!editingAgendaId) return;
    const topic = agendaDraft.topic.trim();
    if (!topic) return;
    const next = agendaItems.map((item) =>
      item.id === editingAgendaId
        ? {
            ...item,
            time: agendaDraft.time.trim() || undefined,
            topic,
            presenter: agendaDraft.presenter.trim() || undefined,
            description: agendaDraft.description.trim() || undefined,
            linkedDocId: agendaDraft.linkedDocId || undefined,
          }
        : item
    );
    onUpdateMeeting({ ...meeting, agenda: next });
    setEditingAgendaId(null);
  };

  const applyQuickAccessPreset = (preset: 'meeting_end' | 'plus_30m' | 'plus_2h' | 'today_end') => {
    if (preset === 'meeting_end') {
      onUpdateDocAccess({
        ...docAccess,
        enabled: true,
        accessEnd: deriveDefaultDocAccessEnd(meeting),
      });
      return;
    }
    const now = new Date();
    if (preset === 'plus_30m') {
      now.setMinutes(now.getMinutes() + 30);
    } else if (preset === 'plus_2h') {
      now.setHours(now.getHours() + 2);
    } else {
      now.setHours(23, 59, 0, 0);
    }
    onUpdateDocAccess({
      ...docAccess,
      enabled: true,
      accessEnd: toLocalDateTimeInput(now),
    });
  };

  const accessEndMs = parseLocalDateTimeMs(docAccess.accessEnd);
  const isDocExpired = accessEndMs !== null && Date.now() > accessEndMs;
  const accessEndLabel = formatLocalDateTimeLabel(docAccess.accessEnd);

  return (
    <div className="space-y-6">
      {/* Section 1: Meeting Metadata Form */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-1.5">
            <h1 className="text-lg font-bold text-slate-900">會議基本資訊</h1>
            <InfoTip text="此處資料將同步顯示於現場簽到頁首、PDF 簽到冊封面表頭及 Excel 歸檔摘要。" />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmAction('clearSignatures')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              清除全部簽名
            </button>
            <button
              type="button"
              onClick={() => setConfirmAction('resetSample')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              還原示範資料
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2 lg:col-span-3">
            <label htmlFor="meeting-title" className="block text-xs font-medium text-slate-700">
              會議名稱
            </label>
            <input
              id="meeting-title"
              type="text"
              value={meeting.title}
              onChange={(e) => onUpdateMeeting({ ...meeting, title: e.target.value })}
              placeholder="例如：2026 年度智慧城市跨局處聯席會議"
              className="mt-1.5 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="meeting-date" className="block text-xs font-medium text-slate-700">
              會議日期
            </label>
            <input
              id="meeting-date"
              type="date"
              value={meeting.date}
              onChange={(e) => onUpdateMeeting({ ...meeting, date: e.target.value })}
              className="mt-1.5 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="meeting-time" className="block text-xs font-medium text-slate-700">
              會議時間
            </label>
            <input
              id="meeting-time"
              type="text"
              value={meeting.time}
              onChange={(e) => onUpdateMeeting({ ...meeting, time: e.target.value })}
              placeholder="14:00 - 16:30"
              className="mt-1.5 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="meeting-location" className="block text-xs font-medium text-slate-700">
              會議地點
            </label>
            <input
              id="meeting-location"
              type="text"
              value={meeting.location}
              onChange={(e) => onUpdateMeeting({ ...meeting, location: e.target.value })}
              placeholder="市政大樓 301 會議室"
              className="mt-1.5 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="meeting-host" className="block text-xs font-medium text-slate-700">
              主持人
            </label>
            <input
              id="meeting-host"
              type="text"
              value={meeting.host}
              onChange={(e) => onUpdateMeeting({ ...meeting, host: e.target.value })}
              placeholder="林副秘書長 志明"
              className="mt-1.5 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="meeting-organizer" className="block text-xs font-medium text-slate-700">
              主辦單位
            </label>
            <input
              id="meeting-organizer"
              type="text"
              value={meeting.organizer}
              onChange={(e) => onUpdateMeeting({ ...meeting, organizer: e.target.value })}
              placeholder="資訊發展局 數位治理科"
              className="mt-1.5 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="meeting-notes" className="block text-xs font-medium text-slate-700">
              會議備註
            </label>
            <input
              id="meeting-notes"
              type="text"
              value={meeting.notes}
              onChange={(e) => onUpdateMeeting({ ...meeting, notes: e.target.value })}
              placeholder="選填備註事項"
              className="mt-1.5 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="meeting-catering"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700"
              >
                <Utensils className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                餐飲資訊
              </label>
              <InfoTip text="選填；填寫後會於手機簽到成功回執與櫃檯畫面顯示，未填寫且人員無餐點設定則自動隱藏。" />
            </div>
            <input
              id="meeting-catering"
              type="text"
              value={meeting.cateringInfo ?? ''}
              onChange={(e) =>
                onUpdateMeeting({ ...meeting, cateringInfo: e.target.value || undefined })
              }
              placeholder="例如：會後 12:00 於報到處領取便當與茶飲"
              className="mt-1.5 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>

          {isSuperAdmin && onUpdateMeetingDepartment && (
            <div className="sm:col-span-2 lg:col-span-3">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="meeting-department"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-900"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                  所屬單位（總管理員多單位隔離）
                </label>
                <InfoTip text="設定此會議歸屬的單位名稱（需與 SharePoint Departments 清單中的單位名稱一致）。該單位登入時只會看到歸屬於自己的會議。" />
              </div>
              <input
                id="meeting-department"
                type="text"
                list="available-departments-datalist"
                value={meetingDepartment ?? ''}
                onChange={(e) => onUpdateMeetingDepartment(e.target.value)}
                placeholder="例如：法務室、人資室、醫事課"
                className="mt-1.5 min-h-[42px] w-full rounded-lg border border-amber-300 bg-amber-50/40 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:bg-white focus:outline-none"
              />
              {availableDepartments.length > 0 && (
                <datalist id="available-departments-datalist">
                  {availableDepartments.map((dept) => (
                    <option key={dept} value={dept} />
                  ))}
                </datalist>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Section 1.5: Structured Meeting Agenda */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-1.5">
            <ListOrdered className="h-4.5 w-4.5 text-[#1e3a5f]" aria-hidden="true" />
            <h2 className="text-lg font-bold text-slate-900">會議議程</h2>
            <InfoTip text="結構化文字議程可供與會同仁免簽名直接預覽；亦可於下方文件區上傳「會議議程 PDF」供簽名後閱讀，或將單筆議程關聯至特定簡報／附件。" />
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-600 tabular-nums">
            共 {agendaItems.length} 項
          </span>
        </div>

        {/* Add Agenda Item Form */}
        <form
          onSubmit={handleAddAgendaItem}
          className="mt-4 grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-12"
        >
          <input
            type="text"
            value={newAgendaTime}
            onChange={(e) => setNewAgendaTime(e.target.value)}
            placeholder="時間段（如 14:00 - 14:20）"
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none sm:col-span-3"
          />
          <input
            type="text"
            required
            value={newAgendaTopic}
            onChange={(e) => setNewAgendaTopic(e.target.value)}
            placeholder="議程項目名稱 *"
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none sm:col-span-5"
          />
          <input
            type="text"
            value={newAgendaPresenter}
            onChange={(e) => setNewAgendaPresenter(e.target.value)}
            placeholder="報告人／單位（選填）"
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none sm:col-span-4"
          />
          <input
            type="text"
            value={newAgendaDesc}
            onChange={(e) => setNewAgendaDesc(e.target.value)}
            placeholder="議程摘要或備註（選填）"
            className={`min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none ${
              documents.length > 0 ? 'sm:col-span-6' : 'sm:col-span-10'
            }`}
          />
          {documents.length > 0 && (
            <select
              aria-label="關聯會議 PDF 文件"
              value={newAgendaDocId}
              onChange={(e) => setNewAgendaDocId(e.target.value)}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#1e3a5f] focus:outline-none sm:col-span-4"
            >
              <option value="">不關聯 PDF 文件</option>
              {documents.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  關聯：{doc.title}
                </option>
              ))}
            </select>
          )}
          <button
            type="submit"
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46] whitespace-nowrap sm:col-span-2"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            新增議程
          </button>
        </form>

        {/* Agenda List */}
        {agendaItems.length > 0 ? (
          <ol className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {agendaItems.map((item, idx) => {
              const isEditing = editingAgendaId === item.id;
              const linkedDoc = item.linkedDocId
                ? documents.find((d) => d.id === item.linkedDocId)
                : undefined;

              return (
                <li key={item.id} className="px-4 py-3">
                  {isEditing ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                      <input
                        type="text"
                        value={agendaDraft.time}
                        onChange={(e) => setAgendaDraft((d) => ({ ...d, time: e.target.value }))}
                        placeholder="時間段"
                        className="min-h-[36px] rounded border border-slate-300 px-2.5 py-1 text-xs sm:col-span-3"
                      />
                      <input
                        type="text"
                        value={agendaDraft.topic}
                        onChange={(e) => setAgendaDraft((d) => ({ ...d, topic: e.target.value }))}
                        placeholder="議程項目 *"
                        className="min-h-[36px] rounded border border-slate-300 px-2.5 py-1 text-xs sm:col-span-5"
                      />
                      <input
                        type="text"
                        value={agendaDraft.presenter}
                        onChange={(e) =>
                          setAgendaDraft((d) => ({ ...d, presenter: e.target.value }))
                        }
                        placeholder="報告人／單位"
                        className="min-h-[36px] rounded border border-slate-300 px-2.5 py-1 text-xs sm:col-span-4"
                      />
                      <input
                        type="text"
                        value={agendaDraft.description}
                        onChange={(e) =>
                          setAgendaDraft((d) => ({ ...d, description: e.target.value }))
                        }
                        placeholder="議程摘要或備註"
                        className="min-h-[36px] rounded border border-slate-300 px-2.5 py-1 text-xs sm:col-span-6"
                      />
                      <select
                        value={agendaDraft.linkedDocId}
                        onChange={(e) =>
                          setAgendaDraft((d) => ({ ...d, linkedDocId: e.target.value }))
                        }
                        className="min-h-[36px] rounded border border-slate-300 bg-white px-2.5 py-1 text-xs sm:col-span-4"
                      >
                        <option value="">不關聯 PDF 文件</option>
                        {documents.map((doc) => (
                          <option key={doc.id} value={doc.id}>
                            關聯：{doc.title}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center justify-end gap-1.5 sm:col-span-2">
                        <button
                          type="button"
                          onClick={saveEditAgenda}
                          className="min-h-[34px] rounded bg-[#1e3a5f] px-3 py-1 text-xs font-semibold text-white hover:bg-[#152a46]"
                        >
                          儲存
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingAgendaId(null)}
                          className="min-h-[34px] rounded border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1e3a5f]/10 font-mono text-xs font-bold text-[#1e3a5f] tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {item.time && (
                              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 tabular-nums">
                                {item.time}
                              </span>
                            )}
                            <p className="text-sm font-semibold text-slate-900">{item.topic}</p>
                            {item.presenter && (
                              <span className="text-xs text-slate-500">· {item.presenter}</span>
                            )}
                          </div>
                          {item.description && (
                            <p className="mt-1 text-xs leading-relaxed text-slate-600">
                              {item.description}
                            </p>
                          )}
                          {linkedDoc && (
                            <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-800">
                              <Paperclip className="h-3 w-3" aria-hidden="true" />
                              關聯文件：{linkedDoc.title}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveAgenda(idx, -1)}
                          aria-label={`上移議程 ${item.topic}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35"
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === agendaItems.length - 1}
                          onClick={() => handleMoveAgenda(idx, 1)}
                          aria-label={`下移議程 ${item.topic}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35"
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => startEditAgenda(item)}
                          className="min-h-[32px] rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          編輯
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAgenda(item.id)}
                          aria-label={`刪除議程 ${item.topic}`}
                          className="inline-flex min-h-[32px] items-center rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:border-red-200 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="mt-4 text-center text-xs text-slate-400">
            尚未建立文字議程；可於上方新增，或直接於下方上傳「會議議程 PDF」。
          </p>
        )}
      </section>

      {/* Section 2: Meeting PDF Documents & Anti-Download Access Policy */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-1.5">
            <h2 className="text-lg font-bold text-slate-900">會議文件管理</h2>
            <InfoTip text="會前上傳 PDF（上限 15 MB）；與會者手機簽到後可於期限內線上閱讀（純畫布渲染、禁下載列印、含個人浮水印，到期自動收回）。" />
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
              !docAccess.enabled
                ? 'bg-slate-100 text-slate-600'
                : isDocExpired
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-emerald-100 text-emerald-800'
            }`}
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            {!docAccess.enabled
              ? '目前關閉存取'
              : isDocExpired
                ? '已超過期限（自動鎖定）'
                : accessEndLabel
                  ? `開放閱讀至 ${accessEndLabel}`
                  : '開放閱讀中'}
          </span>
        </div>

        {/* Access Policy & Expiration Controls */}
        <div className="mt-5 grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-5">
            <label className="flex cursor-pointer items-start gap-2.5 text-xs">
              <input
                type="checkbox"
                checked={docAccess.enabled}
                onChange={(e) => onUpdateDocAccess({ ...docAccess, enabled: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1e3a5f] focus:ring-[#1e3a5f]"
              />
              <span>
                <span className="font-semibold text-slate-900">開放與會者簽到後線上閱讀</span>
                <span className="mt-0.5 block text-[11px] text-slate-500">
                  取消勾選可隨時立即撤銷所有手機端的文件閱讀權限。
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs">
              <input
                type="checkbox"
                checked={docAccess.watermarkEnabled}
                onChange={(e) =>
                  onUpdateDocAccess({ ...docAccess, watermarkEnabled: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1e3a5f] focus:ring-[#1e3a5f]"
              />
              <span>
                <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#1e3a5f]" aria-hidden="true" />
                  啟用個人防外流浮水印
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-500">
                  自動於每頁畫布疊加半透明「閱讀者姓名、單位與時間」浮水印。
                </span>
              </span>
            </label>
          </div>

          <div className="space-y-2.5 lg:col-span-7">
            <label
              htmlFor="doc-access-end"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-800"
            >
              <Clock className="h-3.5 w-3.5 text-[#1e3a5f]" aria-hidden="true" />
              文件存取截止時間（會議結束後自動收回存取權，可自訂）
            </label>
            <input
              id="doc-access-end"
              type="datetime-local"
              value={docAccess.accessEnd ?? ''}
              onChange={(e) => onUpdateDocAccess({ ...docAccess, accessEnd: e.target.value })}
              className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-[#1e3a5f] focus:outline-none sm:max-w-xs"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyQuickAccessPreset('meeting_end')}
                className="min-h-[30px] rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                套用會議結束時間
              </button>
              <button
                type="button"
                onClick={() => applyQuickAccessPreset('plus_30m')}
                className="min-h-[30px] rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                自現在起 +30 分鐘
              </button>
              <button
                type="button"
                onClick={() => applyQuickAccessPreset('plus_2h')}
                className="min-h-[30px] rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                自現在起 +2 小時
              </button>
              <button
                type="button"
                onClick={() => applyQuickAccessPreset('today_end')}
                className="min-h-[30px] rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                今日 23:59
              </button>
            </div>
          </div>
        </div>

        {/* PDF Upload Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingPdf(true);
          }}
          onDragLeave={() => setIsDraggingPdf(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingPdf(false);
            if (e.dataTransfer.files?.length) {
              void handlePdfUploadFiles(e.dataTransfer.files);
            }
          }}
          className={`mt-4 flex flex-col items-center justify-between gap-4 rounded-xl border border-dashed px-5 py-4 transition-colors lg:flex-row ${
            isDraggingPdf
              ? 'border-[#1e3a5f] bg-[#1e3a5f]/[0.04]'
              : 'border-slate-300 bg-slate-50/50'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#1e3a5f]">
              <FileText className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-900">
                拖曳 PDF（議程／投影片／附件）至此，或點擊上傳
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                僅限 `.pdf`（上限 15 MB），同步儲存於 SharePoint；與會者簽名後僅可線上閱讀，不可下載。
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {/* Upload Category Picker */}
            <div
              role="group"
              aria-label="選擇上傳檔案類型"
              className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1"
            >
              {(['slides', 'attachment', 'agenda'] as MeetingDocumentCategory[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setUploadCategory(cat)}
                  className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    uploadCategory === cat
                      ? 'bg-white text-[#1e3a5f] shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {DOCUMENT_CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>

            <input
              ref={pdfInputRef}
              type="file"
              accept=".pdf,application/pdf"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void handlePdfUploadFiles(e.target.files);
                }
              }}
            />
            <button
              type="button"
              disabled={isUploadingPdf}
              onClick={() => pdfInputRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46] disabled:opacity-60 whitespace-nowrap"
            >
              {isUploadingPdf ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {isUploadingPdf ? '上傳處理中…' : '選擇 PDF 上傳'}
            </button>
          </div>
        </div>

        {/* Uploaded PDF List */}
        {documents.length > 0 ? (
          <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {documents.map((doc) => {
              const cat: MeetingDocumentCategory = doc.category ?? 'attachment';
              const iconTone =
                cat === 'slides'
                  ? 'bg-indigo-50 text-indigo-700'
                  : cat === 'agenda'
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-red-50 text-red-700';
              return (
                <div
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${iconTone}`}
                    >
                      {cat === 'slides' ? (
                        <Presentation className="h-4 w-4" aria-hidden="true" />
                      ) : cat === 'agenda' ? (
                        <ListOrdered className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <FileText className="h-4 w-4" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{doc.title}</p>
                      <p className="mt-0.5 truncate text-xs text-slate-500 tabular-nums">
                        {doc.fileName}
                        {doc.fileSize > 0 ? ` · ${formatFileSize(doc.fileSize)}` : ''}
                        {doc.pageCount ? ` · ${doc.pageCount} 頁` : ''}
                        {doc.uploadedAt ? ` · 上傳於 ${doc.uploadedAt}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`${doc.title} 的文件類型`}
                      value={cat}
                      onChange={(e) =>
                        onUpdateDocumentCategory(doc.id, e.target.value as MeetingDocumentCategory)
                      }
                      className="min-h-[34px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 focus:border-[#1e3a5f] focus:bg-white focus:outline-none"
                    >
                      <option value="slides">簡報投影片</option>
                      <option value="attachment">會議附件</option>
                      <option value="agenda">會議議程 PDF</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => onPreviewDocument(doc)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      預覽
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteDocument(doc.id)}
                      aria-label={`刪除文件 ${doc.title}`}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:border-red-200 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      刪除
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="mt-4 text-center text-xs text-slate-400">
            此場會議尚未上傳任何 PDF 文件。
          </p>
        )}
      </section>

      {/* Section 3: Import Roster & Manage Attendees */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-1.5">
            <h2 className="text-lg font-bold text-slate-900">與會人員名單</h2>
            <InfoTip text="支援匯入 Excel（.xlsx）或 CSV（上限 10 MB，欄位：姓名、員工編號、單位、職稱、餐點），亦可批次貼上或行內編輯。" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadTemplate()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              下載 Excel 匯入範本
            </button>
            <button
              type="button"
              onClick={() => setShowBulkPaste((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {showBulkPaste ? '關閉文字貼上' : '批次貼上名單'}
            </button>
          </div>
        </div>

        {/* File Dropzone + Import Mode Switch */}
        <div className="mt-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFileProcess(file);
            }}
            className={`flex flex-1 flex-col items-center justify-between gap-4 rounded-xl border border-dashed px-5 py-4 transition-colors sm:flex-row ${
              isDragging
                ? 'border-[#1e3a5f] bg-slate-50'
                : 'border-slate-300 bg-slate-50/50'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600">
                <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-medium text-slate-900">
                  拖曳 Excel / CSV 檔案至此，或點擊選擇檔案匯入
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  使用範本檔可同時匯入「會議資訊」與「與會人員名冊」
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {/* Replace vs Append segmented switch */}
              <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
                <button
                  type="button"
                  onClick={() => setImportMode('replace')}
                  className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    importMode === 'replace'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  覆蓋現有名單
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode('append')}
                  className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    importMode === 'append'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  追加至後方
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileProcess(file);
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46] whitespace-nowrap shrink-0"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                選擇檔案
              </button>
            </div>
          </div>
        </div>

        {/* Optional Bulk Paste Area */}
        {showBulkPaste && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <label htmlFor="bulk-paste-input" className="block text-xs font-medium text-slate-700">
              批次貼上名單（每行一位，以逗號、斜線或 Tab 分隔：姓名, 員工編號, 單位, 職稱, 餐點）
            </label>
            <textarea
              id="bulk-paste-input"
              rows={5}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={`王小明, A01024, 資訊發展局, 資深工程師, 葷食\n林美華, A01088, 企劃處, 專員, 素食\n陳志強, 財務室`}
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
            />
            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkPaste(false)}
                className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleBulkImport()}
                className="min-h-[38px] rounded-lg bg-[#1e3a5f] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#152a46] whitespace-nowrap shrink-0"
              >
                確認匯入（{importMode === 'replace' ? '覆蓋' : '追加'}）
              </button>
            </div>
          </div>
        )}

        {/* Quick Single Attendee Add Form */}
        <datalist id="meal-preset-options">
          <option value="葷食" />
          <option value="素食" />
          <option value="不需用餐" />
        </datalist>

        <form
          onSubmit={handleManualAdd}
          className="mt-5 flex flex-col gap-2.5 border-t border-slate-200 pt-5 lg:flex-row lg:items-center"
        >
          <input
            type="text"
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="姓名 *"
            className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
          />
          <input
            type="text"
            value={newEmployeeId}
            onChange={(e) => setNewEmployeeId(e.target.value)}
            placeholder="員工編號（選填）"
            className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
          />
          <input
            type="text"
            required
            value={newUnit}
            onChange={(e) => setNewUnit(e.target.value)}
            placeholder="單位 *"
            className="min-h-[40px] flex-[1.2] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
          />
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="職稱（選填）"
            className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
          />
          <input
            type="text"
            list="meal-preset-options"
            value={newMeal}
            onChange={(e) => setNewMeal(e.target.value)}
            placeholder="餐點（葷食／素食／選填）"
            className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            新增人員
          </button>
        </form>

        {/* Live Meal Preference Count Summary */}
        {mealStats.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200/80 bg-amber-50/60 px-3.5 py-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-900">
              <Utensils className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
              餐點統計：
            </span>
            {mealStats.map((m) => (
              <span
                key={m.meal}
                className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-white px-2.5 py-0.5 font-medium text-slate-700 tabular-nums"
              >
                <span>{m.meal}</span>
                <strong className="font-mono text-amber-900">{m.total}</strong>
                <span className="text-[11px] text-slate-400">（已到 {m.attended}）</span>
              </span>
            ))}
          </div>
        )}

        {/* Roster Management Table */}
        <div
          tabIndex={0}
          role="region"
          aria-label="與會人員名冊管理表格"
          className="mt-5 overflow-x-auto rounded-lg border border-slate-200 focus-visible:outline-2 focus-visible:outline-[#1e3a5f]"
        >
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th scope="col" className="w-14 px-4 py-3 text-center">序號</th>
                <th scope="col" className="px-4 py-3">員工編號</th>
                <th scope="col" className="px-4 py-3">單位</th>
                <th scope="col" className="px-4 py-3">姓名</th>
                <th scope="col" className="px-4 py-3">職稱</th>
                <th scope="col" className="px-4 py-3">餐點</th>
                <th scope="col" className="px-4 py-3">報到狀態</th>
                <th scope="col" className="w-36 px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {attendees.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-sm text-slate-500">
                    目前名單為空，請上傳 Excel / CSV 檔案或於上方手動新增與會人員。
                  </td>
                </tr>
              ) : (
                attendees.map((att, index) => {
                  const isEditing = editingId === att.id;
                  return (
                    <tr key={att.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 text-center font-mono text-xs text-slate-400 tabular-nums">
                        {String(index + 1).padStart(2, '0')}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editDraft.employeeId}
                            onChange={(e) =>
                              setEditDraft((d) => ({ ...d, employeeId: e.target.value }))
                            }
                            placeholder="員工編號"
                            className="min-h-[34px] w-full min-w-[92px] rounded border border-slate-300 px-2.5 py-1 font-mono text-xs focus:border-[#1e3a5f] focus:outline-none"
                          />
                        ) : (
                          att.employeeId || '—'
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editDraft.unit}
                            onChange={(e) => setEditDraft((d) => ({ ...d, unit: e.target.value }))}
                            className="min-h-[34px] w-full rounded border border-slate-300 px-2.5 py-1 text-sm focus:border-[#1e3a5f] focus:outline-none"
                          />
                        ) : (
                          <span className="text-slate-700">{att.unit}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editDraft.name}
                            onChange={(e) => setEditDraft((d) => ({ ...d, name: e.target.value }))}
                            className="min-h-[34px] w-full rounded border border-slate-300 px-2.5 py-1 text-sm focus:border-[#1e3a5f] focus:outline-none"
                          />
                        ) : (
                          att.name
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-500">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editDraft.title}
                            onChange={(e) => setEditDraft((d) => ({ ...d, title: e.target.value }))}
                            className="min-h-[34px] w-full rounded border border-slate-300 px-2.5 py-1 text-sm focus:border-[#1e3a5f] focus:outline-none"
                          />
                        ) : (
                          att.title || '—'
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {isEditing ? (
                          <input
                            type="text"
                            list="meal-preset-options"
                            value={editDraft.mealPreference}
                            onChange={(e) =>
                              setEditDraft((d) => ({ ...d, mealPreference: e.target.value }))
                            }
                            placeholder="葷食／素食"
                            className="min-h-[34px] w-full min-w-[96px] rounded border border-slate-300 px-2.5 py-1 text-sm focus:border-[#1e3a5f] focus:outline-none"
                          />
                        ) : att.mealPreference ? (
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${
                              att.mealPreference.includes('素')
                                ? 'bg-emerald-50 text-emerald-800'
                                : att.mealPreference.includes('不需')
                                  ? 'bg-slate-100 text-slate-500'
                                  : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {att.mealPreference}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {(() => {
                          const st = getAttendeeStatus(att);
                          if (st === 'checked_in') {
                            return (
                              <span className="text-xs font-medium text-emerald-700 tabular-nums">
                                已報到 · {att.checkedInAt?.split(' ')[1]?.slice(0, 5) ?? ''}
                              </span>
                            );
                          }
                          if (st === 'leave') {
                            return (
                              <span className="text-xs font-medium text-blue-700">
                                請假{att.statusNote ? ` · ${att.statusNote}` : ''}
                              </span>
                            );
                          }
                          if (st === 'absent') {
                            return (
                              <span className="text-xs font-medium text-red-700">
                                未到{att.statusNote ? ` · ${att.statusNote}` : ''}
                              </span>
                            );
                          }
                          return <span className="text-xs text-slate-400">待報到</span>;
                        })()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={saveEdit}
                              className="text-xs font-semibold text-[#1e3a5f] hover:underline whitespace-nowrap"
                            >
                              儲存
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="text-xs text-slate-500 hover:underline whitespace-nowrap"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => startEdit(att)}
                              className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
                            >
                              編輯
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteAttendee(att.id)}
                              aria-label={`刪除 ${att.name}`}
                              className="text-slate-400 transition-colors hover:text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        open={confirmAction === 'clearSignatures'}
        title="確定要清除所有報到與簽名紀錄？"
        description="將保留目前的會議資訊與與會人員名單，但所有已簽名人員將重設為「未報到」狀態。"
        confirmLabel="清除全部簽名"
        destructive
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          onClearAllSignatures();
          setConfirmAction(null);
        }}
      />

      <ConfirmDialog
        open={confirmAction === 'resetSample'}
        title="還原預設示範資料？"
        description="目前的會議資訊與名單將被還原為系統預設之示範會議資料。"
        confirmLabel="確認還原"
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          onResetSampleData();
          setConfirmAction(null);
        }}
      />
    </div>
  );
}
