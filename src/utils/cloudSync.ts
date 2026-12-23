import {
  getAttendeeStatus,
  type AgendaItem,
  type AttendanceStatus,
  type Attendee,
  type CloudSyncConfig,
  type MeetingDocAccessPolicy,
  type MeetingDocument,
  type MeetingDocumentCategory,
  type MeetingInfo,
  type MeetingRecord,
  type TenantInfo,
} from '../types/meeting';
import { base64ToArrayBuffer, getEffectiveDocAccessPolicy } from './docStorage';

/**
 * 預設讀取／寫入 Power Automate 流程 HTTP URL 常數。
 * 優先讀取環境變數（.env 或 GitHub Actions Secrets），若未設定則使用下方常數。
 * 請將公司正式的 Power Automate HTTP Trigger URL 填入下方常數或 .env 檔案。
 */
const FALLBACK_READ_FLOW_URL = '';
const FALLBACK_WRITE_FLOW_URL = '';

export const DEFAULT_READ_FLOW_URL = (
  import.meta.env.VITE_READ_FLOW_URL?.trim() || FALLBACK_READ_FLOW_URL
).trim();

export const DEFAULT_WRITE_FLOW_URL = (
  import.meta.env.VITE_WRITE_FLOW_URL?.trim() || FALLBACK_WRITE_FLOW_URL
).trim();

/**
 * 選填：獨立的「管理模式／後臺管理」通行碼（由 .env 或 GitHub Secrets 的 VITE_ADMIN_PASSCODE 注入）。
 * 若未設定（空字串），系統自動沿用雲端連線之「公司通行碼」。
 */
export const DEFAULT_ADMIN_PASSCODE = (import.meta.env.VITE_ADMIN_PASSCODE ?? '').trim();

export function hasDedicatedAdminPasscode(): boolean {
  return DEFAULT_ADMIN_PASSCODE.length > 0;
}

export function getExpectedAdminPasscode(config: CloudSyncConfig): string {
  if (DEFAULT_ADMIN_PASSCODE) return DEFAULT_ADMIN_PASSCODE;
  return config.passcode.trim();
}

export const DEFAULT_CLOUD_CONFIG: CloudSyncConfig = {
  enabled: false,
  readUrl: '',
  writeUrl: '',
  passcode: '',
  pollIntervalSec: 10,
};

export class CloudAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CloudAuthError';
  }
}

export class CloudDocExpiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CloudDocExpiredError';
  }
}

export class CloudNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CloudNetworkError';
  }
}

export function isRetryableCloudError(err: unknown): boolean {
  if (err instanceof CloudNetworkError) return true;
  if (err instanceof TypeError) return true; // Browser fetch network / DNS failure
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return false;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15000
): Promise<Response> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new CloudNetworkError('目前網路已斷線，已暫存於本機等候恢復連線後補傳。');
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new CloudNetworkError('雲端連線逾時，已暫存於本機等候自動補傳。');
    }
    throw new CloudNetworkError('無法連線至雲端，已暫存於本機等候恢復連線後補傳。');
  } finally {
    window.clearTimeout(timer);
  }
}

const ALLOWED_FLOW_HOST_SUFFIXES = [
  '.logic.azure.com',
  '.powerplatform.com',
  '.flow.microsoft.com',
];

const CATERING_NOTE_MARKER = '\n---CATERING---\n';
const AGENDA_NOTE_MARKER = '\n---AGENDA---\n';

function normalizeDocCategory(raw: string): MeetingDocumentCategory {
  const s = raw.trim().toLowerCase();
  if (s === 'agenda' || s === '議程' || s === '會議議程') return 'agenda';
  if (s === 'slides' || s === 'slide' || s === '簡報' || s === '投影片' || s === '簡報投影片') {
    return 'slides';
  }
  return 'attachment';
}

function parseAgendaJson(raw: string): AgendaItem[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) return [];
    const items: AgendaItem[] = [];
    for (let i = 0; i < parsed.length; i += 1) {
      const entry = parsed[i];
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const topic = typeof obj.topic === 'string' ? obj.topic.trim() : '';
      if (!topic) continue;
      const id =
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `ag-${i + 1}-${Math.random().toString(36).slice(2, 6)}`;
      items.push({
        id,
        time: typeof obj.time === 'string' && obj.time.trim() ? obj.time.trim() : undefined,
        topic,
        presenter:
          typeof obj.presenter === 'string' && obj.presenter.trim()
            ? obj.presenter.trim()
            : undefined,
        description:
          typeof obj.description === 'string' && obj.description.trim()
            ? obj.description.trim()
            : undefined,
        linkedDocId:
          typeof obj.linkedDocId === 'string' && obj.linkedDocId.trim()
            ? obj.linkedDocId.trim()
            : undefined,
      });
    }
    return items;
  } catch {
    return [];
  }
}

