import ExcelJS from 'exceljs';
import {
  getAttendeeStatus,
  type AttendanceStats,
  type Attendee,
  type MeetingInfo,
  type MeetingRecord,
} from '../types/meeting';
import { computeAttendanceStats, computeMealStats, computeUnitStats } from './attendanceStats';

export { computeAttendanceStats, computeMealStats, computeUnitStats };

export interface ParsedImportResult {
  meeting?: Partial<MeetingInfo>;
  attendees: Array<{
    name: string;
    employeeId?: string;
    unit: string;
    title?: string;
    mealPreference?: string;
  }>;
}

const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const FORMULA_PREFIX_RE = /^[\s]*[=+\-@\t\r]/;

const NAME_KEYS = ['姓名', '名字', '與會人員', '人員姓名', '報到人', 'name', 'fullname', 'attendee'];
const EMP_ID_KEYS = ['員工編號', '員編', '工號', '人事編號', 'employeeid', 'empid', 'empno', 'staffid', 'badge'];
const UNIT_KEYS = ['單位', '所屬單位', '部門', '機關', '公司', '機構', 'unit', 'department', 'organization', 'org', 'company'];
const TITLE_KEYS = ['職稱', '職位', '頭銜', 'title', 'role', 'position'];
const MEAL_KEYS = ['餐點', '餐飲', '飲食', '便當', '葷素', '用餐', '飲食需求', '餐點需求', 'meal', 'diet', 'catering', 'food'];

/**
 * Prevents Excel / CSV Formula Injection (DDE, HYPERLINK, macro payloads)
 * by prefixing user-supplied text starting with =, +, -, @, tab, or CR with a single quote.
 */
export function sanitizeExcelCell(value: string | number | undefined | null): string | number {
  if (typeof value === 'number') return value;
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (!str) return '';
  if (FORMULA_PREFIX_RE.test(str)) {
    return `'${str}`;
  }
  return str;
}

function normalizeKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '');
}

function extractCellText(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (val instanceof Date) {
    const yyyy = val.getFullYear();
    const mm = String(val.getMonth() + 1).padStart(2, '0');
    const dd = String(val.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((part) => part.text ?? '').join('').trim();
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim();
    }
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return extractCellText(val.result as ExcelJS.CellValue);
    }
  }
  return '';
}

function worksheetToRows(sheet: ExcelJS.Worksheet): string[][] {
  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const values: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      values[colNumber - 1] = extractCellText(cell.value);
    });
    for (let i = 0; i < values.length; i += 1) {
      if (values[i] === undefined) values[i] = '';
    }
    if (values.some((v) => v !== '')) {
      rows.push(values);
    }
  });
  return rows;
}

/**
 * RFC 4180 compliant CSV parser supporting UTF-8 BOM, quoted fields, and embedded commas/newlines.
 */
function parseCsvTextToRows(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell !== '')) rows.push(row);
  }

  return rows;
}

function findColumnIndex(headers: string[], candidates: string[]): number {
  for (const candidate of candidates) {
    const target = normalizeKey(candidate);
    const idx = headers.findIndex((h) => {
      const norm = normalizeKey(h);
      return norm === target || norm.includes(target);
    });
    if (idx >= 0) return idx;
  }
  return -1;
}

