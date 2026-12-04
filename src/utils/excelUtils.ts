import * as XLSX from 'xlsx';
import {
  getAttendeeStatus,
  type AttendanceStats,
  type Attendee,
  type MeetingInfo,
  type MeetingRecord,
  type UnitAttendanceStat,
} from '../types/meeting';

export interface ParsedImportResult {
  meeting?: Partial<MeetingInfo>;
  attendees: Array<{ name: string; unit: string; title?: string }>;
}

const NAME_KEYS = ['姓名', '名字', '與會人員', '人員姓名', '報到人', 'name', 'fullname', 'attendee'];
const UNIT_KEYS = ['單位', '所屬單位', '部門', '機關', '公司', '機構', 'unit', 'department', 'organization', 'org', 'company'];
const TITLE_KEYS = ['職稱', '職位', '頭銜', 'title', 'role', 'position'];

function normalizeKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '');
}

function findColumnValue(row: Record<string, unknown>, candidates: string[]): string {
  const entries = Object.entries(row);
  for (const candidate of candidates) {
    const target = normalizeKey(candidate);
    const match = entries.find(([k]) => normalizeKey(k) === target || normalizeKey(k).includes(target));
    if (match && match[1] !== undefined && match[1] !== null) {
      const val = String(match[1]).trim();
      if (val) return val;
    }
  }
  return '';
}

function parseMeetingSheet(sheet: XLSX.WorkSheet): Partial<MeetingInfo> {
  const rows = XLSX.utils.sheet_to_json<Array<string | number>>(sheet, {
    header: 1,
    defval: '',
  });
  const meeting: Partial<MeetingInfo> = {};

  const fieldMap: Array<[keyof MeetingInfo, string[]]> = [
    ['title', ['會議名稱', '名稱', '主題', 'title', 'meeting']],
    ['date', ['會議日期', '日期', 'date']],
    ['time', ['會議時間', '時間', 'time']],
    ['location', ['會議地點', '地點', '場地', 'location', 'venue']],
    ['host', ['主持人', '主席', 'host', 'chair']],
    ['organizer', ['主辦單位', '承辦單位', 'organizer']],
    ['notes', ['備註', '說明', '議程備註', 'notes', 'note']],
  ];

  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const label = normalizeKey(String(row[0] ?? ''));
    const value = String(row[1] ?? '').trim();
    if (!label || !value) continue;

    for (const [field, keywords] of fieldMap) {
      if (keywords.some((kw) => label.includes(normalizeKey(kw)))) {
        meeting[field] = value;
        break;
      }
    }
  }

  return meeting;
}

function parseAttendeeSheet(sheet: XLSX.WorkSheet): Array<{ name: string; unit: string; title?: string }> {
  const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
  });

  const parsed: Array<{ name: string; unit: string; title?: string }> = [];

  for (const row of jsonRows) {
    const name = findColumnValue(row, NAME_KEYS);
    const unit = findColumnValue(row, UNIT_KEYS);
    const title = findColumnValue(row, TITLE_KEYS);
    if (name) {
      parsed.push({
        name,
        unit: unit || '未填寫單位',
        title: title || undefined,
      });
    }
  }

  // Fallback: headerless 2-column sheet (Col 0 = Name or Unit, Col 1 = Unit)
  if (parsed.length === 0) {
    const rawRows = XLSX.utils.sheet_to_json<Array<string | number>>(sheet, {
      header: 1,
      defval: '',
    });
    for (const row of rawRows) {
      if (!Array.isArray(row)) continue;
      const col0 = String(row[0] ?? '').trim();
      const col1 = String(row[1] ?? '').trim();
      const col2 = String(row[2] ?? '').trim();
      if (!col0) continue;
      const lower0 = normalizeKey(col0);
      if (NAME_KEYS.includes(lower0) || UNIT_KEYS.includes(lower0) || lower0 === '序號' || lower0 === '編號') {
        continue;
      }
      parsed.push({
        name: col0,
        unit: col1 || '未填寫單位',
        title: col2 || undefined,
      });
    }
  }

  return parsed;
}

