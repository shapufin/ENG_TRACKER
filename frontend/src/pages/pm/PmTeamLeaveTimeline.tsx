import { useRef, useState } from "react";
import {
  buildMonthDays,
  formatLeaveTypeLabel,
  formatShortDateRange,
  getMonthLeaveSegment,
  getMonthRangeIso,
} from "@/lib/pmLeaveUtils";
import type {
  PmLeaveBalance,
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
      : "border-primary bg-primary";
  }
  return isPending
    ? "border-tone-warning-border bg-tone-warning-surface text-tone-warning-text border-dashed"
    : "border-muted-foreground bg-muted-foreground";
}

/** Diagonal stripes: pending never relies on colour alone. */
const PENDING_STRIPES =
  "repeating-linear-gradient(135deg, currentColor 0 1px, transparent 1px 6px)";

interface TimelinePerson {
  id: number;
  name: string;
  isManager: boolean;
  subtitle: string;
  balance: PmLeaveBalance | null;
  rows: PmWorkspaceLeaveRow[];
}

/** Put a request on the first line where it does not cover another one. */
function assignLanes(rows: PmWorkspaceLeaveRow[]) {
  const laneEnds: string[] = [];
  return [...rows]
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
    .map((row) => {
      let lane = laneEnds.findIndex((end) => end < row.start_date);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = row.end_date;
      return { row, lane };
    });
}

export function PmTeamLeaveTimeline({
  rows,
  year,
  month,
  today,
  members = [],
  manager,
  showEveryone = false,
}: {
  rows: PmWorkspaceLeaveRow[];
  year: number;
  month: number;
  today?: string;
  members?: PmTeamMember[];
  manager?: PmLineManagerSummary;
  /** Also list people without recorded leave; off while a filter is active. */
  showEveryone?: boolean;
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
  const people = new Map<number, TimelinePerson>();
  const addPerson = (id: number, name: string, isManager: boolean) => {
    const known = people.get(id);
    if (known) return known;
    const member = members.find((item) => item.id === id);
    const person: TimelinePerson = {
      id,
      name,
      isManager,
      subtitle: isManager ? "Line Manager · You decide" : (member?.clients ?? []).join(", "),
      balance: (manager?.id === id ? manager.balance : member?.balance) ?? null,
      rows: [],
    };
    people.set(id, person);
    return person;
  };
  if (showEveryone) {
    if (manager) addPerson(manager.id, manager.name, true);
    members.forEach((member) => addPerson(member.id, member.name, member.id === manager?.id));
  }
  visibleRows.forEach((row) =>
    addPerson(row.user_id, row.user_name, row.is_line_manager).rows.push(row)
  );
  const sortedPeople = [...people.values()].sort(
    (a, b) => Number(b.isManager) - Number(a.isManager)
  );
  const gridTemplateColumns = `13rem repeat(${days.length}, minmax(20px, 1fr))`;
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
              style={item.pending ? { backgroundImage: PENDING_STRIPES } : undefined}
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
        <div
          className="divide-border/60 divide-y"
          style={{ minWidth: `calc(13rem + ${days.length * 22}px)` }}
        >
          <div className="grid gap-x-0.5 pb-1.5" style={{ gridTemplateColumns }}>
            <span className="bg-card text-muted-foreground sticky left-0 z-10 flex items-end justify-between gap-2 pr-3 text-xs">
              <span>Person</span>
              <span>Days used</span>
            </span>
            {days.map((day) => {
              const peopleAway = new Set(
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
                  aria-label={`${label}${day === today ? ", today" : ""}${peopleAway >= 2 ? `, ${peopleAway} people` : ""}`}
                  className={`text-muted-foreground rounded-sm py-0.5 text-center font-mono text-xs tabular-nums ${day === today ? "bg-primary/10 text-primary font-bold" : date.getUTCDay() % 6 === 0 ? "bg-muted" : ""}`}
                >
                  <span className="block font-sans font-normal">
                    {new Intl.DateTimeFormat("en-GB", {
                      weekday: "short",
                      timeZone: "UTC",
                    })
                      .format(date)
                      .slice(0, 2)}
                  </span>
                  {Number(day.slice(-2))}
                  {peopleAway >= 2 && (
                    <span className="bg-tone-warning-surface text-tone-warning-text mx-auto block w-4 rounded font-semibold">
                      {peopleAway}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
          {sortedPeople.map((person) => {
            const bars = assignLanes(person.rows);
            const lanes = Math.max(1, ...bars.map((bar) => bar.lane + 1));
            return (
              <div
                key={person.id}
                className="grid items-center gap-x-0.5 gap-y-1 py-1.5"
                style={{ gridTemplateColumns }}
              >
                <div
                  className="bg-card sticky left-0 z-10 flex items-center justify-between gap-2 self-stretch pr-3 text-xs"
                  style={{ gridColumn: 1, gridRow: `1 / span ${lanes}` }}
                >
                  <div className="min-w-0">
                    <p className="text-foreground truncate font-medium">{person.name}</p>
                    {person.subtitle && (
                      <p
                        className={`truncate ${person.isManager ? "text-primary" : "text-muted-foreground"}`}
                        title={person.subtitle}
                      >
                        {person.subtitle}
                      </p>
                    )}
                  </div>
                  <span className="text-muted-foreground shrink-0 font-mono tabular-nums">
                    {person.balance
                      ? `${person.balance.used}/${person.balance.allowance + person.balance.carry_over}`
                      : "—"}
                  </span>
                </div>
                {bars.map(({ row, lane }) => {
                  const segment = getMonthLeaveSegment(
                    row.start_date,
                    row.end_date,
                    range.from,
                    range.to
                  );
                  if (!segment) return null;
                  const status = row.status === "pending" ? "pending" : "approved";
                  return (
                    <button
                      key={row.id}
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
                      aria-label={`${row.user_name}, ${row.is_line_manager ? "Line Manager" : "employee"}, ${status}, ${formatShortDateRange(row.start_date, row.end_date)}, ${formatLeaveTypeLabel(row.request_type)}${row.days_in_window == null ? "" : `, ${row.days_in_window} business ${row.days_in_window === 1 ? "day" : "days"} in this month`}${segment.continuesBefore ? ", continues from previous month" : ""}${segment.continuesAfter ? ", continues next month" : ""}`}
                      title={`${status === "pending" ? "Pending" : "Approved"} · ${formatShortDateRange(row.start_date, row.end_date)}`}
                      className={`focus-visible:ring-primary h-6 border focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none ${segment.continuesBefore ? "rounded-l-none" : "rounded-l-md"} ${segment.continuesAfter ? "rounded-r-none" : "rounded-r-md"} ${selectedId === row.id ? "ring-primary ring-2 ring-offset-1" : ""} ${eventTone(row.is_line_manager, status === "pending")}`}
                      style={{
                        gridColumn: `${segment.startDay + 1} / span ${segment.dayCount}`,
                        gridRow: lane + 1,
                        backgroundImage: status === "pending" ? PENDING_STRIPES : undefined,
                      }}
                    />
                  );
                })}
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