function parseMeetingRows(rows: string[][]): Partial<MeetingInfo> {
  const meeting: Partial<MeetingInfo> = {};

  const fieldMap: Array<[Exclude<keyof MeetingInfo, 'agenda'>, string[]]> = [
    ['title', ['會議名稱', '名稱', '主題', 'title', 'meeting']],
    ['date', ['會議日期', '日期', 'date']],
    ['time', ['會議時間', '時間', 'time']],
    ['location', ['會議地點', '地點', '場地', 'location', 'venue']],
    ['host', ['主持人', '主席', 'host', 'chair']],
    ['organizer', ['主辦單位', '承辦單位', 'organizer']],
    ['cateringInfo', ['餐飲資訊', '餐飲說明', '供餐資訊', '供餐說明', '餐飲', 'catering']],
    ['notes', ['備註', '說明', '議程備註', 'notes', 'note']],
  ];

  for (const row of rows) {
    if (row.length < 2) continue;
    const label = normalizeKey(row[0] ?? '');
    const value = (row[1] ?? '').trim();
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

function parseAttendeeRows(
  rows: string[][]
): Array<{
  name: string;
  employeeId?: string;
  unit: string;
  title?: string;
  mealPreference?: string;
}> {
  if (rows.length === 0) return [];

  const parsed: Array<{
    name: string;
    employeeId?: string;
    unit: string;
    title?: string;
    mealPreference?: string;
  }> = [];
  const headerRow = rows[0];
  const nameIdx = findColumnIndex(headerRow, NAME_KEYS);
  const empIdIdx = findColumnIndex(headerRow, EMP_ID_KEYS);
  const unitIdx = findColumnIndex(headerRow, UNIT_KEYS);
  const titleIdx = findColumnIndex(headerRow, TITLE_KEYS);
  const mealIdx = findColumnIndex(headerRow, MEAL_KEYS);

  if (nameIdx >= 0) {
    for (let i = 1; i < rows.length; i += 1) {
      const row = rows[i];
      const name = (row[nameIdx] ?? '').trim();
      const employeeId = empIdIdx >= 0 ? (row[empIdIdx] ?? '').trim() : '';
      const unit = unitIdx >= 0 ? (row[unitIdx] ?? '').trim() : '';
      const title = titleIdx >= 0 ? (row[titleIdx] ?? '').trim() : '';
      const mealPreference = mealIdx >= 0 ? (row[mealIdx] ?? '').trim() : '';
      if (name) {
        parsed.push({
          name,
          employeeId: employeeId || undefined,
          unit: unit || '未填寫單位',
          title: title || undefined,
          mealPreference: mealPreference || undefined,
        });
      }
    }
    return parsed;
  }

  // Fallback: headerless sheet (supports 5 cols: Name, EmployeeId, Unit, Title, Meal; or 2~4 cols: Name, Unit, Title, Meal)
  for (const row of rows) {
    const col0 = (row[0] ?? '').trim();
    const col1 = (row[1] ?? '').trim();
    const col2 = (row[2] ?? '').trim();
    const col3 = (row[3] ?? '').trim();
    const col4 = (row[4] ?? '').trim();
    if (!col0) continue;
    const lower0 = normalizeKey(col0);
    if (
      NAME_KEYS.includes(lower0) ||
      UNIT_KEYS.includes(lower0) ||
      EMP_ID_KEYS.includes(lower0) ||
      lower0 === '序號' ||
      lower0 === '編號'
    ) {
      continue;
    }
    if (col4 || (col3 && /^[A-Za-z0-9_-]{2,20}$/.test(col1))) {
      parsed.push({
        name: col0,
        employeeId: col1 || undefined,
        unit: col2 || '未填寫單位',
        title: col3 || undefined,
        mealPreference: col4 || undefined,
      });
    } else {
      parsed.push({
        name: col0,
        unit: col1 || '未填寫單位',
        title: col2 || undefined,
        mealPreference: col3 || undefined,
      });
    }
  }

  return parsed;
}

export async function parseImportFile(file: File): Promise<ParsedImportResult> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error('檔案超過 10 MB 上限，請精簡檔案後再匯入。');
  }

  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.xls') && !lowerName.endsWith('.xlsx')) {
    throw new Error('基於資安考量，本系統已停止支援舊版 .xls 格式，請先另存為 .xlsx 或 .csv 後再匯入。');
  }

  if (lowerName.endsWith('.csv')) {
    const text = await file.text();
    const rows = parseCsvTextToRows(text);
    return { attendees: parseAttendeeRows(rows) };
  }

  if (!lowerName.endsWith('.xlsx')) {
    throw new Error('不支援的檔案格式，請上傳 .xlsx 或 .csv 檔案。');
  }

  const buffer = await file.arrayBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const sheets = workbook.worksheets;
  if (sheets.length === 0) {
    return { attendees: [] };
  }

  let meeting: Partial<MeetingInfo> | undefined;
  let attendees: Array<{
    name: string;
    employeeId?: string;
    unit: string;
    title?: string;
    mealPreference?: string;
  }> = [];

  // Check if there's an explicit meeting info sheet
  const meetingSheet = sheets.find(
    (s) =>
      s.name.includes('會議') ||
      normalizeKey(s.name).includes('meeting') ||
      normalizeKey(s.name).includes('info')
  );
  if (meetingSheet && sheets.length > 1) {
    const parsedMeeting = parseMeetingRows(worksheetToRows(meetingSheet));
    if (Object.keys(parsedMeeting).length > 0) {
      meeting = parsedMeeting;
    }
  }

  // Look for attendee sheet
  const attendeeSheet =
    sheets.find(
      (s) =>
        s !== meetingSheet &&
        (s.name.includes('人員') ||
          s.name.includes('名冊') ||
          s.name.includes('名單') ||
          normalizeKey(s.name).includes('attendee'))
    ) ||
    sheets.find((s) => s !== meetingSheet) ||
    sheets[0];

  if (attendeeSheet) {
    attendees = parseAttendeeRows(worksheetToRows(attendeeSheet));
  }

  return { meeting, attendees };
}

