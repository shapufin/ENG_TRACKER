export type OvertimeStatus = 'pending' | 'approved' | 'rejected';

export type EvidenceType = 'ticket' | 'request' | 'email_call' | 'other';

export type PayrollMonth = 'same_month' | 'next_month';

export type OvertimeViewMode = 'grouped-by-day' | 'all-entries';

export type OvertimeSortKey = 'date' | 'employee' | 'client' | 'ticketId' | 'hours' | 'status';

export type SortDirection = 'asc' | 'desc';

export type ShiftBand = 'day' | 'night' | 'weekend';

export interface OvertimeColumnVisibility {
  employee: boolean;
  client: boolean;
  ticketId: boolean;
  hours: boolean;
  payroll: boolean;
  evidence: boolean;
  status: boolean;
}

export interface OvertimeEntry {
  id: string;
  date: string; // YYYY-MM-DD
  employeeId: string;
  employeeName: string;
  employeeInitials: string;
  employeeHandle: string;
  client: string;
  evidenceType: EvidenceType;
  ticketId: string; // e.g., INC0111510, RN:12856437, or email/call ref
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  hours: number;
  overnight?: boolean;
  payroll: PayrollMonth;
  status: OvertimeStatus;
  description: string;
  submittedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  rejectionReason?: string;
}

export interface OvertimeDayGroup {
  groupKey: string; // `${date}__${employeeId}`
  date: string;
  employeeId: string;
  employeeName: string;
  employeeInitials: string;
  employeeHandle: string;
  entries: OvertimeEntry[];
  entryIds: string[];
  totalHours: number;
  clients: string[];
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  dominantStatus: OvertimeStatus;
  hasNightShift: boolean;
  hasWeekend: boolean;
}

export interface OvertimeFilters {
  viewMode: OvertimeViewMode;
  status: 'all' | OvertimeStatus;
  client: string;
  payroll: 'all' | PayrollMonth;
  search: string;
  startDate: string;
  endDate: string;
  sortKey: OvertimeSortKey;
  sortDirection: SortDirection;
}

export interface OvertimeFormPayload {
  id?: string;
  employeeId?: string;
  client: string;
  date: string;
  startTime: string;
  endTime: string;
  evidenceType: EvidenceType;
  ticketId: string;
  payroll: PayrollMonth;
  description: string;
}
