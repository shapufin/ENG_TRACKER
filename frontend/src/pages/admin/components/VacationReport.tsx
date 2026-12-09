import React from "react";
import { CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { GlassCard } from "@/components/ui/GlassCard";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import { toneSurfaceClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import { CalendarDays, CheckCircle2, Clock3, TrendingUp } from "lucide-react";
import { LineChart, Line, ResponsiveContainer } from "recharts";
import { ChartAxisGrid } from "./ChartAxisGrid";

/** Pill shape shared by the card status badges; the tone class carries the colours. */
const statusPillClass =
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold";

interface VacationReportProps {
  summaryData?: {
    leave?: {
      total_days: number;
      approved_days: number;
      pending_count: number;
      total_requests: number;
    };
  };
  detailedData?: {
    leave?: { month?: string; year?: string; total_days: number }[];
  };
  groupBy: string;
}

export const VacationReport: React.FC<VacationReportProps> = ({
  summaryData,
  detailedData,
  groupBy,
}) => {
  return (
    <div className="space-y-6">
      <div className="grid gap-6 md:grid-cols-3">
        <GlassCard className="overflow-hidden p-0 md:col-span-2">
          <CardHeader className="bg-success/5 pb-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <CardTitle className="text-tone-success-text text-base">
                  Leave Utilization
                </CardTitle>
                <CardDescription>Aggregate leave request patterns</CardDescription>
                {/* Icon + word: status is never carried by colour alone. */}
                <span className={cn(statusPillClass, "mt-2", toneSurfaceClass.success)}>
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Approved
                </span>
              </div>
              <CalendarDays className="text-success h-5 w-5 shrink-0" aria-hidden="true" />
            </div>
          </CardHeader>
          <CardContent className="p-6">
            <div className="grid grid-cols-2 gap-8">
              <div className="space-y-1">
                <p className="font-mono text-4xl font-bold tracking-tighter tabular-nums">
                  <AnimatedNumber value={summaryData?.leave?.total_days || 0} />
                  <span className="text-muted-foreground ml-1 text-lg">Days</span>
                </p>
                <p className="text-muted-foreground text-xs font-medium tracking-wider uppercase">
                  Total Leave Impact
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-tone-success-text font-mono text-4xl font-bold tracking-tighter tabular-nums">
                  <AnimatedNumber value={summaryData?.leave?.approved_days || 0} />
                  <span className="text-muted-foreground ml-1 text-lg">Days</span>
                </p>
                <p className="text-muted-foreground text-xs font-medium tracking-wider uppercase">
                  Approved Absence
                </p>
              </div>
            </div>
          </CardContent>
        </GlassCard>

        <GlassCard className="flex flex-col justify-center p-6">
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-muted-foreground text-sm font-medium">Queue Status</p>
                {/* Icon + word: status is never carried by colour alone. */}
                <span className={cn(statusPillClass, toneSurfaceClass.warning)}>
                  <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Pending
                </span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <span className="text-tone-warning-text font-mono text-3xl font-bold tabular-nums">
                  {summaryData?.leave?.pending_count || 0}
                </span>
                <span className="text-tone-warning-text text-sm font-medium">Pending Requests</span>
              </div>
            </div>
            <div className="border-t pt-4">
              <p className="text-muted-foreground text-xs leading-relaxed">
                Total of{" "}
                <span className="text-foreground font-bold tabular-nums">
                  {summaryData?.leave?.total_requests || 0}
                </span>{" "}
                requests submitted within the selected period.
              </p>
            </div>
          </div>
        </GlassCard>
      </div>

      {detailedData && groupBy !== "user" && (
        <GlassCard className="p-6">
          <div className="mb-6 flex items-center gap-2">
            <TrendingUp className="text-primary h-5 w-5" />
            <CardTitle className="text-base">Absence Trend Analysis</CardTitle>
          </div>
          <div className="h-[350px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={detailedData.leave?.map((v) => ({
                  name: v.month || v.year,
                  days: v.total_days,
                }))}
              >
                <ChartAxisGrid />
                <Line
                  type="monotone"
                  dataKey="days"
                  name="Leave Days"
                  stroke="hsl(var(--chart-2))"
                  strokeWidth={3}
                  dot={{ fill: "hsl(var(--chart-2))", r: 4 }}
                  activeDot={{ r: 6 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>
      )}
    </div>
  );
};