export function parseBulkText(
  text: string
): Array<{
  name: string;
  employeeId?: string;
  unit: string;
  title?: string;
  mealPreference?: string;
}> {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const result: Array<{
    name: string;
    employeeId?: string;
    unit: string;
    title?: string;
    mealPreference?: string;
  }> = [];

  for (const line of lines) {
    const parts = line
      .split(/[\t,，/|]+/)
      .map((p) => p.trim())
      .filter(Boolean);

    if (parts.length === 0) continue;

    // Skip header line if user pasted table headers
    const firstLower = normalizeKey(parts[0]);
    const secondLower = parts[1] ? normalizeKey(parts[1]) : '';
    if (
      (NAME_KEYS.includes(firstLower) || firstLower === '序號') &&
      parts.length >= 2 &&
      (UNIT_KEYS.includes(secondLower) || EMP_ID_KEYS.includes(secondLower))
    ) {
      continue;
    }

    // Support both "姓名, 員工編號, 單位, 職稱, 餐點" and legacy "姓名, 單位, 職稱, 餐點"
    if (parts.length >= 5 || (parts.length >= 3 && /^[A-Za-z0-9_-]{2,20}$/.test(parts[1]))) {
      result.push({
        name: parts[0],
        employeeId: parts[1] || undefined,
        unit: parts[2] || '未填寫單位',
        title: parts[3] || undefined,
        mealPreference: parts[4] || undefined,
      });
    } else {
      result.push({
        name: parts[0],
        unit: parts[1] || '未填寫單位',
        title: parts[2] || undefined,
        mealPreference: parts[3] || undefined,
      });
    }
  }

  return result;
}

function appendSanitizedRows(
  sheet: ExcelJS.Worksheet,
  rows: Array<Array<string | number | undefined | null>>,
  colWidths: number[],
  boldRowIndices: number[] = [1]
): void {
  for (const row of rows) {
    sheet.addRow(row.map((cell) => sanitizeExcelCell(cell)));
  }
  sheet.columns = colWidths.map((width) => ({ width }));
  for (const rowIdx of boldRowIndices) {
    const r = sheet.getRow(rowIdx);
    if (r) {
      r.font = { bold: true };
    }
  }
}

async function downloadWorkbook(wb: ExcelJS.Workbook, filename: string): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function downloadImportTemplate(): Promise<void> {
  const wb = new ExcelJS.Workbook();

  // Sheet 1: Meeting Info
  const wsMeeting = wb.addWorksheet('會議資訊');
  appendSanitizedRows(
    wsMeeting,
    [
      ['項目', '內容'],
      ['會議名稱', '2026 年度專案進度檢討會議'],
      ['會議日期', '2026-11-24'],
      ['會議時間', '14:00 - 16:00'],
      ['會議地點', '總部大樓 502 會議室'],
      ['主持人', '陳總經理 建宏'],
      ['主辦單位', '專案管理辦公室'],
      ['備註', '請於會議前 15 分鐘完成現場手寫簽到。'],
      ['餐飲資訊', '會後 12:00 於報到處領取便當與茶飲。'],
    ],
    [16, 48]
  );

  // Sheet 2: Attendee Roster
  const wsAttendees = wb.addWorksheet('與會人員名冊');
  appendSanitizedRows(
    wsAttendees,
    [
      ['姓名', '員工編號', '單位', '職稱', '餐點'],
      ['王小明', 'A01024', '資訊部', '資深工程師', '葷食'],
      ['林美華', 'A01088', '企劃部', '專案經理', '素食'],
      ['陳志強', 'A01105', '行政處', '專員', '葷食'],
      ['張雅雯', 'A01210', '財務處', '襄理', '不需用餐'],
    ],
    [14, 14, 24, 18, 14]
  );

  await downloadWorkbook(wb, '會議簽到匯入範本.xlsx');
}

