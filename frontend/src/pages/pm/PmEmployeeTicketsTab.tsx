import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { DetailDrawerMetricCard } from "@/components/ui/DetailDrawer";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import { toneFillClass, toneTextClass } from "@/components/ui/tone";
import { getMonthRangeIso, shiftIsoDate } from "@/lib/pmLeaveUtils";
import { cn } from "@/lib/utils";
import { ticketKPIService } from "@/plugins/ticket_kpi/services/ticketKPIService";
import { pmMetricsService, type PmTicketsEmployee } from "@/services/pmMetricsService";

type TicketPeriod = "window" | "month" | "year";

const dayLabel = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`)
  );

/** Change against the 30 days before; null when either window is only partly uploaded. */
function changeFromPrevious(row: PmTicketsEmployee): number | null {
  if (row.resolved == null || !row.previous_resolved || row.missing_months.length > 0) return null;
  return Math.round(((row.resolved - row.previous_resolved) / row.previous_resolved) * 100);
}

function DailyChart({ row, from }: { row: PmTicketsEmployee; from: string }) {
  const daily = row.daily ?? [];
  if (daily.length === 0) return null;
  const max = Math.max(0, ...daily);
  const total = daily.reduce((sum, count) => sum + count, 0);
  const lastIndex = daily.length - 1;
  const breachDays = (row.daily_breached ?? []).filter((count) => count > 0).length;
  return (
    <section className="space-y-2" aria-label="Closed tickets per day">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-foreground text-xs font-semibold">Closed per day</h3>
        <span className="text-muted-foreground font-mono text-xs tabular-nums">
          {dayLabel(shiftIsoDate(from, lastIndex))} · {daily[lastIndex]} closed
        </span>
      </div>
      <div aria-hidden="true" className="border-border flex h-20 items-end gap-0.5 border-b">
        {daily.map((count, index) => (
          <div
            key={index}
            className={cn(
              "w-full rounded-t-sm",
              (row.daily_breached?.[index] ?? 0) > 0 ? toneFillClass.danger : "bg-primary"
            )}
            style={{ height: count > 0 ? `${Math.max(10, (count / Math.max(1, max)) * 100)}%` : 0 }}
          />
        ))}
      </div>
      <div
        aria-hidden="true"
        className="text-muted-foreground flex justify-between font-mono text-xs tabular-nums"
      >
        {[0, Math.floor(lastIndex / 2), lastIndex].map((index) => (
          <span key={index}>{dayLabel(shiftIsoDate(from, index))}</span>
        ))}
      </div>
      {breachDays > 0 && (
        <p className="text-muted-foreground text-xs">Red bars are days with an SLA breach.</p>
      )}
      <p className="sr-only">
        {`Last 30 days: ${total} closed tickets.`}
        {max > 0
          ? ` Busiest day ${shiftIsoDate(from, daily.indexOf(max))} with ${max} closed.`
          : ""}
        {breachDays > 0
          ? ` ${breachDays} ${breachDays === 1 ? "day" : "days"} with an SLA breach.`
          : ""}
      </p>
    </section>
  );
}

function WindowSummary({ row, from }: { row: PmTicketsEmployee; from: string }) {
  if (row.resolved === null) {
    return (
      <p className="border-border text-muted-foreground rounded-lg border border-dashed p-4 text-center text-xs">
        No ticket upload in the last 30 days
      </p>
    );
  }
  const change = changeFromPrevious(row);
  return (
    <>
      <div className="grid grid-cols-3 gap-2.5">
        <DetailDrawerMetricCard label="Closed" value={String(row.resolved)} helper="last 30 days" />
        <DetailDrawerMetricCard
          label="vs prior"
          value={change === null ? "—" : `${change > 0 ? "+" : ""}${change}%`}
          helper={change === null ? "not comparable" : `${row.previous_resolved} in the 30 before`}
        />
        <DetailDrawerMetricCard
          label="SLA breaches"
          value={
            row.sla_breaches === null ? (
              "SLA unknown"
            ) : (
              <span className={row.sla_breaches > 0 ? toneTextClass.danger : undefined}>
                {row.sla_breaches}
              </span>
            )
          }
          helper="last 30 days"
        />
      </div>
      <DailyChart row={row} from={from} />
      {row.sla_breaches !== null && (row.closed_without_sla ?? 0) > 0 && (
        <p className="text-muted-foreground text-xs">
          {row.closed_without_sla} closed tickets have no SLA information, so breaches may be higher
        </p>
      )}
      {row.missing_months.length > 0 && (
        <p className="text-muted-foreground text-xs">
          No upload for {row.missing_months.join(", ")}
        </p>
      )}
      {(row.closed_without_date ?? 0) > 0 && (
        <p className="text-muted-foreground text-xs">
          {row.closed_without_date} closed tickets have no closing time
        </p>
      )}
    </>
  );
}

export function PmEmployeeTicketsTab({
  memberId,
  memberName,
  today,
}: {
  memberId: number;
  memberName: string;
  today: string;
}) {
  const location = useLocation();
  const [period, setPeriod] = useState<TicketPeriod>("window");
  const [year, month] = today.split("-").map(Number);
  // Uploads arrive after a month ends, so the last full month is the useful one.
  const previousMonth = getMonthRangeIso(
    month === 1 ? year - 1 : year,
    month === 1 ? 11 : month - 2
  ).from;
  const monthBefore = shiftIsoDate(previousMonth, -1).slice(0, 8) + "01";
  const monthName = new Intl.DateTimeFormat("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${previousMonth}T00:00:00Z`));

  const pmTickets = useQuery({
    queryKey: ["pm", "tickets"],
    queryFn: () => pmMetricsService.getTickets(),
    // The screen itself says when this optional source is unavailable.
    meta: { silentError: true },
  });
  const totals = useQuery({
    queryKey: ["pm", "employee", memberId, "tickets", period === "year" ? year : previousMonth],
    queryFn: async () =>
      period === "year"
        ? (await ticketKPIService.getDashboardYearSummary(year, memberId)).data
        : (await ticketKPIService.getMonthlySummary(previousMonth, memberId, monthBefore)).data,
    enabled: period !== "window",
    meta: { silentError: true },
  });
  const row = pmTickets.data?.employees.find((item) => item.id === memberId);
  const comparison = period === "month" ? totals.data?.comparison : null;
  const closedDelta = comparison?.has_data ? comparison.closed_tickets_delta : null;
  const periodName = period === "year" ? `in ${year}` : `in ${monthName}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedSwitch<TicketPeriod>
          ariaLabel="Ticket period"
          size="xs"
          value={period}
          onChange={setPeriod}
          options={[
            { value: "window", label: "Last 30 days" },
            { value: "month", label: monthName },
            { value: "year", label: `Year ${year}` },
          ]}
        />
        {period === "window" && pmTickets.data && (
          <span className="text-muted-foreground font-mono text-xs tabular-nums">
            {dayLabel(pmTickets.data.from)} – {dayLabel(pmTickets.data.to)}
          </span>
        )}
      </div>

      {period === "window" ? (
        pmTickets.isLoading ? (
          <div className="bg-muted h-24 animate-pulse rounded-lg" role="status" />
        ) : pmTickets.isError || !pmTickets.data ? (
          <ErrorCard
            title="Last 30 days unavailable"
            message="The last-30-days ticket summary could not be loaded."
            onRetry={() => void pmTickets.refetch()}
          />
        ) : row ? (
          <WindowSummary row={row} from={pmTickets.data.from} />
        ) : (
          <p className="border-border text-muted-foreground rounded-lg border border-dashed p-6 text-center text-xs">
            No ticket data for this employee.
          </p>
        )
      ) : totals.isLoading ? (
        <div className="bg-muted h-24 animate-pulse rounded-lg" role="status" />
      ) : totals.isError || !totals.data ? (
        <ErrorCard
          title="Tickets unavailable"
          message="Ticket metrics could not be loaded."
          onRetry={() => void totals.refetch()}
        />
      ) : totals.data.has_data === false ? (
        <p className="border-border text-muted-foreground rounded-lg border border-dashed p-6 text-center text-xs">
          No ticket upload {periodName}.
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-2.5">
          <DetailDrawerMetricCard
            label="Total"
            value={String(totals.data.total_tickets)}
            helper={periodName}
          />
          <DetailDrawerMetricCard
            label="Closed"
            value={String(totals.data.closed_tickets)}
            helper={
              closedDelta == null
                ? "resolved"
                : `${closedDelta > 0 ? "+" : ""}${closedDelta} vs month before`
            }
          />
          <DetailDrawerMetricCard
            label="Open"
            value={String(totals.data.open_tickets)}
            helper="in progress"
          />
        </div>
      )}

      {(Boolean(row) || pmTickets.isError) && (
        <Link
          to={
            period === "year"
              ? `/ticket-kpi/dashboard?user_id=${memberId}&view=year&year=${year}`
              : `/ticket-kpi/dashboard?user_id=${memberId}&month=${previousMonth.slice(0, 7)}`
          }
          state={{ memberName, returnTo: `${location.pathname}${location.search}` }}
          className="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline"
        >
          Open full performance
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
