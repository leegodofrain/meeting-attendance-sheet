export interface MeetingInfo {
  title: string;
  date: string;
  time: string;
  location: string;
  host: string;
  organizer: string;
  notes: string;
}

export type AttendanceStatus = 'pending' | 'checked_in' | 'leave' | 'absent';

export interface Attendee {
  id: string;
  spItemId?: number; // SharePoint List Item numeric ID for direct updates
  name: string;
  unit: string;
  title?: string;
  checkedIn: boolean;
  status?: AttendanceStatus;
  statusNote?: string; // Optional reason for leave/absent
  checkedInAt?: string; // Formatted timestamp YYYY-MM-DD HH:mm:ss
  signatureDataUrl?: string; // Transparent PNG data URL
  isWalkIn?: boolean;
}

export interface MeetingRecord {
  id: string;
  spItemId?: number; // SharePoint List Item numeric ID
  info: MeetingInfo;
  attendees: Attendee[];
}

export interface CloudSyncConfig {
  enabled: boolean;
  readUrl: string;
  writeUrl: string;
  passcode: string;
  pollIntervalSec: number;
}

export interface AttendanceStats {
  expected: number;
  attended: number;
  leave: number;
  absent: number; // pending + explicitly marked absent
  markedAbsent: number;
  rate: number; // 0 to 100
}

export interface UnitAttendanceStat {
  unit: string;
  expected: number;
  attended: number;
  leave: number;
  absent: number;
  rate: number;
}

export type WorkspaceTab = 'checkin' | 'setup' | 'export' | 'cloud';

export type AppViewMode = 'admin' | 'self_checkin' | 'tablet_kiosk';

export type CheckInFilter = 'all' | 'pending' | 'checked_in' | 'leave' | 'absent';

export interface PenSettings {
  color: string;
  width: number;
}

export function getAttendeeStatus(attendee: Attendee): AttendanceStatus {
  if (attendee.status) return attendee.status;
  return attendee.checkedIn ? 'checked_in' : 'pending';
}