function sanitizeFilename(raw: string): string {
  return (raw.trim() || '會議簽到').replace(/[\\/:*?"<>|]/g, '_');
}

export async function exportAttendanceExcel(
  meeting: MeetingInfo,
  attendees: Attendee[],
  stats: AttendanceStats
): Promise<void> {
  const wb = new ExcelJS.Workbook();

  // Sheet 1: Flat Attendance List for easy archiving / sorting / filtering
  const rosterHeader = ['序號', '員工編號', '單位', '姓名', '職稱', '餐點', '報到狀態', '報到／異動時間', '簽名狀態', '備註'];
  const statusLabelMap = {
    checked_in: '已報到',
    leave: '請假',
    absent: '未到',
    pending: '未報到',
  } as const;

  const rosterData = attendees.map((a, index) => {
    const st = getAttendeeStatus(a);
    const hasProxy = st === 'checked_in' && Boolean(a.proxyName?.trim());
    const notesParts: string[] = [];
    if (hasProxy) {
      notesParts.push(
        a.proxyTitle?.trim()
          ? `代理人：${a.proxyName?.trim()}（${a.proxyTitle.trim()}）`
          : `代理人：${a.proxyName?.trim()}`
      );
    }
    if (a.statusNote) notesParts.push(a.statusNote);
    if (a.isWalkIn) notesParts.push('現場補登');

    return [
      index + 1,
      a.employeeId ?? '',
      a.unit,
      a.name,
      a.title ?? '',
      a.mealPreference ?? '',
      hasProxy ? '已報到（代理）' : statusLabelMap[st],
      a.checkedInAt ?? '',
      st === 'checked_in' && a.signatureDataUrl
        ? hasProxy
          ? '代理人已完成手寫簽名'
          : '已完成手寫簽名'
        : st === 'leave'
        ? '請假免簽'
        : st === 'absent'
        ? '標記未到'
        : '未簽名',
      notesParts.join('；'),
    ];
  });

  const wsRoster = wb.addWorksheet('報到名冊');
  appendSanitizedRows(
    wsRoster,
    [rosterHeader, ...rosterData],
    [8, 14, 24, 14, 18, 12, 14, 22, 18, 24]
  );

  // Sheet 2: Meeting Info + Overall Stats + Per-Unit Breakdown + Meal Stats
  const unitStats = computeUnitStats(attendees);
  const mealStats = computeMealStats(attendees);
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
    ['餐飲資訊', meeting.cateringInfo ?? ''],
    ['匯出時間', nowStr],
    [],
    ['出席率統計摘要'],
    ['應到人數', '實到人數', '其中代理人數', '請假人數', '未到人數', '出席率'],
    [
      stats.expected,
      stats.attended,
      stats.proxyCount,
      stats.leave,
      stats.absent,
      `${stats.rate.toFixed(1)}%`,
    ],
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

  const boldSummaryRows = [1, 12, 13, 16, 17];
  if (mealStats.length > 0) {
    summaryRows.push([]);
    const mealSectionRow = summaryRows.length + 1;
    summaryRows.push(['餐飲份數統計']);
    summaryRows.push(['餐點項目', '名單總計', '已報到實領']);
    boldSummaryRows.push(mealSectionRow, mealSectionRow + 1);
    for (const m of mealStats) {
      summaryRows.push([m.meal, m.total, m.attended]);
    }
  }

  const wsSummary = wb.addWorksheet('會議與出席摘要');
  appendSanitizedRows(wsSummary, summaryRows, [24, 40, 14, 12, 12, 12], boldSummaryRows);

  const datePart = meeting.date ? `_${meeting.date}` : '';
  const filename = `${sanitizeFilename(meeting.title)}${datePart}_報到清單.xlsx`;
  await downloadWorkbook(wb, filename);
}

/**
 * Exports a system-wide summary Excel workbook of all meetings recorded in the system
 * (for Admin Dashboard reporting and annual usage tracking).
 */
export async function exportAllMeetingsSummaryExcel(meetings: MeetingRecord[]): Promise<void> {
  const wb = new ExcelJS.Workbook();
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

  const wsList = wb.addWorksheet('全系統會議紀錄');
  appendSanitizedRows(
    wsList,
    [header, ...rows],
    [7, 14, 13, 16, 36, 22, 16, 22, 10, 10, 10, 10, 10, 10, 20, 20, 24]
  );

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
    ['玄墨議錄 — 全系統使用統計總覽'],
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

  const wsSummary = wb.addWorksheet('使用統計摘要');
  appendSanitizedRows(wsSummary, summaryRows, [26, 22, 12, 12, 14], [1, 4, 15, 16]);

  const today = new Date();
  const dateTag = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
    today.getDate()
  ).padStart(2, '0')}`;
  await downloadWorkbook(wb, `玄墨議錄_全系統會議紀錄總表_${dateTag}.xlsx`);
}
