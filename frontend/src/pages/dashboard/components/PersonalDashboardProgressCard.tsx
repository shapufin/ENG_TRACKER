import React from "react";
import { Link } from "react-router-dom";
import { CalendarDays, Plus } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { DashboardSectionShell } from "@/components/dashboard/DashboardSectionShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { buildWeeklyHoursChartData, type WeeklyHoursPoint } from "../weeklyHoursChart";
import type { OvertimeLog, StandbyLog } from "@/types";

interface PersonalDashboardProgressCardProps {
  leaveProgress: number;
  pendingLeaveDays: number;
  /** Real utilized/available day counts; the days footer is omitted without them. */
  leaveUsedDays?: number;
  leaveAvailableDays?: number;
  weekOvertimeLogs?: Pick<OvertimeLog, "date" | "hours">[];
  weekStandbyLogs?: Pick<StandbyLog, "date" | "hours">[];
  /** ISO end date of the selected rolling window; the chart buckets from it. */
  weekReferenceDate?: string;
  /** 0 = this week, 1 = last week. Selector hidden when handler is absent. */
  weekOffset?: 0 | 1;
  onWeekOffsetChange?: (offset: 0 | 1) => void;
}

const RING_RADIUS = 42;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const round2 = (value: number) => Math.round(value * 100) / 100;
const sumHours = (logs: Pick<OvertimeLog, "date" | "hours">[]) =>
  round2(logs.reduce((total, log) => total + Number(log.hours), 0));

/**
 * Summary aggregates arrive as Decimal strings ("0.00") while log entries
 * arrive as ints — coerce and trim so summaries never render "0.00h".
 */
const formatHours = (value: number | string) => {
  const num = Number(value);
  return String(Number.isFinite(num) ? round2(num) : 0);
};

