export interface AgendaItem {
  id: string;
  time?: string; // e.g. "14:00 - 14:20"
  topic: string; // Agenda item title
  presenter?: string; // Presenter or reporting unit
  description?: string; // Optional notes / details
  linkedDocId?: string; // Optional linked MeetingDocument.id
}

export interface MeetingInfo {
  title: string;
  date: string;
  time: string;
  location: string;
  host: string;
  organizer: string;
  notes: string;
  cateringInfo?: string; // Shared catering / meal pickup instructions shown after check-in
  agenda?: AgendaItem[]; // Structured meeting agenda (visible before check-in)
}

export type AttendanceStatus = 'pending' | 'checked_in' | 'leave' | 'absent';

export interface ProxyCheckInInfo {
  proxyName: string;
  proxyTitle?: string;
}

export interface Attendee {
  id: string;
  spItemId?: number; // SharePoint List Item numeric ID for direct updates
  employeeId?: string; // Optional employee / staff ID (員工編號)
  name: string;
  unit: string;
  title?: string;
  checkedIn: boolean;
  status?: AttendanceStatus;
  statusNote?: string; // Optional reason for leave/absent
  checkedInAt?: string; // Formatted timestamp YYYY-MM-DD HH:mm:ss
  signatureDataUrl?: string; // Transparent PNG data URL
  isWalkIn?: boolean;
  proxyName?: string; // Name of proxy attendee when attending on behalf of original invitee
  proxyTitle?: string; // Optional title/unit of proxy attendee
  mealPreference?: string; // Personal meal preference (e.g. 葷食, 素食, 不需用餐, or custom)
}

export type MeetingDocumentCategory = 'agenda' | 'slides' | 'attachment';

export const DOCUMENT_CATEGORY_LABELS: Record<MeetingDocumentCategory, string> = {
  agenda: '會議議程 PDF',
  slides: '簡報投影片',
  attachment: '會議附件',
};

export interface MeetingDocument {
  id: string; // Unique document code (DocId)
  spItemId?: number; // SharePoint Document Library Item ID
  title: string; // Display title
  fileName: string; // Original PDF filename
  fileSize: number; // Bytes
  pageCount?: number; // Total PDF pages
  uploadedAt: string; // YYYY-MM-DD HH:mm:ss
  category?: MeetingDocumentCategory; // 'agenda' | 'slides' | 'attachment' (default 'attachment')
}

export interface MeetingDocAccessPolicy {
  enabled: boolean; // Manual master switch (can immediately revoke access)
  accessEnd?: string; // Local datetime string YYYY-MM-DDTHH:mm
  watermarkEnabled: boolean; // Draw translucent anti-leak reader watermark on canvas
}

export type MeetingLifecycleStatus = 'active' | 'archived';

export type TenantRole = 'super_admin' | 'department';

export interface TenantInfo {
  role: TenantRole;
  department: string; // 'ALL' for super_admin, or specific department name (e.g. '法務室')
  label: string; // Display label (e.g. '總管理員' or '法務室')
}

export interface MeetingRecord {
  id: string;
  spItemId?: number; // SharePoint List Item numeric ID
  department?: string; // Owning department for multi-tenant isolation (e.g. '法務室')
  info: MeetingInfo;
  attendees: Attendee[];
  documents?: MeetingDocument[];
  docAccess?: MeetingDocAccessPolicy;
  status?: MeetingLifecycleStatus; // 'active' (default) | 'archived'
  createdAt?: string; // YYYY-MM-DD HH:mm:ss
  updatedAt?: string; // YYYY-MM-DD HH:mm:ss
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
  proxyCount: number; // Subset of attended who checked in via a proxy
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

export interface MealPreferenceStat {
  meal: string;
  total: number;
  attended: number;
}

export type WorkspaceTab = 'checkin' | 'materials' | 'setup' | 'export' | 'admin' | 'guide';

export type AppViewMode = 'admin' | 'self_checkin' | 'tablet_kiosk';

export type CheckInSyncResult = 'synced' | 'queued' | 'failed';

export type CheckInFilter = 'all' | 'pending' | 'checked_in' | 'leave' | 'absent';

export interface PenSettings {
  color: string;
  width: number;
}

export function getAttendeeStatus(attendee: Attendee): AttendanceStatus {
  if (attendee.status) return attendee.status;
  return attendee.checkedIn ? 'checked_in' : 'pending';
}
