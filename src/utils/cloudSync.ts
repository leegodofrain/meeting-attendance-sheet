import {
  getAttendeeStatus,
  type AttendanceStatus,
  type Attendee,
  type CloudSyncConfig,
  type MeetingInfo,
  type MeetingRecord,
} from '../types/meeting';

export const DEFAULT_CLOUD_CONFIG: CloudSyncConfig = {
  enabled: false,
  readUrl: '',
  writeUrl: '',
  passcode: '',
  pollIntervalSec: 5,
};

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

/**
 * Fetches all meetings and attendees from the Power Automate Read Flow.
 * Directly supports raw SharePoint "Get items" outputs without extra mapping in Power Automate.
 */
export async function fetchCloudState(config: CloudSyncConfig): Promise<MeetingRecord[]> {
  if (!config.readUrl.trim()) {
    throw new Error('尚未填寫「讀取流程網址 (Read Flow URL)」');
  }

  const res = await fetch(config.readUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      passcode: config.passcode,
    }),
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('通行碼驗證失敗（HTTP 401/403），請確認與 Power Automate 設定一致。');
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`讀取失敗（HTTP ${res.status}）${text ? `：${text.slice(0, 120)}` : ''}`);
  }

  const data = (await res.json()) as RawRecord;
  const rawMeetings = unwrapArray(data.meetings);
  const rawAttendees = unwrapArray(data.attendees);

  const attendeesByMeeting = new Map<string, Attendee[]>();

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

    return {
      id: meetingCode,
      spItemId,
      info,
      attendees: attendeesByMeeting.get(meetingCode) ?? [],
    };
  });

  return meetings;
}

async function postWriteAction(config: CloudSyncConfig, payload: Record<string, unknown>): Promise<RawRecord> {
  if (!config.writeUrl.trim()) {
    throw new Error('尚未填寫「寫入流程網址 (Write Flow URL)」');
  }

  const res = await fetch(config.writeUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      passcode: config.passcode,
      ...payload,
    }),
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('寫入驗證失敗：通行碼不正確');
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

/**
 * Generates a quick-setup URL hash so additional iPads at the check-in desk
 * can auto-fill the Power Automate URLs & passcode without manual typing.
 */
export function buildQuickConnectUrl(config: CloudSyncConfig): string {
  const payload = JSON.stringify({
    r: config.readUrl.trim(),
    w: config.writeUrl.trim(),
    p: config.passcode,
    i: config.pollIntervalSec,
  });
  const bytes = new TextEncoder().encode(payload);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  const encoded = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#connect=${encoded}`;
}

export function parseQuickConnectHash(hash: string): CloudSyncConfig | null {
  if (!hash.startsWith('#connect=')) return null;
  try {
    const raw = hash.slice('#connect='.length).replace(/-/g, '+').replace(/_/g, '/');
    const pad = raw.length % 4 === 0 ? '' : '='.repeat(4 - (raw.length % 4));
    const binary = atob(raw + pad);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      r?: string;
      w?: string;
      p?: string;
      i?: number;
    };
    if (!parsed.r && !parsed.w) return null;
    return {
      enabled: true,
      readUrl: parsed.r ?? '',
      writeUrl: parsed.w ?? '',
      passcode: parsed.p ?? '',
      pollIntervalSec: typeof parsed.i === 'number' && parsed.i >= 3 ? parsed.i : 5,
    };
  } catch {
    return null;
  }
}