function serializeAgendaJson(agenda?: AgendaItem[]): string {
  if (!agenda || agenda.length === 0) return '';
  const cleaned = agenda
    .filter((item) => item.topic.trim().length > 0)
    .map((item) => ({
      id: item.id,
      ...(item.time?.trim() ? { time: item.time.trim() } : {}),
      topic: item.topic.trim(),
      ...(item.presenter?.trim() ? { presenter: item.presenter.trim() } : {}),
      ...(item.description?.trim() ? { description: item.description.trim() } : {}),
      ...(item.linkedDocId?.trim() ? { linkedDocId: item.linkedDocId.trim() } : {}),
    }));
  return cleaned.length > 0 ? JSON.stringify(cleaned) : '';
}

/**
 * Validates that a Power Automate flow URL uses HTTPS and points to an allowed
 * Microsoft Power Automate / Azure Logic Apps domain (or matches a build-time default).
 * Prevents credential exfiltration to arbitrary third-party endpoints.
 */
export function validateFlowUrl(rawUrl: string): { ok: true } | { ok: false; reason: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, reason: '流程網址不可為空。' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: '流程網址格式不正確，請提供完整的 https:// 網址。' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: '基於資安考量，流程網址必須使用加密的 https:// 協定。' };
  }
  const host = parsed.hostname.toLowerCase();
  const isOfficialDomain = ALLOWED_FLOW_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
  const isBuildTimeDefault =
    (DEFAULT_READ_FLOW_URL !== '' && trimmed === DEFAULT_READ_FLOW_URL) ||
    (DEFAULT_WRITE_FLOW_URL !== '' && trimmed === DEFAULT_WRITE_FLOW_URL);

  if (!isOfficialDomain && !isBuildTimeDefault) {
    return {
      ok: false,
      reason:
        '流程網址主機不在允許的 Microsoft Power Automate 網域白名單內（須為 *.logic.azure.com 或 *.powerplatform.com）。',
    };
  }
  return { ok: true };
}

function assertValidFlowUrl(url: string, label: string): void {
  const check = validateFlowUrl(url);
  if (!check.ok) {
    throw new Error(`${label}驗證失敗：${check.reason}`);
  }
}

export function getEffectiveReadUrl(config: CloudSyncConfig): string {
  return config.readUrl.trim() || DEFAULT_READ_FLOW_URL;
}

export function getEffectiveWriteUrl(config: CloudSyncConfig): string {
  return config.writeUrl.trim() || DEFAULT_WRITE_FLOW_URL;
}

export function hasEffectiveFlowUrls(config: CloudSyncConfig): boolean {
  return Boolean(getEffectiveReadUrl(config) && getEffectiveWriteUrl(config));
}

export function hasDefaultFlowUrls(): boolean {
  return Boolean(DEFAULT_READ_FLOW_URL && DEFAULT_WRITE_FLOW_URL);
}

export function hasCustomFlowUrls(config: CloudSyncConfig): boolean {
  return Boolean(config.readUrl.trim() || config.writeUrl.trim());
}

type RawRecord = Record<string, unknown>;

function readStr(obj: RawRecord, ...keys: string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string') return val;
    if (typeof val === 'number') return String(val);
  }
  return '';
}

function readNum(obj: RawRecord, ...keys: string[]): number | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'number' && !Number.isNaN(val)) return val;
    if (typeof val === 'string' && val.trim() !== '' && !Number.isNaN(Number(val))) {
      return Number(val);
    }
  }
  return undefined;
}

function normalizeStatus(raw: string): AttendanceStatus {
  const s = raw.trim().toLowerCase();
  if (s === 'checked_in' || s === '已報到') return 'checked_in';
  if (s === 'leave' || s === '請假') return 'leave';
  if (s === 'absent' || s === '未到') return 'absent';
  return 'pending';
}

function normalizeTimestamp(raw: string): string | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) return s;
  const parsed = Date.parse(s);
  if (Number.isNaN(parsed)) return s;
  const d = new Date(parsed);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function unwrapArray(input: unknown): RawRecord[] {
  if (Array.isArray(input)) {
    return input.filter((item): item is RawRecord => Boolean(item && typeof item === 'object'));
  }
  if (input && typeof input === 'object' && 'value' in input) {
    const val = (input as { value?: unknown }).value;
    if (Array.isArray(val)) {
      return val.filter((item): item is RawRecord => Boolean(item && typeof item === 'object'));
    }
  }
  return [];
}

