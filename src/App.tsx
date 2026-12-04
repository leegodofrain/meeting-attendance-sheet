import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import type {
  AppViewMode,
  AttendanceStatus,
  Attendee,
  CloudSyncConfig,
  MeetingDocAccessPolicy,
  MeetingDocument,
  MeetingInfo,
  MeetingRecord,
  WorkspaceTab,
} from './types/meeting';
import { createSampleAttendees, DEFAULT_MEETING_INFO } from './data/sampleData';
import { computeAttendanceStats } from './utils/excelUtils';
import { generateAttendancePDF } from './utils/pdfUtils';
import {
  CloudAuthError,
  CloudDocExpiredError,
  DEFAULT_CLOUD_CONFIG,
  fetchCloudMeetingDocBytes,
  fetchCloudState,
  getEffectiveReadUrl,
  hasEffectiveFlowUrls,
  normalizeCloudConfigForSave,
  parseMeetingShareHash,
  parseQuickConnectHash,
  syncDeleteAttendee,
  syncDeleteMeeting,
  syncDeleteMeetingDoc,
  syncImportAttendees,
  syncUploadMeetingDoc,
  syncUpsertAttendee,
  syncUpsertMeeting,
} from './utils/cloudSync';
import {
  arrayBufferToBase64,
  deleteLocalDocBinary,
  getEffectiveDocAccessPolicy,
  loadLocalDocBinary,
  saveLocalDocBinary,
} from './utils/docStorage';
import { CheckInView } from './components/CheckInView';
import { SetupView } from './components/SetupView';
import { ReportExportView } from './components/ReportExportView';
import { CloudSyncView } from './components/CloudSyncView';
import { MeetingSwitcherBar } from './components/MeetingSwitcherBar';
import { PasscodeInitModal } from './components/PasscodeInitModal';
import { MeetingQrModal } from './components/MeetingQrModal';
import { SelfCheckInView } from './components/SelfCheckInView';
import { TabletKioskView } from './components/TabletKioskView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { inspectPdfPageCount, SecurePdfViewer } from './components/SecurePdfViewer';

const STORAGE_KEY_V2 = 'huiqiantong_meetings_v2';
const STORAGE_KEY_V1 = 'huiqiantong_meeting_checkin_v1';
const CLOUD_CONFIG_KEY = 'huiqiantong_cloud_config_v1';
const SESSION_MODE_KEY = 'huiqiantong_session_mode_v1';

interface StoredV2State {
  meetings: MeetingRecord[];
  activeMeetingId: string;
}

function formatNowTimestamp(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

function formatClockNow(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(
    2,
    '0'
  )}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function generateId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function createSampleMeetingRecord(): MeetingRecord {
  return {
    id: 'mtg-demo-2026',
    info: { ...DEFAULT_MEETING_INFO },
    attendees: createSampleAttendees(),
  };
}

function loadInitialLocalState(): StoredV2State {
  try {
    const rawV2 = localStorage.getItem(STORAGE_KEY_V2);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<StoredV2State>;
      if (Array.isArray(parsed.meetings) && parsed.meetings.length > 0) {
        const activeId =
          parsed.activeMeetingId &&
          parsed.meetings.some((m) => m.id === parsed.activeMeetingId)
            ? parsed.activeMeetingId
            : parsed.meetings[0].id;
        return { meetings: parsed.meetings, activeMeetingId: activeId };
      }
    }

    // Backwards-compatible migration from v1 single-meeting storage
    const rawV1 = localStorage.getItem(STORAGE_KEY_V1);
    if (rawV1) {
      const parsed = JSON.parse(rawV1) as { meeting?: MeetingInfo; attendees?: Attendee[] };
      if (parsed.meeting && Array.isArray(parsed.attendees)) {
        const migrated: MeetingRecord = {
          id: 'mtg-migrated-1',
          info: { ...DEFAULT_MEETING_INFO, ...parsed.meeting },
          attendees: parsed.attendees,
        };
        return { meetings: [migrated], activeMeetingId: migrated.id };
      }
    }
  } catch {
    // Ignore storage errors
  }

  const demo = createSampleMeetingRecord();
  return { meetings: [demo], activeMeetingId: demo.id };
}

interface InitialLaunchState {
  cloudConfig: CloudSyncConfig;
  viewMode: AppViewMode;
  lockedMeetingId: string | null;
}

function loadSavedCloudConfig(): CloudSyncConfig {
  try {
    const raw = localStorage.getItem(CLOUD_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CloudSyncConfig>;
      return normalizeCloudConfigForSave({ ...DEFAULT_CLOUD_CONFIG, ...parsed });
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_CLOUD_CONFIG;
}

function saveSessionMode(mode: AppViewMode, meetingId: string | null): void {
  try {
    if (mode === 'admin' || !meetingId) {
      sessionStorage.removeItem(SESSION_MODE_KEY);
    } else {
      sessionStorage.setItem(SESSION_MODE_KEY, JSON.stringify({ mode, meetingId }));
    }
  } catch {
    // Ignore sessionStorage errors
  }
}

function loadInitialLaunchState(): InitialLaunchState {
  const savedCloud = loadSavedCloudConfig();

  try {
    // 1. Check per-meeting QR check-in (#checkin=...) or public tablet kiosk (#kiosk=...)
    const shareHash = parseMeetingShareHash(window.location.hash);
    if (shareHash) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      saveSessionMode(shareHash.mode, shareHash.meetingId);

      const mergedCloud = shareHash.cloudConfig
        ? normalizeCloudConfigForSave({
            ...savedCloud,
            ...shareHash.cloudConfig,
            readUrl: shareHash.cloudConfig.readUrl || savedCloud.readUrl,
            writeUrl: shareHash.cloudConfig.writeUrl || savedCloud.writeUrl,
            passcode: shareHash.cloudConfig.passcode || savedCloud.passcode,
            enabled: Boolean(shareHash.cloudConfig.passcode || savedCloud.passcode),
          })
        : savedCloud;

      if (shareHash.cloudConfig) {
        localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(mergedCloud));
      }

      return {
        cloudConfig: mergedCloud,
        viewMode: shareHash.mode,
        lockedMeetingId: shareHash.meetingId,
      };
    }

    // 2. Check iPad Quick-Connect URL hash (#connect=...)
    const fromHash = parseQuickConnectHash(window.location.hash);
    if (fromHash) {
      localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(fromHash));
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      return {
        cloudConfig: fromHash,
        viewMode: 'admin',
        lockedMeetingId: null,
      };
    }

    // 3. Restore active self-check-in / kiosk session on page reload
    const rawSession = sessionStorage.getItem(SESSION_MODE_KEY);
    if (rawSession) {
      const parsed = JSON.parse(rawSession) as { mode?: AppViewMode; meetingId?: string };
      if (
        (parsed.mode === 'self_checkin' || parsed.mode === 'tablet_kiosk') &&
        parsed.meetingId
      ) {
        return {
          cloudConfig: savedCloud,
          viewMode: parsed.mode,
          lockedMeetingId: parsed.meetingId,
        };
      }
    }
  } catch {
    // Ignore storage errors
  }

  return {
    cloudConfig: savedCloud,
    viewMode: 'admin',
    lockedMeetingId: null,
  };
}

