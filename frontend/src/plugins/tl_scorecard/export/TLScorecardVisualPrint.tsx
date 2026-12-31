import { PrintCover } from "@/export/components/PrintCover";
import { PrintHorizontalBars } from "@/export/components/PrintHorizontalBars";
import { PrintKpiStrip } from "@/export/components/PrintKpiStrip";
import { PrintNote } from "@/export/components/PrintNote";
import { PrintSeriesFigure } from "@/export/components/PrintSeriesFigure";
import { PrintTable } from "@/export/components/PrintTable";
import type { PrintBodyProps } from "@/export/printBodies";
import { formatMonthTick } from "@/lib/monthOptions";
import type { EprProgress, Scorecard } from "../types/tlScorecard";

export type ScorecardPrintData = {
  subject: string;
  period: string;
  generated_at: string;
  viewer: string;
  scorecard: Scorecard;
  trend: Scorecard[];
  review_targets: number[];
  epr: EprProgress;
};

export function ScorecardPrintHeader({
  data,
  visual,
}: {
  data: ScorecardPrintData;
  visual: boolean;
}) {
  const score = data.scorecard;
  return (
    <>
      <PrintCover
        title={visual ? "TL Scorecard Visual Report" : "TL Scorecard Report"}
        subject={data.subject}
        period={data.period}
        viewer={data.viewer}
        generatedAt={data.generated_at}
        confidentiality="Confidential · Governance and employee performance"
      />
      <PrintKpiStrip
        items={[
          { label: "Team size", value: score.team_size },
          { label: "Squad meetings held", value: score.meetings.team_meetings_held },
          ...(score.targets?.reviews_per_year === 0
            ? []
            : [{ label: "Management reviews", value: score.review_deliveries_ytd }]),
          {
            label: "Escalation risks",
            value: score.escalation_count,
            tone: score.escalation_count ? "danger" : "neutral",
          },
        ]}
      />
    </>
  );
}

export function ScorecardPrintCharts({ data }: { data: ScorecardPrintData }) {
  const { trend, scorecard: score, review_targets: targets, epr } = data;
  const monthly = trend.map(({ month, meetings, review_deliveries_ytd }, index) => ({
    month,
    ...meetings,
    notes_late: Math.max(0, meetings.team_meetings_held - meetings.team_meeting_notes_within_24h),
    review_deliveries_ytd,
    review_target: targets[index],
  }));
  const hasCompliance = monthly.some((point) => point.one_on_one_compliance_pct != null);
  const hasOnboarding = monthly.some((point) => point.onboarding_pct != null);
  const last = monthly.at(-1);
  const pace = last ? last.review_deliveries_ytd - last.review_target : 0;
  const risks = [
    { label: "Active PIPs", value: score.pip.active_count },
    { label: "PIPs awaiting approval", value: score.pip.pending_approval_count, color: "warning" },
    { label: "Open idle flags", value: score.idle.open_count },
    { label: "Open absences", value: score.absences.open_count },
    { label: "Absences past 5-day SLA", value: score.absences.breached_5_day_sla, color: "danger" },
    { label: "Escalation risks", value: score.escalation_count, color: "danger" },
  ] as const;
  // Deprecated and nullable after the API cutover: fall back to the existing
  // "No seniority levels recorded." note instead of dereferencing null.
  const seniority = score.seniority
    ? [
        { label: "Junior", value: score.seniority.junior },
        { label: "Mid", value: score.seniority.mid },
        { label: "Senior", value: score.seniority.senior },
        { label: "Unset", value: score.seniority.unset },
      ]
    : [];
  const stages = [
    { label: "Goal setting", ...epr.stages.goal_setting },
    { label: "Mid-year", ...epr.stages.mid_year },
    { label: "Final review", ...epr.stages.final_review },
  ];
  return (
    <>
      <PrintSeriesFigure
        title="Monthly meeting cadence"
        data={monthly}
        category="month"
        formatCategory={formatMonthTick}
        integer
        series={[
          { key: "team_meetings_held", label: "Squad meetings held", color: 1, bar: true },
          { key: "team_meetings_with_hrbp", label: "With HBPR", color: 2, bar: true },
          { key: "tl_sync_count", label: "Manager meetings", color: 5, bar: true },
        ]}
      />
      {score.targets?.reviews_per_year !== 0 && (
        <PrintSeriesFigure
          title="Review deliveries vs target"
          subtitle={`${pace >= 0 ? "+" : ""}${pace} vs pro-rata target at the end of the trend`}
          data={monthly}
          category="month"
          formatCategory={formatMonthTick}
          integer
          series={[
            { key: "review_deliveries_ytd", label: "Reviews delivered (YTD)", color: 1, bar: true },
            { key: "review_target", label: "Pro-rata target", color: 5, dashed: true },
          ]}
        />
      )}
      {(hasCompliance || hasOnboarding) && (
        <PrintSeriesFigure
          title="1-on-1 compliance"
          data={monthly}
          category="month"
          formatCategory={formatMonthTick}
          percent
          benchmarks={[
            { value: 100, label: "Target · 100%" },
            { value: 80, label: "Watch · 80%" },
          ]}
          series={[
            ...(hasCompliance
              ? [{ key: "one_on_one_compliance_pct", label: "1-on-1 compliance (%)", color: 1 }]
              : []),
            ...(hasOnboarding
              ? [{ key: "onboarding_pct", label: "Onboarding 1-on-1s (%)", color: 2 }]
              : []),
          ]}
        />
      )}
      <PrintSeriesFigure
        title="Minutes within 24 working-day hours"
        data={monthly}
        category="month"
        formatCategory={formatMonthTick}
        integer
        series={[
          {
            key: "team_meeting_notes_within_24h",
            label: "Within 24 working-day hours",
            color: 2,
            bar: true,
            stack: "notes",
          },
          { key: "notes_late", label: "Late or missing", color: 3, bar: true, stack: "notes" },
        ]}
      />
      <PrintHorizontalBars
        title="EPR on-time completion"
        percent
        benchmark={100}
        rows={stages.map(({ label, pct_on_time }) => ({ label, value: pct_on_time }))}
      />
      <PrintTable
        caption="EPR stage progress"
        rows={stages}
        rowKey={(row) => row.label}
        columns={[
          { id: "stage", label: "Stage", cell: (row) => row.label },
          { id: "due", label: "Due date", cell: (row) => row.due_date },
          {
            id: "completed",
            label: "Completed on time",
            numeric: true,
            cell: (row) => row.completed_on_time,
          },
          { id: "eligible", label: "Eligible", numeric: true, cell: (row) => row.team_size },
        ]}
      />
      {risks.some(({ value }) => value > 0) ? (
        <PrintHorizontalBars title="Current team risks" rows={[...risks]} benchmark={0} />
      ) : (
        <PrintNote title="Current team risks">No active risks recorded.</PrintNote>
      )}
      {seniority.some(({ value }) => value > 0) ? (
        <PrintKpiStrip items={seniority.map(({ label, value }) => ({ label, value }))} />
      ) : (
        <PrintNote title="Team seniority">No seniority levels recorded.</PrintNote>
      )}
    </>
  );
}

export default function TLScorecardVisualPrint({ payload }: PrintBodyProps) {
  const data = payload as ScorecardPrintData;
  return (
    <>
      <ScorecardPrintHeader data={data} visual />
      <ScorecardPrintCharts data={data} />
    </>
  );
}
