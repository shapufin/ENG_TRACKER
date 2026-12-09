import { csvCell } from './csvSafe';
import type {
  MemberPeriodMetrics,
  PerformanceDocument,
  TicketPriority,
  TicketRecord,
  TicketStatus,
} from '@/src/types/performance';

export const MONTH_OPTIONS_2026 = [
  { key: '2026-12', label: 'December 2026', shortLabel: "Dec '26" },
  { key: '2026-11', label: 'November 2026', shortLabel: "Nov '26" },
  { key: '2026-10', label: 'October 2026', shortLabel: "Oct '26" },
  { key: '2026-09', label: 'September 2026', shortLabel: "Sep '26" },
  { key: '2026-08', label: 'August 2026', shortLabel: "Aug '26" },
  { key: '2026-07', label: 'July 2026', shortLabel: "Jul '26" },
  { key: '2026-06', label: 'June 2026', shortLabel: "Jun '26" },
  { key: '2026-05', label: 'May 2026', shortLabel: "May '26" },
  { key: '2026-04', label: 'April 2026', shortLabel: "Apr '26" },
  { key: '2026-03', label: 'March 2026', shortLabel: "Mar '26" },
  { key: '2026-02', label: 'February 2026', shortLabel: "Feb '26" },
  { key: '2026-01', label: 'January 2026', shortLabel: "Jan '26" },
] as const;

export const CHRONOLOGICAL_MONTHS_2026 = [...MONTH_OPTIONS_2026].reverse();

export function getMonthLabel(monthKey: string): string {
  return MONTH_OPTIONS_2026.find((m) => m.key === monthKey)?.label ?? monthKey;
}

export function getMonthShortLabel(monthKey: string): string {
  return MONTH_OPTIONS_2026.find((m) => m.key === monthKey)?.shortLabel ?? monthKey;
}

export function formatResolutionHours(hours: number | null): string {
  if (hours === null || Number.isNaN(hours)) return '—';
  return `${hours.toFixed(1)}h`;
}

export function formatSlaPct(pct: number | null): string {
  if (pct === null || Number.isNaN(pct)) return '—';
  return `${pct.toFixed(1)}%`;
}

export function computePercentile(sortedValues: number[], percentile: number): number | null {
  if (sortedValues.length === 0) return null;
  if (sortedValues.length === 1) return sortedValues[0];
  const idx = (percentile / 100) * (sortedValues.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const weight = idx - lo;
  return sortedValues[lo] * (1 - weight) + sortedValues[hi] * weight;
}

export function computeResolutionStats(tickets: TicketRecord[]) {
  const closed = tickets.filter((t) => t.status === 'closed');
  const open = tickets.filter((t) => t.status === 'open');
  const resolvedHours = tickets
    .map((t) => t.resolutionHours)
    .filter((v): v is number => v !== null && v >= 0)
    .sort((a, b) => a - b);

  const avgResolutionHours =
    resolvedHours.length > 0
      ? resolvedHours.reduce((sum, h) => sum + h, 0) / resolvedHours.length
      : null;

  const medianP50Hours = computePercentile(resolvedHours, 50);
  const p90Hours = computePercentile(resolvedHours, 90);

  const slaEvaluated = tickets.filter((t) => t.sla === 'met' || t.sla === 'breached');
  const slaMetCount = slaEvaluated.filter((t) => t.sla === 'met').length;
  const slaBreachedCount = slaEvaluated.filter((t) => t.sla === 'breached').length;
  const slaPct = slaEvaluated.length > 0 ? (slaMetCount / slaEvaluated.length) * 100 : null;

  return {
    total: tickets.length,
    closedTickets: closed.length,
    openTickets: open.length,
    avgResolutionHours,
    medianP50Hours,
    p90Hours,
    slaPct,
    slaMetCount,
    slaBreachedCount,
  };
}

export function getTicketStatusLabel(status: TicketStatus): string {
  switch (status) {
    case 'open':
      return 'Open';
    case 'closed':
      return 'Closed';
    case 'cancelled':
      return 'Cancelled';
    case 'other':
      return 'Other';
  }
}

export function getTicketPriorityLabel(priority: TicketPriority): string {
  switch (priority) {
    case 'critical':
      return 'Critical';
    case 'high':
      return 'High';
    case 'medium':
      return 'Medium';
    case 'low':
      return 'Low';
  }
}

export function getPriorityRank(priority: TicketPriority): number {
  switch (priority) {
    case 'critical':
      return 4;
    case 'high':
      return 3;
    case 'medium':
      return 2;
    case 'low':
      return 1;
  }
}

/** Export Team Breakdown summary CSV */
export function exportTeamSummaryCsv(rows: MemberPeriodMetrics[], filename: string) {
  const headers = [
    'Member',
    'Handle',
    'Team',
    'Tickets',
    'Closed',
    'Avg Resolution (h)',
    'Median P50 (h)',
    'P90 (h)',
    'SLA %',
    'SLA Met',
    'SLA Breached',
    'Fields Count',
  ];

  const escapeCell = csvCell;

  const lines = rows.map((r) => [
    r.member.name,
    r.member.handle,
    r.member.team,
    r.tickets,
    r.closedTickets,
    r.avgResolutionHours !== null ? r.avgResolutionHours.toFixed(2) : '',
    r.medianP50Hours !== null ? r.medianP50Hours.toFixed(2) : '',
    r.p90Hours !== null ? r.p90Hours.toFixed(2) : '',
    r.slaPct !== null ? r.slaPct.toFixed(1) : '',
    r.slaMetCount,
    r.slaBreachedCount,
    r.fieldCount,
  ]);

  downloadBlob(
    [headers, ...lines].map((row) => row.map(escapeCell).join(',')).join('\n'),
    filename,
    'text/csv;charset=utf-8;'
  );
}

/** Export ticket records CSV (for member year pack or filtered ticket export) */
export function exportTicketsCsv(tickets: TicketRecord[], filename: string) {
  const headers = [
    'Ticket ID',
    'Month',
    'Title',
    'Status',
    'Priority',
    'Category',
    'Assignee',
    'Requester',
    'Created',
    'Resolved',
    'Resolution (h)',
    'SLA Target (h)',
    'SLA',
  ];

  const escapeCell = csvCell;

  const lines = tickets.map((t) => [
    t.ticketId,
    t.monthKey,
    t.title,
    t.status,
    t.priority,
    t.category,
    t.assignee,
    t.requester,
    t.createdAt,
    t.resolvedAt ?? '',
    t.resolutionHours !== null ? t.resolutionHours.toFixed(2) : '',
    t.slaTargetHours,
    t.sla,
  ]);

  downloadBlob(
    [headers, ...lines].map((row) => row.map(escapeCell).join(',')).join('\n'),
    filename,
    'text/csv;charset=utf-8;'
  );
}

/** Download a simulated document artifact */
export function downloadPerformanceDocument(doc: PerformanceDocument) {
  const content = [
    `Document: ${doc.fileName}`,
    `Period: ${getMonthLabel(doc.monthKey)}`,
    `Rows: ${doc.rowCount}`,
    `Uploaded by: ${doc.uploadedBy} on ${doc.uploadedAt}`,
  ].join('\n');
  downloadBlob(content, doc.fileName.replace(/\.(pdf|xlsx)$/i, '.txt'), 'text/plain;charset=utf-8;');
}

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
