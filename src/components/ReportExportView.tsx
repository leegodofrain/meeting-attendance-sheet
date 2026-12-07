import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer, Utensils } from 'lucide-react';
import {
  getAttendeeStatus,
  type AttendanceStats,
  type Attendee,
  type MeetingInfo,
} from '../types/meeting';
import { computeMealStats, computeUnitStats } from '../utils/attendanceStats';
import { InfoTip } from './InfoTip';

interface ReportExportViewProps {
  meeting: MeetingInfo;
  attendees: Attendee[];
  stats: AttendanceStats;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

export function ReportExportView({
  meeting,
  attendees,
  stats,
  onNotify,
}: ReportExportViewProps) {
  const [onlyCheckedIn, setOnlyCheckedIn] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const unitStats = useMemo(() => computeUnitStats(attendees), [attendees]);
  const mealStats = useMemo(() => computeMealStats(attendees), [attendees]);

  const previewRows = useMemo(
    () =>
      onlyCheckedIn
        ? attendees.filter((a) => getAttendeeStatus(a) === 'checked_in')
        : attendees,
    [attendees, onlyCheckedIn]
  );

  const handleDownloadPdf = async () => {
    setIsExportingPdf(true);
    try {
      const { generateAttendancePDF } = await import('../utils/pdfUtils');
      await generateAttendancePDF(meeting, attendees, stats, { onlyCheckedIn });
      onNotify('PDF 簽到冊已產生並開始下載', 'success');
    } catch {
      onNotify('產生 PDF 時發生錯誤，請稍後再試。', 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDownloadExcel = async () => {
    try {
      const { exportAttendanceExcel } = await import('../utils/excelUtils');
      await exportAttendanceExcel(meeting, attendees, stats);
      onNotify('Excel 報到清單已匯出歸檔', 'success');
    } catch {
      onNotify('匯出 Excel 時發生錯誤，請稍後再試。', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Export Action Toolbar */}
      <section className="no-print flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-1.5">
          <h1 className="text-lg font-bold text-slate-900">報表預覽與匯出</h1>
          <InfoTip text="預覽正式 A4 簽到冊內容，支援直接列印、下載含手寫簽名 PDF 及匯出多工作表 Excel 歸檔清單。" />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Scope Toggle */}
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setOnlyCheckedIn(false)}
              className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                !onlyCheckedIn
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              全部名冊 ({attendees.length})
            </button>
            <button
              type="button"
              onClick={() => setOnlyCheckedIn(true)}
              className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                onlyCheckedIn
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              僅已報到 ({stats.attended})
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleDownloadExcel()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            匯出 Excel (.xlsx)
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Printer className="h-4 w-4 text-slate-600" aria-hidden="true" />
            直接列印
          </button>

          <button
            type="button"
            onClick={() => void handleDownloadPdf()}
            disabled={isExportingPdf}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {isExportingPdf ? '產生 PDF 中…' : '下載 PDF 簽到冊'}
          </button>
        </div>
      </section>

      {/* Per-Unit Attendance Summary */}
      <section className="no-print rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-baseline justify-between gap-4 border-b border-slate-200 pb-3">
          <h2 className="text-sm font-semibold text-slate-900">各單位出席統計</h2>
          <span className="text-xs text-slate-500 tabular-nums">
            共 {unitStats.length} 個單位 · 總出席率 {stats.rate.toFixed(1)}%
          </span>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="各單位出席統計表格"
          className="mt-3 overflow-x-auto focus-visible:outline-2 focus-visible:outline-[#1e3a5f]"
        >
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                <th scope="col" className="py-2.5 pr-4">單位名稱</th>
                <th scope="col" className="px-4 py-2.5 text-right">應到</th>
                <th scope="col" className="px-4 py-2.5 text-right">實到</th>
                <th scope="col" className="px-4 py-2.5 text-right">請假</th>
                <th scope="col" className="px-4 py-2.5 text-right">未到</th>
                <th scope="col" className="py-2.5 pl-4 text-right">出席率</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {unitStats.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-xs text-slate-400">
                    尚無單位統計資料
                  </td>
                </tr>
              ) : (
                unitStats.map((u) => (
                  <tr key={u.unit}>
                    <td className="py-2.5 pr-4 font-medium text-slate-800">{u.unit}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                      {u.expected}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-emerald-700 tabular-nums">
                      {u.attended}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-blue-700 tabular-nums">
                      {u.leave}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-amber-700 tabular-nums">
                      {u.absent}
                    </td>
                    <td className="py-2.5 pl-4 text-right font-mono font-semibold text-[#1e3a5f] tabular-nums">
                      {u.rate.toFixed(1)}%
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Catering & Meal Preference Breakdown */}
      {(mealStats.length > 0 || meeting.cateringInfo?.trim()) && (
        <section className="no-print rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-slate-200 pb-3">
            <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Utensils className="h-4 w-4 text-amber-600" aria-hidden="true" />
              餐飲份數統計
            </h2>
            {meeting.cateringInfo?.trim() && (
              <span className="text-xs text-slate-500">{meeting.cateringInfo.trim()}</span>
            )}
          </div>

          {mealStats.length > 0 && (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {mealStats.map((m) => (
                <div
                  key={m.meal}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3"
                >
                  <p className="text-xs font-medium text-slate-500">{m.meal}</p>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                      {m.total}
                    </span>
                    <span className="text-xs text-emerald-700 tabular-nums">
                      已報到 {m.attended} 份
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Formal A4 Document Preview Sheet */}
      <section className="print-only-sheet mx-auto max-w-[920px] rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-10">
        {/* Executive Navy Top Rule */}
        <div className="h-1.5 w-full bg-[#1e3a5f]" />

        <div className="mt-5">
          <p className="text-xs font-semibold tracking-wider text-slate-500">會議簽到冊</p>
          <h2 className="mt-1 text-xl font-bold text-slate-900 sm:text-2xl [text-wrap:balance]">
            {meeting.title || '未命名會議'}
          </h2>
        </div>

        {/* Meeting Metadata Grid */}
        <div className="mt-5 grid grid-cols-1 border-t border-l border-slate-300 text-xs sm:grid-cols-2">
          {[
            ['會議日期', meeting.date || '—'],
            ['會議時間', meeting.time || '—'],
            ['會議地點', meeting.location || '—'],
            ['主持人', meeting.host || '—'],
            ['主辦單位', meeting.organizer || '—'],
            ['會議備註', meeting.notes || '—'],
          ].map(([label, val]) => (
            <div key={label} className="flex border-r border-b border-slate-300">
              <div className="w-24 shrink-0 border-r border-slate-300 bg-slate-50 px-3 py-2 font-semibold text-slate-600">
                {label}
              </div>
              <div className="flex-1 px-3 py-2 text-slate-900">{val}</div>
            </div>
          ))}
        </div>

        {/* Attendance Summary Bar */}
        <div className="mt-4 grid grid-cols-2 border border-slate-300 bg-slate-50/70 sm:grid-cols-5 sm:divide-x sm:divide-slate-300">
          <div className="px-3 py-3 text-center">
            <p className="text-[11px] font-medium text-slate-500">應到人數</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
              {stats.expected} 人
            </p>
          </div>
          <div className="px-3 py-3 text-center">
            <p className="text-[11px] font-medium text-slate-500">
              實到人數{stats.proxyCount > 0 ? `（含代理 ${stats.proxyCount}）` : ''}
            </p>
            <p className="mt-0.5 font-mono text-lg font-bold text-emerald-700 tabular-nums">
              {stats.attended} 人
            </p>
          </div>
          <div className="px-3 py-3 text-center">
            <p className="text-[11px] font-medium text-slate-500">請假人數</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-blue-700 tabular-nums">
              {stats.leave} 人
            </p>
          </div>
          <div className="px-3 py-3 text-center">
            <p className="text-[11px] font-medium text-slate-500">未到人數</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-amber-700 tabular-nums">
              {stats.absent} 人
            </p>
          </div>
          <div className="col-span-2 px-3 py-3 text-center sm:col-span-1">
            <p className="text-[11px] font-medium text-slate-500">出席率</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-[#1e3a5f] tabular-nums">
              {stats.rate.toFixed(1)}%
            </p>
          </div>
        </div>

        {/* Roster & Signature Table */}
        <div className="mt-6">
          <h3 className="text-sm font-semibold text-slate-900">與會人員名冊及簽名欄</h3>
          <div
            tabIndex={0}
            role="region"
            aria-label="與會人員名冊及簽名表格"
            className="mt-2.5 overflow-x-auto focus-visible:outline-2 focus-visible:outline-[#1e3a5f]"
          >
            <table className="w-full border-collapse border border-slate-300 text-left text-sm">
              <thead>
                <tr className="bg-slate-100 text-xs font-semibold text-slate-800">
                  <th scope="col" className="w-14 border border-slate-300 px-3 py-2.5 text-center">序號</th>
                  <th scope="col" className="w-44 border border-slate-300 px-3 py-2.5">單位</th>
                  <th scope="col" className="w-36 border border-slate-300 px-3 py-2.5">姓名 / 職稱</th>
                  <th scope="col" className="w-32 border border-slate-300 px-3 py-2.5 text-center">報到時間</th>
                  <th scope="col" className="min-w-[180px] border border-slate-300 px-3 py-2.5 text-center">
                    手寫簽名
                  </th>
                </tr>
              </thead>
              <tbody>
                {previewRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="border border-slate-300 px-4 py-10 text-center text-xs text-slate-500"
                    >
                      目前無符合篩選條件的與會人員資料
                    </td>
                  </tr>
                ) : (
                  previewRows.map((person, idx) => {
                    const st = getAttendeeStatus(person);
                    return (
                      <tr key={person.id} className="even:bg-slate-50/40">
                        <td className="border border-slate-300 px-3 py-2 text-center font-mono text-xs text-slate-500 tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-xs text-slate-800">
                          {person.unit}
                        </td>
                        <td className="border border-slate-300 px-3 py-2">
                          <div className="flex flex-wrap items-baseline gap-x-1.5">
                            <span className="text-sm font-semibold text-slate-900">
                              {person.name}
                            </span>
                            {person.employeeId && (
                              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                                {person.employeeId}
                              </span>
                            )}
                          </div>
                          {person.title && (
                            <div className="text-[11px] text-slate-500">{person.title}</div>
                          )}
                          {st === 'checked_in' && person.proxyName && (
                            <div className="mt-0.5 text-[11px] font-medium text-indigo-700">
                              代理：{person.proxyName}
                              {person.proxyTitle ? `（${person.proxyTitle}）` : ''}
                            </div>
                          )}
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-center">
                          {st === 'checked_in' ? (
                            <div>
                              <div
                                className={`text-xs font-semibold ${
                                  person.proxyName ? 'text-indigo-700' : 'text-emerald-700'
                                }`}
                              >
                                {person.proxyName ? '代理報到' : '已報到'}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                {person.checkedInAt?.split(' ')[1] ?? person.checkedInAt}
                              </div>
                            </div>
                          ) : st === 'leave' ? (
                            <div>
                              <div className="text-xs font-semibold text-blue-700">請假</div>
                              {person.checkedInAt && (
                                <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                  {person.checkedInAt.split(' ')[1] ?? person.checkedInAt}
                                </div>
                              )}
                            </div>
                          ) : st === 'absent' ? (
                            <div>
                              <div className="text-xs font-semibold text-red-700">未到</div>
                              {person.checkedInAt && (
                                <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                  {person.checkedInAt.split(' ')[1] ?? person.checkedInAt}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">未報到</span>
                          )}
                        </td>
                        <td className="h-[64px] border border-slate-300 px-3 py-1.5 text-center">
                          {st === 'checked_in' && person.signatureDataUrl ? (
                            <img
                              src={person.signatureDataUrl}
                              alt={`${person.name} 手寫簽名`}
                              className="mx-auto max-h-[50px] max-w-[200px] object-contain"
                            />
                          ) : st === 'leave' ? (
                            <span className="text-xs font-medium text-blue-700">
                              {person.statusNote ? `請假（${person.statusNote}）` : '請假'}
                            </span>
                          ) : st === 'absent' ? (
                            <span className="text-xs font-medium text-red-700">
                              {person.statusNote ? `未到（${person.statusNote}）` : '未到'}
                            </span>
                          ) : (
                            <div className="mx-auto mt-6 w-3/4 border-b border-slate-200" />
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