export async function parseImportFile(file: File): Promise<ParsedImportResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  let meeting: Partial<MeetingInfo> | undefined;
  let attendees: Array<{ name: string; unit: string; title?: string }> = [];

  // Check if there's an explicit meeting info sheet
  const meetingSheetName = workbook.SheetNames.find((s) =>
    s.includes('會議') || normalizeKey(s).includes('meeting') || normalizeKey(s).includes('info')
  );
  if (meetingSheetName && workbook.SheetNames.length > 1) {
    const parsedMeeting = parseMeetingSheet(workbook.Sheets[meetingSheetName]);
    if (Object.keys(parsedMeeting).length > 0) {
      meeting = parsedMeeting;
    }
  }

  // Look for attendee sheet
  const attendeeSheetName =
    workbook.SheetNames.find(
      (s) =>
        s !== meetingSheetName &&
        (s.includes('人員') || s.includes('名冊') || s.includes('名單') || normalizeKey(s).includes('attendee'))
    ) ||
    workbook.SheetNames.find((s) => s !== meetingSheetName) ||
    workbook.SheetNames[0];

  if (attendeeSheetName) {
    attendees = parseAttendeeSheet(workbook.Sheets[attendeeSheetName]);
  }

  return { meeting, attendees };
}

export function parseBulkText(text: string): Array<{ name: string; unit: string; title?: string }> {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const result: Array<{ name: string; unit: string; title?: string }> = [];

  for (const line of lines) {
    const parts = line
      .split(/[\t,，/|]+/)
      .map((p) => p.trim())
      .filter(Boolean);

    if (parts.length === 0) continue;

    // Skip header line if user pasted table headers
    const firstLower = normalizeKey(parts[0]);
    if (
      (NAME_KEYS.includes(firstLower) || firstLower === '序號') &&
      parts.length >= 2 &&
      UNIT_KEYS.includes(normalizeKey(parts[1]))
    ) {
      continue;
    }

    const name = parts[0];
    const unit = parts[1] || '未填寫單位';
    const title = parts[2] || undefined;

    result.push({ name, unit, title });
  }

  return result;
}

export function computeAttendanceStats(attendees: Attendee[]): AttendanceStats {
  const expected = attendees.length;
  let attended = 0;
  let leave = 0;
  let markedAbsent = 0;

  for (const a of attendees) {
    const st = getAttendeeStatus(a);
    if (st === 'checked_in') attended += 1;
    else if (st === 'leave') leave += 1;
    else if (st === 'absent') markedAbsent += 1;
  }

  const absent = expected - attended - leave;
  const rate = expected > 0 ? Math.round((attended / expected) * 1000) / 10 : 0;
  return { expected, attended, leave, absent, markedAbsent, rate };
}