export function normalizeCloudConfigForSave(config: CloudSyncConfig): CloudSyncConfig {
  const trimmedRead = config.readUrl.trim();
  const trimmedWrite = config.writeUrl.trim();
  const rawPoll = typeof config.pollIntervalSec === 'number' ? config.pollIntervalSec : 10;
  // Enforce a safe minimum polling interval (>=10s) unless manual-only (0) to prevent Power Automate throttling
  const safePollIntervalSec = rawPoll <= 0 ? 0 : Math.max(10, rawPoll);
  return {
    ...config,
    readUrl: trimmedRead === DEFAULT_READ_FLOW_URL ? '' : trimmedRead,
    writeUrl: trimmedWrite === DEFAULT_WRITE_FLOW_URL ? '' : trimmedWrite,
    passcode: config.passcode.trim(),
    pollIntervalSec: safePollIntervalSec,
  };
}

let lastFetchedTenantCache: TenantInfo | null = null;

export function getLastFetchedTenant(): TenantInfo | null {
  return lastFetchedTenantCache;
}

export function clearLastFetchedTenant(): void {
  lastFetchedTenantCache = null;
}

function parseTenantInfo(raw: unknown): TenantInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as RawRecord;
  const roleRaw = readStr(obj, 'role', 'Role').trim().toLowerCase();
  const role = roleRaw === 'super_admin' ? 'super_admin' : roleRaw === 'department' ? 'department' : null;
  if (!role) return null;
  const department = readStr(obj, 'department', 'Department', 'dept').trim() || (role === 'super_admin' ? 'ALL' : '');
  const label = readStr(obj, 'label', 'Label', 'title', 'Title').trim() || (role === 'super_admin' ? '總管理員' : department || '單位');
  return { role, department, label };
}

/**
 * Fetches meetings, attendees, documents, and tenant scope from the Power Automate Read Flow.
 * Directly supports raw SharePoint "Get items" outputs without extra mapping in Power Automate.
 */
