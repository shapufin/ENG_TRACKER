import { useMemo, useRef, useState, type ReactNode } from "react";
import { useIsMobile } from "@/hooks/useIsMobile";
import {
  buildDays,
  formatLeaveTypeLabel,
  formatShortDateRange,
  getLeaveSegment,
  monthOfLeave,
  pmLeaveStatusLabel,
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

const utcFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
const DAY_NAME = utcFormat({ day: "numeric", month: "long", year: "numeric" });
const WEEKDAY = utcFormat({ weekday: "short" });
const MONTH = utcFormat({ month: "short" });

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

export function TimelineLegend() {
  return (
    <div
      aria-label="Timeline legend"
      className="text-muted-foreground hidden flex-wrap gap-x-4 gap-y-1 text-xs md:flex"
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
  );
}

const NO_MEMBERS: PmTeamMember[] = [];
const NO_HOLIDAYS: ReadonlySet<string> = new Set();

const workingDays = (count: number) => `${count} working ${count === 1 ? "day" : "days"}`;

export function PmTeamLeaveTimeline({
  rows,
  from,
  to,
  today,
  members = NO_MEMBERS,
  manager,
  holidays = NO_HOLIDAYS,
  lineManagerNames,
  showEveryone = false,
  label = "Team leave timeline",
  showLegend = true,
  showBalance = true,
  renderPerson,
  compact = false,
}: {
  rows: PmWorkspaceLeaveRow[];
  from: string;
  to: string;
  today?: string;
  members?: PmTeamMember[];
  manager?: PmLineManagerSummary;
  /** Public holidays, shaded like weekends. */
  holidays?: ReadonlySet<string>;
  lineManagerNames?: ReadonlyMap<number, string>;
  /** Also list people without recorded leave; off while a filter is active. */
  showEveryone?: boolean;
  label?: string;
  /** Off when the page shows one legend for several timelines. */
  showLegend?: boolean;
  showBalance?: boolean;
  /** The page's own link or drawer for a person; replaces the built-in ones. */
  renderPerson?: (row: PmWorkspaceLeaveRow) => ReactNode;
  /** A list instead of the day grid, for ranges too long to draw. Phones always get the list. */
  compact?: boolean;
}) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const eventButtons = useRef(new Map<number, HTMLButtonElement>());
  const isMobile = useIsMobile();
  const visibleRows = useMemo(
    () => rows.filter((row) => row.status === "pending" || row.status === "approved"),
    [rows]
  );
  const sortedPeople = useMemo(() => {
    const people = new Map<number, TimelinePerson>();
    const addPerson = (id: number, name: string, isManager: boolean) => {
      const known = people.get(id);
      if (known) return known;
      const member = members.find((item) => item.id === id);
      const clients = member?.clients ?? visibleRows.find((row) => row.user_id === id)?.clients;
      const person: TimelinePerson = {
        id,
        name,
        isManager,
        subtitle: isManager ? "Line Manager · You decide" : (clients ?? []).join(", "),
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
    return [...people.values()].sort((a, b) => Number(b.isManager) - Number(a.isManager));
  }, [manager, members, showEveryone, visibleRows]);
  const days = useMemo(
    () =>
      buildDays(from, to).map((day) => ({
        day,
        peopleAway: new Set(
          visibleRows
            .filter((row) => row.start_date <= day && row.end_date >= day)
            .map((row) => row.user_id)
        ).size,
      })),
    [from, to, visibleRows]
  );
  const selected = visibleRows.find((row) => row.id === selectedId);
  if (selectedId !== null && !selected) {
    setSelectedId(null);
    setAnnouncement("Selected leave is no longer visible.");
  }
  /** Team, Line Manager and seniority of the person a request belongs to. */
  const personFacts = (row: PmWorkspaceLeaveRow) => {
    const names = row.is_line_manager
      ? []
      : (row.line_manager_ids ?? [])
          .map((id) => lineManagerNames?.get(id) ?? (manager?.id === id ? manager.name : null))
          .filter(Boolean);
    return [
      row.team_name && `Team: ${row.team_name}`,
      names.length > 0 && `Line Manager: ${names.join(", ")}`,
      row.seniority && `Seniority: ${row.seniority}`,
    ]
      .filter(Boolean)
      .join(" · ");
  };
  const personAction = (row: PmWorkspaceLeaveRow) => {
    if (renderPerson) return renderPerson(row);
    if (row.is_line_manager) {
      return manager?.id === row.user_id ? (
        <PmLineManagerLeaveDrawer manager={manager} today={today} />
      ) : null;
    }
    const member = members.find((item) => item.id === row.user_id);
    return member && today ? (
      <PmEmployeeDrawer
        member={member}
        today={today}
        initialTab="leave"
        initialLeaveMonth={monthOfLeave(row, from)}
      />
    ) : null;
  };
  const balanceText = (balance: PmLeaveBalance | null) =>
    balance ? `${balance.used}/${balance.allowance + balance.carry_over}` : "—";
  if (isMobile || compact) {
    return (
      <ul aria-label={label} className="divide-border/60 min-w-0 divide-y">
        {sortedPeople.map((person) => {
          const first = person.rows[0];
          return (
            <li key={person.id} className="space-y-1 py-2 text-xs">
              <p className="text-foreground font-medium break-words [&_button]:text-xs">
                {first && renderPerson ? renderPerson(first) : person.name}
              </p>
              <p className="text-muted-foreground">
                {person.isManager ? person.subtitle : first ? personFacts(first) : person.subtitle}
                {showBalance && ` · Days used ${balanceText(person.balance)}`}
              </p>
              {person.rows.length === 0 && (
                <p className="text-muted-foreground">No recorded leave.</p>
              )}
              {person.rows.map((row) => (
                <p key={row.id}>
                  <span className="font-mono tabular-nums">
                    {formatShortDateRange(row.start_date, row.end_date)}
                  </span>
                  {row.days_in_window != null && ` · ${workingDays(row.days_in_window)}`}
                  {row.is_half_day &&
                    ` · half day${row.half_day_period ? `, ${row.half_day_period}` : ""}`}
                  {` · ${pmLeaveStatusLabel(row)}`}
                </p>
              ))}
              {first && !renderPerson && personAction(first)}
            </li>
          );
        })}
      </ul>
    );
  }
  const gridTemplateColumns = `var(--tl-name) repeat(${days.length}, minmax(22px, 1fr))`;
  return (
    <div className="min-w-0 space-y-3">
      {showLegend && (
        <>
          <TimelineLegend />
          <p className="text-muted-foreground hidden text-xs md:block">
            Day badges show two or more people with recorded leave, approved or pending; this is not
            a staffing guarantee.
          </p>
        </>
      )}
      <div
        role="region"
        className="overflow-x-auto [--tl-name:8rem] sm:[--tl-name:13rem]"
        aria-label={label}
        tabIndex={0}
      >
        <div
          className="divide-border/60 divide-y"
          style={{ minWidth: `calc(var(--tl-name) + ${days.length * 24}px)` }}
        >
          <div className="grid gap-x-0.5 pb-1.5" style={{ gridTemplateColumns }}>
            <span className="bg-card text-muted-foreground sticky left-0 z-10 flex items-end justify-between gap-2 pr-3 text-xs">
              <span>Person</span>
              {showBalance && <span>Days used</span>}
            </span>
            {days.map(({ day, peopleAway }, index) => {
              const date = new Date(`${day}T00:00:00Z`);
              const holiday = holidays.has(day);
              return (
                <span
                  key={day}
                  role="img"
                  aria-label={`${DAY_NAME.format(date)}${day === today ? ", today" : ""}${holiday ? ", public holiday" : ""}${peopleAway >= 2 ? `, ${peopleAway} people` : ""}`}
                  className={`text-muted-foreground rounded-sm py-0.5 text-center font-mono text-xs tabular-nums ${day === today ? "bg-primary/10 text-primary font-bold" : holiday || date.getUTCDay() % 6 === 0 ? "bg-muted" : ""}`}
                >
                  <span className="block font-sans font-normal">
                    {index === 0 || day.endsWith("-01") ? MONTH.format(date) : "\u00a0"}
                  </span>
                  <span className="block font-sans font-normal">
                    {WEEKDAY.format(date).slice(0, 2)}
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
                    <div
                      className="text-foreground truncate font-medium [&_button]:block [&_button]:max-w-full [&_button]:truncate [&_button]:text-xs"
                      title={person.name}
                    >
                      {renderPerson && person.rows[0] ? renderPerson(person.rows[0]) : person.name}
                    </div>
                    {person.subtitle && (
                      <p
                        className={`truncate ${person.isManager ? "text-primary" : "text-muted-foreground"}`}
                        title={person.subtitle}
                      >
                        {person.subtitle}
                      </p>
                    )}
                  </div>
                  {showBalance && (
                    <span className="text-muted-foreground shrink-0 font-mono tabular-nums">
                      {balanceText(person.balance)}
                    </span>
                  )}
                </div>
                {bars.map(({ row, lane }) => {
                  const segment = getLeaveSegment(row.start_date, row.end_date, from, to);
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
                      aria-label={`${row.user_name}, ${row.is_line_manager ? "Line Manager" : "employee"}, ${status}, ${formatShortDateRange(row.start_date, row.end_date)}, ${formatLeaveTypeLabel(row.request_type)}${row.days_in_window == null ? "" : `, ${row.days_in_window} working ${row.days_in_window === 1 ? "day" : "days"} in this period`}${row.is_half_day ? `, half day${row.half_day_period ? `, ${row.half_day_period}` : ""}` : ""}${segment.continuesBefore ? ", continues from before these dates" : ""}${segment.continuesAfter ? ", continues after these dates" : ""}`}
                      title={`${status === "pending" ? "Pending" : "Approved"} · ${formatShortDateRange(row.start_date, row.end_date)}`}
                      className={`focus-visible:ring-primary h-6 border focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none ${segment.continuesBefore ? "rounded-l-none" : "rounded-l-md"} ${segment.continuesAfter ? "rounded-r-none" : "rounded-r-md"} ${selectedId === row.id ? "ring-primary ring-2 ring-offset-1" : ""} ${eventTone(row.is_line_manager, status === "pending")}`}
                      style={{
                        gridColumn: `${segment.startDay + 1} / span ${segment.dayCount}`,
                        gridRow: lane + 1,
                        backgroundImage: status === "pending" ? PENDING_STRIPES : undefined,
                        // A half day fills half its cell, morning on the left.
                        width: row.is_half_day ? "50%" : undefined,
                        justifySelf: row.half_day_period === "afternoon" ? "end" : undefined,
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
              {selected.days_in_window} working {selected.days_in_window === 1 ? "day" : "days"} in
              this period
            </p>
          )}
          {personFacts(selected) && (
            <p className="text-muted-foreground text-xs">{personFacts(selected)}</p>
          )}
          <p>
            {pmLeaveStatusLabel(selected)} · {formatLeaveTypeLabel(selected.request_type)}
          </p>
          {(selected.start_date < from || selected.end_date > to) && (
            <p className="text-muted-foreground text-xs">Runs past the dates shown</p>
          )}
          <div>{personAction(selected)}</div>
        </div>
      )}
    </div>
  );
}