const LeaveGauge: React.FC<{ progress: number }> = ({ progress }) => {
  const clamped = Math.min(100, Math.max(0, progress));
  const arcOffset = RING_CIRCUMFERENCE * (1 - clamped / 100);
  return (
    <div
      className="relative mx-auto my-2 h-28 w-28"
      role="img"
      aria-label={`Vacation allowance used ${Math.round(clamped)}%`}
    >
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle
          cx="50"
          cy="50"
          r={RING_RADIUS}
          fill="transparent"
          stroke="hsl(var(--line-subtle))"
          strokeWidth="9"
        />
        <circle
          cx="50"
          cy="50"
          r={RING_RADIUS}
          fill="transparent"
          stroke="hsl(var(--warning))"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={arcOffset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-xl font-bold tracking-tight tabular-nums">
          {Math.round(clamped)}%
        </span>
        <span className="text-muted-foreground text-xs font-bold tracking-widest uppercase">
          Used
        </span>
      </div>
    </div>
  );
};

export const PersonalDashboardProgressCard: React.FC<PersonalDashboardProgressCardProps> = ({
  leaveProgress,
  pendingLeaveDays,
  leaveUsedDays,
  leaveAvailableDays,
  weekOvertimeLogs = [],
  weekStandbyLogs = [],
  weekReferenceDate,
  weekOffset = 0,
  onWeekOffsetChange,
}) => {
  const weekLabel = weekOffset === 1 ? "last week" : "this week";
  const weekOvertimeSum = sumHours(weekOvertimeLogs);
  const weekStandbySum = sumHours(weekStandbyLogs);
  const allowanceTotal =
    leaveUsedDays !== undefined && leaveAvailableDays !== undefined
      ? leaveUsedDays + leaveAvailableDays
      : undefined;

  const parsedReference = weekReferenceDate ? new Date(`${weekReferenceDate}T12:00:00`) : null;
  const referenceNow =
    parsedReference && !Number.isNaN(parsedReference.getTime()) ? parsedReference : new Date();
  const weeklyData: WeeklyHoursPoint[] = buildWeeklyHoursChartData(
    weekOvertimeLogs,
    weekStandbyLogs,
    referenceNow
  );
  const hasWeeklyData = weeklyData.some((point) => point.overtime > 0 || point.standby > 0);

  return (
    <DashboardSectionShell
      title="Vacation usage & weekly hours"
      subtitle="Your allowance and hours logged during the selected week"
      badge={
        pendingLeaveDays > 0 ? (
          <Badge variant="warning">{`${pendingLeaveDays}d pending approval`}</Badge>
        ) : undefined
      }
      controls={
        onWeekOffsetChange && (
          <div
            role="group"
            aria-label="Week period"
            className="border-border bg-card flex items-center gap-1 rounded-lg border p-0.5"
          >
            <CalendarDays className="text-muted-foreground ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {([0, 1] as const).map((option) => (
              <Button
                key={option}
                type="button"
                size="sm"
                variant={weekOffset === option ? "secondary" : "ghost"}
                aria-pressed={weekOffset === option}
                onClick={() => onWeekOffsetChange(option)}
                className="h-7 px-2.5 text-xs"
              >
                {option === 0 ? "This Week" : "Last Week"}
              </Button>
            ))}
          </div>
        )
      }
      bodyClassName="grid-cols-1 gap-6 lg:grid-cols-12"
    >
      <section
        className="flex flex-col justify-between lg:col-span-5"
        aria-labelledby="vacation-usage-heading"
      >
        <div className="flex items-center justify-between gap-2">
          <h4
            id="vacation-usage-heading"
            className="text-muted-foreground text-xs font-bold tracking-wider uppercase"
          >
            Vacation allowance used
          </h4>
        </div>
        <LeaveGauge progress={leaveProgress} />
        <div className="border-border flex items-center justify-between border-t pt-3 text-xs">
          {allowanceTotal !== undefined && allowanceTotal > 0 ? (
            <>
              <span className="text-muted-foreground font-medium">Days used</span>
              <span className="font-bold">
                <span>{leaveUsedDays}</span>{" "}
                <span className="text-muted-foreground font-normal">/ {allowanceTotal} Days</span>
              </span>
            </>
          ) : (
            <span className="text-muted-foreground font-medium">No leave allowance set</span>
          )}
        </div>
      </section>
      <section className="min-w-0 lg:col-span-7" aria-labelledby="weekly-hours-heading">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h4 id="weekly-hours-heading" className="font-semibold">
              Hours logged {weekLabel}
            </h4>
            <p className="text-muted-foreground mt-1 text-sm">Selected week totals</p>
          </div>
          <div className="flex shrink-0 gap-4 text-right">
            <div>
              <p className="text-muted-foreground text-xs">Overtime</p>
              <p className="font-mono text-sm font-semibold tabular-nums">
                {formatHours(weekOvertimeSum)}h
              </p>
            </div>
            <div>
              <p className="text-muted-foreground text-xs">Standby</p>
              <p className="font-mono text-sm font-semibold tabular-nums">
                {formatHours(weekStandbySum)}h
              </p>
            </div>
          </div>
        </div>
        {hasWeeklyData ? (
          <div className="h-[200px]" data-testid="weekly-hours-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis
                  dataKey="day"
                  stroke="hsl(var(--muted-foreground))"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  dy={10}
                />
                <YAxis
                  stroke="hsl(var(--muted-foreground))"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  dx={-10}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "hsl(var(--card))",
                    border: "1px solid hsl(var(--border))",
                    borderRadius: "12px",
                    color: "hsl(var(--card-foreground))",
                    boxShadow: "var(--shadow-pop)",
                  }}
                />
                <Bar
                  dataKey="overtime"
                  name="Overtime"
                  fill="hsl(var(--primary))"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="standby"
                  name="Standby"
                  fill="hsl(var(--success))"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p
            className="text-muted-foreground flex h-[200px] items-center justify-center rounded-lg border border-dashed text-sm"
            data-testid="weekly-hours-chart-empty"
          >
            {`No overtime or standby hours logged ${weekLabel}.`}
          </p>
        )}
      </section>

      <div
        className={cn(
          "border-border bg-muted/40 -mx-5 mt-2 -mb-5 flex flex-col gap-3 border-t px-5 py-3",
          "sm:flex-row sm:items-center sm:justify-between"
        )}
      >
        <Button type="button" size="sm" asChild className="self-end sm:self-auto">
          <Link to="/overtime">
            <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            Log Hours
          </Link>
        </Button>
      </div>
    </DashboardSectionShell>
  );
};