export async function fetchCloudStateWithTenant(
  config: CloudSyncConfig,
  timeoutMs = 25000,
  options?: { lite?: boolean }
): Promise<{ meetings: MeetingRecord[]; tenant: TenantInfo | null }> {
  const readUrl = getEffectiveReadUrl(config);
  if (!readUrl) {
    throw new Error('尚未設定「讀取流程網址 (DEFAULT_READ_FLOW_URL / VITE_READ_FLOW_URL)」');
  }
  assertValidFlowUrl(readUrl, '讀取流程網址');

  const passcode = config.passcode.trim();
  if (!passcode) {
    throw new CloudAuthError('請輸入「公司通行碼」以驗證身分。');
  }

  const res = await fetchWithTimeout(
    readUrl,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passcode,
        ...(options?.lite ? { lite: true } : {}),
      }),
    },
    timeoutMs
  );

  if (res.status === 401 || res.status === 403) {
    throw new CloudAuthError('公司通行碼驗證失敗（HTTP 401/403），請確認通行碼是否正確。');
  }

  if (res.status === 429 || res.status >= 500) {
    throw new CloudNetworkError(`雲端服務暫時忙碌（HTTP ${res.status}），稍後將自動重試。`);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`讀取失敗（HTTP ${res.status}）${text ? `：${text.slice(0, 120)}` : ''}`);
  }

  const data = (await res.json()) as RawRecord;
  const tenant = parseTenantInfo(data.tenant);
  lastFetchedTenantCache = tenant;
  const rawMeetings = unwrapArray(data.meetings);
  const rawAttendees = unwrapArray(data.attendees);
  const rawDocuments = unwrapArray(data.documents);

  const attendeesByMeeting = new Map<string, Attendee[]>();
  const documentsByMeeting = new Map<string, MeetingDocument[]>();

  for (const row of rawDocuments) {
    const meetingCode = readStr(row, 'MeetingCode', 'meetingId', 'MeetingId');
    if (!meetingCode) continue;

    const spItemId = readNum(row, 'ID', 'Id', 'id', 'spItemId');
    const docId =
      readStr(row, 'DocId', 'docId', 'DocCode') ||
      (spItemId !== undefined ? `sp-doc-${spItemId}` : `doc-${Math.random().toString(36).slice(2, 8)}`);

    const fileName =
      readStr(row, 'FileName', 'fileName', '{FilenameWithExtension}', 'FileLeafRef') ||
      `${readStr(row, 'Title', 'title') || '會議文件'}.pdf`;
    const title = readStr(row, 'Title', 'title') || fileName.replace(/\.pdf$/i, '');
    const fileSize = readNum(row, 'FileSize', 'fileSize', 'Size') ?? 0;
    const pageCount = readNum(row, 'PageCount', 'pageCount');
    const uploadedAt = readStr(row, 'UploadedAt', 'uploadedAt', 'Created') || '';
    const categoryRaw = readStr(row, 'DocCategory', 'docCategory', 'Category', 'category');
    const category = categoryRaw ? normalizeDocCategory(categoryRaw) : 'attachment';

    const doc: MeetingDocument = {
      id: docId,
      spItemId,
      title,
      fileName,
      fileSize,
      pageCount,
      uploadedAt,
      category,
    };

    const docList = documentsByMeeting.get(meetingCode) ?? [];
    docList.push(doc);
    documentsByMeeting.set(meetingCode, docList);
  }

  for (const row of rawAttendees) {
    const meetingCode = readStr(row, 'MeetingCode', 'meetingId', 'MeetingId');
    if (!meetingCode) continue;

    const spItemId = readNum(row, 'ID', 'Id', 'id', 'spItemId');
    const code =
      readStr(row, 'AttendeeCode', 'attendeeId', 'AttendeeId') ||
      (spItemId !== undefined ? `sp-att-${spItemId}` : `att-${Math.random().toString(36).slice(2, 8)}`);

    const status = normalizeStatus(readStr(row, 'CheckStatus', 'status', 'Status'));
    const sig = readStr(row, 'SignatureData', 'signatureDataUrl', 'Signature');
    const checkedInAt = readStr(row, 'CheckedInAt', 'checkedInAt');
    let statusNote = readStr(row, 'StatusNote', 'statusNote');
    const isWalkInRaw = readStr(row, 'IsWalkIn', 'isWalkIn').toLowerCase();

    let proxyName = readStr(row, 'ProxyName', 'proxyName').trim();
    let proxyTitle = readStr(row, 'ProxyTitle', 'proxyTitle').trim();
    let mealPreference = readStr(row, 'MealPreference', 'mealPreference').trim();
    let employeeId = readStr(row, 'EmployeeId', 'employeeId', 'EmpId').trim();

    // Zero-schema-change fallback: extract meal tag appended to StatusNote
    const mealMatch = statusNote.match(/(?:^|｜)餐點：(.+)$/);
    if (mealMatch) {
      if (!mealPreference) mealPreference = mealMatch[1].trim();
      statusNote = statusNote.slice(0, mealMatch.index).trim();
    }

    // Zero-schema-change fallback: extract employeeId tag appended to StatusNote
    const empMatch = statusNote.match(/(?:^|｜)員編：([^｜]+)$/);
    if (empMatch) {
      if (!employeeId) employeeId = empMatch[1].trim();
      statusNote = statusNote.slice(0, empMatch.index).trim();
    }

    // Zero-schema-change fallback: parse proxy info persisted in StatusNote on checked_in rows
    if (status === 'checked_in' && statusNote.startsWith('代理：')) {
      const m = statusNote.match(/^代理：(.+?)(?:（(.+)）)?$/);
      if (m) {
        if (!proxyName) proxyName = m[1].trim();
        if (!proxyTitle && m[2]) proxyTitle = m[2].trim();
      }
      statusNote = '';
    }

    const attendee: Attendee = {
      id: code,
      spItemId,
      employeeId: employeeId || undefined,
      name: readStr(row, 'Title', 'name', 'Name') || '未命名',
      unit: readStr(row, 'Unit', 'unit') || '未填寫單位',
      title: readStr(row, 'JobTitle', 'title') || undefined,
      checkedIn: status === 'checked_in',
      status,
      statusNote: statusNote || undefined,
      checkedInAt: checkedInAt || undefined,
      signatureDataUrl: sig || undefined,
      isWalkIn: isWalkInRaw === 'true' || isWalkInRaw === '1' || isWalkInRaw === 'yes',
      proxyName: proxyName || undefined,
      proxyTitle: proxyTitle || undefined,
      mealPreference: mealPreference || undefined,
    };

    const list = attendeesByMeeting.get(meetingCode) ?? [];
    list.push(attendee);
    attendeesByMeeting.set(meetingCode, list);
  }

  const meetings: MeetingRecord[] = rawMeetings.map((row) => {
    const spItemId = readNum(row, 'ID', 'Id', 'id', 'spItemId');
    const meetingCode =
      readStr(row, 'MeetingCode', 'meetingId', 'MeetingId') ||
      (spItemId !== undefined ? `sp-mtg-${spItemId}` : `mtg-${Math.random().toString(36).slice(2, 8)}`);

    let rawNotes = readStr(row, 'Notes', 'notes');
    let cateringInfo = readStr(row, 'CateringInfo', 'cateringInfo').trim();
    let agendaRaw = readStr(row, 'AgendaJson', 'agendaJson', 'Agenda').trim();

    const agendaMarkerIdx = rawNotes.indexOf(AGENDA_NOTE_MARKER);
    if (agendaMarkerIdx >= 0) {
      if (!agendaRaw) {
        agendaRaw = rawNotes.slice(agendaMarkerIdx + AGENDA_NOTE_MARKER.length).trim();
      }
      rawNotes = rawNotes.slice(0, agendaMarkerIdx);
    }

    const cateringMarkerIdx = rawNotes.indexOf(CATERING_NOTE_MARKER);
    if (cateringMarkerIdx >= 0) {
      if (!cateringInfo) {
        cateringInfo = rawNotes.slice(cateringMarkerIdx + CATERING_NOTE_MARKER.length).trim();
      }
      rawNotes = rawNotes.slice(0, cateringMarkerIdx);
    }

    const agendaItems = parseAgendaJson(agendaRaw);

    const info: MeetingInfo = {
      title: readStr(row, 'Title', 'title') || '未命名會議',
      date: readStr(row, 'MeetingDate', 'date'),
      time: readStr(row, 'MeetingTime', 'time'),
      location: readStr(row, 'Location', 'location'),
      host: readStr(row, 'Host', 'host'),
      organizer: readStr(row, 'Organizer', 'organizer'),
      notes: rawNotes,
      cateringInfo: cateringInfo || undefined,
      agenda: agendaItems.length > 0 ? agendaItems : undefined,
    };

    const docEnabledRaw = readStr(row, 'DocAccessEnabled', 'docAccessEnabled').toLowerCase();
    const docAccessEndRaw = readStr(row, 'DocAccessEnd', 'docAccessEnd').trim();
    const docWatermarkRaw = readStr(row, 'DocWatermarkEnabled', 'docWatermarkEnabled').toLowerCase();

    const hasDocPolicy = Boolean(docEnabledRaw || docAccessEndRaw || docWatermarkRaw);
    const docAccess: MeetingDocAccessPolicy | undefined = hasDocPolicy
      ? {
          enabled: docEnabledRaw ? docEnabledRaw !== 'false' && docEnabledRaw !== '0' : true,
          accessEnd: docAccessEndRaw || undefined,
          watermarkEnabled: docWatermarkRaw
            ? docWatermarkRaw !== 'false' && docWatermarkRaw !== '0'
            : true,
        }
      : undefined;

    const rawStatus = readStr(row, 'MeetingStatus', 'meetingStatus', 'Status').trim().toLowerCase();
    const status = rawStatus === 'archived' || rawStatus === '已封存' ? 'archived' : 'active';
    const department = readStr(row, 'Department', 'department').trim() || undefined;
    const createdAt = normalizeTimestamp(readStr(row, 'CreatedAt', 'createdAt', 'Created'));
    const updatedAt = normalizeTimestamp(readStr(row, 'UpdatedAt', 'updatedAt', 'Modified'));

    return {
      id: meetingCode,
      spItemId,
      department,
      info,
      attendees: attendeesByMeeting.get(meetingCode) ?? [],
      documents: documentsByMeeting.get(meetingCode) ?? [],
      docAccess,
      status,
      createdAt,
      updatedAt,
    };
  });

  return { meetings, tenant };
}

