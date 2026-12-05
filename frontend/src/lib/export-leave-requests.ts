import { formatDateDDMMYYYY } from "./date-format-utils";
import type { LeaveRequest } from "@/types";
import { csvCell } from "./csvSafe";

const HEADERS = ["User", "Type", "Start Date", "End Date", "Days", "Status", "Reason"];
const WINDOW_HEADERS = [
  "User",
  "Type",
  "Start Date",
  "End Date",
  "Days",
  "Request days in range",
  "Status",
  "Reason",
];

const leaveRequestTypeName = (r: Pick<LeaveRequest, "request_type" | "request_type_display">) =>
  r.request_type_display ||
  ({ vacation: "Vacation", sick: "Sick Leave", recovery_holiday: "Recovery Holiday" } as const)[
    r.request_type
  ];

/** Request type, with the half-day period named so the export keeps what the screen shows. */
export const leaveTypeLabel = (r: LeaveRequest) => {
  const label = leaveRequestTypeName(r);
  return r.is_half_day ? `${label} (half day, ${r.half_day_period ?? "morning"})` : label;
};

export const buildLeaveRequestsCsv = (requests: LeaveRequest[]): string => {
  const hasWindowDays = requests.some((request) => request.days_in_window != null);
  const rows = requests.map((r) =>
    [
      r.user_name || "Unknown",
      leaveTypeLabel(r),
      r.start_date,
      r.end_date,
      r.days_requested,
      ...(hasWindowDays ? [r.days_in_window] : []),
      r.status,
      r.reason || "",
    ]
      .map(csvCell)
      .join(",")
  );
  return [(hasWindowDays ? WINDOW_HEADERS : HEADERS).join(","), ...rows].join("\n");
};

export const exportLeaveRequestsToCSV = (requests: LeaveRequest[]) => {
  if (!requests.length) return;

  const csvContent = buildLeaveRequestsCsv(requests);
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute(
    "download",
    `leave_requests_${formatDateDDMMYYYY(new Date().toISOString())}.csv`
  );
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};
