export type PerformanceTab = 'monthly' | 'yearly' | 'documents';

export type MemberPeriodMode = 'monthly' | 'yearly';

export type TicketStatus = 'open' | 'closed' | 'cancelled' | 'other';

export type TicketPriority = 'critical' | 'high' | 'medium' | 'low';

export type SlaOutcome = 'met' | 'breached' | 'pending';

export type MemberSortKey = 'name' | 'tickets' | 'avgResolution' | 'slaPct';

export type TicketSortKey = 'ticketId' | 'created' | 'resolutionHours' | 'priority' | 'sla';

export type SortDirection = 'asc' | 'desc';

export interface PerformanceMember {
  id: string;
  name: string;
  initials: string;
  handle: string;
  team: string;
  role: string;
  discoveredFields: string[];
}

export interface TicketRecord {
  id: string;
  ticketId: string; // e.g. INC0114820
  memberId: string;
  monthKey: string; // YYYY-MM e.g. 2026-11
  title: string;
  status: TicketStatus;
  priority: TicketPriority;
  category: string;
  assignee: string;
  requester: string;
  createdAt: string; // YYYY-MM-DD HH:MM
  resolvedAt: string | null;
  resolutionHours: number | null;
  slaTargetHours: number;
  sla: SlaOutcome;
}

export interface PerformanceDocument {
  id: string;
  memberId: string | null; // null = team-level document
  monthKey: string;
  fileName: string;
  fileType: 'csv' | 'xlsx' | 'pdf';
  sizeLabel: string;
  rowCount: number;
  uploadedBy: string;
  uploadedAt: string;
}

export interface MonthlyTrendPoint {
  monthKey: string; // YYYY-MM
  label: string; // e.g. Nov '26
  tickets: number;
  avgResolutionHours: number | null;
  slaPct: number | null;
  teamAvgHours?: number | null;
}

export interface MemberPeriodMetrics {
  member: PerformanceMember;
  tickets: number;
  closedTickets: number;
  openTickets: number;
  avgResolutionHours: number | null;
  medianP50Hours: number | null;
  p90Hours: number | null;
  slaPct: number | null;
  slaMetCount: number;
  slaBreachedCount: number;
  fieldCount: number;
  hasData: boolean;
}

export interface BreakdownItem {
  key: string;
  label: string;
  count: number;
  pct: number;
}

export interface TicketFilters {
  search: string;
  status: 'all' | TicketStatus;
  priority: 'all' | TicketPriority;
  category: string;
  assignee: string;
  requester: string;
  sla: 'all' | SlaOutcome;
}
