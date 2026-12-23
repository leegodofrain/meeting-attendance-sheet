import { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { MeetingRecord, TenantInfo } from '../types/meeting';
import { computeAttendanceStats } from '../utils/attendanceStats';
import { ConfirmDialog } from './ConfirmDialog';
import { InfoTip } from './InfoTip';

interface AdminDashboardViewProps {
  meetings: MeetingRecord[];
  activeMeetingId: string;
  tenantInfo?: TenantInfo | null;
  cloudEnabled: boolean;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  onOpenMeeting: (meetingId: string, targetTab: 'checkin' | 'setup' | 'export') => void;
  onCreateMeeting: () => void;
  onCloneMeeting: (source: MeetingRecord) => void;
  onToggleArchiveMeeting: (meetingId: string) => void;
  onDeleteMeeting: (meetingId: string) => void;
  onManualSync: () => void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

type StatusFilter = 'all' | 'active' | 'archived';
type DateRangeFilter = 'all' | 'this_month' | 'last_3_months' | 'this_year';
type SortOption = 'date_desc' | 'updated_desc' | 'rate_desc' | 'attended_desc';

function getTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function AdminDashboardView({
  meetings,
  activeMeetingId,
  tenantInfo = null,
  cloudEnabled,
  isSyncing,
  lastSyncedAt,
  onOpenMeeting,
  onCreateMeeting,
  onCloneMeeting,
  onToggleArchiveMeeting,
  onDeleteMeeting,
  onManualSync,
  onNotify,
}: AdminDashboardViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [departmentFilter, setDepartmentFilter] = useState<string>('ALL');
  const [dateRange, setDateRange] = useState<DateRangeFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [exportingPdfId, setExportingPdfId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<MeetingRecord | null>(null);

  const isSuperAdmin = tenantInfo?.role === 'super_admin';
  const availableDepartments = useMemo(() => {
    const set = new Set<string>();
    for (const m of meetings) {
      if (m.department?.trim()) set.add(m.department.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  }, [meetings]);

  const todayIso = useMemo(() => getTodayIso(), []);

  // Compute per-meeting stats once
  const enrichedMeetings = useMemo(() => {
    return meetings.map((m) => ({
      record: m,
      stats: computeAttendanceStats(m.attendees),
      isArchived: m.status === 'archived',
      docCount: m.documents?.length ?? 0,
    }));
  }, [meetings]);

  // System-wide aggregate KPIs (across all recorded meetings)
  const systemKpis = useMemo(() => {
    let activeCount = 0;
    let archivedCount = 0;
    let totalExpected = 0;
    let totalAttended = 0;
    let totalDocs = 0;

    for (const item of enrichedMeetings) {
      if (item.isArchived) archivedCount += 1;
      else activeCount += 1;
      totalExpected += item.stats.expected;
      totalAttended += item.stats.attended;
      totalDocs += item.docCount;
    }

    const avgRate =
      totalExpected > 0 ? Math.round((totalAttended / totalExpected) * 1000) / 10 : 0;

    return {
      totalMeetings: enrichedMeetings.length,
      activeCount,
      archivedCount,
      totalExpected,
      totalAttended,
      avgRate,
      totalDocs,
    };
  }, [enrichedMeetings]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = new Date();
    const thisYearPrefix = `${now.getFullYear()}-`;
    const thisMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const threeMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 3, now.getDate());
    const threeMonthsIso = `${threeMonthsAgo.getFullYear()}-${String(
      threeMonthsAgo.getMonth() + 1
    ).padStart(2, '0')}-${String(threeMonthsAgo.getDate()).padStart(2, '0')}`;

    const list = enrichedMeetings.filter(({ record, isArchived }) => {
      if (statusFilter === 'active' && isArchived) return false;
      if (statusFilter === 'archived' && !isArchived) return false;
      if (isSuperAdmin && departmentFilter !== 'ALL') {
        if ((record.department?.trim() || '法務室') !== departmentFilter) return false;
      }

      const dateStr = record.info.date || '';
      if (dateRange === 'this_month' && !dateStr.startsWith(thisMonthPrefix)) return false;
      if (dateRange === 'this_year' && !dateStr.startsWith(thisYearPrefix)) return false;
      if (dateRange === 'last_3_months' && (!dateStr || dateStr < threeMonthsIso)) return false;

      if (!q) return true;
      return (
        record.info.title.toLowerCase().includes(q) ||
        record.info.organizer.toLowerCase().includes(q) ||
        (record.department ?? '').toLowerCase().includes(q) ||
        record.info.host.toLowerCase().includes(q) ||
        record.info.location.toLowerCase().includes(q) ||
        record.id.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortBy === 'date_desc') {
        return (b.record.info.date || '').localeCompare(a.record.info.date || '');
      }
      if (sortBy === 'updated_desc') {
        const ta = a.record.updatedAt || a.record.createdAt || a.record.info.date || '';
        const tb = b.record.updatedAt || b.record.createdAt || b.record.info.date || '';
        return tb.localeCompare(ta);
      }
      if (sortBy === 'rate_desc') {
        return b.stats.rate - a.stats.rate || b.stats.attended - a.stats.attended;
      }
      return b.stats.attended - a.stats.attended;
    });

    return list;
  }, [enrichedMeetings, statusFilter, isSuperAdmin, departmentFilter, dateRange, searchQuery, sortBy]);

  const handleExportSinglePdf = async (item: (typeof enrichedMeetings)[number]) => {
    setExportingPdfId(item.record.id);
    try {
      const { generateAttendancePDF } = await import('../utils/pdfUtils');
      await generateAttendancePDF(item.record.info, item.record.attendees, item.stats);
      onNotify(`已下載「${item.record.info.title || '未命名會議'}」PDF 簽到冊`);
    } catch {
      onNotify('產生 PDF 時發生錯誤，請稍後再試', 'error');
    } finally {
      setExportingPdfId(null);
    }
  };

  const handleExportSingleExcel = async (item: (typeof enrichedMeetings)[number]) => {
    try {
      const { exportAttendanceExcel } = await import('../utils/excelUtils');
      await exportAttendanceExcel(item.record.info, item.record.attendees, item.stats);
      onNotify(`已匯出「${item.record.info.title || '未命名會議'}」Excel 清單`);
    } catch {
      onNotify('匯出 Excel 時發生錯誤', 'error');
    }
  };

  const handleExportAllExcel = async () => {
    const targetRecords = filteredItems.map((i) => i.record);
    if (targetRecords.length === 0) {
      onNotify('目前篩選條件下無會議紀錄可匯出', 'error');
      return;
    }
    try {
      const { exportAllMeetingsSummaryExcel } = await import('../utils/excelUtils');
      await exportAllMeetingsSummaryExcel(targetRecords);
      onNotify(`已匯出全系統會議紀錄總表（共 ${targetRecords.length} 場會議）`);
    } catch {
      onNotify('匯出全系統總表失敗，請稍後再試', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Global KPI Summary */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-4 border-b border-slate-200 p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-bold text-slate-900">全系統會議紀錄</h1>
            <InfoTip text="完整紀錄所有會議與出席統計；已結束會議可封存以隱藏於日常選單，並隨時調閱或匯出年度總表。" />
            {cloudEnabled && lastSyncedAt && (
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                更新於 {lastSyncedAt}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {cloudEnabled && (
              <button
                type="button"
                onClick={onManualSync}
                disabled={isSyncing}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                立即同步
              </button>
            )}

            <button
              type="button"
              onClick={onCreateMeeting}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              新建會議
            </button>

            <button
              type="button"
              onClick={() => void handleExportAllExcel()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46] whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              匯出全系統總表 Excel（{filteredItems.length} 場）
            </button>
          </div>
        </div>

        {/* 5-Column System KPI Strip */}
        <div className="grid grid-cols-2 divide-y divide-slate-200 sm:grid-cols-5 sm:divide-x sm:divide-y-0">
          <div className="px-5 py-4">
            <p className="text-xs font-medium text-slate-500">累計總會議場次</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {systemKpis.totalMeetings}
              <span className="ml-1 font-sans text-xs font-normal text-slate-400">場</span>
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
              啟用 {systemKpis.activeCount} · 封存 {systemKpis.archivedCount}
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-xs font-medium text-slate-500">累計應到人次</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {systemKpis.totalExpected}
              <span className="ml-1 font-sans text-xs font-normal text-slate-400">人</span>
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-xs font-medium text-slate-500">累計實到人次</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
              {systemKpis.totalAttended}
              <span className="ml-1 font-sans text-xs font-normal text-slate-400">人</span>
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-xs font-medium text-slate-500">整體平均出席率</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-[#1e3a5f] tabular-nums">
              {systemKpis.avgRate.toFixed(1)}
              <span className="ml-0.5 font-sans text-sm font-medium text-slate-500">%</span>
            </p>
          </div>
          <div className="col-span-2 px-5 py-4 sm:col-span-1">
            <p className="text-xs font-medium text-slate-500">累計線上會議文件</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {systemKpis.totalDocs}
              <span className="ml-1 font-sans text-xs font-normal text-slate-400">份</span>
            </p>
          </div>
        </div>
      </section>

      {/* Filter & Meetings Table */}
      <section className="rounded-xl border border-slate-200 bg-white">
        {/* Search & Filter Controls */}
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜尋會議名稱、主辦單位、主持人、地點或代碼…"
              className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-8 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1e3a5f] focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="清除搜尋"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Status segmented pills */}
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'all', label: `全部 (${systemKpis.totalMeetings})` },
                  { id: 'active', label: `啟用 (${systemKpis.activeCount})` },
                  { id: 'archived', label: `已封存 (${systemKpis.archivedCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {isSuperAdmin && availableDepartments.length > 0 && (
              <select
                aria-label="篩選單位"
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
                className="min-h-[38px] rounded-lg border border-amber-300 bg-amber-50/50 px-3 py-1.5 text-xs font-semibold text-amber-950 focus:border-[#1e3a5f] focus:outline-none"
              >
                <option value="ALL">全部單位（{availableDepartments.length}）</option>
                {availableDepartments.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="篩選日期區間"
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as DateRangeFilter)}
              className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-[#1e3a5f] focus:outline-none"
            >
              <option value="all">全部期間</option>
              <option value="this_month">本月會議</option>
              <option value="last_3_months">近三個月</option>
              <option value="this_year">今年度</option>
            </select>

            <select
              aria-label="排序方式"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-[#1e3a5f] focus:outline-none"
            >
              <option value="date_desc">依會議日期（新到舊）</option>
              <option value="updated_desc">依最後異動（新到舊）</option>
              <option value="rate_desc">依出席率（高到低）</option>
              <option value="attended_desc">依實到人數（高到低）</option>
            </select>
          </div>
        </div>

        {/* History Table */}
        <div
          tabIndex={0}
          role="region"
          aria-label="全系統會議歷史紀錄表格"
          className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-[#1e3a5f]"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <th scope="col" className="px-4 py-3">狀態</th>
                <th scope="col" className="px-4 py-3">會議日期與名稱</th>
                <th scope="col" className="px-4 py-3">主辦單位 / 主持人</th>
                <th scope="col" className="px-4 py-3">出席統計</th>
                <th scope="col" className="px-4 py-3 text-center">文件</th>
                <th scope="col" className="px-4 py-3">紀錄時間</th>
                <th scope="col" className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-14 text-center text-sm text-slate-500">
                    查無符合條件的會議紀錄
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const { record, stats, isArchived, docCount } = item;
                  const isPast = Boolean(record.info.date && record.info.date < todayIso);
                  const isCurrent = record.id === activeMeetingId;

                  return (
                    <tr
                      key={record.id}
                      className={`transition-colors hover:bg-slate-50/80 ${
                        isCurrent ? 'bg-[#1e3a5f]/[0.03]' : ''
                      }`}
                    >
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        {isArchived ? (
                          <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                            已封存
                          </span>
                        ) : isPast ? (
                          <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                            已結束
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                            啟用中
                          </span>
                        )}
                      </td>

                      <td className="max-w-[290px] px-4 py-3.5 align-top">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11px] font-medium text-slate-500 tabular-nums">
                            {record.info.date || '未填日期'}
                          </span>
                          {record.info.time && (
                            <span className="text-[11px] text-slate-400">· {record.info.time}</span>
                          )}
                          {isCurrent && (
                            <span className="rounded bg-[#1e3a5f]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#1e3a5f]">
                              目前檢視
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenMeeting(record.id, 'checkin')}
                          className="mt-1 text-left text-sm font-bold text-slate-900 hover:text-[#1e3a5f] hover:underline"
                        >
                          {record.info.title || '未命名會議'}
                        </button>
                        <p className="mt-0.5 truncate text-[11px] text-slate-400">
                          {record.info.location ? `${record.info.location} · ` : ''}
                          <span className="font-mono">{record.id}</span>
                        </p>
                      </td>

                      <td className="px-4 py-3.5 align-top text-slate-700">
                        <p className="font-medium">{record.info.organizer || '—'}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {record.info.host ? `主持：${record.info.host}` : '—'}
                        </p>
                      </td>

                      <td className="min-w-[165px] px-4 py-3.5 align-top">
                        <div className="flex items-baseline justify-between gap-2 tabular-nums">
                          <span className="font-mono font-semibold text-slate-900">
                            {stats.attended} / {stats.expected} 人
                          </span>
                          <span className="font-mono font-bold text-[#1e3a5f]">
                            {stats.rate.toFixed(1)}%
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full origin-left rounded-full bg-[#1e3a5f]"
                            style={{
                              transform: `scaleX(${
                                stats.expected > 0 ? stats.attended / stats.expected : 0
                              })`,
                            }}
                          />
                        </div>
                        <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                          請假 {stats.leave} · 未到 {stats.absent}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 text-center align-top tabular-nums">
                        {docCount > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                            <FileText className="h-3 w-3" aria-hidden="true" />
                            {docCount}
                          </span>
                        ) : (
                          <span className="text-slate-300">0</span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                        <p>建：{record.createdAt ? record.createdAt.slice(0, 16) : '—'}</p>
                        <p className="mt-0.5 text-slate-400">
                          改：{record.updatedAt ? record.updatedAt.slice(0, 16) : '—'}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 text-right align-top whitespace-nowrap">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenMeeting(record.id, 'checkin')}
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1e3a5f] hover:bg-slate-50"
                          >
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            開啟
                          </button>

                          <button
                            type="button"
                            onClick={() => onOpenMeeting(record.id, 'setup')}
                            title="設定此會議"
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                          >
                            <Settings className="h-3 w-3" aria-hidden="true" />
                            設定
                          </button>

                          <button
                            type="button"
                            onClick={() => onCloneMeeting(record)}
                            title="複製此會議資訊與名單建立新場次"
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            複製
                          </button>

                          <button
                            type="button"
                            disabled={exportingPdfId === record.id}
                            onClick={() => void handleExportSinglePdf(item)}
                            title="下載此場 PDF 簽到冊"
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            <Download className="h-3 w-3" aria-hidden="true" />
                            {exportingPdfId === record.id ? '…' : 'PDF'}
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleExportSingleExcel(item)}
                            title="匯出此場 Excel 清單"
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50"
                          >
                            <FileSpreadsheet className="h-3 w-3" aria-hidden="true" />
                            Excel
                          </button>

                          <button
                            type="button"
                            onClick={() => onToggleArchiveMeeting(record.id)}
                            title={isArchived ? '還原為啟用中' : '封存（保留於後臺紀錄，從日常選單隱藏）'}
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                          >
                            {isArchived ? (
                              <>
                                <ArchiveRestore className="h-3 w-3" aria-hidden="true" />
                                還原
                              </>
                            ) : (
                              <>
                                <Archive className="h-3 w-3" aria-hidden="true" />
                                封存
                              </>
                            )}
                          </button>

                          {meetings.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setPendingDelete(record)}
                              aria-label={`永久刪除 ${record.info.title}`}
                              title="永久刪除此會議"
                              className="inline-flex min-h-[30px] items-center justify-center rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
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
        open={Boolean(pendingDelete)}
        title="確定要永久刪除這場會議紀錄？"
        description={
          pendingDelete
            ? `即將永久刪除「${pendingDelete.info.title || '未命名會議'}」及其 ${pendingDelete.attendees.length} 筆報到紀錄，此動作無法復原。若僅想隱藏於日常選單，建議改用「封存」。`
            : ''
        }
        confirmLabel="永久刪除"
        destructive
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) {
            onDeleteMeeting(pendingDelete.id);
          }
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