export async function fetchCloudState(
  config: CloudSyncConfig,
  timeoutMs = 25000
): Promise<MeetingRecord[]> {
  const { meetings } = await fetchCloudStateWithTenant(config, timeoutMs);
  return meetings;
}

async function postWriteAction(config: CloudSyncConfig, payload: Record<string, unknown>): Promise<RawRecord> {
  const writeUrl = getEffectiveWriteUrl(config);
  if (!writeUrl) {
    throw new Error('尚未設定「寫入流程網址 (DEFAULT_WRITE_FLOW_URL / VITE_WRITE_FLOW_URL)」');
  }
  assertValidFlowUrl(writeUrl, '寫入流程網址');

  const passcode = config.passcode.trim();
  if (!passcode) {
    throw new CloudAuthError('尚未輸入「公司通行碼」，無法寫入雲端。');
  }

  const res = await fetchWithTimeout(writeUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      passcode,
      ...payload,
    }),
  });

  if (res.status === 401 || res.status === 403) {
    throw new CloudAuthError('寫入驗證失敗：公司通行碼不正確，請重新驗證。');
  }

  if (res.status === 429 || res.status >= 500) {
    throw new CloudNetworkError(`雲端寫入服務暫時忙碌（HTTP ${res.status}），已暫存待自動補傳。`);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`雲端寫入失敗（HTTP ${res.status}）${text ? `：${text.slice(0, 120)}` : ''}`);
  }

  try {
    return (await res.json()) as RawRecord;
  } catch {
    return { ok: true };
  }
}

