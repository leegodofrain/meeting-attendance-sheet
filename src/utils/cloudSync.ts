import {
  getAttendeeStatus,
  type AttendanceStatus,
  type Attendee,
  type CloudSyncConfig,
  type MeetingDocAccessPolicy,
  type MeetingDocument,
  type MeetingInfo,
  type MeetingRecord,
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

export const DEFAULT_CLOUD_CONFIG: CloudSyncConfig = {
  enabled: false,
  readUrl: '',
  writeUrl: '',
  passcode: '',
  pollIntervalSec: 5,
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
  return {
    ...config,
    readUrl: trimmedRead === DEFAULT_READ_FLOW_URL ? '' : trimmedRead,
    writeUrl: trimmedWrite === DEFAULT_WRITE_FLOW_URL ? '' : trimmedWrite,
    passcode: config.passcode.trim(),
  };
}

/**
 * Fetches all meetings and attendees from the Power Automate Read Flow.
 * Directly supports raw SharePoint "Get items" outputs without extra mapping in Power Automate.
 */
export async function fetchCloudState(config: CloudSyncConfig): Promise<MeetingRecord[]> {
  const readUrl = getEffectiveReadUrl(config);
  if (!readUrl) {
    throw new Error('尚未設定「讀取流程網址 (DEFAULT_READ_FLOW_URL / VITE_READ_FLOW_URL)」');
  }

  const passcode = config.passcode.trim();
  if (!passcode) {
    throw new CloudAuthError('請輸入「公司通行碼」以驗證身分。');
  }

  const res = await fetch(readUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      passcode,
    }),
  });

  if (res.status === 401 || res.status === 403) {
    throw new CloudAuthError('公司通行碼驗證失敗（HTTP 401/403），請確認通行碼是否正確。');
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`讀取失敗（HTTP ${res.status}）${text ? `：${text.slice(0, 120)}` : ''}`);
  }

  const data = (await res.json()) as RawRecord;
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

    const doc: MeetingDocument = {
      id: docId,
      spItemId,
      title,
      fileName,
      fileSize,
      pageCount,
      uploadedAt,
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
    const statusNote = readStr(row, 'StatusNote', 'statusNote');
    const isWalkInRaw = readStr(row, 'IsWalkIn', 'isWalkIn').toLowerCase();

    const attendee: Attendee = {
      id: code,
      spItemId,
      name: readStr(row, 'Title', 'name', 'Name') || '未命名',
      unit: readStr(row, 'Unit', 'unit') || '未填寫單位',
      title: readStr(row, 'JobTitle', 'title') || undefined,
      checkedIn: status === 'checked_in',
      status,
      statusNote: statusNote || undefined,
      checkedInAt: checkedInAt || undefined,
      signatureDataUrl: sig || undefined,
      isWalkIn: isWalkInRaw === 'true' || isWalkInRaw === '1' || isWalkInRaw === 'yes',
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

    const info: MeetingInfo = {
      title: readStr(row, 'Title', 'title') || '未命名會議',
      date: readStr(row, 'MeetingDate', 'date'),
      time: readStr(row, 'MeetingTime', 'time'),
      location: readStr(row, 'Location', 'location'),
      host: readStr(row, 'Host', 'host'),
      organizer: readStr(row, 'Organizer', 'organizer'),
      notes: readStr(row, 'Notes', 'notes'),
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
    const createdAt = normalizeTimestamp(readStr(row, 'CreatedAt', 'createdAt', 'Created'));
    const updatedAt = normalizeTimestamp(readStr(row, 'UpdatedAt', 'updatedAt', 'Modified'));

    return {
      id: meetingCode,
      spItemId,
      info,
      attendees: attendeesByMeeting.get(meetingCode) ?? [],
      documents: documentsByMeeting.get(meetingCode) ?? [],
      docAccess,
      status,
      createdAt,
      updatedAt,
    };
  });

  return meetings;
}

