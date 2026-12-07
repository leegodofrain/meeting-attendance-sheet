import type { Attendee, MeetingRecord } from '../types/meeting';

const OFFLINE_DB_NAME = 'huiqiantong_offline_db';
const OFFLINE_DB_VERSION = 1;
const QUEUE_STORE = 'pending_attendees';
const SNAPSHOT_STORE = 'cloud_snapshot';
const SNAPSHOT_KEY = 'latest_meetings';

export interface PendingAttendeeSyncItem {
  key: string; // `${meetingCode}::${attendee.id}`
  meetingCode: string;
  attendee: Attendee;
  queuedAt: number;
  retryCount: number;
}

export function buildPendingSyncKey(meetingCode: string, attendeeId: string): string {
  return `${meetingCode}::${attendeeId}`;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('瀏覽器不支援 IndexedDB'));
      return;
    }
    const req = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        db.createObjectStore(QUEUE_STORE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
        db.createObjectStore(SNAPSHOT_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('無法開啟離線佇列資料庫'));
  });
}

export async function getAllPendingAttendees(): Promise<PendingAttendeeSyncItem[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise<PendingAttendeeSyncItem[]>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readonly');
      const req = tx.objectStore(QUEUE_STORE).getAll();
      req.onsuccess = () => {
        db.close();
        const items = Array.isArray(req.result) ? (req.result as PendingAttendeeSyncItem[]) : [];
        items.sort((a, b) => a.queuedAt - b.queuedAt);
        resolve(items);
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('讀取離線佇列失敗'));
      };
    });
  } catch {
    return [];
  }
}

export async function enqueuePendingAttendee(
  meetingCode: string,
  attendee: Attendee
): Promise<PendingAttendeeSyncItem[]> {
  const key = buildPendingSyncKey(meetingCode, attendee.id);
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readwrite');
      const store = tx.objectStore(QUEUE_STORE);
      const existingReq = store.get(key);
      existingReq.onsuccess = () => {
        const prev = existingReq.result as PendingAttendeeSyncItem | undefined;
        const item: PendingAttendeeSyncItem = {
          key,
          meetingCode,
          attendee: {
            ...attendee,
            spItemId: attendee.spItemId ?? prev?.attendee.spItemId,
          },
          queuedAt: prev?.queuedAt ?? Date.now(),
          retryCount: prev?.retryCount ?? 0,
        };
        store.put(item);
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('寫入離線佇列失敗'));
      };
    });
  } catch {
    // Gracefully return in-memory fallback below
  }
  return getAllPendingAttendees();
}

export async function removePendingAttendee(key: string): Promise<PendingAttendeeSyncItem[]> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readwrite');
      tx.objectStore(QUEUE_STORE).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('移除離線佇列項目失敗'));
      };
    });
  } catch {
    // Ignore storage cleanup errors
  }
  return getAllPendingAttendees();
}

export async function incrementPendingRetry(key: string): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readwrite');
      const store = tx.objectStore(QUEUE_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        const existing = req.result as PendingAttendeeSyncItem | undefined;
        if (existing) {
          store.put({ ...existing, retryCount: existing.retryCount + 1 });
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('更新重試次數失敗'));
      };
    });
  } catch {
    // Ignore
  }
}

export async function saveCloudMeetingsSnapshot(meetings: MeetingRecord[]): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
      tx.objectStore(SNAPSHOT_STORE).put(meetings, SNAPSHOT_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('儲存離線會議快取失敗'));
      };
    });
  } catch {
    // Ignore quota or private-mode IndexedDB errors
  }
}

export async function loadCloudMeetingsSnapshot(): Promise<MeetingRecord[] | null> {
  try {
    const db = await openOfflineDb();
    return await new Promise<MeetingRecord[] | null>((resolve, reject) => {
      const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
      const req = tx.objectStore(SNAPSHOT_STORE).get(SNAPSHOT_KEY);
      req.onsuccess = () => {
        db.close();
        const val = req.result;
        if (Array.isArray(val) && val.length > 0) {
          resolve(val as MeetingRecord[]);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('讀取離線會議快取失敗'));
      };
    });
  } catch {
    return null;
  }
}

/**
 * Overlays unsynced offline attendee check-ins / walk-ins onto a meetings list
 * so incoming cloud polls never overwrite signatures still waiting to upload.
 */
export function overlayPendingQueueOnMeetings(
  meetings: MeetingRecord[],
  queue: PendingAttendeeSyncItem[]
): MeetingRecord[] {
  if (queue.length === 0) return meetings;

  const byMeeting = new Map<string, PendingAttendeeSyncItem[]>();
  for (const item of queue) {
    const list = byMeeting.get(item.meetingCode) ?? [];
    list.push(item);
    byMeeting.set(item.meetingCode, list);
  }

  return meetings.map((m) => {
    const pendingForMeeting = byMeeting.get(m.id);
    if (!pendingForMeeting || pendingForMeeting.length === 0) return m;

    const nextAttendees = [...m.attendees];
    for (const item of pendingForMeeting) {
      const idx = nextAttendees.findIndex((a) => a.id === item.attendee.id);
      if (idx >= 0) {
        nextAttendees[idx] = {
          ...nextAttendees[idx],
          ...item.attendee,
          spItemId: nextAttendees[idx].spItemId ?? item.attendee.spItemId,
        };
      } else {
        nextAttendees.push(item.attendee);
      }
    }

    return {
      ...m,
      attendees: nextAttendees,
    };
  });
}
