import { useRef, useState } from "react";
import {
  buildMonthDays,
  formatLeaveTypeLabel,
  formatShortDateRange,
  getMonthLeaveSegment,
  getMonthRangeIso,
} from "@/lib/pmLeaveUtils";
import type {
  PmLineManagerSummary,
  PmTeamMember,
  PmWorkspaceLeaveRow,
} from "@/services/pmWorkspaceService";
import { PmEmployeeDrawer } from "./PmEmployeeDrawer";
import { PmLineManagerLeaveDrawer } from "./PmLineManagerLeaveDrawer";

function eventTone(isManager: boolean, isPending: boolean): string {
  if (isManager) {
    return isPending
      ? "border-primary bg-primary/10 text-primary border-dashed"
      : "border-primary bg-primary text-primary-foreground";
  }
  return isPending
    ? "border-tone-warning-border bg-tone-warning-surface text-tone-warning-text border-dashed"
    : "border-border bg-muted text-foreground";
}

export function PmTeamLeaveTimeline({
  rows,
  year,
  month,
  today,
  members = [],
  manager,
}: {
  rows: PmWorkspaceLeaveRow[];
  year: number;
  month: number;
  today?: string;
  members?: PmTeamMember[];
  manager?: PmLineManagerSummary;
}) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const eventButtons = useRef(new Map<number, HTMLButtonElement>());
  const days = buildMonthDays(year, month);
  const range = getMonthRangeIso(year, month);
  const selected = rows.find(
    (row) => row.id === selectedId && (row.status === "pending" || row.status === "approved")
  );
  if (selectedId !== null && !selected) {
    setSelectedId(null);
    setAnnouncement("Selected leave is no longer visible.");
  }
  const selectedMember = selected && members.find((member) => member.id === selected.user_id);
  const visibleRows = rows.filter((row) => row.status === "pending" || row.status === "approved");
  const sortedRows = [...visibleRows].sort(
    (a, b) => Number(b.is_line_manager) - Number(a.is_line_manager)
  );
  return (
    <div className="space-y-3">
      <div
        aria-label="Timeline legend"
        className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs"
      >
        {[
          { label: "Line Manager approved", manager: true, pending: false },
          { label: "Line Manager pending your decision", manager: true, pending: true },
          { label: "Employee approved", manager: false, pending: false },
          { label: "Employee pending Line Manager", manager: false, pending: true },
        ].map((item) => (
          <span key={item.label} className="inline-flex items-center gap-1">
            <span
              aria-hidden="true"
              className={`h-3 w-4 rounded border ${eventTone(item.manager, item.pending)}`}
            />
            {item.label}
          </span>
        ))}
      </div>
      <p className="text-muted-foreground text-xs">
        Day badges show two or more people with recorded leave, approved or pending; this is not a
        staffing guarantee.
      </p>
      <div role="region" className="overflow-x-auto" aria-label="Team leave timeline" tabIndex={0}>
        <div className="space-y-1" style={{ minWidth: `calc(10rem + ${days.length * 32}px)` }}>
          <div
            className="grid gap-1"
            style={{ gridTemplateColumns: `10rem repeat(${days.length}, minmax(28px, 1fr))` }}
          >
            <span className="bg-background text-muted-foreground sticky left-0 z-10 text-xs">
              Person
            </span>
            {days.map((day) => {
              const people = new Set(
                visibleRows
                  .filter((row) => row.start_date <= day && row.end_date >= day)
                  .map((row) => row.user_id)
              ).size;
              const date = new Date(`${day}T00:00:00Z`);
              const label = new Intl.DateTimeFormat("en-GB", {
                day: "numeric",
                month: "long",
                year: "numeric",
                timeZone: "UTC",
              }).format(date);
              return (
                <span
                  key={day}
                  role="img"
                  aria-label={`${label}${day === today ? ", today" : ""}${people >= 2 ? `, ${people} people` : ""}`}
                  className={`text-muted-foreground text-center font-mono text-xs ${day === today ? "bg-primary/10 font-bold" : date.getUTCDay() % 6 === 0 ? "bg-muted" : ""}`}
                >
                  {Number(day.slice(-2))}
                  {people >= 2 && <span className="block">{people}</span>}
                </span>
              );
            })}
          </div>
          {sortedRows.map((row) => {
            const segment = getMonthLeaveSegment(
              row.start_date,
              row.end_date,
              range.from,
              range.to
            );
            if (!segment) return null;
            const status = row.status === "pending" ? "pending" : "approved";
            return (
              <div
                key={row.id}
                className="grid items-center gap-1"
                style={{ gridTemplateColumns: `10rem repeat(${days.length}, minmax(28px, 1fr))` }}
              >
                <span className="bg-background sticky left-0 z-10 truncate text-xs">
                  {row.user_name}
                  {row.is_line_manager ? " · Line Manager" : ""}
                </span>
                <button
                  type="button"
                  ref={(element) => {
                    if (element) eventButtons.current.set(row.id, element);
                    else eventButtons.current.delete(row.id);
                  }}
                  onClick={() => {
                    if (selectedId === row.id) {
                      setSelectedId(null);
                      setAnnouncement("Selection cleared.");
                    } else {
                      setSelectedId(row.id);
                      setAnnouncement(
                        `${row.user_name}, ${formatShortDateRange(row.start_date, row.end_date)}`
                      );
                    }
                  }}
                  aria-pressed={selectedId === row.id}
                  aria-label={`${row.user_name}, ${row.is_line_manager ? "Line Manager" : "employee"}, ${status}, ${formatShortDateRange(row.start_date, row.end_date)}, ${formatLeaveTypeLabel(row.request_type)}${segment.continuesBefore ? ", continues from previous month" : ""}${segment.continuesAfter ? ", continues next month" : ""}`}
                  className={`focus-visible:ring-primary min-h-7 overflow-hidden rounded border px-1 text-left text-xs focus-visible:ring-2 ${eventTone(row.is_line_manager, status === "pending")}`}
                  style={{ gridColumn: `${segment.startDay + 1} / span ${segment.dayCount}` }}
                >
                  {segment.continuesBefore ? "‹" : ""}
                  {status === "pending" ? "Pending" : "Approved"}
                  {segment.continuesAfter ? "›" : ""}
                </button>
              </div>
            );
          })}
        </div>
      </div>
      <div role="status" className="sr-only">
        {announcement}
      </div>
      {selected && (
        <div
          role="region"
          aria-label="Selected leave event details"
          className="border-border bg-muted/40 space-y-1 rounded-lg border p-3 text-sm"
        >
          <p className="font-medium">
            {selected.user_name} · {formatShortDateRange(selected.start_date, selected.end_date)}
          </p>
          <button
            type="button"
            className="text-primary underline"
            onClick={() => {
              eventButtons.current.get(selected.id)?.focus();
              setSelectedId(null);
              setAnnouncement("Selection cleared.");
            }}
            aria-label="Close leave details"
          >
            Close
          </button>
          {selected.days_in_window != null && (
            <p>
              {selected.days_in_window} business {selected.days_in_window === 1 ? "day" : "days"} in
              this month
            </p>
          )}
          <p>
            {selected.status === "pending"
              ? selected.is_line_manager
                ? "Pending your decision"
                : "Pending Line Manager decision"
              : "Approved"}{" "}
            · {formatLeaveTypeLabel(selected.request_type)}
          </p>
          {(selected.start_date < range.from || selected.end_date > range.to) && (
            <p className="text-muted-foreground text-xs">Spans across month boundary</p>
          )}
          {selected.is_line_manager && manager?.id === selected.user_id && (
            <PmLineManagerLeaveDrawer manager={manager} today={today} />
          )}
          {!selected.is_line_manager && selectedMember && today && (
            <PmEmployeeDrawer
              member={selectedMember}
              today={today}
              initialTab="leave"
              initialLeaveMonth={{ year, month }}
            />
          )}
        </div>
      )}
    </div>
  );
}
