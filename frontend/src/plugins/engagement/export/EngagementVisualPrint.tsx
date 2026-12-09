import { PrintHorizontalBars } from "@/export/components/PrintHorizontalBars";
import { PrintSeriesFigure } from "@/export/components/PrintSeriesFigure";
import type { PrintBodyProps } from "@/export/printBodies";
import { formatMonthTick } from "@/lib/monthOptions";
import { EngagementPrintLayout } from "./EngagementReportPrint";
import type { ComponentProps } from "react";

export default function EngagementVisualPrint({ payload }: PrintBodyProps) {
  const data = payload as ComponentProps<typeof EngagementPrintLayout>["data"];
  const teams = data.team_breakdown;
  const volume = (["leave", "overtime", "standby"] as const).map((key) => {
    const sum = (metric: "approved" | "rejected" | "submitted" | "decided") =>
      teams.reduce((total, row) => total + (row.metrics[key]?.[metric] ?? 0), 0);
    return {
      category: key[0].toUpperCase() + key.slice(1),
      approved: sum("approved"),
      rejected: sum("rejected"),
      undecided: Math.max(0, sum("submitted") - sum("decided")),
      submitted: sum("submitted"),
    };
  });
  return (
    <>
      <EngagementPrintLayout data={data} visual />
      {data.trend.length > 0 && (
        <PrintSeriesFigure
          title="Score composition trend"
          data={data.trend}
          category="month"
          formatCategory={formatMonthTick}
          percent
          series={[
            { key: "score_speed", label: "Speed", color: 1 },
            { key: "score_approval_rate", label: "Approval rate", color: 2 },
            { key: "score_responsiveness", label: "Responsiveness", color: 3 },
            { key: "score_consistency", label: "Consistency", color: 5 },
          ]}
        />
      )}
      {teams.length > 0 && (
        <>
          <PrintSeriesFigure
            title="Request volume"
            data={volume}
            category="category"
            integer
            series={[
              { key: "approved", label: "Approved", bar: true, stack: "status", color: 2 },
              { key: "rejected", label: "Rejected", bar: true, stack: "status", color: 4 },
              { key: "undecided", label: "Undecided", bar: true, stack: "status", color: 3 },
              { key: "submitted", label: "Submitted", color: 1 },
            ]}
          />
          {Array.from({ length: Math.ceil(teams.length / 10) }, (_, index) => (
            <PrintHorizontalBars
              key={index}
              title="Team comparison"
              percent
              benchmark={80}
              rows={teams.slice(index * 10, index * 10 + 10).map((team) => ({
                label: team.team_name,
                value: team.engagement_score,
              }))}
            />
          ))}
        </>
      )}
    </>
  );
}
