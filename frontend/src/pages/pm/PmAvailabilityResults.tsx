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
import { managerNames } from "./pmAvailability";

const COLUMNS = ["Person", "Leave dates", "Days in range", "Status", "Line Manager / team"];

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

/** A Line Manager's own row names only the team: they are not their own manager. */
const ownerText = (row: PmWorkspaceLeaveRow, names: ReadonlyMap<number, string>) =>
  [row.is_line_manager ? "" : managerNames(row, names).join(", "), row.team_name]
    .filter(Boolean)
    .join(" · ") || "—";

const personNote = (row: PmWorkspaceLeaveRow) =>
  row.is_line_manager ? "Line Manager" : row.clients.join(", ");

/** One row per request: a table, and the same rows as a list on a phone. */
export function PmAvailabilityResults({
  rows,
  names,
  renderPerson,
}: {
  rows: PmWorkspaceLeaveRow[];
  names: ReadonlyMap<number, string>;
  renderPerson: (row: PmWorkspaceLeaveRow) => ReactNode;
}) {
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
          <tbody className={TABLE_BODY_DIVIDER_CLASS}>
            {rows.map((row) => (
              <tr key={row.id} className={TABLE_ROW_HOVER_CLASS}>
                <td className={TABLE_BODY_CELL_CLASS}>
                  {renderPerson(row)}
                  {personNote(row) && (
                    <p className="text-muted-foreground mt-0.5">{personNote(row)}</p>
                  )}
                </td>
                <td className={cn(TABLE_BODY_CELL_CLASS, "whitespace-nowrap tabular-nums")}>
                  {formatShortDateRange(row.start_date, row.end_date)}
                </td>
                <td className={cn(TABLE_BODY_CELL_CLASS, "tabular-nums")}>
                  {row.days_in_window ?? "—"}
                </td>
                <td className={TABLE_BODY_CELL_CLASS}>
                  <LeaveStatus row={row} />
                </td>
                <td className={TABLE_BODY_CELL_CLASS}>{ownerText(row, names)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul aria-label="Recorded leave" className="divide-line-subtle divide-y md:hidden">
        {rows.map((row) => (
          <li key={row.id} className="space-y-0.5 px-3 py-2.5 text-xs">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 text-sm pointer-coarse:[&>:is(a,button)]:inline-flex pointer-coarse:[&>:is(a,button)]:min-h-11 pointer-coarse:[&>:is(a,button)]:items-center">
                {renderPerson(row)}
              </div>
              <span className="shrink-0 text-right">
                <LeaveStatus row={row} />
              </span>
            </div>
            <p className="tabular-nums">
              {formatShortDateRange(row.start_date, row.end_date)} · {row.days_in_window ?? "—"}{" "}
              {row.days_in_window === 1 ? "day" : "days"} in range
            </p>
            <p className="text-muted-foreground">{ownerText(row, names)}</p>
            {personNote(row) && <p className="text-muted-foreground">{personNote(row)}</p>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
