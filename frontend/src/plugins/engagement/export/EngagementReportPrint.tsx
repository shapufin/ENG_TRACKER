import { PrintCover } from "@/export/components/PrintCover";
import { PrintKpiStrip } from "@/export/components/PrintKpiStrip";
import { PrintTable } from "@/export/components/PrintTable";
import { PrintSeriesFigure } from "@/export/components/PrintSeriesFigure";
import type { PrintBodyProps } from "@/export/printBodies";
import { formatMonthTick } from "@/lib/monthOptions";
import type {
  EngagementSummary,
  EngagementTeamBreakdownRow,
  EngagementTrendPoint,
} from "../types/engagement";

const REQUESTS = [
  { key: "leave", label: "Leave", color: 1 },
  { key: "overtime", label: "Overtime", color: 2 },
  { key: "standby", label: "Standby", color: 3 },
] as const;
const BUCKETS = ["<4h", "4-24h", "1-3d", ">3d"] as const;

type EngagementPayload = {
  subject: string;
  period: string;
  generated_at: string;
  viewer: string;
  scope: "month" | "year";
  year?: number;
  summary: EngagementSummary & { on_time_pct?: number | null };
  trend: EngagementTrendPoint[];
  team_breakdown: EngagementTeamBreakdownRow[];
};

const scoreText = (value: number | null | undefined, suffix = "") =>
  value == null ? "—" : `${value.toFixed(1)}${suffix}`;

function requestTotals(rows: EngagementTeamBreakdownRow[]) {
  const totals = (type: (typeof REQUESTS)[number]["key"]) =>
    rows.reduce(
      (sum, row) => {
        const metrics = row.metrics[type];
        if (!metrics) return sum;
        return {
          submitted: sum.submitted + metrics.submitted,
          approved: sum.approved + metrics.approved,
          rejected: sum.rejected + metrics.rejected,
          decided: sum.decided + metrics.decided,
          judgeable: sum.judgeable + metrics.judgeable,
          onTime: sum.onTime + metrics.on_time,
          breaches: sum.breaches + metrics.breaches,
          pending: sum.pending + metrics.pending_past_deadline,
        };
      },
      {
        submitted: 0,
        approved: 0,
        rejected: 0,
        decided: 0,
        judgeable: 0,
        onTime: 0,
        breaches: 0,
        pending: 0,
      }
    );
  return { leave: totals("leave"), overtime: totals("overtime"), standby: totals("standby") };
}

export function EngagementPrintLayout({
  data,
  visual,
}: {
  data: EngagementPayload;
  visual: boolean;
}) {
  const { summary, team_breakdown: teams, trend } = data;
  const year = data.scope === "year";
  const plot = year
    ? Array.from({ length: 12 }, (_, index) => {
        const month = `${data.year}-${String(index + 1).padStart(2, "0")}-01`;
        return trend.find((point) => point.month === month) ?? { month };
      })
    : trend;
  const scored = trend.filter((point) => point.engagement_score !== null);
  const scores = scored.slice(-2);
  const delta =
    scores.length === 2
      ? Number(scores[1].engagement_score) - Number(scores[0].engagement_score)
      : null;
  const totals = requestTotals(teams);
  const aging = BUCKETS.map((bucket) => ({
    bucket,
    ...Object.fromEntries(
      REQUESTS.map(({ key }) => [
        key,
        teams.reduce((sum, row) => sum + (row.metrics[key]?.aging?.[bucket] ?? 0), 0),
      ])
    ),
  }));
  const metrics = [
    ["submitted", "Submitted"],
    ["decided", "Decided"],
    ["approved", "Approved"],
    ["rejected", "Rejected"],
    ["judgeable", "Judged against SLA"],
    ["onTime", "Decided within deadline"],
    ["breaches", "SLA breaches"],
    ["pending", "Pending past deadline"],
  ] as const;

  return (
    <>
      <PrintCover
        title={visual ? "TL Engagement Visual Report" : "TL Engagement Report"}
        subject={data.subject}
        period={data.period}
        viewer={data.viewer}
        generatedAt={data.generated_at}
      />
      <PrintKpiStrip
        items={[
          {
            label: "Engagement Score",
            value: scoreText(summary.engagement_score),
            tone:
              summary.engagement_score == null
                ? "neutral"
                : summary.engagement_score >= 80
                  ? "success"
                  : summary.engagement_score >= 50
                    ? "warning"
                    : "danger",
            delta:
              delta == null
                ? undefined
                : `${delta >= 0 ? "+" : ""}${delta.toFixed(1)} pts vs prior scored month`,
          },
          { label: "Approval rate", value: scoreText(summary.approval_rate_pct, "%") },
          { label: "Avg time to approve", value: scoreText(summary.avg_tta_hours, " h") },
          { label: "SLA breaches", value: summary.breaches },
        ]}
      />
      {plot.length > 0 && (
        <PrintSeriesFigure
          title="Engagement trend"
          subtitle="Score (left axis) and average time to approve in hours (right axis)"
          data={plot}
          category="month"
          formatCategory={formatMonthTick}
          percent
          series={[
            { key: "engagement_score", label: "Engagement Score", color: 1 },
            { key: "avg_tta_hours", label: "Avg TTA (hours)", color: 2, axis: "secondary" },
          ]}
          benchmarks={[
            { value: 80, label: "Healthy · 80" },
            { value: 50, label: "Watch · 50" },
          ]}
        />
      )}
      {teams.length === 0 ? (
        <p>No engagement snapshots are available for this period.</p>
      ) : (
        <>
          {!visual && (
            <PrintTable
              caption={year ? "Full-year request breakdown" : "Request breakdown"}
              rows={metrics}
              rowKey={([key]) => key}
              columns={[
                { id: "metric", label: "Metric", cell: ([, label]) => label },
                ...REQUESTS.map(({ key, label }) => ({
                  id: key,
                  label,
                  numeric: true,
                  cell: ([metric]: (typeof metrics)[number]) => totals[key][metric],
                })),
              ]}
            />
          )}
          {!year && (
            <PrintSeriesFigure
              title="Approval aging"
              subtitle="Decided requests by time to approve"
              data={aging}
              category="bucket"
              integer
              series={REQUESTS.map((series) => ({ ...series, bar: true, stack: "aging" }))}
            />
          )}
          {!year && (
            <PrintTable
              caption="Period summary"
              rows={[
                ["Team size", summary.team_size],
                ["Active submitters", summary.active_submitters],
                ["Decided within deadline", scoreText(summary.on_time_pct, "%")],
                ["Resubmissions", summary.resubmission_count],
                ["Decisions during leave", summary.decisions_during_leave],
                ["Decisions on public holidays", summary.decisions_on_holidays],
              ]}
              rowKey={([label]) => label}
              columns={[
                { id: "metric", label: "Metric", cell: ([label]) => label },
                { id: "value", label: "Value", numeric: true, cell: ([, value]) => value },
              ]}
            />
          )}
        </>
      )}
    </>
  );
}

export default function EngagementReportPrint({ payload }: PrintBodyProps) {
  return <EngagementPrintLayout data={payload as EngagementPayload} visual={false} />;
}
