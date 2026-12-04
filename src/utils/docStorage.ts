import type { MeetingDocAccessPolicy, MeetingInfo, MeetingRecord } from '../types/meeting';

export const MAX_PDF_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

const DB_NAME = 'huiqiantong_docs_db';
const DB_VERSION = 1;
const STORE_NAME = 'pdf_files';

function openDocsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('瀏覽器不支援 IndexedDB'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('無法開啟本機文件資料庫'));
  });
}

export async function saveLocalDocBinary(docId: string, bytes: ArrayBuffer): Promise<void> {
  const db = await openDocsDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(bytes.slice(0), docId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('儲存本機 PDF 失敗'));
    };
  });
}

export async function loadLocalDocBinary(docId: string): Promise<ArrayBuffer | null> {
  const db = await openDocsDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(docId);
    req.onsuccess = () => {
      db.close();
      const val = req.result;
      if (val instanceof ArrayBuffer) {
        resolve(val.slice(0));
      } else {
        resolve(null);
      }
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('讀取本機 PDF 失敗'));
    };
  });
}

export async function deleteLocalDocBinary(docId: string): Promise<void> {
  try {
    const db = await openDocsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(docId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('刪除本機 PDF 失敗'));
      };
    });
  } catch {
    // Ignore storage cleanup errors
  }
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(chunks.join(''));
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const cleaned = base64.replace(/^data:application\/pdf;base64,/i, '').replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Derives a default local datetime string (YYYY-MM-DDTHH:mm) from meeting date & end time.
 * Example: date="2026-11-24", time="14:00 - 16:30" -> "2026-11-24T16:30"
 */
export function deriveDefaultDocAccessEnd(info: MeetingInfo): string {
  const dateMatch = info.date?.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  const baseDate = dateMatch
    ? dateMatch[1]
    : (() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
          d.getDate()
        ).padStart(2, '0')}`;
      })();

  const timeMatches = Array.from(info.time?.matchAll(/(\d{1,2}):(\d{2})/g) ?? []);
  if (timeMatches.length > 0) {
    const last = timeMatches[timeMatches.length - 1];
    const hh = String(Math.min(23, Number(last[1]))).padStart(2, '0');
    const mm = String(Math.min(59, Number(last[2]))).padStart(2, '0');
    return `${baseDate}T${hh}:${mm}`;
  }

  return `${baseDate}T18:00`;
}

export function toLocalDateTimeInput(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
}

export function formatLocalDateTimeLabel(localIso?: string): string | null {
  if (!localIso || !localIso.trim()) return null;
  const parsed = parseLocalDateTimeMs(localIso);
  if (parsed === null) return localIso;
  const d = new Date(parsed);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

export function parseLocalDateTimeMs(localIso?: string): number | null {
  if (!localIso || !localIso.trim()) return null;
  const trimmed = localIso.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (match) {
    const [, y, m, d, hh, mi, ss] = match;
    const dt = new Date(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(hh),
      Number(mi),
      ss ? Number(ss) : 0,
      0
    );
    return Number.isNaN(dt.getTime()) ? null : dt.getTime();
  }
  const fallback = Date.parse(trimmed);
  return Number.isNaN(fallback) ? null : fallback;
}

export function getEffectiveDocAccessPolicy(meeting: MeetingRecord): MeetingDocAccessPolicy {
  return {
    enabled: meeting.docAccess?.enabled ?? true,
    accessEnd: meeting.docAccess?.accessEnd ?? deriveDefaultDocAccessEnd(meeting.info),
    watermarkEnabled: meeting.docAccess?.watermarkEnabled ?? true,
  };
}

export interface DocAccessEvaluation {
  allowed: boolean;
  reason: 'active' | 'disabled' | 'expired';
  expiresAtMs: number | null;
  expiresAtLabel: string | null;
}

export function evaluateDocAccessStatus(
  meeting: MeetingRecord,
  nowMs: number = Date.now()
): DocAccessEvaluation {
  const policy = getEffectiveDocAccessPolicy(meeting);
  const expiresAtMs = parseLocalDateTimeMs(policy.accessEnd);
  const expiresAtLabel = formatLocalDateTimeLabel(policy.accessEnd);

  if (!policy.enabled) {
    return { allowed: false, reason: 'disabled', expiresAtMs, expiresAtLabel };
  }

  if (expiresAtMs !== null && nowMs > expiresAtMs) {
    return { allowed: false, reason: 'expired', expiresAtMs, expiresAtLabel };
  }

  return { allowed: true, reason: 'active', expiresAtMs, expiresAtLabel };
}
