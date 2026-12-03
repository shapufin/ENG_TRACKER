import { exportData } from "@/utils/exportUtils";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import type { OvertimeLog, StandbyLog, LeaveRequest, Status } from "@/types";
import type { DayGroupedOvertimeLog } from "@/lib/overtimeDayGroups";
import type { StandbyRotationLog, DayGroupedStandbyLog } from "@/lib/standbyDayGroups";
import type { ClusteredLeaveRequest } from "@/lib/leaveRangeGroups";

export type TeamTab = "overtime" | "standby" | "leave";

const name = (r: { user_full_name?: string; user_name?: string }) =>
  r.user_full_name || r.user_name || "";
const payroll = (r: { is_carried_over?: boolean; requested_period_label?: string | null }) =>
  r.is_carried_over
    ? r.requested_period_label
      ? `Next month (${r.requested_period_label})`
      : "Next month"
    : "Same month";
const status = (s: Status | "cancelled" | undefined) => s ?? "";

const OVERTIME_HEADERS = [
  "Employee",
  "Code",
  "Date",
  "Start",
  "End",
  "Hours",
  "Client",
  "Payroll",
  "Tickets",
  "Status",
  "Description",
];

const overtimeRow = (r: OvertimeLog): string[] => [
  name(r),
  r.user_code ?? "",
  formatDateDDMMYYYY(r.date),
  r.start_time?.slice(0, 5) ?? "",
  r.end_time?.slice(0, 5) ?? "",
  String(r.hours ?? ""),
  r.client_name ?? "",
  payroll(r),
  (r.ticket_references ?? []).join("; "),
  status(r.status),
  r.description ?? "",
];

/** One CSV row per underlying record: grouped day/rotation rows flatten to their blocks/segments. */
const flattenOvertime = (rows: readonly (OvertimeLog | DayGroupedOvertimeLog)[]): OvertimeLog[] =>
  rows.flatMap((r) => {
    const blocks = (r as DayGroupedOvertimeLog).blocks;
    if (blocks && blocks.length > 0) {
      return blocks.map((b) => ({
        ...r,
        id: b.id,
        start_time: b.start_time,
        end_time: b.end_time,
        hours: b.hours,
        status: b.status,
        client_name: b.client_name,
        ticket_references: b.ticket_references ?? [],
        description: b.description ?? "",
        is_carried_over: b.is_carried_over ?? r.is_carried_over,
      }));
    }
    return [r as OvertimeLog];
  });

const dayToLogs = (day: DayGroupedStandbyLog): StandbyLog[] => {
  const segments = day.segments;
  if (segments && segments.length > 0) {
    return segments.map((s) => ({
      ...day,
      id: s.id,
      start_time: s.start_time,
      end_time: s.end_time,
      hours: s.hours,
      status: s.status,
      is_carried_over: s.is_carried_over,
    }));
  }
  return [day];
};

/** One CSV row per underlying record: rotation rows flatten to days, day rows to segments. */
const flattenStandby = (rows: readonly (StandbyLog | StandbyRotationLog)[]): StandbyLog[] =>
  rows.flatMap((r) => {
    const rotation = r as StandbyRotationLog;
    if (rotation.days && rotation.days.length > 0) {
      return rotation.days.flatMap(dayToLogs);
    }
    return dayToLogs(r as DayGroupedStandbyLog);
  });

const STANDBY_HEADERS = [
  "Employee",
  "Code",
  "Date",
  "Start",
  "End",
  "Hours",
  "Pattern",
  "Payroll",
  "Status",
  "Description",
];

const standbyRow = (r: StandbyLog): string[] => [
  name(r),
  r.user_code ?? "",
  formatDateDDMMYYYY(r.date),
  r.start_time?.slice(0, 5) ?? "",
  r.end_time?.slice(0, 5) ?? "",
  String(r.hours ?? ""),
  r.pattern_name ?? "",
  payroll(r),
  status(r.status),
  r.description ?? "",
];

const LEAVE_HEADERS = [
  "Employee",
  "Code",
  "Start",
  "End",
  "Days",
  "Type",
  "Balance left",
  "Status",
  "Reason",
];

const leaveRow = (r: LeaveRequest | ClusteredLeaveRequest): string[] => [
  name(r),
  r.user_code ?? "",
  formatDateDDMMYYYY(r.start_date),
  formatDateDDMMYYYY(r.end_date),
  String(r.days_requested ?? ""),
  r.request_type_display ||
    ({ vacation: "Vacation", sick: "Sick Leave", recovery_holiday: "Recovery Holiday" } as const)[
      r.request_type
    ],
  r.user_leave_balance != null ? String(r.user_leave_balance) : "",
  status(r.status),
  r.reason ?? "",
];

export const exportTeamCsv = (
  tab: TeamTab,
  rows: readonly (OvertimeLog | StandbyLog | LeaveRequest | ClusteredLeaveRequest)[],
  scope: "filtered" | "selected"
) => {
  const slug = tab === "overtime" ? "overtime" : tab === "standby" ? "standby" : "leave";
  const months = rows
    .map((r) => {
      const period = "requested_processing_period" in r ? r.requested_processing_period : null;
      const d = period || ("date" in r ? r.date : "start_date" in r ? r.start_date : null) || null;
      return (d ?? "").slice(0, 7);
    })
    .filter(Boolean)
    .sort();
  const monthPart = months.length
    ? months[0] === months[months.length - 1]
      ? `_${months[0]}`
      : `_${months[0]}_to_${months[months.length - 1]}`
    : "";
  const filename = `team_${slug}_${scope}${monthPart}`;
  if (tab === "overtime") {
    const flat = flattenOvertime(rows as (OvertimeLog | DayGroupedOvertimeLog)[]);
    exportData(flat, filename, "csv", {
      headers: OVERTIME_HEADERS,
      rowMapper: overtimeRow,
    });
  } else if (tab === "standby") {
    const flat = flattenStandby(rows as (StandbyLog | StandbyRotationLog)[]);
    exportData(flat, filename, "csv", {
      headers: STANDBY_HEADERS,
      rowMapper: standbyRow,
    });
  } else {
    exportData([...rows] as (LeaveRequest | ClusteredLeaveRequest)[], filename, "csv", {
      headers: LEAVE_HEADERS,
      rowMapper: leaveRow,
    });
  }
};
