import { useQuery } from "@tanstack/react-query";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatDateTime } from "@/lib/date-format-utils";
import { formatLeaveTypeLabel, formatShortDateRange, shiftIsoDate } from "@/lib/pmLeaveUtils";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";

/** The API accepts at most 400 days, so this looks a little over a year ahead. */
const WINDOW_DAYS = 399;

/**
 * Read-only list of a Line Manager's approved leave that has not ended yet.
 * Reads the date window, not the paged queue, so an old booking is never missed.
 */
export function PmUpcomingApprovedLeave({
  managerId,
  managerName,
  today,
}: {
  managerId: number;
  managerName: string;
  today: string;
}) {
  const range = { from: today, to: shiftIsoDate(today, WINDOW_DAYS) };
  const query = useQuery({
    queryKey: ["pm", "workspace", "leave", range],
    queryFn: () => pmWorkspaceService.getLeaveWindow(range),
  });

  if (query.isLoading) {
    return (
      <p role="status" className="text-muted-foreground px-4 py-6 text-xs">
        Loading approved leave…
      </p>
    );
  }
  if (query.isError) {
    return (
      <div className="p-4">
        <ErrorCard
          title="Approved leave unavailable"
          message="Upcoming approved leave could not be loaded."
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }
  const rows = (query.data?.results ?? []).filter(
    (row) => row.user_id === managerId && row.status === "approved" && row.end_date >= today
  );
  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground px-4 py-6 text-center text-xs">
        No upcoming approved leave scheduled for {managerName}.
      </p>
    );
  }
  return (
    <ul className="divide-line-subtle divide-y">
      {rows.map((row) => {
        const days = row.days_counted ?? row.days_in_window;
        return (
          <li
            key={row.id}
            className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="text-foreground font-mono font-medium tabular-nums">
                {formatShortDateRange(row.start_date, row.end_date)}
              </span>
              <span className="text-muted-foreground">
                {days} {days === 1 ? "day" : "days"} · {formatLeaveTypeLabel(row.request_type)}
              </span>
              <StatusBadge variant="approved" label="Approved" isCompact />
            </div>
            {row.decided_at && (
              <span className="text-muted-foreground">
                Approved {formatDateTime(row.decided_at)}
                {row.decided_by ? ` by ${row.decided_by}` : ""}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
