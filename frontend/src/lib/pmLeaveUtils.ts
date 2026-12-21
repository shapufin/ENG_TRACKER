import { csvCell } from "@/lib/csvSafe";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import type { PmLineManagerSummary, PmWorkspaceLeaveRow } from "@/services/pmWorkspaceService";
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
  if (requestType === "recovery_holiday") return "Recovery holiday";
  return requestType.replace(/_/g, " ");
}

export function buildPendingDecisionsCsv(
  rows: LeaveRequest[],
  lmMap: Map<number, PmLineManagerSummary>,
  todayIso: string
): string {
  const header = [
    "Line Manager",
    "Team",
    "Leave Type",
    "Start Date",
    "End Date",
    "Days",
    "Waiting (days)",
    "Status",
    "Submitted At",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const row of rows) {
    const lm = lmMap.get(row.user);
    const name = row.user_full_name || row.user_name || lm?.name || `User #${row.user}`;
    const waitingDays = waitingDaysFromTimestamp(row.submitted_at ?? row.created_at, todayIso);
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
        row.submitted_at ?? row.created_at ?? "",
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

export function buildTeamAvailabilityCsv(
  rows: Array<{ groupLabel: string; row: PmWorkspaceLeaveRow; bucketLabel: string }>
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
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const entry of rows) {
    const { groupLabel, row, bucketLabel } = entry;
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
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