async function postWriteAction(config: CloudSyncConfig, payload: Record<string, unknown>): Promise<RawRecord> {
  const writeUrl = getEffectiveWriteUrl(config);
  if (!writeUrl) {
    throw new Error('尚未設定「寫入流程網址 (DEFAULT_WRITE_FLOW_URL / VITE_WRITE_FLOW_URL)」');
  }

  const passcode = config.passcode.trim();
  if (!passcode) {
    throw new CloudAuthError('尚未輸入「公司通行碼」，無法寫入雲端。');
  }

  const res = await fetch(writeUrl, {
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
      Notes: meeting.info.notes,
      DocAccessEnabled: policy.enabled ? 'true' : 'false',
      DocAccessEnd: policy.accessEnd ?? '',
      DocWatermarkEnabled: policy.watermarkEnabled ? 'true' : 'false',
      MeetingStatus: meeting.status ?? 'active',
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
  return {
    AttendeeCode: attendee.id,
    MeetingCode: meetingCode,
    Title: attendee.name,
    Unit: attendee.unit,
    JobTitle: attendee.title ?? '',
    CheckStatus: getAttendeeStatus(attendee),
    StatusNote: attendee.statusNote ?? '',
    CheckedInAt: attendee.checkedInAt ?? '',
    SignatureData: attendee.signatureDataUrl ?? '',
    IsWalkIn: attendee.isWalkIn ? 'true' : 'false',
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
    },
    contentBase64,
  });
  return readNum(res, 'spItemId', 'ID', 'id');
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

  const passcode = config.passcode.trim();
  if (!passcode) {
    throw new CloudAuthError('請輸入「公司通行碼」以驗證身分。');
  }

  const res = await fetch(writeUrl, {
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
  });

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
 * can auto-fill the company passcode (and optional custom URLs) without manual typing.
 */
export function buildQuickConnectUrl(config: CloudSyncConfig): string {
  const normalized = normalizeCloudConfigForSave(config);
  const compact: {
    p: string;
    i: number;
    r?: string;
    w?: string;
  } = {
    p: normalized.passcode,
    i: normalized.pollIntervalSec,
  };
  if (normalized.readUrl) compact.r = normalized.readUrl;
  if (normalized.writeUrl) compact.w = normalized.writeUrl;

  const encoded = encodeBase64Url(JSON.stringify(compact));
  return `${normalizeBaseUrl()}#connect=${encoded}`;
}

export function parseQuickConnectHash(hash: string): CloudSyncConfig | null {
  if (!hash.startsWith('#connect=')) return null;
  try {
    const parsed = JSON.parse(decodeBase64Url(hash.slice('#connect='.length))) as {
      r?: string;
      w?: string;
      p?: string;
      i?: number;
    };
    const passcode = (parsed.p ?? '').trim();
    const readUrl = (parsed.r ?? '').trim();
    const writeUrl = (parsed.w ?? '').trim();
    if (!passcode && !readUrl && !writeUrl) return null;
    return normalizeCloudConfigForSave({
      enabled: true,
      readUrl,
      writeUrl,
      passcode,
      pollIntervalSec: typeof parsed.i === 'number' && parsed.i >= 3 ? parsed.i : 5,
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
    r?: string;
    w?: string;
  } = {
    m: meetingId,
  };

  if (includePasscode && normalized.passcode) {
    compact.p = normalized.passcode;
  }
  if (mode === 'tablet_kiosk' && normalized.pollIntervalSec >= 3) {
    compact.i = normalized.pollIntervalSec;
  }
  if (normalized.readUrl) compact.r = normalized.readUrl;
  if (normalized.writeUrl) compact.w = normalized.writeUrl;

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
      r?: string;
      w?: string;
    };
    const meetingId = (parsed.m ?? '').trim();
    if (!meetingId) return null;

    const passcode = (parsed.p ?? '').trim();
    const readUrl = (parsed.r ?? '').trim();
    const writeUrl = (parsed.w ?? '').trim();

    const cloudConfig =
      passcode || readUrl || writeUrl
        ? normalizeCloudConfigForSave({
            enabled: Boolean(passcode),
            readUrl,
            writeUrl,
            passcode,
            pollIntervalSec:
              typeof parsed.i === 'number' && parsed.i >= 3
                ? parsed.i
                : mode === 'tablet_kiosk'
                  ? 5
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