export async function syncUpsertMeeting(
  config: CloudSyncConfig,
  meeting: MeetingRecord
): Promise<number | undefined> {
  const policy = getEffectiveDocAccessPolicy(meeting);
  const trimmedCatering = meeting.info.cateringInfo?.trim() ?? '';
  const agendaJson = serializeAgendaJson(meeting.info.agenda);
  let packedNotes = meeting.info.notes;
  if (trimmedCatering) {
    packedNotes = `${packedNotes}${CATERING_NOTE_MARKER}${trimmedCatering}`;
  }
  if (agendaJson) {
    packedNotes = `${packedNotes}${AGENDA_NOTE_MARKER}${agendaJson}`;
  }
  const res = await postWriteAction(config, {
    action: 'upsert_meeting',
    spItemId: meeting.spItemId ?? 0,
    meeting: {
      MeetingCode: meeting.id,
      Title: meeting.info.title,
      MeetingDate: meeting.info.date,
      MeetingTime: meeting.info.time,
      Location: meeting.info.location,
      Host: meeting.info.host,
      Organizer: meeting.info.organizer,
      Notes: packedNotes,
      CateringInfo: trimmedCatering,
      AgendaJson: agendaJson,
      DocAccessEnabled: policy.enabled ? 'true' : 'false',
      DocAccessEnd: policy.accessEnd ?? '',
      DocWatermarkEnabled: policy.watermarkEnabled ? 'true' : 'false',
      MeetingStatus: meeting.status ?? 'active',
      Department: meeting.department?.trim() ?? '',
      CreatedAt: meeting.createdAt ?? '',
      UpdatedAt: meeting.updatedAt ?? '',
    },
  });
  return readNum(res, 'spItemId', 'ID', 'id');
}

export async function syncDeleteMeeting(
  config: CloudSyncConfig,
  meeting: MeetingRecord
): Promise<void> {
  await postWriteAction(config, {
    action: 'delete_meeting',
    spItemId: meeting.spItemId ?? 0,
    meetingCode: meeting.id,
  });
}

function serializeAttendeeForSharePoint(meetingCode: string, attendee: Attendee) {
  const status = getAttendeeStatus(attendee);
  const proxyName = status === 'checked_in' ? (attendee.proxyName?.trim() ?? '') : '';
  const proxyTitle = status === 'checked_in' && proxyName ? (attendee.proxyTitle?.trim() ?? '') : '';
  const mealPreference = attendee.mealPreference?.trim() ?? '';
  const employeeId = attendee.employeeId?.trim() ?? '';
  const baseStatusNote =
    status === 'checked_in' && proxyName
      ? proxyTitle
        ? `代理：${proxyName}（${proxyTitle}）`
        : `代理：${proxyName}`
      : (attendee.statusNote ?? '').trim();
  const noteParts: string[] = [];
  if (baseStatusNote) noteParts.push(baseStatusNote);
  if (employeeId) noteParts.push(`員編：${employeeId}`);
  if (mealPreference) noteParts.push(`餐點：${mealPreference}`);
  const fallbackStatusNote = noteParts.join('｜');

  return {
    AttendeeCode: attendee.id,
    MeetingCode: meetingCode,
    EmployeeId: employeeId,
    Title: attendee.name,
    Unit: attendee.unit,
    JobTitle: attendee.title ?? '',
    CheckStatus: status,
    StatusNote: fallbackStatusNote,
    CheckedInAt: attendee.checkedInAt ?? '',
    SignatureData: attendee.signatureDataUrl ?? '',
    IsWalkIn: attendee.isWalkIn ? 'true' : 'false',
    ProxyName: proxyName,
    ProxyTitle: proxyTitle,
    MealPreference: mealPreference,
  };
}

export async function syncUpsertAttendee(
  config: CloudSyncConfig,
  meetingCode: string,
  attendee: Attendee
): Promise<number | undefined> {
  const res = await postWriteAction(config, {
    action: 'upsert_attendee',
    spItemId: attendee.spItemId ?? 0,
    attendee: serializeAttendeeForSharePoint(meetingCode, attendee),
  });
  return readNum(res, 'spItemId', 'ID', 'id');
}

