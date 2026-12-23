import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Cloud, Database, Lock, PenTool, ShieldCheck } from 'lucide-react';
import {
  getAttendeeStatus,
  type AppViewMode,
  AttendanceStatus,
  Attendee,
  CheckInSyncResult,
  CloudSyncConfig,
  MeetingDocAccessPolicy,
  MeetingDocument,
  MeetingDocumentCategory,
  MeetingInfo,
  MeetingRecord,
  ProxyCheckInInfo,
  type TenantInfo,
  WorkspaceTab,
} from './types/meeting';
import { createSampleAttendees, DEFAULT_MEETING_INFO } from './data/sampleData';
import { computeAttendanceStats } from './utils/attendanceStats';
import {
  clearLastFetchedTenant,
  CloudAuthError,
  CloudDocExpiredError,
  DEFAULT_CLOUD_CONFIG,
  fetchCloudMeetingDocBytes,
  fetchCloudState,
  fetchCloudStateWithTenant,
  getEffectiveReadUrl,
  getExpectedAdminPasscode,
  getLastFetchedTenant,
  hasEffectiveFlowUrls,
  isRetryableCloudError,
  normalizeCloudConfigForSave,
  parseMeetingShareHash,
  parseQuickConnectHash,
  syncDeleteAttendee,
  syncDeleteMeeting,
  syncDeleteMeetingDoc,
  syncImportAttendees,
  syncUploadMeetingDoc,
  syncUpdateMeetingDoc,
  syncUpsertAttendee,
  syncUpsertMeeting,
} from './utils/cloudSync';
import {
  buildPendingSyncKey,
  enqueuePendingAttendee,
  getAllPendingAttendees,
  incrementPendingRetry,
  loadCloudMeetingsSnapshot,
  overlayPendingQueueOnMeetings,
  removePendingAttendee,
  saveCloudMeetingsSnapshot,
  type PendingAttendeeSyncItem,
} from './utils/offlineQueue';
import {
  arrayBufferToBase64,
  deleteLocalDocBinary,
  deriveDefaultDocAccessEnd,
  getEffectiveDocAccessPolicy,
  loadLocalDocBinary,
  saveLocalDocBinary,
} from './utils/docStorage';
import { MeetingSwitcherBar } from './components/MeetingSwitcherBar';
import { PasscodeInitModal } from './components/PasscodeInitModal';
import { AdminUnlockModal } from './components/AdminUnlockModal';
import type { CloneMeetingOptions } from './components/CloneMeetingModal';

