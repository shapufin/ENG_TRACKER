import type { OvertimeLog } from "@/types";
import type { DayGroupedOvertimeLog } from "@/lib/overtimeDayGroups";

const clock = (value?: string | null) => value?.slice(0, 5) ?? null;

/**
 * "Hours & blocks" cell: hours on line 1, the paid window on line 2 (same
 * "Covered by …"/"Block …" semantics as OvertimeHoursBadge on /team/approvals),
 * and the entry's own block range (+N more) on line 3 when it differs.
 */
export function TeamOvertimeHoursCell({ log }: { log: OvertimeLog }) {
  const grouped = log as DayGroupedOvertimeLog;
  const firstBlock = grouped.blocks?.[0];
  const start = clock(firstBlock?.start_time ?? log.start_time);
  const end = clock(firstBlock?.end_time ?? log.end_time);
  const range = start && end ? `${start}-${end}` : null;
  const more =
    grouped.blocks && grouped.blocks.length > 1 ? ` +${grouped.blocks.length - 1} more` : "";
  // A day-grouped row keeps only group[0]'s paid window while `hours` is the
  // day total, so the paid line would describe one block as the whole day.
  const isDayGroup = (grouped.blocks?.length ?? 0) > 1;
  const paidStart = clock(log.paid_window_start);
  const paidEnd = clock(log.paid_window_end);
  const paidWindow =
    !isDayGroup && paidStart && paidEnd ? `${paidStart}-${paidEnd}` : null;
  const hours = Number(Number(log.hours).toFixed(2));
  return (
    <span className="flex flex-col">
      <span className="font-mono text-sm font-semibold tabular-nums">{hours}h</span>
      {paidWindow && (
        <span
          className="mt-0.5 font-mono text-xs text-muted-foreground whitespace-nowrap tabular-nums"
          title="Entries that start within the same paid hour share it."
        >
          {hours === 0 ? `Covered by ${paidWindow}` : `Block ${paidWindow}`}
        </span>
      )}
      {range && (range !== paidWindow || more) && (
        <span className="mt-0.5 font-mono text-xs text-muted-foreground whitespace-nowrap tabular-nums">
          {range}
          {more}
        </span>
      )}
    </span>
  );
}