export async function syncImportAttendees(
  config: CloudSyncConfig,
  meetingCode: string,
  attendees: Attendee[],
  mode: 'replace' | 'append'
): Promise<void> {
  await postWriteAction(config, {
    action: 'import_attendees',
    meetingCode,
    mode,
    attendees: attendees.map((a) => serializeAttendeeForSharePoint(meetingCode, a)),
  });
}

export async function syncDeleteAttendee(
  config: CloudSyncConfig,
  meetingCode: string,
  attendee: Attendee
): Promise<void> {
  await postWriteAction(config, {
    action: 'delete_attendee',
    spItemId: attendee.spItemId ?? 0,
    meetingCode,
    attendeeCode: attendee.id,
  });
}

export async function syncUploadMeetingDoc(
  config: CloudSyncConfig,
  meetingCode: string,
  doc: MeetingDocument,
  contentBase64: string
): Promise<number | undefined> {
  const res = await postWriteAction(config, {
    action: 'upload_doc',
    meetingCode,
    doc: {
      DocId: doc.id,
      MeetingCode: meetingCode,
      Title: doc.title,
      FileName: doc.fileName,
      FileSize: doc.fileSize,
      PageCount: doc.pageCount ?? 0,
      UploadedAt: doc.uploadedAt,
      DocCategory: doc.category ?? 'attachment',
    },
    contentBase64,
  });
  return readNum(res, 'spItemId', 'ID', 'id');
}

export async function syncUpdateMeetingDoc(
  config: CloudSyncConfig,
  meetingCode: string,
  doc: MeetingDocument
): Promise<void> {
  await postWriteAction(config, {
    action: 'update_doc',
    spItemId: doc.spItemId ?? 0,
    meetingCode,
    doc: {
      DocId: doc.id,
      MeetingCode: meetingCode,
      Title: doc.title,
      DocCategory: doc.category ?? 'attachment',
    },
  });
}

export async function syncDeleteMeetingDoc(
  config: CloudSyncConfig,
  meetingCode: string,
  doc: MeetingDocument
): Promise<void> {
  await postWriteAction(config, {
    action: 'delete_doc',
    spItemId: doc.spItemId ?? 0,
    meetingCode,
    docId: doc.id,
    fileName: doc.fileName,
  });
}

/**
 * Fetches a single PDF document binary from Power Automate (`action: "get_doc"`).
 * Server-side Power Automate validates passcode AND meeting access window before returning content.
 */
export async function fetchCloudMeetingDocBytes(
  config: CloudSyncConfig,
  meetingCode: string,
  doc: MeetingDocument
): Promise<ArrayBuffer> {
  const writeUrl = getEffectiveWriteUrl(config);
  if (!writeUrl) {
    throw new Error('尚未設定流程網址，無法從雲端載入文件');
  }
  assertValidFlowUrl(writeUrl, '文件讀取流程網址');

  const passcode = config.passcode.trim();
  if (!passcode) {
    throw new CloudAuthError('請輸入「公司通行碼」以驗證身分。');
  }

  const res = await fetchWithTimeout(
    writeUrl,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passcode,
        action: 'get_doc',
        spItemId: doc.spItemId ?? 0,
        meetingCode,
        docId: doc.id,
        fileName: doc.fileName,
      }),
    },
    30000
  );

  if (res.status === 401) {
    throw new CloudAuthError('公司通行碼驗證失敗，請重新驗證。');
  }

  if (res.status === 403) {
    throw new CloudDocExpiredError('本場會議已結束或文件存取權限已關閉，無法再開啟閱讀。');
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`載入會議文件失敗（HTTP ${res.status}）${text ? `：${text.slice(0, 120)}` : ''}`);
  }

  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/pdf') || contentType.includes('application/octet-stream')) {
    return res.arrayBuffer();
  }

  const data = (await res.json()) as RawRecord;
  if (data.expired === true || data.accessDenied === true) {
    throw new CloudDocExpiredError('本場會議已結束或文件存取權限已關閉，無法再開啟閱讀。');
  }

  // Support both custom { contentBase64 } and native SharePoint Get file content { $content } or { fileContent: { $content } }
  let base64 = readStr(data, 'contentBase64', '$content', 'base64', 'content');
  if (!base64 && data.fileContent && typeof data.fileContent === 'object') {
    base64 = readStr(data.fileContent as RawRecord, '$content', 'contentBase64');
  }

  if (!base64) {
    throw new Error('雲端未回傳有效的 PDF 文件內容，請確認 Power Automate 的 get_doc 分支設定。');
  }

  return base64ToArrayBuffer(base64);
}

