import { CheckCircle2, Clock } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { ReactNode } from "react";
import {
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_ROW_HOVER_CLASS,
} from "@/components/ui/tableStyles";
import { formatShortDateRange, pmLeaveStatusLabel } from "@/lib/pmLeaveUtils";
import { cn } from "@/lib/utils";
import type { PmWorkspaceLeaveRow } from "@/services/pmWorkspaceService";
import { count, managerNames, type TeamLeave } from "./pmAvailability";

const COLUMNS = ["Person", "Leave dates", "Days in range", "Status"];

function LeaveStatus({ row }: { row: PmWorkspaceLeaveRow }) {
  const Icon = row.status === "pending" ? Clock : CheckCircle2;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 font-medium",
        row.status === "pending" ? "text-tone-warning-text" : "text-tone-success-text"
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {pmLeaveStatusLabel(row)}
    </span>
  );
}

/** Team name, how many people have leave, and who leads them. */
function TeamBand({ team, managers, people }: TeamLeave) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs">
      <span className="text-foreground font-semibold">{team}</span>
      <span className="text-muted-foreground tabular-nums">
        {count(people.length, "person", "people")} with leave
      </span>
      <span className="text-muted-foreground">
        {managers.length === 1 ? "Line Manager" : "Line Managers"}: {managers.join(", ")}
      </span>
    </div>
  );
}

/** Under a name: the Line Manager tag, or whose they are when the team has several. */
const personNote = (
  row: PmWorkspaceLeaveRow,
  team: TeamLeave,
  names: ReadonlyMap<number, string>
) => {
  if (row.is_line_manager) return "Line Manager";
  return team.managers.length > 1 ? managerNames(row, names).join(", ") : "";
};

/** By team, each person once with a line per request: a table, and lists on a phone. */
export function PmAvailabilityResults({
  teams,
  names,
  renderPerson,
}: {
  teams: TeamLeave[];
  names: ReadonlyMap<number, string>;
  renderPerson: (row: PmWorkspaceLeaveRow) => ReactNode;
}) {
  const note = (row: PmWorkspaceLeaveRow, team: TeamLeave) => {
    const text = personNote(row, team, names);
    return text && <p className="text-muted-foreground mt-0.5">{text}</p>;
  };
  return (
    <Card className="overflow-hidden">
      <div className="hidden overflow-x-auto md:block">
        <table aria-label="Recorded leave" className="w-full">
          <thead>
            <tr className={TABLE_HEAD_ROW_CLASS}>
              {COLUMNS.map((column) => (
                <th key={column} scope="col" className={TABLE_HEAD_CELL_CLASS}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          {teams.map((team) => (
            <tbody key={team.team} className={TABLE_BODY_DIVIDER_CLASS}>
              <tr className="border-line-subtle bg-band border-y">
                <th
                  scope="rowgroup"
                  colSpan={COLUMNS.length}
                  className={cn(TABLE_BODY_CELL_CLASS, "text-left font-normal")}
                >
                  <TeamBand {...team} />
                </th>
              </tr>
              {team.people.flatMap((requests) =>
                requests.map((row, index) => (
                  <tr key={row.id} className={TABLE_ROW_HOVER_CLASS}>
                    {index === 0 && (
                      <td
                        rowSpan={requests.length}
                        className={cn(TABLE_BODY_CELL_CLASS, requests.length > 1 && "align-top")}
                      >
                        {renderPerson(row)}
                        {note(row, team)}
                      </td>
                    )}
                    <td className={cn(TABLE_BODY_CELL_CLASS, "whitespace-nowrap tabular-nums")}>
                      {formatShortDateRange(row.start_date, row.end_date)}
                    </td>
                    <td className={cn(TABLE_BODY_CELL_CLASS, "tabular-nums")}>
                      {row.days_in_window ?? "—"}
                    </td>
                    <td className={TABLE_BODY_CELL_CLASS}>
                      <LeaveStatus row={row} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          ))}
        </table>
      </div>
      <div className="divide-line-subtle divide-y md:hidden">
        {teams.map((team) => (
          <section key={team.team}>
            <h2 className="bg-band border-line-subtle border-b px-3 py-2">
              <TeamBand {...team} />
            </h2>
            <ul aria-label={team.team} className={TABLE_BODY_DIVIDER_CLASS}>
              {team.people.map((requests) => (
                <li key={requests[0].user_id} className="space-y-1 px-3 py-2.5 text-xs">
                  <div>
                    <div className="text-sm pointer-coarse:[&>:is(a,button)]:inline-flex pointer-coarse:[&>:is(a,button)]:min-h-11 pointer-coarse:[&>:is(a,button)]:items-center">
                      {renderPerson(requests[0])}
                    </div>
                    {note(requests[0], team)}
                  </div>
                  <ul className="space-y-1">
                    {requests.map((row) => (
                      <li key={row.id} className="flex flex-wrap justify-between gap-x-3">
                        <span className="tabular-nums">
                          {formatShortDateRange(row.start_date, row.end_date)} ·{" "}
                          {row.days_in_window ?? "—"} {row.days_in_window === 1 ? "day" : "days"} in
                          range
                        </span>
                        <LeaveStatus row={row} />
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Card>
  );
}
