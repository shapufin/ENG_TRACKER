export type LeaveStatus = 'pending' | 'approved' | 'rejected';

export type LeaveType = 'vacation' | 'sick' | 'recovery';

export type LeaveViewMode = 'by-employee' | 'all-requests';

export type EmployeeSortKey =
  | 'employee'
  | 'team'
  | 'requests'
  | 'daysTaken'
  | 'pending'
  | 'balanceLeft';

export type SortDirection = 'asc' | 'desc';

export interface LeaveEmployee {
  id: string;
  name: string;
  handle: string;
  initials: string;
  role: string;
  team: string;
  manager: string;
  lineManager: string;
  annualAllowance: number;
  /** Remaining paid leave days (excluding currently pending requests) */
  balanceLeft: number;
}

export interface LeaveRecord {
  id: string;
  employeeId: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  days: number;
  type: LeaveType;
  status: LeaveStatus;
  reason?: string;
  /** e.g. "SIIWEB · Code 41" when imported from ERP/HRIS */
  importSource?: string;
  rejectionReason?: string;
  submittedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface EmployeeLeaveSummary {
  employee: LeaveEmployee;
  /** Filtered requests matching active table filters */
  filteredRequests: LeaveRecord[];
  /** All requests for the employee across the full year (used in modal history & 12-month strip) */
  allRequests: LeaveRecord[];
  requestCount: number;
  vacationCount: number;
  sickCount: number;
  recoveryCount: number;
  daysTaken: number;
  pendingCount: number;
  pendingDays: number;
  approvedDays: number;
  /** Latest pending request if any, for quick preview */
  nextPending: LeaveRecord | null;
}

export interface MonthlyLeaveSection {
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. "December 2026"
  items: Array<{
    record: LeaveRecord;
    employee: LeaveEmployee;
  }>;
  totalDays: number;
  pendingCount: number;
  itemIds: string[];
}

export interface LeaveFilters {
  viewMode: LeaveViewMode;
  status: 'all' | LeaveStatus;
  type: 'all' | LeaveType;
  manager: string; // 'all' or name
  lineManager: string; // 'all' or name
  team: string; // 'all' or team code
  search: string;
  startDate: string; // '' or YYYY-MM-DD
  endDate: string; // '' or YYYY-MM-DD
  lowBalanceOnly: boolean;
  sortKey: EmployeeSortKey;
  sortDirection: SortDirection;
}