function encodeBase64Url(payload: string): string {
  const bytes = new TextEncoder().encode(payload);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(encoded: string): string {
  const raw = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const pad = raw.length % 4 === 0 ? '' : '='.repeat(4 - (raw.length % 4));
  const binary = atob(raw + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function normalizeBaseUrl(baseUrl?: string): string {
  const trimmed = baseUrl?.trim();
  if (trimmed) {
    return trimmed.replace(/#.*$/, '');
  }
  return `${window.location.origin}${window.location.pathname}`;
}

/**
 * Generates a quick-setup URL hash so additional iPads at the check-in desk
 * can auto-fill the company passcode without manual typing.
 * Security: Never embeds or accepts endpoint URL overrides via URL hash to prevent credential exfiltration.
 */
export function buildQuickConnectUrl(config: CloudSyncConfig): string {
  const normalized = normalizeCloudConfigForSave(config);
  const compact: {
    p: string;
    i: number;
  } = {
    p: normalized.passcode,
    i: normalized.pollIntervalSec,
  };

  const encoded = encodeBase64Url(JSON.stringify(compact));
  return `${normalizeBaseUrl()}#connect=${encoded}`;
}

export function parseQuickConnectHash(hash: string): CloudSyncConfig | null {
  if (!hash.startsWith('#connect=')) return null;
  try {
    const parsed = JSON.parse(decodeBase64Url(hash.slice('#connect='.length))) as {
      p?: string;
      i?: number;
    };
    const passcode = (parsed.p ?? '').trim();
    if (!passcode) return null;
    return normalizeCloudConfigForSave({
      enabled: true,
      readUrl: '',
      writeUrl: '',
      passcode,
      pollIntervalSec:
        typeof parsed.i === 'number' && parsed.i === 0
          ? 0
          : typeof parsed.i === 'number' && parsed.i >= 10
            ? parsed.i
            : 10,
    });
  } catch {
    return null;
  }
}

export interface MeetingShareHashPayload {
  mode: 'self_checkin' | 'tablet_kiosk';
  meetingId: string;
  cloudConfig: CloudSyncConfig | null;
}

/**
 * Generates a per-meeting QR URL for either:
 * - Mobile self-check-in (#checkin=...)
 * - Public tablet kiosk check-in (#kiosk=...)
 * Security: Never embeds or accepts custom endpoint URLs via URL hash.
 */
export function buildMeetingShareUrl(
  mode: 'self_checkin' | 'tablet_kiosk',
  meetingId: string,
  config: CloudSyncConfig,
  options?: { includePasscode?: boolean; baseUrl?: string }
): string {
  const normalized = normalizeCloudConfigForSave(config);
  const includePasscode = options?.includePasscode ?? true;
  const compact: {
    m: string;
    p?: string;
    i?: number;
  } = {
    m: meetingId,
  };

  if (includePasscode && normalized.passcode) {
    compact.p = normalized.passcode;
  }
  if (mode === 'tablet_kiosk' && normalized.pollIntervalSec >= 10) {
    compact.i = normalized.pollIntervalSec;
  }

  const prefix = mode === 'self_checkin' ? '#checkin=' : '#kiosk=';
  const encoded = encodeBase64Url(JSON.stringify(compact));
  return `${normalizeBaseUrl(options?.baseUrl)}${prefix}${encoded}`;
}

export function parseMeetingShareHash(hash: string): MeetingShareHashPayload | null {
  let mode: 'self_checkin' | 'tablet_kiosk' | null = null;
  let encoded = '';

  if (hash.startsWith('#checkin=')) {
    mode = 'self_checkin';
    encoded = hash.slice('#checkin='.length);
  } else if (hash.startsWith('#kiosk=')) {
    mode = 'tablet_kiosk';
    encoded = hash.slice('#kiosk='.length);
  } else {
    return null;
  }

  try {
    const parsed = JSON.parse(decodeBase64Url(encoded)) as {
      m?: string;
      p?: string;
      i?: number;
    };
    const meetingId = (parsed.m ?? '').trim();
    if (!meetingId) return null;

    const passcode = (parsed.p ?? '').trim();

    const cloudConfig = passcode
      ? normalizeCloudConfigForSave({
          enabled: true,
          readUrl: '',
          writeUrl: '',
          passcode,
          // Mobile self-check-in loads on open and refreshes on demand (no background polling) to avoid Power Automate throttling
          pollIntervalSec:
            mode === 'self_checkin'
              ? 0
              : typeof parsed.i === 'number' && parsed.i === 0
                ? 0
                : typeof parsed.i === 'number' && parsed.i >= 10
                  ? parsed.i
                  : 10,
        })
      : null;

    return {
      mode,
      meetingId,
      cloudConfig,
    };
  } catch {
    return null;
  }
}
