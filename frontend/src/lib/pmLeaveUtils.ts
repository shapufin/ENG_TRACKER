import { csvCell } from "@/lib/csvSafe";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import type {
  PmLineManagerSummary,
  PmOvertimeStandbyEntry,
  PmOvertimeStandbyMemberRollup,
  PmWorkspaceLeaveRow,
} from "@/services/pmWorkspaceService";
import type { PmSlaLineManager } from "@/services/pmMetricsService";
import type { LeaveRequest } from "@/types";

export type AvailabilityPreset = "today" | "next_14d" | "this_month";
export type AvailabilityBucket =
  | "away_now"
  | "approved_upcoming"
  | "pending_lm"
  | "historical_approved";

export const AVAILABILITY_MAX_WINDOW_DAYS = 400;

/** Defense in depth; the API enforces the same restriction on PM reads. */
export function canShowPmLeaveNote(
  row: Pick<LeaveRequest, "status" | "request_type" | "end_date">,
  today: string
): boolean {
  return row.status === "pending" && row.request_type !== "sick" && row.end_date >= today;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function parseIsoUtc(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatIsoUtc(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Inclusive calendar month in UTC, independent of browser timezone. */
export function getMonthRangeIso(year: number, month: number): { from: string; to: string } {
  return {
    from: formatIsoUtc(new Date(Date.UTC(year, month, 1))),
    to: formatIsoUtc(new Date(Date.UTC(year, month + 1, 0))),
  };
}

export function buildMonthDays(year: number, month: number): string[] {
  const { from, to } = getMonthRangeIso(year, month);
  return Array.from({ length: diffIsoDays(from, to) + 1 }, (_, index) => shiftIsoDate(from, index));
}

export function shiftYearMonth(
  year: number,
  month: number,
  delta: number
): { year: number; month: number } {
  const date = new Date(Date.UTC(year, month + delta, 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() };
}

/** Shift a YYYY-MM-DD calendar date in UTC to avoid browser DST drift. */
export function shiftIsoDate(iso: string, deltaDays: number): string {
  const d = parseIsoUtc(iso);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return formatIsoUtc(d);
}

/** Inclusive day span between two YYYY-MM-DD strings (e.g. same day => 0 diff). */
export function diffIsoDays(fromIso: string, toIso: string): number {
  return Math.round((parseIsoUtc(toIso).getTime() - parseIsoUtc(fromIso).getTime()) / 86_400_000);
}

export function getAvailabilityPresetRange(
  preset: AvailabilityPreset,
  todayIso: string
): { from: string; to: string } {
  if (preset === "today") {
    return { from: todayIso, to: todayIso };
  }
  if (preset === "next_14d") {
    return { from: todayIso, to: shiftIsoDate(todayIso, 13) };
  }
  const [y, m] = todayIso.split("-").map(Number);
  const monthEnd = formatIsoUtc(new Date(Date.UTC(y, m, 0)));
  return { from: `${todayIso.slice(0, 7)}-01`, to: monthEnd };
}

export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && aEnd >= bStart;
}

/** Clip an inclusive leave interval to its visible calendar month. */
export function getMonthLeaveSegment(
  start: string,
  end: string,
  monthStart: string,
  monthEnd: string
) {
  if (!rangesOverlap(start, end, monthStart, monthEnd)) return null;
  const clippedStart = start < monthStart ? monthStart : start;
  const clippedEnd = end > monthEnd ? monthEnd : end;
  return {
    startDay: diffIsoDays(monthStart, clippedStart) + 1,
    dayCount: diffIsoDays(clippedStart, clippedEnd) + 1,
    continuesBefore: start < monthStart,
    continuesAfter: end > monthEnd,
  };
}

/** Days between a timestamp's Europe/Tirane calendar date and todayIso. */
export function waitingDaysFromTimestamp(
  isoTimestamp: string | null | undefined,
  todayIso: string
): number | null {
  if (!isoTimestamp) return null;
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return null;
  const submittedDay = currentBusinessDateISO(parsed);
  return Math.max(0, diffIsoDays(submittedDay, todayIso));
}

export function computeRequestOverlaps(
  req: { id: number; user: number; start_date: string; end_date: string },
  windowRows: PmWorkspaceLeaveRow[],
  lmClients: string[] = []
): {
  teamOverlaps: PmWorkspaceLeaveRow[];
  peerLmOverlaps: PmWorkspaceLeaveRow[];
  affectedClients: string[];
} {
  const teamOverlaps: PmWorkspaceLeaveRow[] = [];
  const peerLmOverlaps: PmWorkspaceLeaveRow[] = [];
  const clientSet = new Set<string>(lmClients);

  for (const row of windowRows) {
    if (row.id === req.id) continue;
    if (row.status !== "pending" && row.status !== "approved") continue;
    if (!rangesOverlap(req.start_date, req.end_date, row.start_date, row.end_date)) continue;

    if (!row.is_line_manager && row.line_manager_ids.includes(req.user)) {
      teamOverlaps.push(row);
      for (const client of row.clients) clientSet.add(client);
    } else if (row.is_line_manager && row.user_id !== req.user) {
      peerLmOverlaps.push(row);
    }
  }

  return {
    teamOverlaps,
    peerLmOverlaps,
    affectedClients: Array.from(clientSet).sort((a, b) => a.localeCompare(b)),
  };
}

export function classifyAvailabilityBucket(
  row: PmWorkspaceLeaveRow,
  todayIso: string
): AvailabilityBucket {
  if (row.status === "pending") return "pending_lm";
  if (row.status === "approved") {
    if (row.start_date <= todayIso && row.end_date >= todayIso) return "away_now";
    if (row.start_date > todayIso) return "approved_upcoming";
  }
  return "historical_approved";
}

export const AVAILABILITY_BUCKET_LABELS: Record<AvailabilityBucket, string> = {
  away_now: "Away now",
  approved_upcoming: "Approved upcoming",
  pending_lm: "Pending LM · not confirmed",
  historical_approved: "Approved (past)",
};

/** A Line Manager's own pending leave waits for the PM, not for a Line Manager. */
export function availabilityBucketLabel(
  row: Pick<PmWorkspaceLeaveRow, "is_line_manager">,
  bucket: AvailabilityBucket
): string {
  return bucket === "pending_lm" && row.is_line_manager
    ? "Pending your decision"
    : AVAILABILITY_BUCKET_LABELS[bucket];
}

export type PmSlaState = "breached" | "near_sla" | "healthy" | "unavailable";

export const PM_SLA_STATE_LABELS: Record<PmSlaState, string> = {
  breached: "Breached",
  near_sla: "Near SLA",
  healthy: "Healthy",
  unavailable: "Unavailable",
};

/** The engagement deadlines the PM Scorecard shows; queue size plays no part. */
export function pmSlaStateOf(sla: PmSlaLineManager | undefined): PmSlaState {
  if (!sla) return "unavailable";
  if (sla.breaches > 0) return "breached";
  if (sla.due_today > 0) return "near_sla";
  const judged = Object.values(sla.types ?? {}).reduce((sum, type) => sum + type.judged, 0);
  return judged > 0 || sla.waiting > 0 ? "healthy" : "unavailable";
}

export function formatShortDateRange(startIso: string, endIso: string): string {
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    if (!y || !m || !d) return iso;
    return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
  };
  return startIso === endIso ? fmt(startIso) : `${fmt(startIso)} – ${fmt(endIso)}`;
}

export function formatLeaveTypeLabel(requestType: string): string {
  if (requestType === "vacation") return "Annual leave";
  if (requestType === "sick") return "Sick leave";
  // The server sends employee leave to a PM without its type.
  if (requestType === "leave") return "Leave";
  if (requestType === "recovery_holiday") return "Recovery holiday";
  return requestType.replace(/_/g, " ");
}

/** Export exactly the filtered Line Manager rows shown on the page. */
export function buildLineManagersCsv(
  rows: PmLineManagerSummary[],
  slaById?: ReadonlyMap<number, PmSlaLineManager>
): string {
  const lines = [
    [
      "Line Manager",
      "Team",
      "Team members",
      "Clients",
      "SLA status",
      "Queue",
      "Waiting on you",
      "Away today",
      "On leave today",
      "Leave balance left",
      "Leave balance total",
    ]
      .map(csvCell)
      .join(","),
  ];
  for (const row of rows) {
    lines.push(
      [
        row.name,
        row.team_name ?? "",
        row.team_size,
        row.clients.join(", "),
        PM_SLA_STATE_LABELS[pmSlaStateOf(slaById?.get(row.id))],
        row.team_queue_count ?? "",
        row.pending_leave_count,
        row.away_today,
        row.on_leave_today ? "Yes" : "No",
        row.balance?.remaining ?? "Unavailable",
        row.balance ? row.balance.allowance + row.balance.carry_over : "Unavailable",
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

/** Match the server's carried count, which excludes rejected entries. */
export function filterPmHoursExportEntries(
  entries: PmOvertimeStandbyEntry[],
  carriedOnly: boolean
): PmOvertimeStandbyEntry[] {
  return carriedOnly
    ? entries.filter(
        (entry) => Boolean(entry.carried_over_from_month) && entry.status !== "rejected"
      )
    : entries;
}

/** Export all entries or restrict them to a supplied member set. */
const periodStatusLabel = (isOpen: boolean) => (isOpen ? "Provisional (open)" : "Closed");

export function buildPmHoursCsv(entries: PmOvertimeStandbyEntry[], isOpen: boolean): string {
  const header = [
    "Category",
    "Employee",
    "Work Date",
    "Payroll Month",
    "Carried From",
    "Start",
    "End",
    "Hours",
    "Status",
    "Clients",
    "Period Status",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const entry of entries) {
    lines.push(
      [
        entry.category,
        entry.user_name,
        entry.work_date,
        entry.payroll_month,
        entry.carried_over_from_month ?? "",
        entry.start_time ?? "",
        entry.end_time ?? "",
        entry.hours.toFixed(2),
        entry.status,
        entry.clients.join("; "),
        periodStatusLabel(isOpen),
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

export function buildPmHoursSummaryCsv(
  rows: {
    member: PmOvertimeStandbyMemberRollup;
    totals: Pick<
      PmOvertimeStandbyMemberRollup,
      | "approved_overtime_hours"
      | "pending_overtime_hours"
      | "overtime_count"
      | "approved_standby_hours"
      | "pending_standby_hours"
      | "standby_shifts"
      | "carried_count"
      | "pending_count"
    >;
  }[],
  isOpen: boolean
): string {
  const header = [
    "Employee",
    "Team",
    "Seniority",
    "Clients",
    "Approved Overtime Hours",
    "Pending Overtime Hours",
    "Overtime Entries",
    "Approved Standby Hours",
    "Pending Standby Hours",
    "Standby Shifts",
    "Carried Entries",
    "Pending Entries",
    "Period Status",
  ];
  return [
    header.map(csvCell).join(","),
    ...rows.map(({ member, totals }) =>
      [
        member.user_name,
        member.team_name ?? "",
        member.seniority ?? "",
        member.clients.join("; "),
        totals.approved_overtime_hours.toFixed(2),
        totals.pending_overtime_hours.toFixed(2),
        totals.overtime_count,
        totals.approved_standby_hours.toFixed(2),
        totals.pending_standby_hours.toFixed(2),
        totals.standby_shifts,
        totals.carried_count,
        totals.pending_count,
        periodStatusLabel(isOpen),
      ]
        .map(csvCell)
        .join(",")
    ),
  ].join("\r\n");
}

function pmDueStatusLabel(dueStatus: string): string {
  if (dueStatus === "overdue") return "Overdue";
  if (dueStatus === "due_today") return "Due today";
  if (dueStatus === "on_track") return "On track";
  return dueStatus;
}

export function buildPendingDecisionsCsv(
  rows: LeaveRequest[],
  lmMap: Map<number, PmLineManagerSummary>,
  todayIso: string,
  dueRows?: ReadonlyArray<{
    leave_request_id: number;
    due_on: string;
    due_status: string;
  }>
): string {
  const dueById = new Map((dueRows ?? []).map((row) => [row.leave_request_id, row]));
  const header = [
    "Line Manager",
    "Team",
    "Leave Type",
    "Start Date",
    "End Date",
    "Days",
    "Waiting (days)",
    "Status",
    "Reason",
    "Submitted At",
    "Balance year",
    "Remaining balance",
    "Due date",
    "Due status",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const row of rows) {
    const lm = lmMap.get(row.user);
    const name = row.user_full_name || row.user_name || lm?.name || `User #${row.user}`;
    const waitingDays = waitingDaysFromTimestamp(row.submitted_at ?? row.created_at, todayIso);
    const due = dueById.get(row.id);
    lines.push(
      [
        name,
        row.team_name ?? lm?.team_name ?? "",
        formatLeaveTypeLabel(row.request_type),
        row.start_date,
        row.end_date,
        row.days_requested,
        waitingDays ?? "",
        row.status,
        canShowPmLeaveNote(row, todayIso) ? (row.reason?.trim() ?? "") : "Not shown",
        row.submitted_at ?? row.created_at ?? "",
        lm?.balance?.year ?? "Unavailable",
        lm?.balance?.remaining ?? "Unavailable",
        due?.due_on ?? "Unavailable",
        due ? pmDueStatusLabel(due.due_status) : "Unavailable",
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

export function buildTeamAvailabilityCsv(
  rows: Array<{ groupLabel: string; row: PmWorkspaceLeaveRow; bucketLabel: string }>,
  options: {
    lineManagerNamesById?: ReadonlyMap<number, string>;
    from?: string;
    to?: string;
  } = {}
): string {
  const header = [
    "Group",
    "Person",
    "Role",
    "Team",
    "Clients",
    "Leave Type",
    "Start Date",
    "End Date",
    "Days in Window",
    "Status",
    "Line Manager",
    "Date range",
  ];
  const dateRange =
    options.from && options.to
      ? options.from === options.to
        ? options.from
        : `${options.from} to ${options.to}`
      : "";
  const lines = [header.map(csvCell).join(",")];
  for (const entry of rows) {
    const { groupLabel, row, bucketLabel } = entry;
    const lineManagerNames = row.line_manager_ids
      .map((id) => options.lineManagerNamesById?.get(id))
      .filter((name): name is string => Boolean(name))
      .join("; ");
    lines.push(
      [
        groupLabel,
        row.user_name,
        row.is_line_manager ? "Line Manager" : "Employee",
        row.team_name ?? "",
        row.clients.join(", "),
        formatLeaveTypeLabel(row.request_type),
        row.start_date,
        row.end_date,
        row.days_in_window,
        bucketLabel,
        lineManagerNames,
        dateRange,
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

/** Team vacations list: one row per leave entry shown in Timeline or List. */
export function buildTeamVacationsCsv(
  rows: PmWorkspaceLeaveRow[],
  options: {
    monthLabel: string;
    lineManagerId: number;
    balanceFor: (
      userId: number
    ) => { remaining: number; allowance: number; carry_over: number } | null;
  }
): string {
  const header = [
    "Month",
    "Person",
    "Role",
    "Team",
    "Clients",
    "Start",
    "End",
    "Days in month",
    "Total days",
    "Leave type",
    "Status",
    "Balance left",
    "Balance total",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const row of rows) {
    const balance = options.balanceFor(row.user_id);
    lines.push(
      [
        options.monthLabel,
        row.user_name,
        row.user_id === options.lineManagerId ? "Line Manager" : "Employee",
        row.team_name ?? "",
        row.clients.join("; "),
        row.start_date,
        row.end_date,
        row.days_in_window,
        row.days_counted ?? "Unavailable",
        formatLeaveTypeLabel(row.request_type),
        row.status === "approved"
          ? "Approved"
          : row.is_line_manager
            ? "Pending your decision"
            : "Pending Line Manager decision",
        balance?.remaining ?? "Unavailable",
        balance ? balance.allowance + balance.carry_over : "Unavailable",
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

/** The leading UTF-8 mark makes Excel read ë and ç correctly. */
export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([`\ufeff${csvContent}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