export default function App() {
  const [initialLocal] = useState<StoredV2State>(() => loadInitialLocalState());
  const [initialLaunch] = useState<InitialLaunchState>(() => loadInitialLaunchState());
  const [meetings, setMeetings] = useState<MeetingRecord[]>(initialLocal.meetings);
  const [activeMeetingId, setActiveMeetingId] = useState<string>(
    initialLaunch.lockedMeetingId ?? initialLocal.activeMeetingId
  );
  const [cloudConfig, setCloudConfig] = useState<CloudSyncConfig>(initialLaunch.cloudConfig);
  const [viewMode, setViewMode] = useState<AppViewMode>(initialLaunch.viewMode);
  const [lockedMeetingId, setLockedMeetingId] = useState<string | null>(
    initialLaunch.lockedMeetingId
  );

  const [showPasscodeModal, setShowPasscodeModal] = useState<boolean>(
    () =>
      !initialLaunch.cloudConfig.enabled ||
      !initialLaunch.cloudConfig.passcode.trim() ||
      !hasEffectiveFlowUrls(initialLaunch.cloudConfig)
  );
  const [passcodeModalError, setPasscodeModalError] = useState<string | null>(null);
  const [openCloudAdvanced, setOpenCloudAdvanced] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [adminPreviewDoc, setAdminPreviewDoc] = useState<MeetingDocument | null>(null);
  const [hasCompletedInitialPull, setHasCompletedInitialPull] = useState<boolean>(
    () => !initialLaunch.cloudConfig.enabled
  );

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('checkin');
  const [isHeaderExporting, setIsHeaderExporting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Debounce timers & anti-overwrite guards for cloud sync
  const meetingSyncTimerRef = useRef<number | null>(null);
  const noteSyncTimerRef = useRef<number | null>(null);
  const isSyncingRef = useRef(false);
  const skipNextImmediatePullRef = useRef(false);
  const inFlightWritesRef = useRef(0);
  const writeEpochRef = useRef(0);
  const syncPausedUntilRef = useRef(0);

  const runCloudWrite = useCallback(async <T,>(task: () => Promise<T>): Promise<T> => {
    writeEpochRef.current += 1;
    inFlightWritesRef.current += 1;
    try {
      return await task();
    } finally {
      inFlightWritesRef.current = Math.max(0, inFlightWritesRef.current - 1);
      syncPausedUntilRef.current = Date.now() + 2500;
    }
  }, []);

  const notify = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Persist local state when in local mode
  useEffect(() => {
    if (cloudConfig.enabled) return;
    try {
      const payload: StoredV2State = { meetings, activeMeetingId };
      localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(payload));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [meetings, activeMeetingId, cloudConfig.enabled]);

  // Persist cloud config
  useEffect(() => {
    try {
      localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(cloudConfig));
    } catch {
      // Ignore storage errors
    }
  }, [cloudConfig]);

  const activeMeeting = useMemo(() => {
    return meetings.find((m) => m.id === activeMeetingId) ?? meetings[0];
  }, [meetings, activeMeetingId]);

  const lockedMeeting = useMemo(() => {
    if (!lockedMeetingId) return activeMeeting;
    return meetings.find((m) => m.id === lockedMeetingId) ?? null;
  }, [meetings, lockedMeetingId, activeMeeting]);

  const meeting = activeMeeting.info;
  const attendees = activeMeeting.attendees;
  const documents = activeMeeting.documents ?? [];
  const docAccess = useMemo(() => getEffectiveDocAccessPolicy(activeMeeting), [activeMeeting]);
  const stats = useMemo(() => computeAttendanceStats(attendees), [attendees]);
  const lockedStats = useMemo(
    () => computeAttendanceStats(lockedMeeting?.attendees ?? []),
    [lockedMeeting]
  );

  const applyRemoteMeetings = useCallback(
    (remote: MeetingRecord[]) => {
      if (remote.length > 0) {
        setMeetings(remote);
        setActiveMeetingId((prevId) => {
          if (lockedMeetingId && remote.some((m) => m.id === lockedMeetingId)) {
            return lockedMeetingId;
          }
          if (remote.some((m) => m.id === prevId)) {
            return prevId;
          }
          const firstActive = remote.find((m) => m.status !== 'archived');
          return (firstActive ?? remote[0]).id;
        });
      } else {
        // Remote SharePoint Lists are currently empty; keep existing local draft instead of wiping the form every poll
        setMeetings((prev) => {
          if (prev.length > 0 && prev[0].id !== 'mtg-demo-2026') {
            return prev;
          }
          const now = formatNowTimestamp();
          const blank: MeetingRecord = {
            id: generateId('mtg'),
            info: {
              title: '新會議',
              date: todayIsoDate(),
              time: '14:00 - 16:00',
              location: '',
              host: '',
              organizer: '',
              notes: '',
            },
            attendees: [],
            status: 'active',
            createdAt: now,
            updatedAt: now,
          };
          setActiveMeetingId(blank.id);
          return [blank];
        });
      }
      setLastSyncedAt(formatClockNow());
      setHasCompletedInitialPull(true);
    },
    [lockedMeetingId]
  );

  const handleCloudAuthFailure = useCallback((err: CloudAuthError) => {
    setCloudConfig((prev) => ({ ...prev, enabled: false }));
    setPasscodeModalError(err.message);
    setShowPasscodeModal(true);
  }, []);

  const handleCloudWriteError = useCallback(
    (err: unknown, fallbackMessage: string) => {
      if (err instanceof CloudAuthError) {
        handleCloudAuthFailure(err);
      }
      notify(err instanceof Error ? err.message : fallbackMessage, 'error');
    },
    [handleCloudAuthFailure, notify]
  );

  const pullFromCloud = useCallback(
    async (cfg: CloudSyncConfig, silent = false) => {
      if (!cfg.enabled || !getEffectiveReadUrl(cfg) || isSyncingRef.current) return;

      // Skip background auto-poll while any write/debounce is in-flight or within cooldown
      if (
        silent &&
        (inFlightWritesRef.current > 0 ||
          meetingSyncTimerRef.current !== null ||
          noteSyncTimerRef.current !== null ||
          Date.now() < syncPausedUntilRef.current)
      ) {
        return;
      }

      const epochAtStart = writeEpochRef.current;
      isSyncingRef.current = true;
      setIsSyncing(true);
      try {
        const remote = await fetchCloudState(cfg);
        // Discard stale background snapshot if the user created/edited data while the poll was in-flight
        if (silent && writeEpochRef.current !== epochAtStart) {
          return;
        }
        applyRemoteMeetings(remote);
        if (!silent) {
          notify('已完成 SharePoint 雲端同步');
        }
      } catch (err) {
        if (err instanceof CloudAuthError) {
          handleCloudAuthFailure(err);
        } else if (!silent) {
          notify(err instanceof Error ? err.message : '雲端同步失敗', 'error');
        }
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
        setHasCompletedInitialPull(true);
      }
    },
    [applyRemoteMeetings, handleCloudAuthFailure, notify]
  );

  const isEditingTabPaused =
    viewMode === 'admin' && (activeTab === 'setup' || activeTab === 'cloud');

  // Auto-sync on mount and at configured interval when Cloud Mode is enabled (paused during editing tabs)
  useEffect(() => {
    if (!cloudConfig.enabled) return;
    if (isEditingTabPaused) return;

    if (skipNextImmediatePullRef.current) {
      skipNextImmediatePullRef.current = false;
    } else {
      void pullFromCloud(cloudConfig, true);
    }

    if (cloudConfig.pollIntervalSec <= 0) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void pullFromCloud(cloudConfig, true);
      }
    }, cloudConfig.pollIntervalSec * 1000);

    return () => window.clearInterval(interval);
  }, [cloudConfig, isEditingTabPaused, pullFromCloud]);

  const mutateMeetingById = useCallback(
    (meetingId: string, updater: (current: MeetingRecord) => MeetingRecord) => {
      writeEpochRef.current += 1;
      const now = formatNowTimestamp();
      setMeetings((prev) =>
        prev.map((m) => (m.id === meetingId ? { ...updater(m), updatedAt: now } : m))
      );
    },
    []
  );

  const mutateActiveMeeting = useCallback(
    (updater: (current: MeetingRecord) => MeetingRecord) => {
      mutateMeetingById(activeMeeting.id, updater);
    },
    [activeMeeting.id, mutateMeetingById]
  );

  const pushAttendeeToCloud = useCallback(
    async (meetingCode: string, updatedAttendee: Attendee): Promise<boolean> => {
      if (!cloudConfig.enabled) return true;
      try {
        const spItemId = await runCloudWrite(() =>
          syncUpsertAttendee(cloudConfig, meetingCode, updatedAttendee)
        );
        if (spItemId !== undefined && updatedAttendee.spItemId !== spItemId) {
          setMeetings((prev) =>
            prev.map((m) =>
              m.id !== meetingCode
                ? m
                : {
                    ...m,
                    attendees: m.attendees.map((a) =>
                      a.id === updatedAttendee.id ? { ...a, spItemId } : a
                    ),
                  }
            )
          );
        }
        setLastSyncedAt(formatClockNow());
        return true;
      } catch (err) {
        handleCloudWriteError(err, '寫入 SharePoint 失敗');
        return false;
      }
    },
    [cloudConfig, handleCloudWriteError, runCloudWrite]
  );

  const handleUpdateMeetingInfo = useCallback(
    (nextInfo: MeetingInfo) => {
      const now = formatNowTimestamp();
      const updatedRecord: MeetingRecord = {
        ...activeMeeting,
        info: nextInfo,
        updatedAt: now,
      };
      mutateActiveMeeting((m) => ({ ...m, info: nextInfo }));

      if (cloudConfig.enabled) {
        if (meetingSyncTimerRef.current) {
          window.clearTimeout(meetingSyncTimerRef.current);
        }
        meetingSyncTimerRef.current = window.setTimeout(() => {
          meetingSyncTimerRef.current = null;
          void runCloudWrite(() => syncUpsertMeeting(cloudConfig, updatedRecord))
            .then((spItemId) => {
              if (spItemId !== undefined && updatedRecord.spItemId !== spItemId) {
                setMeetings((prev) =>
                  prev.map((m) => (m.id === updatedRecord.id ? { ...m, spItemId } : m))
                );
              }
              setLastSyncedAt(formatClockNow());
            })
            .catch((err: unknown) => {
              handleCloudWriteError(err, '同步會議資訊失敗');
            });
        }, 700);
      }
    },
    [activeMeeting, cloudConfig, handleCloudWriteError, mutateActiveMeeting, runCloudWrite]
  );

  const handleCreateMeeting = useCallback(() => {
    const now = formatNowTimestamp();
    const newRecord: MeetingRecord = {
      id: generateId('mtg'),
      info: {
        title: `新會議 (${todayIsoDate()})`,
        date: todayIsoDate(),
        time: '14:00 - 16:00',
        location: '',
        host: '',
        organizer: '',
        notes: '',
      },
      attendees: [],
      documents: [],
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    writeEpochRef.current += 1;
    setMeetings((prev) => [newRecord, ...prev]);
    setActiveMeetingId(newRecord.id);
    setActiveTab('setup');
    notify('已建立新會議（編輯期間已暫停自動刷新，請安心填寫）');

    if (cloudConfig.enabled) {
      void runCloudWrite(() => syncUpsertMeeting(cloudConfig, newRecord))
        .then((spItemId) => {
          if (spItemId !== undefined) {
            setMeetings((prev) =>
              prev.map((m) => (m.id === newRecord.id ? { ...m, spItemId } : m))
            );
          }
          setLastSyncedAt(formatClockNow());
        })
        .catch((err: unknown) => {
          handleCloudWriteError(err, '雲端建立會議失敗');
        });
    }
  }, [cloudConfig, handleCloudWriteError, notify, runCloudWrite]);

  const handleToggleArchiveMeeting = useCallback(
    (id: string) => {
      const target = meetings.find((m) => m.id === id);
      if (!target) return;
      const nextStatus = target.status === 'archived' ? 'active' : 'archived';
      const now = formatNowTimestamp();
      const updatedRecord: MeetingRecord = {
        ...target,
        status: nextStatus,
        updatedAt: now,
      };

      mutateMeetingById(id, (m) => ({ ...m, status: nextStatus }));
      notify(
        nextStatus === 'archived'
          ? `已將「${target.info.title || '未命名會議'}」封存（仍完整保留於後臺管理紀錄）`
          : `已還原「${target.info.title || '未命名會議'}」為啟用狀態`
      );

      if (cloudConfig.enabled) {
        void runCloudWrite(() => syncUpsertMeeting(cloudConfig, updatedRecord))
          .then((spItemId) => {
            if (spItemId !== undefined && updatedRecord.spItemId !== spItemId) {
              setMeetings((prev) =>
                prev.map((m) => (m.id === updatedRecord.id ? { ...m, spItemId } : m))
              );
            }
            setLastSyncedAt(formatClockNow());
          })
          .catch((err: unknown) => {
            handleCloudWriteError(err, '同步會議封存狀態失敗');
          });
      }
    },
    [cloudConfig, handleCloudWriteError, meetings, mutateMeetingById, notify, runCloudWrite]
  );

  const handleDeleteMeeting = useCallback(
    (id: string) => {
      const target = meetings.find((m) => m.id === id);
      const remaining = meetings.filter((m) => m.id !== id);
      if (remaining.length === 0) return;

      writeEpochRef.current += 1;
      setMeetings(remaining);
      const nextActive = remaining.find((m) => m.status !== 'archived') ?? remaining[0];
      setActiveMeetingId(nextActive.id);
      target?.documents?.forEach((d) => void deleteLocalDocBinary(d.id));
      notify(`已刪除會議「${target?.info.title || '未命名會議'}」`);

      if (cloudConfig.enabled && target) {
        void runCloudWrite(() => syncDeleteMeeting(cloudConfig, target))
          .then(() => setLastSyncedAt(formatClockNow()))
          .catch((err: unknown) => {
            handleCloudWriteError(err, '雲端刪除會議失敗');
          });
      }
    },
    [cloudConfig, handleCloudWriteError, meetings, notify, runCloudWrite]
  );

  const handleCompleteCheckInForMeeting = useCallback(
    async (
      targetMeeting: MeetingRecord | null,
      attendeeId: string,
      signatureDataUrl: string
    ): Promise<boolean> => {
      if (!targetMeeting) return false;
      const timestamp = formatNowTimestamp();
      const target = targetMeeting.attendees.find((a) => a.id === attendeeId);
      if (!target) return false;

      const updated: Attendee = {
        ...target,
        checkedIn: true,
        status: 'checked_in' as AttendanceStatus,
        statusNote: undefined,
        checkedInAt: timestamp,
        signatureDataUrl,
      };

      mutateMeetingById(targetMeeting.id, (m) => ({
        ...m,
        attendees: m.attendees.map((a) => (a.id === attendeeId ? updated : a)),
      }));
      const ok = await pushAttendeeToCloud(targetMeeting.id, updated);
      if (ok) {
        notify(`${target.name} 已完成簽名報到`);
      }
      return ok;
    },
    [mutateMeetingById, notify, pushAttendeeToCloud]
  );

  const handleCompleteCheckIn = useCallback(
    (attendeeId: string, signatureDataUrl: string) => {
      void handleCompleteCheckInForMeeting(activeMeeting, attendeeId, signatureDataUrl);
    },
    [activeMeeting, handleCompleteCheckInForMeeting]
  );

  const handleMarkStatus = useCallback(
    (attendeeId: string, status: 'leave' | 'absent', note?: string) => {
      const timestamp = formatNowTimestamp();
      const target = activeMeeting.attendees.find((a) => a.id === attendeeId);
      if (!target) return;

      const updated: Attendee = {
        ...target,
        checkedIn: false,
        status,
        statusNote:
          note !== undefined ? note : target.status === status ? target.statusNote : undefined,
        checkedInAt: timestamp,
        signatureDataUrl: undefined,
      };

      mutateActiveMeeting((m) => ({
        ...m,
        attendees: m.attendees.map((a) => (a.id === attendeeId ? updated : a)),
      }));
      notify(`已將「${target.name}」標記為${status === 'leave' ? '請假' : '未到'}`);
      void pushAttendeeToCloud(activeMeeting.id, updated);
    },
    [activeMeeting, mutateActiveMeeting, notify, pushAttendeeToCloud]
  );

  const handleUpdateStatusNote = useCallback(
    (attendeeId: string, note: string) => {
      const target = activeMeeting.attendees.find((a) => a.id === attendeeId);
      if (!target) return;
      const updated: Attendee = { ...target, statusNote: note || undefined };

      mutateActiveMeeting((m) => ({
        ...m,
        attendees: m.attendees.map((a) => (a.id === attendeeId ? updated : a)),
      }));

      if (cloudConfig.enabled) {
        if (noteSyncTimerRef.current) {
          window.clearTimeout(noteSyncTimerRef.current);
        }
        noteSyncTimerRef.current = window.setTimeout(() => {
          noteSyncTimerRef.current = null;
          void pushAttendeeToCloud(activeMeeting.id, updated);
        }, 700);
      }
    },
    [activeMeeting, cloudConfig.enabled, mutateActiveMeeting, pushAttendeeToCloud]
  );

  const handleCancelCheckIn = useCallback(
    (attendeeId: string) => {
      const target = activeMeeting.attendees.find((a) => a.id === attendeeId);
      if (!target) return;

      const updated: Attendee = {
        ...target,
        checkedIn: false,
        status: 'pending' as AttendanceStatus,
        statusNote: undefined,
        checkedInAt: undefined,
        signatureDataUrl: undefined,
      };

      mutateActiveMeeting((m) => ({
        ...m,
        attendees: m.attendees.map((a) => (a.id === attendeeId ? updated : a)),
      }));
      notify(`已將「${target.name}」重設為待報到`);
      void pushAttendeeToCloud(activeMeeting.id, updated);
    },
    [activeMeeting, mutateActiveMeeting, notify, pushAttendeeToCloud]
  );

  const handleAddWalkInForMeeting = useCallback(
    (targetMeeting: MeetingRecord | null, name: string, unit: string, title?: string): string => {
      const id = generateId('att');
      if (!targetMeeting) return id;
      const newPerson: Attendee = {
        id,
        name,
        unit,
        title,
        checkedIn: false,
        status: 'pending',
        isWalkIn: true,
      };
      mutateMeetingById(targetMeeting.id, (m) => ({
        ...m,
        attendees: [...m.attendees, newPerson],
      }));
      notify(`已現場補登「${name}」，請繼續手寫簽名`);
      void pushAttendeeToCloud(targetMeeting.id, newPerson);
      return id;
    },
    [mutateMeetingById, notify, pushAttendeeToCloud]
  );

  const handleAddWalkIn = useCallback(
    (name: string, unit: string, title?: string): string => {
      return handleAddWalkInForMeeting(activeMeeting, name, unit, title);
    },
    [activeMeeting, handleAddWalkInForMeeting]
  );

  const handleImportRoster = useCallback(
    (
      rows: Array<{ name: string; unit: string; title?: string }>,
      mode: 'replace' | 'append',
      importedMeeting?: Partial<MeetingInfo>
    ) => {
      const nextInfo = importedMeeting
        ? { ...activeMeeting.info, ...importedMeeting }
        : activeMeeting.info;

      const mapped: Attendee[] = rows.map((r) => ({
        id: generateId('att'),
        name: r.name,
        unit: r.unit,
        title: r.title,
        checkedIn: false,
        status: 'pending',
      }));

      mutateActiveMeeting((m) => ({
        ...m,
        info: nextInfo,
        attendees:
          mapped.length > 0 ? (mode === 'replace' ? mapped : [...m.attendees, ...mapped]) : m.attendees,
      }));

      if (cloudConfig.enabled) {
        void (async () => {
          try {
            await runCloudWrite(async () => {
              if (importedMeeting) {
                await syncUpsertMeeting(cloudConfig, { ...activeMeeting, info: nextInfo });
              }
              if (mapped.length > 0) {
                await syncImportAttendees(cloudConfig, activeMeeting.id, mapped, mode);
              }
            });
            if (mapped.length > 0) {
              syncPausedUntilRef.current = 0;
              await pullFromCloud(cloudConfig, true);
            }
          } catch (err) {
            handleCloudWriteError(err, '雲端批次匯入失敗');
          }
        })();
      }
    },
    [activeMeeting, cloudConfig, handleCloudWriteError, mutateActiveMeeting, pullFromCloud, runCloudWrite]
  );

  const handleAddAttendee = useCallback(
    (name: string, unit: string, title?: string) => {
      const newPerson: Attendee = {
        id: generateId('att'),
        name,
        unit,
        title,
        checkedIn: false,
        status: 'pending',
      };
      mutateActiveMeeting((m) => ({
        ...m,
        attendees: [...m.attendees, newPerson],
      }));
      void pushAttendeeToCloud(activeMeeting.id, newPerson);
    },
    [activeMeeting.id, mutateActiveMeeting, pushAttendeeToCloud]
  );

  const handleUpdateAttendee = useCallback(
    (id: string, patch: Partial<Pick<Attendee, 'name' | 'unit' | 'title'>>) => {
      const target = activeMeeting.attendees.find((a) => a.id === id);
      if (!target) return;
      const updated: Attendee = { ...target, ...patch };
      mutateActiveMeeting((m) => ({
        ...m,
        attendees: m.attendees.map((a) => (a.id === id ? updated : a)),
      }));
      notify('已更新與會人員資料');
      void pushAttendeeToCloud(activeMeeting.id, updated);
    },
    [activeMeeting, mutateActiveMeeting, notify, pushAttendeeToCloud]
  );

  const handleDeleteAttendee = useCallback(
    (id: string) => {
      const target = activeMeeting.attendees.find((a) => a.id === id);
      mutateActiveMeeting((m) => ({
        ...m,
        attendees: m.attendees.filter((a) => a.id !== id),
      }));
      notify('已移除該筆人員資料');

      if (cloudConfig.enabled && target) {
        void runCloudWrite(() => syncDeleteAttendee(cloudConfig, activeMeeting.id, target))
          .then(() => setLastSyncedAt(formatClockNow()))
          .catch((err: unknown) => {
            handleCloudWriteError(err, '雲端刪除人員失敗');
          });
      }
    },
    [activeMeeting, cloudConfig, handleCloudWriteError, mutateActiveMeeting, notify, runCloudWrite]
  );

  const handleUpdateDocAccess = useCallback(
    (nextPolicy: MeetingDocAccessPolicy) => {
      const updatedRecord: MeetingRecord = {
        ...activeMeeting,
        docAccess: nextPolicy,
        updatedAt: formatNowTimestamp(),
      };
      mutateActiveMeeting((m) => ({ ...m, docAccess: nextPolicy }));
      notify(
        nextPolicy.enabled ? '已更新會議文件存取設定' : '已立即關閉本場會議文件存取權限'
      );

      if (cloudConfig.enabled) {
        void runCloudWrite(() => syncUpsertMeeting(cloudConfig, updatedRecord))
          .then((spItemId) => {
            if (spItemId !== undefined && updatedRecord.spItemId !== spItemId) {
              setMeetings((prev) =>
                prev.map((m) => (m.id === updatedRecord.id ? { ...m, spItemId } : m))
              );
            }
            setLastSyncedAt(formatClockNow());
          })
          .catch((err: unknown) => {
            handleCloudWriteError(err, '同步文件存取權限失敗');
          });
      }
    },
    [activeMeeting, cloudConfig, handleCloudWriteError, mutateActiveMeeting, notify, runCloudWrite]
  );

  const handleUploadDocument = useCallback(
    async (file: File) => {
      const buffer = await file.arrayBuffer();
      const pageCount = await inspectPdfPageCount(buffer);
      const docId = generateId('doc');
      const newDoc: MeetingDocument = {
        id: docId,
        title: file.name.replace(/\.pdf$/i, '') || file.name,
        fileName: file.name,
        fileSize: file.size,
        pageCount,
        uploadedAt: formatNowTimestamp(),
      };

      // Always store in local IndexedDB for local mode & instant preview on current device
      await saveLocalDocBinary(docId, buffer);

      mutateActiveMeeting((m) => ({
        ...m,
        documents: [...(m.documents ?? []), newDoc],
      }));

      if (cloudConfig.enabled) {
        try {
          const base64 = arrayBufferToBase64(buffer);
          const spItemId = await runCloudWrite(() =>
            syncUploadMeetingDoc(cloudConfig, activeMeeting.id, newDoc, base64)
          );
          if (spItemId !== undefined) {
            setMeetings((prev) =>
              prev.map((m) =>
                m.id !== activeMeeting.id
                  ? m
                  : {
                      ...m,
                      documents: (m.documents ?? []).map((d) =>
                        d.id === docId ? { ...d, spItemId } : d
                      ),
                    }
              )
            );
          }
          setLastSyncedAt(formatClockNow());
          notify(`已上傳會議文件「${newDoc.title}」並同步至雲端`);
        } catch (err) {
          handleCloudWriteError(
            err,
            '已暫存於本機，但雲端上傳失敗（請確認 Power Automate 已設定 upload_doc）'
          );
        }
      } else {
        notify(`已新增會議文件「${newDoc.title}」`);
      }
    },
    [activeMeeting.id, cloudConfig, handleCloudWriteError, mutateActiveMeeting, notify, runCloudWrite]
  );

  const handleDeleteDocument = useCallback(
    (docId: string) => {
      const target = (activeMeeting.documents ?? []).find((d) => d.id === docId);
      if (!target) return;

      mutateActiveMeeting((m) => ({
        ...m,
        documents: (m.documents ?? []).filter((d) => d.id !== docId),
      }));
      void deleteLocalDocBinary(docId);
      notify(`已移除會議文件「${target.title}」`);

      if (cloudConfig.enabled) {
        void runCloudWrite(() => syncDeleteMeetingDoc(cloudConfig, activeMeeting.id, target))
          .then(() => setLastSyncedAt(formatClockNow()))
          .catch((err: unknown) => {
            handleCloudWriteError(err, '雲端刪除會議文件失敗');
          });
      }
    },
    [activeMeeting, cloudConfig, handleCloudWriteError, mutateActiveMeeting, notify, runCloudWrite]
  );

  const handleLoadDocumentBytes = useCallback(
    async (meetingCode: string, doc: MeetingDocument, allowLocalFallback = true): Promise<ArrayBuffer> => {
      // In cloud mode for attendees (allowLocalFallback=false), always fetch from Power Automate so server-side expiry is enforced
      if (cloudConfig.enabled) {
        try {
          return await fetchCloudMeetingDocBytes(cloudConfig, meetingCode, doc);
        } catch (err) {
          if (err instanceof CloudAuthError) {
            handleCloudAuthFailure(err);
            throw err;
          }
          if (err instanceof CloudDocExpiredError) {
            throw err;
          }
          // Fall back to local IndexedDB if uploader is previewing locally before configuring Power Automate get_doc
          if (allowLocalFallback) {
            const localBytes = await loadLocalDocBinary(doc.id);
            if (localBytes) return localBytes;
          }
          throw err;
        }
      }

      const localBytes = await loadLocalDocBinary(doc.id);
      if (!localBytes) {
        throw new Error('本機找不到此 PDF 檔案（若於其他裝置上傳，請啟用 SharePoint 雲端同步）。');
      }
      return localBytes;
    },
    [cloudConfig, handleCloudAuthFailure]
  );

  const handleClearAllSignatures = useCallback(() => {
    const clearedAttendees = activeMeeting.attendees.map((a) => ({
      ...a,
      checkedIn: false,
      status: 'pending' as AttendanceStatus,
      statusNote: undefined,
      checkedInAt: undefined,
      signatureDataUrl: undefined,
    }));

    mutateActiveMeeting((m) => ({
      ...m,
      attendees: clearedAttendees,
    }));
    notify('已清除全部簽名與報到狀態紀錄');

    if (cloudConfig.enabled) {
      void Promise.all(
        clearedAttendees.map((a) => syncUpsertAttendee(cloudConfig, activeMeeting.id, a))
      )
        .then(() => setLastSyncedAt(formatClockNow()))
        .catch((err: unknown) =>
          handleCloudWriteError(err, '部分雲端紀錄清除失敗，請按立即同步重試')
        );
    }
  }, [activeMeeting, cloudConfig, handleCloudWriteError, mutateActiveMeeting, notify]);

  const handleResetSampleData = useCallback(() => {
    const demo = createSampleMeetingRecord();
    if (cloudConfig.enabled) {
      notify('雲端同步模式不覆寫示範資料，請先切回本機模式再還原', 'error');
      return;
    }
    setMeetings([demo]);
    setActiveMeetingId(demo.id);
    notify('已還原示範會議與名單資料');
  }, [cloudConfig.enabled, notify]);

  const handleSaveAndConnectCloud = useCallback(
    (nextConfig: CloudSyncConfig, remoteMeetings: MeetingRecord[]) => {
      skipNextImmediatePullRef.current = true;
      setCloudConfig(nextConfig);
      applyRemoteMeetings(remoteMeetings);
      setShowPasscodeModal(false);
      setPasscodeModalError(null);
      setOpenCloudAdvanced(false);
      notify('已成功驗證公司通行碼並啟用 SharePoint 雲端同步');
    },
    [applyRemoteMeetings, notify]
  );

  const handleDisconnectCloud = useCallback(() => {
    setCloudConfig((prev) => ({ ...prev, enabled: false }));
    setLastSyncedAt(null);
    const localState = loadInitialLocalState();
    setMeetings(localState.meetings);
    setActiveMeetingId(localState.activeMeetingId);
    notify('已中斷雲端同步並切回本機模式');
  }, [notify]);

  const handleQuickPdfExport = async () => {
    setIsHeaderExporting(true);
    try {
      await generateAttendancePDF(meeting, attendees, stats);
      notify('PDF 簽到冊已產生並下載完成');
    } catch {
      notify('產生 PDF 時發生錯誤，請稍後再試', 'error');
    } finally {
      setIsHeaderExporting(false);
    }
  };

  const handleExitSpecialMode = useCallback(() => {
    saveSessionMode('admin', null);
    setLockedMeetingId(null);
    setViewMode('admin');
    setShowQrModal(false);
  }, []);

  const isInitialCloudLoading = cloudConfig.enabled && !hasCompletedInitialPull;

  const sharedOverlays = (
    <>
      <PasscodeInitModal
        open={showPasscodeModal}
        config={cloudConfig}
        initialError={passcodeModalError}
        onConnected={handleSaveAndConnectCloud}
        onUseLocalMode={() => {
          setShowPasscodeModal(false);
          setPasscodeModalError(null);
        }}
        onOpenAdvancedSettings={() => {
          setShowPasscodeModal(false);
          setPasscodeModalError(null);
          handleExitSpecialMode();
          setOpenCloudAdvanced(true);
          setActiveTab('cloud');
        }}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed right-5 bottom-5 z-50 flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-900 px-4 py-3 text-xs font-medium text-white shadow-lg"
        >
          {toast.type === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </>
  );

  // Mode 1: Dedicated Mobile QR Self-Check-In View
  if (viewMode === 'self_checkin') {
    return (
      <>
        <SelfCheckInView
          meeting={lockedMeeting}
          targetMeetingId={lockedMeetingId ?? activeMeeting.id}
          cloudEnabled={cloudConfig.enabled}
          isSyncing={isSyncing}
          isInitialLoading={isInitialCloudLoading}
          lastSyncedAt={lastSyncedAt}
          onCompleteCheckIn={(attendeeId, signatureDataUrl) =>
            handleCompleteCheckInForMeeting(lockedMeeting, attendeeId, signatureDataUrl)
          }
          onAddWalkIn={(name, unit, title) =>
            handleAddWalkInForMeeting(lockedMeeting, name, unit, title)
          }
          onLoadDocumentBytes={(doc) =>
            handleLoadDocumentBytes(lockedMeeting?.id ?? activeMeeting.id, doc, true)
          }
          onManualSync={() => void pullFromCloud(cloudConfig, false)}
          onOpenPasscodeModal={() => {
            setPasscodeModalError(null);
            setShowPasscodeModal(true);
          }}
          onExitToAdmin={handleExitSpecialMode}
        />
        <SecurePdfViewer
        open={Boolean(adminPreviewDoc)}
        doc={adminPreviewDoc}
        loadBytes={(doc) => handleLoadDocumentBytes(activeMeeting.id, doc, true)}
        watermarkText={
          docAccess.watermarkEnabled
            ? `僅供會議線上閱讀 · 承辦人預覽（${meeting.organizer || '主辦單位'}）· ${meeting.date || ''}`
            : null
        }
        accessAllowed
        expiresAtMs={null}
        expiresAtLabel={null}
        bypassExpiry
        onClose={() => setAdminPreviewDoc(null)}
      />

      {sharedOverlays}
      </>
    );
  }

  // Mode 2: Dedicated Public Tablet Kiosk View
  if (viewMode === 'tablet_kiosk') {
    return (
      <>
        <TabletKioskView
          meeting={lockedMeeting}
          targetMeetingId={lockedMeetingId ?? activeMeeting.id}
          stats={lockedStats}
          cloudEnabled={cloudConfig.enabled}
          isSyncing={isSyncing}
          isInitialLoading={isInitialCloudLoading}
          lastSyncedAt={lastSyncedAt}
          onCompleteCheckIn={(attendeeId, signatureDataUrl) =>
            handleCompleteCheckInForMeeting(lockedMeeting, attendeeId, signatureDataUrl)
          }
          onAddWalkIn={(name, unit, title) =>
            handleAddWalkInForMeeting(lockedMeeting, name, unit, title)
          }
          onManualSync={() => void pullFromCloud(cloudConfig, false)}
          onOpenQrModal={() => setShowQrModal(true)}
          onOpenPasscodeModal={() => {
            setPasscodeModalError(null);
            setShowPasscodeModal(true);
          }}
          onExitKiosk={handleExitSpecialMode}
        />

        {lockedMeeting && (
          <MeetingQrModal
            open={showQrModal}
            meeting={lockedMeeting}
            cloudConfig={cloudConfig}
            initialMode="self_checkin"
            hideModeSwitch
            onClose={() => setShowQrModal(false)}
            onOpenCloudSettings={() => {
              setPasscodeModalError(null);
              setShowPasscodeModal(true);
            }}
            onNotify={notify}
          />
        )}

        <SecurePdfViewer
        open={Boolean(adminPreviewDoc)}
        doc={adminPreviewDoc}
        loadBytes={(doc) => handleLoadDocumentBytes(activeMeeting.id, doc, true)}
        watermarkText={
          docAccess.watermarkEnabled
            ? `僅供會議線上閱讀 · 承辦人預覽（${meeting.organizer || '主辦單位'}）· ${meeting.date || ''}`
            : null
        }
        accessAllowed
        expiresAtMs={null}
        expiresAtLabel={null}
        bypassExpiry
        onClose={() => setAdminPreviewDoc(null)}
      />

      {sharedOverlays}
      </>
    );
  }

  const navItems: Array<{ id: WorkspaceTab; label: string }> = [
    { id: 'checkin', label: '現場簽到' },
    { id: 'setup', label: '會議與名單設定' },
    { id: 'export', label: '報表預覽與匯出' },
    { id: 'admin', label: '後臺管理' },
    { id: 'cloud', label: '雲端連線' },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('checkin')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1e3a5f]"
          >
            會簽通
          </button>

          {/* Zone 2: Clean Single-Line Navigation Links */}
          <nav aria-label="主要功能導覽" className="hidden items-center gap-7 md:flex">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative py-5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'font-semibold text-[#1e3a5f]'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-[#1e3a5f]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action CTA */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => void handleQuickPdfExport()}
              disabled={isHeaderExporting}
              className="min-h-[38px] rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1e3a5f] whitespace-nowrap shrink-0"
            >
              {isHeaderExporting ? '產製中…' : '匯出 PDF 簽到冊'}
            </button>
          </div>
        </div>

        {/* Mobile Tab Switcher (only shown < md) */}
        <nav
          aria-label="行動版導覽"
          className="flex border-t border-slate-100 bg-white px-2 md:hidden"
        >
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex-1 py-2.5 text-center text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-b-2 border-[#1e3a5f] font-semibold text-[#1e3a5f]'
                    : 'text-slate-500'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Workspace Viewport */}
      <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {activeTab !== 'cloud' && activeTab !== 'admin' && (
          <MeetingSwitcherBar
            meetings={meetings}
            activeMeetingId={activeMeeting.id}
            cloudEnabled={cloudConfig.enabled}
            autoSyncPaused={isEditingTabPaused}
            isSyncing={isSyncing}
            lastSyncedAt={lastSyncedAt}
            onSelectMeeting={setActiveMeetingId}
            onCreateMeeting={handleCreateMeeting}
            onDeleteMeeting={handleDeleteMeeting}
            onOpenMeetingQr={() => setShowQrModal(true)}
            onEnterTabletKiosk={() => {
              saveSessionMode('tablet_kiosk', activeMeeting.id);
              setLockedMeetingId(activeMeeting.id);
              setViewMode('tablet_kiosk');
            }}
            onManualSync={() => void pullFromCloud(cloudConfig, false)}
            onOpenCloudSettings={() => {
              setPasscodeModalError(null);
              setShowPasscodeModal(true);
            }}
          />
        )}

        {activeTab === 'checkin' && (
          <CheckInView
            meeting={meeting}
            attendees={attendees}
            documents={documents}
            docAccess={docAccess}
            stats={stats}
            onCompleteCheckIn={handleCompleteCheckIn}
            onMarkStatus={handleMarkStatus}
            onUpdateStatusNote={handleUpdateStatusNote}
            onCancelCheckIn={handleCancelCheckIn}
            onAddWalkIn={handleAddWalkIn}
            onUpdateDocAccess={handleUpdateDocAccess}
            onNavigateToSetup={() => setActiveTab('setup')}
          />
        )}

        {activeTab === 'setup' && (
          <SetupView
            meeting={meeting}
            attendees={attendees}
            documents={documents}
            docAccess={docAccess}
            onUpdateMeeting={handleUpdateMeetingInfo}
            onImportRoster={handleImportRoster}
            onAddAttendee={handleAddAttendee}
            onUpdateAttendee={handleUpdateAttendee}
            onDeleteAttendee={handleDeleteAttendee}
            onUploadDocument={handleUploadDocument}
            onDeleteDocument={handleDeleteDocument}
            onUpdateDocAccess={handleUpdateDocAccess}
            onPreviewDocument={setAdminPreviewDoc}
            onClearAllSignatures={handleClearAllSignatures}
            onResetSampleData={handleResetSampleData}
            onNotify={notify}
          />
        )}

        {activeTab === 'export' && (
          <ReportExportView
            meeting={meeting}
            attendees={attendees}
            stats={stats}
            onNotify={notify}
          />
        )}

        {activeTab === 'admin' && (
          <AdminDashboardView
            meetings={meetings}
            activeMeetingId={activeMeeting.id}
            cloudEnabled={cloudConfig.enabled}
            isSyncing={isSyncing}
            lastSyncedAt={lastSyncedAt}
            onOpenMeeting={(id, tab) => {
              setActiveMeetingId(id);
              setActiveTab(tab);
            }}
            onCreateMeeting={handleCreateMeeting}
            onToggleArchiveMeeting={handleToggleArchiveMeeting}
            onDeleteMeeting={handleDeleteMeeting}
            onManualSync={() => void pullFromCloud(cloudConfig, false)}
            onNotify={notify}
          />
        )}

        {activeTab === 'cloud' && (
          <CloudSyncView
            config={cloudConfig}
            lastSyncedAt={lastSyncedAt}
            openAdvancedByDefault={openCloudAdvanced}
            onSaveAndConnect={handleSaveAndConnectCloud}
            onDisconnect={handleDisconnectCloud}
            onNotify={notify}
          />
        )}
      </main>

      <MeetingQrModal
        open={showQrModal}
        meeting={activeMeeting}
        cloudConfig={cloudConfig}
        onClose={() => setShowQrModal(false)}
        onEnterTabletKiosk={() => {
          saveSessionMode('tablet_kiosk', activeMeeting.id);
          setLockedMeetingId(activeMeeting.id);
          setViewMode('tablet_kiosk');
        }}
        onOpenCloudSettings={() => {
          setPasscodeModalError(null);
          setShowPasscodeModal(true);
        }}
        onNotify={notify}
      />

      <SecurePdfViewer
        open={Boolean(adminPreviewDoc)}
        doc={adminPreviewDoc}
        loadBytes={(doc) => handleLoadDocumentBytes(activeMeeting.id, doc, true)}
        watermarkText={
          docAccess.watermarkEnabled
            ? `僅供會議線上閱讀 · 承辦人預覽（${meeting.organizer || '主辦單位'}）· ${meeting.date || ''}`
            : null
        }
        accessAllowed
        expiresAtMs={null}
        expiresAtLabel={null}
        bypassExpiry
        onClose={() => setAdminPreviewDoc(null)}
      />

      {sharedOverlays}
    </div>
  );
}