// Code-split views & heavy modals so initial load stays fast on mobile & tablets
const CheckInView = lazy(() =>
  import('./components/CheckInView').then((m) => ({ default: m.CheckInView }))
);
const SetupView = lazy(() =>
  import('./components/SetupView').then((m) => ({ default: m.SetupView }))
);
const ReportExportView = lazy(() =>
  import('./components/ReportExportView').then((m) => ({ default: m.ReportExportView }))
);
const CloudSyncView = lazy(() =>
  import('./components/CloudSyncView').then((m) => ({ default: m.CloudSyncView }))
);
const AdminDashboardView = lazy(() =>
  import('./components/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }))
);
const UserGuideView = lazy(() =>
  import('./components/UserGuideView').then((m) => ({ default: m.UserGuideView }))
);
const SelfCheckInView = lazy(() =>
  import('./components/SelfCheckInView').then((m) => ({ default: m.SelfCheckInView }))
);
const TabletKioskView = lazy(() =>
  import('./components/TabletKioskView').then((m) => ({ default: m.TabletKioskView }))
);
const MeetingQrModal = lazy(() =>
  import('./components/MeetingQrModal').then((m) => ({ default: m.MeetingQrModal }))
);
const CloneMeetingModal = lazy(() =>
  import('./components/CloneMeetingModal').then((m) => ({ default: m.CloneMeetingModal }))
);
const SecurePdfViewer = lazy(() =>
  import('./components/SecurePdfViewer').then((m) => ({ default: m.SecurePdfViewer }))
);
const TodayMaterialsView = lazy(() =>
  import('./components/TodayMaterialsView').then((m) => ({ default: m.TodayMaterialsView }))
);

const STORAGE_KEY_V2 = 'huiqiantong_meetings_v2';
const STORAGE_KEY_V1 = 'huiqiantong_meeting_checkin_v1';
const CLOUD_CONFIG_KEY = 'huiqiantong_cloud_config_v1';
const SESSION_MODE_KEY = 'huiqiantong_session_mode_v1';
const SESSION_CLOUD_CONFIG_KEY = 'huiqiantong_session_cloud_config_v1';
const SESSION_ADMIN_UNLOCKED_KEY = 'huiqiantong_admin_unlocked_v1';

function loadSessionAdminUnlocked(): boolean {
  try {
    return sessionStorage.getItem(SESSION_ADMIN_UNLOCKED_KEY) === '1';
  } catch {
    return false;
  }
}

function saveSessionAdminUnlocked(unlocked: boolean): void {
  try {
    if (unlocked) {
      sessionStorage.setItem(SESSION_ADMIN_UNLOCKED_KEY, '1');
    } else {
      sessionStorage.removeItem(SESSION_ADMIN_UNLOCKED_KEY);
    }
  } catch {
    // Ignore sessionStorage errors
  }
}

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

function loadSessionCloudConfig(): CloudSyncConfig | null {
  try {
    const raw = sessionStorage.getItem(SESSION_CLOUD_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CloudSyncConfig>;
      return normalizeCloudConfigForSave({ ...DEFAULT_CLOUD_CONFIG, ...parsed });
    }
  } catch {
    // Ignore sessionStorage errors
  }
  return null;
}

function saveSessionCloudConfig(config: CloudSyncConfig | null): void {
  try {
    if (!config) {
      sessionStorage.removeItem(SESSION_CLOUD_CONFIG_KEY);
    } else {
      sessionStorage.setItem(SESSION_CLOUD_CONFIG_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignore sessionStorage errors
  }
}

function saveSessionMode(mode: AppViewMode, meetingId: string | null): void {
  try {
    if (mode === 'admin' || !meetingId) {
      sessionStorage.removeItem(SESSION_MODE_KEY);
      sessionStorage.removeItem(SESSION_CLOUD_CONFIG_KEY);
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
    // Security: QR credentials are stored ONLY in sessionStorage (never persisted to localStorage)
    const shareHash = parseMeetingShareHash(window.location.hash);
    if (shareHash) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      saveSessionMode(shareHash.mode, shareHash.meetingId);

      const mergedCloud = shareHash.cloudConfig
        ? normalizeCloudConfigForSave({
            ...savedCloud,
            ...shareHash.cloudConfig,
            readUrl: savedCloud.readUrl,
            writeUrl: savedCloud.writeUrl,
            passcode: shareHash.cloudConfig.passcode || savedCloud.passcode,
            enabled: Boolean(shareHash.cloudConfig.passcode || savedCloud.passcode),
          })
        : savedCloud;

      if (shareHash.cloudConfig) {
        saveSessionCloudConfig(mergedCloud);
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
      const mergedFromHash = normalizeCloudConfigForSave({
        ...fromHash,
        readUrl: savedCloud.readUrl,
        writeUrl: savedCloud.writeUrl,
      });
      localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(mergedFromHash));
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      return {
        cloudConfig: mergedFromHash,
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
        const sessionCloud = loadSessionCloudConfig();
        return {
          cloudConfig: sessionCloud ?? savedCloud,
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
  const [isAdminMode, setIsAdminMode] = useState<boolean>(() => loadSessionAdminUnlocked());
  const [adminSubTab, setAdminSubTab] = useState<'records' | 'cloud'>('records');
  const [showAdminUnlockModal, setShowAdminUnlockModal] = useState(false);
  const pendingAdminTargetRef = useRef<{
    tab: WorkspaceTab;
    subTab?: 'records' | 'cloud';
    openAdvanced?: boolean;
  } | null>(null);
  const [showQrModal, setShowQrModal] = useState(false);
  const [adminPreviewDoc, setAdminPreviewDoc] = useState<MeetingDocument | null>(null);
  const [cloneSourceMeeting, setCloneSourceMeeting] = useState<MeetingRecord | null>(null);
  const [hasCompletedInitialPull, setHasCompletedInitialPull] = useState<boolean>(
    () => !initialLaunch.cloudConfig.enabled
  );

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('checkin');
  const [isHeaderExporting, setIsHeaderExporting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastCloudPullError, setLastCloudPullError] = useState<string | null>(null);
  const [tenantInfo, setTenantInfo] = useState<TenantInfo | null>(() => getLastFetchedTenant());
  const [departmentFilter, setDepartmentFilter] = useState<string>('ALL');
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [pendingQueue, setPendingQueue] = useState<PendingAttendeeSyncItem[]>([]);
  const [isFlushingQueue, setIsFlushingQueue] = useState(false);

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Debounce timers & anti-overwrite guards for cloud sync
  const meetingSyncTimerRef = useRef<number | null>(null);
  const noteSyncTimerRef = useRef<number | null>(null);
  const isSyncingRef = useRef(false);
  const skipNextImmediatePullRef = useRef(false);
  const inFlightWritesRef = useRef(0);
  const writeEpochRef = useRef(0);
  const syncPausedUntilRef = useRef(0);
  const consecutivePullFailuresRef = useRef(0);
  const activePasscodeRef = useRef(initialLaunch.cloudConfig.passcode.trim());
  const pendingQueueRef = useRef<PendingAttendeeSyncItem[]>([]);
  const isFlushingRef = useRef(false);
  const hasCompletedInitialPullRef = useRef(!initialLaunch.cloudConfig.enabled);
  const hasHydratedOfflineRef = useRef(false);

  const updatePendingQueueState = useCallback((next: PendingAttendeeSyncItem[]) => {
    pendingQueueRef.current = next;
    setPendingQueue(next);
  }, []);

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

  useEffect(() => {
    activePasscodeRef.current = cloudConfig.passcode.trim();
  }, [cloudConfig.passcode]);

  // Track browser online / offline connectivity
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Hydrate offline pending check-in queue & cached cloud snapshot on mount
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [queue, cachedSnapshot] = await Promise.all([
        getAllPendingAttendees(),
        loadCloudMeetingsSnapshot(),
      ]);
      if (cancelled) return;
      updatePendingQueueState(queue);

      if (initialLaunch.cloudConfig.enabled && cachedSnapshot && cachedSnapshot.length > 0) {
        const merged = overlayPendingQueueOnMeetings(cachedSnapshot, queue);
        if (!hasCompletedInitialPullRef.current) {
          setMeetings(merged);
          setActiveMeetingId((prevId) => {
            if (
              initialLaunch.lockedMeetingId &&
              merged.some((m) => m.id === initialLaunch.lockedMeetingId)
            ) {
              return initialLaunch.lockedMeetingId;
            }
            if (merged.some((m) => m.id === prevId)) {
              return prevId;
            }
            const firstActive = merged.find((m) => m.status !== 'archived');
            return (firstActive ?? merged[0]).id;
          });
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            hasCompletedInitialPullRef.current = true;
            setHasCompletedInitialPull(true);
          }
        } else if (queue.length > 0) {
          setMeetings((prev) => overlayPendingQueueOnMeetings(prev, queue));
        }
      } else if (queue.length > 0) {
        setMeetings((prev) => overlayPendingQueueOnMeetings(prev, queue));
      }

      hasHydratedOfflineRef.current = true;
    })();
    return () => {
      cancelled = true;
    };
    // Hydrate once on mount using initialLaunch values
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Security: in locked self-check-in / kiosk mode, only cache the single locked meeting in IndexedDB
  const scopeSnapshotForStorage = useCallback(
    (allMeetings: MeetingRecord[]): MeetingRecord[] => {
      if (viewMode !== 'admin' && lockedMeetingId) {
        return allMeetings.filter((m) => m.id === lockedMeetingId);
      }
      return allMeetings;
    },
    [viewMode, lockedMeetingId]
  );

  // Persist cloud meetings snapshot to IndexedDB so accidental offline reloads keep the roster & signatures
  useEffect(() => {
    if (!cloudConfig.enabled || !hasCompletedInitialPull || !hasHydratedOfflineRef.current) return;
    const scoped = scopeSnapshotForStorage(meetings);
    if (scoped.length === 0) return;
    const timer = window.setTimeout(() => {
      void saveCloudMeetingsSnapshot(scoped);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [meetings, cloudConfig.enabled, hasCompletedInitialPull, scopeSnapshotForStorage]);

  // Persist local state when in local mode
  useEffect(() => {
    if (cloudConfig.enabled || viewMode !== 'admin') return;
    try {
      const payload: StoredV2State = { meetings, activeMeetingId };
      localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(payload));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [meetings, activeMeetingId, cloudConfig.enabled, viewMode]);

  // Persist cloud config: admin mode uses localStorage; QR/kiosk modes stay isolated in sessionStorage
  useEffect(() => {
    try {
      if (viewMode === 'admin') {
        localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(cloudConfig));
      } else {
        saveSessionCloudConfig(cloudConfig);
      }
    } catch {
      // Ignore storage errors
    }
  }, [cloudConfig, viewMode]);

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
    (remote: MeetingRecord[], nextTenant?: TenantInfo | null) => {
      if (remote.length > 0) {
        const merged = overlayPendingQueueOnMeetings(remote, pendingQueueRef.current);
        setMeetings(merged);
        const scoped = scopeSnapshotForStorage(merged);
        if (scoped.length > 0) {
          void saveCloudMeetingsSnapshot(scoped);
        }
        setActiveMeetingId((prevId) => {
          if (lockedMeetingId && merged.some((m) => m.id === lockedMeetingId)) {
            return lockedMeetingId;
          }
          if (merged.some((m) => m.id === prevId)) {
            return prevId;
          }
          const firstActive = merged.find((m) => m.status !== 'archived');
          return (firstActive ?? merged[0]).id;
        });
      } else {
        // Remote SharePoint Lists returned 0 meetings for this tenant:
        // Clear any stale cached snapshot from a previous tenant so cross-unit meetings never leak on shared browsers.
        void saveCloudMeetingsSnapshot([]);
        const targetDept =
          nextTenant?.role === 'department' && nextTenant.department
            ? nextTenant.department
            : undefined;
        setMeetings((prev) => {
          const isSameTenantUnsavedDraft =
            prev.length === 1 &&
            !prev[0].spItemId &&
            prev[0].id !== 'mtg-demo-2026' &&
            (!targetDept || prev[0].department === targetDept);
          if (isSameTenantUnsavedDraft) {
            return prev;
          }
          const now = formatNowTimestamp();
          const blank: MeetingRecord = {
            id: generateId('mtg'),
            department: targetDept,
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
      hasCompletedInitialPullRef.current = true;
      setHasCompletedInitialPull(true);
    },
    [lockedMeetingId, scopeSnapshotForStorage]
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

  const flushOfflineQueue = useCallback(
    async (cfg: CloudSyncConfig, showToast = true): Promise<number> => {
      if (!cfg.enabled || isFlushingRef.current || pendingQueueRef.current.length === 0) {
        return 0;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (showToast) {
          notify('目前仍處於離線狀態，恢復連線後將自動補傳', 'error');
        }
        return 0;
      }

      isFlushingRef.current = true;
      setIsFlushingQueue(true);
      let flushedCount = 0;

      try {
        const snapshot = [...pendingQueueRef.current];
        for (const item of snapshot) {
          try {
            const spItemId = await runCloudWrite(() =>
              syncUpsertAttendee(cfg, item.meetingCode, item.attendee)
            );
            flushedCount += 1;

            // Only remove from queue if the attendee was not re-signed locally while upload was in flight
            const latestInQueue = pendingQueueRef.current.find((q) => q.key === item.key);
            const wasUpdatedDuringUpload =
              latestInQueue &&
              (latestInQueue.attendee.checkedInAt !== item.attendee.checkedInAt ||
                latestInQueue.attendee.signatureDataUrl !== item.attendee.signatureDataUrl);

            if (!wasUpdatedDuringUpload) {
              const nextQueue = await removePendingAttendee(item.key);
              updatePendingQueueState(nextQueue);
            }

            if (spItemId !== undefined && item.attendee.spItemId !== spItemId) {
              setMeetings((prev) =>
                prev.map((m) =>
                  m.id !== item.meetingCode
                    ? m
                    : {
                        ...m,
                        attendees: m.attendees.map((a) =>
                          a.id === item.attendee.id ? { ...a, spItemId } : a
                        ),
                      }
                )
              );
            }
          } catch (err) {
            if (err instanceof CloudAuthError) {
              handleCloudAuthFailure(err);
              notify(err.message, 'error');
              break;
            }
            await incrementPendingRetry(item.key);
            if (showToast) {
              notify(
                isRetryableCloudError(err)
                  ? '目前網路不穩，尚未補傳的簽到紀錄將稍後自動重試'
                  : err instanceof Error
                    ? err.message
                    : '補傳部分紀錄失敗，將保留於暫存佇列',
                'error'
              );
            }
            break;
          }
        }
      } finally {
        isFlushingRef.current = false;
        setIsFlushingQueue(false);
        if (flushedCount > 0) {
          setLastSyncedAt(formatClockNow());
          if (showToast) {
            notify(`已完成補傳 ${flushedCount} 筆離線簽到紀錄至 SharePoint`);
          }
        }
      }

      return flushedCount;
    },
    [handleCloudAuthFailure, notify, runCloudWrite, updatePendingQueueState]
  );

  const pullFromCloud = useCallback(
    async (cfg: CloudSyncConfig, silent = false) => {
      if (!cfg.enabled || !getEffectiveReadUrl(cfg) || isSyncingRef.current) return;

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (!silent) {
          notify('目前處於離線狀態，簽到紀錄已安全暫存於本機', 'error');
        }
        hasCompletedInitialPullRef.current = true;
        setHasCompletedInitialPull(true);
        return;
      }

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

      // Flush-Before-Pull: upload any queued offline check-ins before pulling remote state
      if (pendingQueueRef.current.length > 0) {
        await flushOfflineQueue(cfg, !silent);
      }

      const epochAtStart = writeEpochRef.current;
      isSyncingRef.current = true;
      setIsSyncing(true);
      if (!silent) {
        consecutivePullFailuresRef.current = 0;
        setLastCloudPullError(null);
      }
      try {
        const isLiteMode = viewMode === 'self_checkin';
        const { meetings: remote, tenant } = await fetchCloudStateWithTenant(cfg, 25000, {
          lite: isLiteMode,
        });
        // Discard stale response if user already switched to another passcode/unit while this poll was in-flight
        if (cfg.passcode.trim() !== activePasscodeRef.current) {
          return;
        }
        consecutivePullFailuresRef.current = 0;
        setLastCloudPullError(null);
        // Discard stale background snapshot if the user created/edited data while the poll was in-flight
        if (silent && writeEpochRef.current !== epochAtStart) {
          return;
        }
        if (tenant) {
          setTenantInfo(tenant);
        }
        applyRemoteMeetings(remote, tenant);
        if (!silent) {
          notify('已完成 SharePoint 雲端同步');
        }
      } catch (err) {
        if (cfg.passcode.trim() !== activePasscodeRef.current) {
          return;
        }
        if (err instanceof CloudAuthError) {
          consecutivePullFailuresRef.current = 0;
          setLastCloudPullError(null);
          handleCloudAuthFailure(err);
        } else {
          consecutivePullFailuresRef.current = Math.min(consecutivePullFailuresRef.current + 1, 5);
          const message = err instanceof Error ? err.message : '雲端同步失敗';
          setLastCloudPullError(message);
          if (!silent) {
            notify(message, 'error');
          }
        }
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
        hasCompletedInitialPullRef.current = true;
        setHasCompletedInitialPull(true);
      }
    },
    [applyRemoteMeetings, flushOfflineQueue, handleCloudAuthFailure, notify, viewMode]
  );

  const isEditingTabPaused =
    viewMode === 'admin' &&
    isAdminMode &&
    (activeTab === 'setup' || (activeTab === 'admin' && adminSubTab === 'cloud'));

  // Auto-flush offline queue & refresh immediately when browser regains network connectivity
  const prevOnlineRef = useRef(isOnline);
  useEffect(() => {
    const wasOffline = !prevOnlineRef.current;
    prevOnlineRef.current = isOnline;
    if (!wasOffline || !isOnline || !cloudConfig.enabled) return;

    void (async () => {
      if (pendingQueueRef.current.length > 0) {
        await flushOfflineQueue(cloudConfig, true);
      }
      if (!isEditingTabPaused) {
        syncPausedUntilRef.current = 0;
        await pullFromCloud(cloudConfig, true);
      }
    })();
  }, [isOnline, cloudConfig, isEditingTabPaused, flushOfflineQueue, pullFromCloud]);

  // Periodic background retry every 10s whenever online and offline queue still has items
  useEffect(() => {
    if (!cloudConfig.enabled || !isOnline || pendingQueue.length === 0) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void flushOfflineQueue(cloudConfig, true);
      }
    }, 10000);
    return () => window.clearInterval(timer);
  }, [cloudConfig, isOnline, pendingQueue.length, flushOfflineQueue]);

  // Auto-sync on mount and at configured interval when Cloud Mode is enabled (paused during editing tabs)
  // Self-check-in mobile clients only fetch on mount / manual refresh to prevent Power Automate throttling.
  // Admin & tablet kiosk clients use exponential backoff whenever cloud requests fail or time out.
  useEffect(() => {
    if (!cloudConfig.enabled) return;
    if (isEditingTabPaused) return;

    let cancelled = false;
    let timerId: number | null = null;

    const scheduleNext = () => {
      if (cancelled) return;
      if (viewMode === 'self_checkin' || cloudConfig.pollIntervalSec <= 0) return;

      const baseMs = Math.max(10, cloudConfig.pollIntervalSec) * 1000;
      const failures = consecutivePullFailuresRef.current;
      const delayMs =
        failures > 0 ? Math.min(120_000, baseMs * Math.pow(2, failures)) : baseMs;

      timerId = window.setTimeout(() => {
        void (async () => {
          if (document.visibilityState === 'visible') {
            await pullFromCloud(cloudConfig, true);
          }
          scheduleNext();
        })();
      }, delayMs);
    };

    void (async () => {
      if (skipNextImmediatePullRef.current) {
        skipNextImmediatePullRef.current = false;
      } else {
        await pullFromCloud(cloudConfig, true);
      }
      scheduleNext();
    })();

    return () => {
      cancelled = true;
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [cloudConfig, isEditingTabPaused, pullFromCloud, viewMode]);

  // Support re-scanning a QR code (#checkin=... / #kiosk=...) in an already-open browser tab
  useEffect(() => {
    const handleHashChange = () => {
      const shareHash = parseMeetingShareHash(window.location.hash);
      if (!shareHash) return;

      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      saveSessionMode(shareHash.mode, shareHash.meetingId);
      setViewMode(shareHash.mode);
      setLockedMeetingId(shareHash.meetingId);
      setActiveMeetingId(shareHash.meetingId);
      setLastCloudPullError(null);

      if (shareHash.cloudConfig) {
        setCloudConfig((prev) => {
          const merged = normalizeCloudConfigForSave({
            ...prev,
            ...shareHash.cloudConfig,
            readUrl: prev.readUrl,
            writeUrl: prev.writeUrl,
            passcode: shareHash.cloudConfig?.passcode || prev.passcode,
            enabled: Boolean(shareHash.cloudConfig?.passcode || prev.passcode),
          });
          saveSessionCloudConfig(merged);
          return merged;
        });
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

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
    async (meetingCode: string, updatedAttendee: Attendee): Promise<CheckInSyncResult> => {
      if (!cloudConfig.enabled) return 'synced';
      const syncKey = buildPendingSyncKey(meetingCode, updatedAttendee.id);
      try {
        const spItemId = await runCloudWrite(() =>
          syncUpsertAttendee(cloudConfig, meetingCode, updatedAttendee)
        );
        if (pendingQueueRef.current.some((q) => q.key === syncKey)) {
          const nextQueue = await removePendingAttendee(syncKey);
          updatePendingQueueState(nextQueue);
        }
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
        return 'synced';
      } catch (err) {
        if (err instanceof CloudAuthError) {
          // Preserve signature in IndexedDB so re-authenticating can immediately flush it
          const nextQueue = await enqueuePendingAttendee(meetingCode, updatedAttendee);
          updatePendingQueueState(nextQueue);
          handleCloudAuthFailure(err);
          notify(
            `${err.message}（此筆簽到紀錄已暫存於本機，重新驗證後將自動補傳）`,
            'error'
          );
          return 'failed';
        }
        if (isRetryableCloudError(err)) {
          const nextQueue = await enqueuePendingAttendee(meetingCode, updatedAttendee);
          updatePendingQueueState(nextQueue);
          return 'queued';
        }
        handleCloudWriteError(err, '寫入 SharePoint 失敗');
        return 'failed';
      }
    },
    [
      cloudConfig,
      handleCloudAuthFailure,
      handleCloudWriteError,
      notify,
      runCloudWrite,
      updatePendingQueueState,
    ]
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

  const handleUpdateMeetingDepartment = useCallback(
    (nextDept: string) => {
      const trimmed = nextDept.trim();
      const now = formatNowTimestamp();
      const updatedRecord: MeetingRecord = {
        ...activeMeeting,
        department: trimmed || undefined,
        updatedAt: now,
      };
      mutateActiveMeeting((m) => ({ ...m, department: trimmed || undefined }));

      if (cloudConfig.enabled) {
        if (meetingSyncTimerRef.current) {
          window.clearTimeout(meetingSyncTimerRef.current);
        }
        meetingSyncTimerRef.current = window.setTimeout(() => {
          meetingSyncTimerRef.current = null;
          void runCloudWrite(() => syncUpsertMeeting(cloudConfig, updatedRecord))
            .then(() => setLastSyncedAt(formatClockNow()))
            .catch((err: unknown) => {
              handleCloudWriteError(err, '同步會議所屬單位失敗');
            });
        }, 700);
      }
    },
    [activeMeeting, cloudConfig, handleCloudWriteError, mutateActiveMeeting, runCloudWrite]
  );

  const handleCreateMeeting = useCallback(() => {
    const now = formatNowTimestamp();
    const defaultDepartment =
      tenantInfo?.role === 'department'
        ? tenantInfo.department
        : departmentFilter !== 'ALL'
          ? departmentFilter
          : '法務室';
    const newRecord: MeetingRecord = {
      id: generateId('mtg'),
      department: defaultDepartment,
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
  }, [cloudConfig, departmentFilter, handleCloudWriteError, notify, runCloudWrite, tenantInfo]);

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

  const handleCloneMeetingConfirm = useCallback(
    (options: CloneMeetingOptions) => {
      if (!cloneSourceMeeting) return;
      const now = formatNowTimestamp();
      const nextInfo: MeetingInfo = {
        ...cloneSourceMeeting.info,
        title: options.title,
        date: options.date,
        time: options.time,
      };
      const sourceRoster = options.includeWalkIns
        ? cloneSourceMeeting.attendees
        : cloneSourceMeeting.attendees.filter((a) => !a.isWalkIn);

      const clonedAttendees: Attendee[] = sourceRoster.map((a) => ({
        id: generateId('att'),
        employeeId: a.employeeId,
        name: a.name,
        unit: a.unit,
        title: a.title,
        mealPreference: a.mealPreference,
        checkedIn: false,
        status: 'pending',
      }));

      const clonedRecord: MeetingRecord = {
        id: generateId('mtg'),
        info: nextInfo,
        attendees: clonedAttendees,
        documents: [],
        docAccess: {
          enabled: true,
          accessEnd: deriveDefaultDocAccessEnd(nextInfo),
          watermarkEnabled: cloneSourceMeeting.docAccess?.watermarkEnabled ?? true,
        },
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };

      writeEpochRef.current += 1;
      setMeetings((prev) => [clonedRecord, ...prev]);
      setActiveMeetingId(clonedRecord.id);
      setActiveTab('setup');
      setCloneSourceMeeting(null);
      notify(`已複製建立「${clonedRecord.info.title}」（沿用 ${clonedAttendees.length} 位名單，已清空舊簽名）`);

      if (cloudConfig.enabled) {
        void (async () => {
          try {
            let newSpItemId: number | undefined;
            await runCloudWrite(async () => {
              newSpItemId = await syncUpsertMeeting(cloudConfig, clonedRecord);
              if (clonedAttendees.length > 0) {
                await syncImportAttendees(cloudConfig, clonedRecord.id, clonedAttendees, 'replace');
              }
            });
            if (newSpItemId !== undefined) {
              setMeetings((prev) =>
                prev.map((m) => (m.id === clonedRecord.id ? { ...m, spItemId: newSpItemId } : m))
              );
            }
            setLastSyncedAt(formatClockNow());
          } catch (err) {
            handleCloudWriteError(err, '雲端同步複製會議失敗');
          }
        })();
      }
    },
    [cloneSourceMeeting, cloudConfig, handleCloudWriteError, notify, runCloudWrite]
  );

  const handleCompleteCheckInForMeeting = useCallback(
    async (
      targetMeeting: MeetingRecord | null,
      attendeeId: string,
      signatureDataUrl: string,
      proxy?: ProxyCheckInInfo
    ): Promise<CheckInSyncResult> => {
      if (!targetMeeting) return 'failed';
      const timestamp = formatNowTimestamp();
      const target = targetMeeting.attendees.find((a) => a.id === attendeeId);
      if (!target) return 'failed';

      const trimmedProxyName = proxy?.proxyName?.trim() || undefined;
      const trimmedProxyTitle = trimmedProxyName ? proxy?.proxyTitle?.trim() || undefined : undefined;

      const updated: Attendee = {
        ...target,
        checkedIn: true,
        status: 'checked_in' as AttendanceStatus,
        statusNote: undefined,
        checkedInAt: timestamp,
        signatureDataUrl,
        proxyName: trimmedProxyName,
        proxyTitle: trimmedProxyTitle,
      };

      mutateMeetingById(targetMeeting.id, (m) => ({
        ...m,
        attendees: m.attendees.map((a) => (a.id === attendeeId ? updated : a)),
      }));
      const syncResult = await pushAttendeeToCloud(targetMeeting.id, updated);
      if (syncResult === 'synced') {
        notify(
          trimmedProxyName
            ? `${trimmedProxyName} 已代理「${target.name}」完成簽名報到`
            : `${target.name} 已完成簽名報到`
        );
      } else if (syncResult === 'queued') {
        notify(
          trimmedProxyName
            ? `${trimmedProxyName} 已代理「${target.name}」簽到（離線暫存，連線恢復後自動補傳）`
            : `${target.name} 已完成簽到（離線暫存，連線恢復後自動補傳）`
        );
      }
      return syncResult;
    },
    [mutateMeetingById, notify, pushAttendeeToCloud]
  );

  const handleCompleteCheckIn = useCallback(
    (attendeeId: string, signatureDataUrl: string, proxy?: ProxyCheckInInfo) => {
      void handleCompleteCheckInForMeeting(activeMeeting, attendeeId, signatureDataUrl, proxy);
    },
    [activeMeeting, handleCompleteCheckInForMeeting]
  );

  const handleMarkStatus = useCallback(
    (attendeeId: string, status: 'leave' | 'absent', note?: string) => {
      const target = activeMeeting.attendees.find((a) => a.id === attendeeId);
      if (!target) return;

      const applyMark = () => {
        const timestamp = formatNowTimestamp();
        const updated: Attendee = {
          ...target,
          checkedIn: false,
          status,
          statusNote:
            note !== undefined ? note : target.status === status ? target.statusNote : undefined,
          checkedInAt: timestamp,
          signatureDataUrl: undefined,
          proxyName: undefined,
          proxyTitle: undefined,
        };

        mutateActiveMeeting((m) => ({
          ...m,
          attendees: m.attendees.map((a) => (a.id === attendeeId ? updated : a)),
        }));
        notify(`已將「${target.name}」標記為${status === 'leave' ? '請假' : '未到'}`);
        void pushAttendeeToCloud(activeMeeting.id, updated);
      };

      // Anti-overwrite safeguard: when local status is not checked_in (so no overwrite confirmation was shown),
      // verify against cloud first so a stale desktop tab cannot accidentally wipe a fresh tablet/phone signature.
      const wasLocallyCheckedIn = getAttendeeStatus(target) === 'checked_in';
      if (cloudConfig.enabled && !wasLocallyCheckedIn) {
        void (async () => {
          try {
            const remote = await fetchCloudState(cloudConfig);
            const remoteMeeting = remote.find((m) => m.id === activeMeeting.id);
            const remotePerson = remoteMeeting?.attendees.find((a) => a.id === attendeeId);
            if (remotePerson && getAttendeeStatus(remotePerson) === 'checked_in') {
              applyRemoteMeetings(remote);
              notify(
                `已攔截覆蓋：「${target.name}」剛剛已於其他裝置完成手寫簽到，已自動為您更新最新簽名紀錄！`,
                'error'
              );
              return;
            }
          } catch {
            // If offline or cloud check fails, allow marking locally
          }
          applyMark();
        })();
        return;
      }

      applyMark();
    },
    [
      activeMeeting,
      applyRemoteMeetings,
      cloudConfig,
      mutateActiveMeeting,
      notify,
      pushAttendeeToCloud,
    ]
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
        proxyName: undefined,
        proxyTitle: undefined,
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
      rows: Array<{
        name: string;
        employeeId?: string;
        unit: string;
        title?: string;
        mealPreference?: string;
      }>,
      mode: 'replace' | 'append',
      importedMeeting?: Partial<MeetingInfo>
    ) => {
      const nextInfo = importedMeeting
        ? { ...activeMeeting.info, ...importedMeeting }
        : activeMeeting.info;

      const mapped: Attendee[] = rows.map((r) => ({
        id: generateId('att'),
        employeeId: r.employeeId,
        name: r.name,
        unit: r.unit,
        title: r.title,
        mealPreference: r.mealPreference,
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
    (
      name: string,
      unit: string,
      title?: string,
      mealPreference?: string,
      employeeId?: string
    ) => {
      const newPerson: Attendee = {
        id: generateId('att'),
        employeeId,
        name,
        unit,
        title,
        mealPreference,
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
    (
      id: string,
      patch: Partial<Pick<Attendee, 'employeeId' | 'name' | 'unit' | 'title' | 'mealPreference'>>
    ) => {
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
      const syncKey = buildPendingSyncKey(activeMeeting.id, id);
      if (pendingQueueRef.current.some((q) => q.key === syncKey)) {
        void removePendingAttendee(syncKey).then(updatePendingQueueState);
      }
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
    [
      activeMeeting,
      cloudConfig,
      handleCloudWriteError,
      mutateActiveMeeting,
      notify,
      runCloudWrite,
      updatePendingQueueState,
    ]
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
    async (file: File, category: MeetingDocumentCategory = 'attachment') => {
      const buffer = await file.arrayBuffer();
      const { inspectPdfPageCount } = await import('./components/SecurePdfViewer');
      const pageCount = await inspectPdfPageCount(buffer);
      const docId = generateId('doc');
      const newDoc: MeetingDocument = {
        id: docId,
        title: file.name.replace(/\.pdf$/i, '') || file.name,
        fileName: file.name,
        fileSize: file.size,
        pageCount,
        uploadedAt: formatNowTimestamp(),
        category,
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

  const handleUpdateDocumentCategory = useCallback(
    (docId: string, category: MeetingDocumentCategory) => {
      const target = (activeMeeting.documents ?? []).find((d) => d.id === docId);
      if (!target || (target.category ?? 'attachment') === category) return;
      const updated: MeetingDocument = { ...target, category };

      mutateActiveMeeting((m) => ({
        ...m,
        documents: (m.documents ?? []).map((d) => (d.id === docId ? updated : d)),
      }));

      if (cloudConfig.enabled) {
        void runCloudWrite(() => syncUpdateMeetingDoc(cloudConfig, activeMeeting.id, updated))
          .then(() => setLastSyncedAt(formatClockNow()))
          .catch((err: unknown) => {
            handleCloudWriteError(
              err,
              '雲端更新文件類型失敗（請確認 Power Automate 已設定 update_doc）'
            );
          });
      }
    },
    [activeMeeting, cloudConfig, handleCloudWriteError, mutateActiveMeeting, runCloudWrite]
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
    async (
      meetingCode: string,
      doc: MeetingDocument,
      allowLocalFallback = true,
      allowExpiredLocalFallback = false
    ): Promise<ArrayBuffer> => {
      // In cloud mode for attendees (allowExpiredLocalFallback=false), always enforce server-side expiry
      if (cloudConfig.enabled) {
        try {
          return await fetchCloudMeetingDocBytes(cloudConfig, meetingCode, doc);
        } catch (err) {
          if (err instanceof CloudAuthError) {
            handleCloudAuthFailure(err);
            throw err;
          }
          if (err instanceof CloudDocExpiredError) {
            if (allowExpiredLocalFallback) {
              const localBytes = await loadLocalDocBinary(doc.id);
              if (localBytes) return localBytes;
            }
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
      proxyName: undefined,
      proxyTitle: undefined,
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
    (
      nextConfig: CloudSyncConfig,
      remoteMeetings: MeetingRecord[],
      explicitTenant?: TenantInfo | null
    ) => {
      activePasscodeRef.current = nextConfig.passcode.trim();
      writeEpochRef.current += 1;
      skipNextImmediatePullRef.current = true;
      setCloudConfig(nextConfig);
      const latestTenant = explicitTenant !== undefined ? explicitTenant : getLastFetchedTenant();
      setTenantInfo(latestTenant ?? null);
      setDepartmentFilter('ALL');
      applyRemoteMeetings(remoteMeetings, latestTenant);
      setShowPasscodeModal(false);
      setPasscodeModalError(null);
      setOpenCloudAdvanced(false);
      notify('已成功驗證公司通行碼並啟用 SharePoint 雲端同步');
      if (pendingQueueRef.current.length > 0) {
        void flushOfflineQueue(nextConfig, true);
      }
    },
    [applyRemoteMeetings, flushOfflineQueue, notify]
  );

  const handleDisconnectCloud = useCallback(() => {
    activePasscodeRef.current = '';
    writeEpochRef.current += 1;
    setCloudConfig((prev) => ({ ...prev, enabled: false }));
    setLastSyncedAt(null);
    setTenantInfo(null);
    clearLastFetchedTenant();
    setDepartmentFilter('ALL');
    const localState = loadInitialLocalState();
    setMeetings(localState.meetings);
    setActiveMeetingId(localState.activeMeetingId);
    notify('已中斷雲端同步並切回本機模式');
  }, [notify]);

  const handleQuickPdfExport = async () => {
    setIsHeaderExporting(true);
    try {
      const { generateAttendancePDF } = await import('./utils/pdfUtils');
      await generateAttendancePDF(meeting, attendees, stats);
      notify('PDF 簽到冊已產生並下載完成');
    } catch {
      notify('產生 PDF 時發生錯誤，請稍後再試', 'error');
    } finally {
      setIsHeaderExporting(false);
    }
  };

  // Dynamically update document.title for SPA accessibility & multi-tab clarity (WCAG 2.4.2)
  useEffect(() => {
    const meetingTitle = (
      viewMode === 'admin' ? activeMeeting.info.title : lockedMeeting?.info.title
    )?.trim();
    const tabLabels: Record<WorkspaceTab, string> = {
      checkin: '現場簽到',
      materials: '今日議程與附件',
      setup: '會議與名單設定',
      export: '報表預覽與匯出',
      admin: adminSubTab === 'cloud' ? '雲端連線設定' : '後臺管理',
      guide: '使用手冊',
    };

    if (viewMode === 'self_checkin') {
      document.title = meetingTitle
        ? `手機自助簽到｜${meetingTitle} — 玄墨議錄`
        : '手機自助簽到 — 玄墨議錄';
    } else if (viewMode === 'tablet_kiosk') {
      document.title = meetingTitle
        ? `公用平板簽到｜${meetingTitle} — 玄墨議錄`
        : '公用平板簽到 — 玄墨議錄';
    } else {
      const prefix = tabLabels[activeTab];
      document.title =
        meetingTitle && activeTab !== 'admin' && activeTab !== 'guide'
          ? `${prefix}｜${meetingTitle} — 玄墨議錄`
          : `${prefix} — 玄墨議錄`;
    }
  }, [viewMode, activeTab, adminSubTab, activeMeeting.info.title, lockedMeeting?.info.title]);

  const viewFallback = (
    <div className="flex min-h-[40vh] items-center justify-center p-8 text-xs font-medium text-slate-500">
      載入介面中…
    </div>
  );

  const handleExitSpecialMode = useCallback(() => {
    saveSessionMode('admin', null);
    setLockedMeetingId(null);
    setViewMode('admin');
    setShowQrModal(false);
  }, []);

  const handleRequestAdminAccess = useCallback(
    (target?: { tab: WorkspaceTab; subTab?: 'records' | 'cloud'; openAdvanced?: boolean }) => {
      if (isAdminMode) {
        if (target?.subTab) setAdminSubTab(target.subTab);
        if (target?.openAdvanced) setOpenCloudAdvanced(true);
        if (target?.tab) setActiveTab(target.tab);
        return;
      }
      pendingAdminTargetRef.current = target ?? { tab: 'admin', subTab: 'records' };
      setShowAdminUnlockModal(true);
    },
    [isAdminMode]
  );

  const handleAdminUnlocked = useCallback(
    (verifiedCloud?: {
      config: CloudSyncConfig;
      remoteMeetings: MeetingRecord[];
      tenant?: TenantInfo | null;
    }) => {
      if (verifiedCloud) {
        handleSaveAndConnectCloud(
          verifiedCloud.config,
          verifiedCloud.remoteMeetings,
          verifiedCloud.tenant
        );
      }
      saveSessionAdminUnlocked(true);
      setIsAdminMode(true);
      setShowAdminUnlockModal(false);
      const target = pendingAdminTargetRef.current;
      pendingAdminTargetRef.current = null;
      if (target?.subTab) setAdminSubTab(target.subTab);
      if (target?.openAdvanced) setOpenCloudAdvanced(true);
      if (target?.tab) setActiveTab(target.tab);
      notify('已解鎖並進入管理模式');
    },
    [handleSaveAndConnectCloud, notify]
  );

  const handleLockAdminMode = useCallback(() => {
    saveSessionAdminUnlocked(false);
    setIsAdminMode(false);
    setAdminSubTab('records');
    setOpenCloudAdvanced(false);
    setActiveTab((prev) => (prev === 'guide' ? 'guide' : 'checkin'));
    notify('已鎖定並返回精簡簽到模式');
  }, [notify]);

  const handleSafeNavigateTab = useCallback(
    (tab: WorkspaceTab, subTab?: 'records' | 'cloud') => {
      if (tab === 'checkin' || tab === 'guide') {
        setActiveTab(tab);
        return;
      }
      handleRequestAdminAccess({ tab, subTab });
    },
    [handleRequestAdminAccess]
  );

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
          handleRequestAdminAccess({ tab: 'admin', subTab: 'cloud', openAdvanced: true });
        }}
      />

      <AdminUnlockModal
        open={showAdminUnlockModal}
        cloudConfig={cloudConfig}
        onUnlocked={handleAdminUnlocked}
        onClose={() => {
          setShowAdminUnlockModal(false);
          pendingAdminTargetRef.current = null;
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
        <Suspense fallback={viewFallback}>
          <SelfCheckInView
            meeting={lockedMeeting}
            targetMeetingId={lockedMeetingId ?? activeMeeting.id}
            cloudEnabled={cloudConfig.enabled}
            isOnline={isOnline}
            pendingSyncCount={pendingQueue.length}
            isFlushingQueue={isFlushingQueue}
            isSyncing={isSyncing}
            isInitialLoading={isInitialCloudLoading}
            initialLoadError={lastCloudPullError}
            lastSyncedAt={lastSyncedAt}
            onCompleteCheckIn={(attendeeId, signatureDataUrl, proxy) =>
              handleCompleteCheckInForMeeting(lockedMeeting, attendeeId, signatureDataUrl, proxy)
            }
            onAddWalkIn={(name, unit, title) =>
              handleAddWalkInForMeeting(lockedMeeting, name, unit, title)
            }
            onLoadDocumentBytes={(doc) =>
              handleLoadDocumentBytes(lockedMeeting?.id ?? activeMeeting.id, doc, true)
            }
            onManualSync={() => void pullFromCloud(cloudConfig, false)}
            onFlushOfflineQueue={() => void flushOfflineQueue(cloudConfig, true)}
            onOpenPasscodeModal={() => {
              setPasscodeModalError(null);
              setShowPasscodeModal(true);
            }}
          />
        </Suspense>

        {sharedOverlays}
      </>
    );
  }

  // Mode 2: Dedicated Public Tablet Kiosk View
  if (viewMode === 'tablet_kiosk') {
    return (
      <>
        <Suspense fallback={viewFallback}>
          <TabletKioskView
            meeting={lockedMeeting}
            targetMeetingId={lockedMeetingId ?? activeMeeting.id}
            stats={lockedStats}
            cloudEnabled={cloudConfig.enabled}
            isOnline={isOnline}
            pendingSyncCount={pendingQueue.length}
            isFlushingQueue={isFlushingQueue}
            isSyncing={isSyncing}
            isInitialLoading={isInitialCloudLoading}
            lastSyncedAt={lastSyncedAt}
            onCompleteCheckIn={(attendeeId, signatureDataUrl, proxy) =>
              handleCompleteCheckInForMeeting(lockedMeeting, attendeeId, signatureDataUrl, proxy)
            }
            onAddWalkIn={(name, unit, title) =>
              handleAddWalkInForMeeting(lockedMeeting, name, unit, title)
            }
            onManualSync={() => void pullFromCloud(cloudConfig, false)}
            onFlushOfflineQueue={() => void flushOfflineQueue(cloudConfig, true)}
            onOpenQrModal={() => setShowQrModal(true)}
            onOpenPasscodeModal={() => {
              setPasscodeModalError(null);
              setShowPasscodeModal(true);
            }}
            exitPasscode={getExpectedAdminPasscode(cloudConfig) || undefined}
            onExitKiosk={handleExitSpecialMode}
          />
        </Suspense>

        {lockedMeeting && showQrModal && (
          <Suspense fallback={null}>
            <MeetingQrModal
              open={showQrModal}
              meeting={lockedMeeting}
              cloudConfig={cloudConfig}
              tenantRole={tenantInfo?.role}
              initialMode="self_checkin"
              hideModeSwitch
              onClose={() => setShowQrModal(false)}
              onOpenCloudSettings={() => {
                setPasscodeModalError(null);
                setShowPasscodeModal(true);
              }}
              onNotify={notify}
            />
          </Suspense>
        )}

        {sharedOverlays}
      </>
    );
  }

  const navItems: Array<{ id: WorkspaceTab; label: string }> = isAdminMode
    ? [
        { id: 'checkin', label: '現場簽到' },
        { id: 'materials', label: '今日議程與附件' },
        { id: 'setup', label: '會議與名單設定' },
        { id: 'export', label: '報表預覽與匯出' },
        { id: 'admin', label: '後臺管理' },
        { id: 'guide', label: '使用手冊' },
      ]
    : [
        { id: 'checkin', label: '現場簽到' },
        { id: 'materials', label: '今日議程與附件' },
        { id: 'guide', label: '使用手冊' },
      ];

  const availableDepartments = useMemo(() => {
    const set = new Set<string>();
    for (const m of meetings) {
      if (m.department?.trim()) set.add(m.department.trim());
    }
    if (tenantInfo?.role === 'department' && tenantInfo.department) {
      set.add(tenantInfo.department);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  }, [meetings, tenantInfo]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Keyboard Skip Link (WCAG 2.4.1) */}
      <a
        href="#main-content"
        className="visually-hidden no-print fixed top-2 left-2 z-50 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        跳至主要內容
      </a>

      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="no-print safe-top sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Brand Wordmark + Mode Badge */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('checkin')}
              title="玄墨議錄"
              aria-label="玄墨議錄，返回現場簽到"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1e3a5f] p-[2.5px] shadow-xs transition-colors hover:bg-[#152a46] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1e3a5f]"
            >
              <span
                className="flex h-full w-full items-center justify-center rounded-[5px] border border-white/60 text-base font-bold leading-none text-white"
                style={{ fontFamily: "'DFKai-SB', 'BiauKai', 'Noto Serif TC', serif" }}
              >
                墨
              </span>
            </button>
            <span
              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                isAdminMode
                  ? 'bg-[#1e3a5f]/10 text-[#1e3a5f]'
                  : 'bg-emerald-50 text-emerald-700'
              }`}
            >
              {isAdminMode ? '管理模式' : '簽到模式'}
            </span>
          </div>

          {/* Zone 2: Clean Single-Line Navigation Links */}
          <nav aria-label="主要功能" className="hidden items-center gap-7 md:flex">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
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

          {/* Zone 3: Mode-Appropriate Primary Actions */}
          <div className="flex items-center gap-2 shrink-0">
            {isAdminMode ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleQuickPdfExport()}
                  disabled={isHeaderExporting}
                  className="min-h-[38px] rounded-lg bg-[#1e3a5f] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#152a46] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1e3a5f] whitespace-nowrap shrink-0"
                >
                  {isHeaderExporting ? '產製中…' : '匯出 PDF 簽到冊'}
                </button>
                <button
                  type="button"
                  onClick={handleLockAdminMode}
                  title="鎖定管理功能並返回精簡簽到模式"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0"
                >
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">返回簽到模式</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => handleRequestAdminAccess({ tab: 'setup' })}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-[#1e3a5f] hover:text-[#1e3a5f] whitespace-nowrap shrink-0"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                管理模式
              </button>
            )}
          </div>
        </div>

        {/* Mobile Tab Switcher (only shown < md) */}
        <nav
          aria-label="行動版功能"
          className="flex overflow-x-auto border-t border-slate-100 bg-white px-2 md:hidden"
        >
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(item.id)}
                className={`shrink-0 px-3 py-2.5 text-center text-xs font-medium transition-colors whitespace-nowrap ${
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
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8"
      >
        {activeTab !== 'admin' && activeTab !== 'guide' && activeTab !== 'materials' && (
          <MeetingSwitcherBar
            meetings={meetings}
            activeMeetingId={activeMeeting.id}
            isAdminMode={isAdminMode}
            tenantInfo={tenantInfo}
            departmentFilter={departmentFilter}
            availableDepartments={availableDepartments}
            onChangeDepartmentFilter={setDepartmentFilter}
            cloudEnabled={cloudConfig.enabled}
            autoSyncPaused={isEditingTabPaused}
            isOnline={isOnline}
            pendingSyncCount={pendingQueue.length}
            isFlushingQueue={isFlushingQueue}
            isSyncing={isSyncing}
            lastSyncedAt={lastSyncedAt}
            onSelectMeeting={setActiveMeetingId}
            onCreateMeeting={handleCreateMeeting}
            onCloneMeeting={() => setCloneSourceMeeting(activeMeeting)}
            onDeleteMeeting={handleDeleteMeeting}
            onOpenMeetingQr={() => setShowQrModal(true)}
            onEnterTabletKiosk={() => {
              saveSessionMode('tablet_kiosk', activeMeeting.id);
              setLockedMeetingId(activeMeeting.id);
              setViewMode('tablet_kiosk');
            }}
            onManualSync={() => void pullFromCloud(cloudConfig, false)}
            onFlushOfflineQueue={() => void flushOfflineQueue(cloudConfig, true)}
            onOpenCloudSettings={() => {
              setPasscodeModalError(null);
              setShowPasscodeModal(true);
            }}
          />
        )}

        <Suspense fallback={viewFallback}>
          {activeTab === 'checkin' && (
            <CheckInView
              meeting={meeting}
              attendees={attendees}
              documents={documents}
              docAccess={docAccess}
              stats={stats}
              isAdminMode={isAdminMode}
              onCompleteCheckIn={handleCompleteCheckIn}
              onMarkStatus={handleMarkStatus}
              onUpdateStatusNote={handleUpdateStatusNote}
              onCancelCheckIn={handleCancelCheckIn}
              onAddWalkIn={handleAddWalkIn}
              onUpdateDocAccess={handleUpdateDocAccess}
              onNavigateToSetup={() => handleSafeNavigateTab('setup')}
            />
          )}

          {activeTab === 'materials' && (
            <TodayMaterialsView
              meetings={meetings}
              activeMeetingId={activeMeeting.id}
              onSelectMeeting={setActiveMeetingId}
              onGoToCheckIn={(id) => {
                setActiveMeetingId(id);
                setActiveTab('checkin');
              }}
              onLoadDocumentBytes={(m, doc) => handleLoadDocumentBytes(m.id, doc, true)}
            />
          )}

          {activeTab === 'setup' && isAdminMode && (
            <SetupView
              meeting={meeting}
              meetingDepartment={activeMeeting.department}
              isSuperAdmin={tenantInfo?.role === 'super_admin'}
              availableDepartments={availableDepartments}
              attendees={attendees}
              documents={documents}
              docAccess={docAccess}
              onUpdateMeeting={handleUpdateMeetingInfo}
              onUpdateMeetingDepartment={handleUpdateMeetingDepartment}
              onImportRoster={handleImportRoster}
              onAddAttendee={handleAddAttendee}
              onUpdateAttendee={handleUpdateAttendee}
              onDeleteAttendee={handleDeleteAttendee}
              onUploadDocument={handleUploadDocument}
              onUpdateDocumentCategory={handleUpdateDocumentCategory}
              onDeleteDocument={handleDeleteDocument}
              onUpdateDocAccess={handleUpdateDocAccess}
              onPreviewDocument={setAdminPreviewDoc}
              onClearAllSignatures={handleClearAllSignatures}
              onResetSampleData={handleResetSampleData}
              onNotify={notify}
            />
          )}

          {activeTab === 'export' && isAdminMode && (
            <ReportExportView
              meeting={meeting}
              attendees={attendees}
              stats={stats}
              onNotify={notify}
            />
          )}

          {activeTab === 'admin' && isAdminMode && (
            <div className="space-y-5">
              {/* Admin Sub-Tab Switcher: Records vs Cloud Sync Settings */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div className="flex items-center gap-1.5 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setAdminSubTab('records')}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      adminSubTab === 'records'
                        ? 'bg-white text-[#1e3a5f] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Database className="h-3.5 w-3.5" aria-hidden="true" />
                    全系統會議紀錄
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminSubTab('cloud')}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      adminSubTab === 'cloud'
                        ? 'bg-white text-[#1e3a5f] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                    雲端連線設定
                  </button>
                </div>

                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    管理模式已解鎖
                  </span>
                  <button
                    type="button"
                    onClick={handleLockAdminMode}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap"
                  >
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    立即鎖定
                  </button>
                </div>
              </div>

              {adminSubTab === 'records' ? (
                <AdminDashboardView
                  meetings={meetings}
                  activeMeetingId={activeMeeting.id}
                  tenantInfo={tenantInfo}
                  cloudEnabled={cloudConfig.enabled}
                  isSyncing={isSyncing}
                  lastSyncedAt={lastSyncedAt}
                  onOpenMeeting={(id, tab) => {
                    setActiveMeetingId(id);
                    setActiveTab(tab);
                  }}
                  onCreateMeeting={handleCreateMeeting}
                  onCloneMeeting={(source) => setCloneSourceMeeting(source)}
                  onToggleArchiveMeeting={handleToggleArchiveMeeting}
                  onDeleteMeeting={handleDeleteMeeting}
                  onManualSync={() => void pullFromCloud(cloudConfig, false)}
                  onNotify={notify}
                />
              ) : (
                <CloudSyncView
                  config={cloudConfig}
                  lastSyncedAt={lastSyncedAt}
                  openAdvancedByDefault={openCloudAdvanced}
                  onSaveAndConnect={handleSaveAndConnectCloud}
                  onDisconnect={handleDisconnectCloud}
                  onNotify={notify}
                />
              )}
            </div>
          )}

          {activeTab === 'guide' && (
            <UserGuideView
              isAdminMode={isAdminMode}
              isSuperAdmin={tenantInfo?.role === 'super_admin'}
              onNavigate={handleSafeNavigateTab}
              onOpenAdminUnlock={() => handleRequestAdminAccess({ tab: 'admin', subTab: 'records' })}
            />
          )}
        </Suspense>
      </main>

      <footer className="no-print safe-bottom mt-auto border-t border-slate-200/70 bg-white/60 py-3">
        <div className="mx-auto flex max-w-[1360px] items-center justify-center gap-2 px-4 text-slate-400">
          <PenTool className="h-3.5 w-3.5 shrink-0 text-[#1e3a5f]/70" aria-hidden="true" />
          <span className="text-[11px] font-medium tracking-wide text-slate-400">玄墨</span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span
            className="text-[15px] leading-none text-slate-500"
            style={{ fontFamily: "'Dancing Script', 'Segoe Script', 'Bradley Hand', cursive" }}
          >
            Crafted by Lee YU CHUN
          </span>
        </div>
      </footer>

      {showQrModal && (
        <Suspense fallback={null}>
          <MeetingQrModal
            open={showQrModal}
            meeting={activeMeeting}
            cloudConfig={cloudConfig}
            tenantRole={tenantInfo?.role}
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
        </Suspense>
      )}

      {adminPreviewDoc && (
        <Suspense fallback={null}>
          <SecurePdfViewer
            open={Boolean(adminPreviewDoc)}
            doc={adminPreviewDoc}
            loadBytes={(doc) => handleLoadDocumentBytes(activeMeeting.id, doc, true, true)}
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
        </Suspense>
      )}

      {cloneSourceMeeting && (
        <Suspense fallback={null}>
          <CloneMeetingModal
            open={Boolean(cloneSourceMeeting)}
            sourceMeeting={cloneSourceMeeting}
            onCancel={() => setCloneSourceMeeting(null)}
            onConfirm={handleCloneMeetingConfirm}
          />
        </Suspense>
      )}

      {sharedOverlays}
    </div>
  );
}