export function computeUnitStats(attendees: Attendee[]): UnitAttendanceStat[] {
  const map = new Map<string, { expected: number; attended: number; leave: number }>();

  for (const person of attendees) {
    const unit = person.unit.trim() || '未填寫單位';
    const current = map.get(unit) ?? { expected: 0, attended: 0, leave: 0 };
    current.expected += 1;
    const st = getAttendeeStatus(person);
    if (st === 'checked_in') {
      current.attended += 1;
    } else if (st === 'leave') {
      current.leave += 1;
    }
    map.set(unit, current);
  }

  return Array.from(map.entries())
    .map(([unit, data]) => ({
      unit,
      expected: data.expected,
      attended: data.attended,
      leave: data.leave,
      absent: data.expected - data.attended - data.leave,
      rate: data.expected > 0 ? Math.round((data.attended / data.expected) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.expected - a.expected || a.unit.localeCompare(b.unit, 'zh-Hant'));
}

export function downloadImportTemplate(): void {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Meeting Info
  const meetingRows = [
    ['項目', '內容'],
    ['會議名稱', '2026 年度專案進度檢討會議'],
    ['會議日期', '2026-11-24'],
    ['會議時間', '14:00 - 16:00'],
    ['會議地點', '總部大樓 502 會議室'],
    ['主持人', '陳總經理 建宏'],
    ['主辦單位', '專案管理辦公室'],
    ['備註', '請於會議前 15 分鐘完成現場手寫簽到。'],
  ];
  const wsMeeting = XLSX.utils.aoa_to_sheet(meetingRows);
  wsMeeting['!cols'] = [{ wch: 16 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, wsMeeting, '會議資訊');

  // Sheet 2: Attendee Roster
  const attendeeRows = [
    ['姓名', '單位', '職稱'],
    ['王小明', '資訊部', '資深工程師'],
    ['林美華', '企劃部', '專案經理'],
    ['陳志強', '行政處', '專員'],
    ['張雅雯', '財務處', '襄理'],
  ];
  const wsAttendees = XLSX.utils.aoa_to_sheet(attendeeRows);
  wsAttendees['!cols'] = [{ wch: 14 }, { wch: 24 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(wb, wsAttendees, '與會人員名冊');

  XLSX.writeFile(wb, '會議簽到匯入範本.xlsx');
}

function sanitizeFilename(raw: string): string {
  return (raw.trim() || '會議簽到').replace(/[\\/:*?"<>|]/g, '_');
}

export function exportAttendanceExcel(
  meeting: MeetingInfo,
  attendees: Attendee[],
  stats: AttendanceStats
): void {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Flat Attendance List for easy archiving / sorting / filtering
  const rosterHeader = ['序號', '單位', '姓名', '職稱', '報到狀態', '報到／異動時間', '簽名狀態', '備註'];
  const statusLabelMap = {
    checked_in: '已報到',
    leave: '請假',
    absent: '未到',
    pending: '未報到',
  } as const;

  const rosterData = attendees.map((a, index) => {
    const st = getAttendeeStatus(a);
    const notesParts: string[] = [];
    if (a.statusNote) notesParts.push(a.statusNote);
    if (a.isWalkIn) notesParts.push('現場補登');

    return [
      index + 1,
      a.unit,
      a.name,
      a.title ?? '',
      statusLabelMap[st],
      a.checkedInAt ?? '',
      st === 'checked_in' && a.signatureDataUrl
        ? '已完成手寫簽名'
        : st === 'leave'
        ? '請假免簽'
        : st === 'absent'
        ? '標記未到'
        : '未簽名',
      notesParts.join('；'),
    ];
  });

  const wsRoster = XLSX.utils.aoa_to_sheet([rosterHeader, ...rosterData]);
  wsRoster['!cols'] = [
    { wch: 8 },
    { wch: 24 },
    { wch: 14 },
    { wch: 18 },
    { wch: 12 },
    { wch: 22 },
    { wch: 16 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, wsRoster, '報到名冊');

  // Sheet 2: Meeting Info + Overall Stats + Per-Unit Breakdown
  const unitStats = computeUnitStats(attendees);
  const nowStr = new Date().toLocaleString('zh-TW', { hour12: false });

  const summaryRows: Array<Array<string | number>> = [
    ['會議資訊'],
    ['會議名稱', meeting.title],
    ['會議日期', meeting.date],
    ['會議時間', meeting.time],
    ['會議地點', meeting.location],
    ['主持人', meeting.host],
    ['主辦單位', meeting.organizer],
    ['會議備註', meeting.notes],
    ['匯出時間', nowStr],
    [],
    ['出席率統計摘要'],
    ['應到人數', '實到人數', '請假人數', '未到人數', '出席率'],
    [stats.expected, stats.attended, stats.leave, stats.absent, `${stats.rate.toFixed(1)}%`],
    [],
    ['各單位出席統計'],
    ['單位名稱', '應到人數', '實到人數', '請假人數', '未到人數', '出席率'],
    ...unitStats.map((u) => [
      u.unit,
      u.expected,
      u.attended,
      u.leave,
      u.absent,
      `${u.rate.toFixed(1)}%`,
    ]),
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 24 },
    { wch: 40 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, '會議與出席摘要');

  const datePart = meeting.date ? `_${meeting.date}` : '';
  const filename = `${sanitizeFilename(meeting.title)}${datePart}_報到清單.xlsx`;
  XLSX.writeFile(wb, filename);
}

/**
 * Exports a system-wide summary Excel workbook of all meetings recorded in the system
 * (for Admin Dashboard reporting and annual usage tracking).
 */
export function exportAllMeetingsSummaryExcel(meetings: MeetingRecord[]): void {
  const wb = XLSX.utils.book_new();
  const nowStr = new Date().toLocaleString('zh-TW', { hour12: false });

  let totalExpected = 0;
  let totalAttended = 0;
  let totalLeave = 0;
  let totalAbsent = 0;
  let activeCount = 0;
  let archivedCount = 0;
  let totalDocs = 0;

  const organizerMap = new Map<
    string,
    { meetings: number; expected: number; attended: number }
  >();

  const header = [
    '序號',
    '狀態',
    '會議日期',
    '會議時間',
    '會議名稱',
    '主辦單位',
    '主持人',
    '會議地點',
    '應到人數',
    '實到人數',
    '請假人數',
    '未到人數',
    '出席率',
    '文件份數',
    '建立時間',
    '最後異動時間',
    '會議代碼',
  ];

  const rows = meetings.map((m, idx) => {
    const st = computeAttendanceStats(m.attendees);
    const isArchived = m.status === 'archived';
    if (isArchived) archivedCount += 1;
    else activeCount += 1;

    totalExpected += st.expected;
    totalAttended += st.attended;
    totalLeave += st.leave;
    totalAbsent += st.absent;
    const docCount = m.documents?.length ?? 0;
    totalDocs += docCount;

    const orgKey = m.info.organizer.trim() || '未填寫主辦單位';
    const orgStat = organizerMap.get(orgKey) ?? { meetings: 0, expected: 0, attended: 0 };
    orgStat.meetings += 1;
    orgStat.expected += st.expected;
    orgStat.attended += st.attended;
    organizerMap.set(orgKey, orgStat);

    return [
      idx + 1,
      isArchived ? '已封存' : '進行中／啟用',
      m.info.date || '',
      m.info.time || '',
      m.info.title || '未命名會議',
      m.info.organizer || '',
      m.info.host || '',
      m.info.location || '',
      st.expected,
      st.attended,
      st.leave,
      st.absent,
      `${st.rate.toFixed(1)}%`,
      docCount,
      m.createdAt || '',
      m.updatedAt || '',
      m.id,
    ];
  });

  const wsList = XLSX.utils.aoa_to_sheet([header, ...rows]);
  wsList['!cols'] = [
    { wch: 7 },
    { wch: 14 },
    { wch: 13 },
    { wch: 16 },
    { wch: 36 },
    { wch: 22 },
    { wch: 16 },
    { wch: 22 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 20 },
    { wch: 20 },
    { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(wb, wsList, '全系統會議紀錄');

  const overallRate =
    totalExpected > 0 ? Math.round((totalAttended / totalExpected) * 1000) / 10 : 0;

  const organizerRows = Array.from(organizerMap.entries())
    .sort((a, b) => b[1].meetings - a[1].meetings || a[0].localeCompare(b[0], 'zh-Hant'))
    .map(([org, data]) => {
      const rate =
        data.expected > 0 ? Math.round((data.attended / data.expected) * 1000) / 10 : 0;
      return [org, data.meetings, data.expected, data.attended, `${rate.toFixed(1)}%`];
    });

  const summaryRows: Array<Array<string | number>> = [
    ['會簽通 — 全系統使用統計總覽'],
    ['匯出時間', nowStr],
    [],
    ['項目', '統計數值'],
    ['累計總會議場次', meetings.length],
    ['啟用／進行中場次', activeCount],
    ['已封存歷史場次', archivedCount],
    ['累計總應到人次', totalExpected],
    ['累計總實到人次', totalAttended],
    ['累計請假人次', totalLeave],
    ['累計未到人次', totalAbsent],
    ['全系統平均出席率', `${overallRate.toFixed(1)}%`],
    ['累計上傳會議文件數', totalDocs],
    [],
    ['各主辦單位使用統計'],
    ['主辦單位', '會議場次', '累計應到', '累計實到', '平均出席率'],
    ...organizerRows,
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 26 },
    { wch: 22 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, '使用統計摘要');

  const today = new Date();
  const dateTag = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
    today.getDate()
  ).padStart(2, '0')}`;
  XLSX.writeFile(wb, `會簽通_全系統會議紀錄總表_${dateTag}.xlsx`);
}
