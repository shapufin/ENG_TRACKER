import React from "react";
import { Link } from "react-router-dom";
import { CalendarClock, CheckCircle2, Hourglass, Users } from "lucide-react";
import { GlassCard } from "@/components/ui/GlassCard";
import { InfoCallout } from "@/components/ui/InfoCallout";
import { StatCard } from "@/components/ui/StatCard";
import { toneSurfaceClass, toneTextClass } from "@/components/ui/tone";
import type {
  ApprovalEngagementScore,
  EngagementSurveyTeamAverage,
  EngagementSurveyTeamYearAverage,
  Scorecard,
} from "../../types/tlScorecard";
import { ScorecardTrendPlot, type ScorecardTrendPoint } from "./ScorecardTrendPlot";
import { slaBar, slaTone, slaWell } from "./scorecardMeta";

interface ScorecardOverviewProps {
  scorecard: Scorecard;
  engagement: ApprovalEngagementScore | undefined;
  engagementTrend?: ScorecardTrendPoint[];
  survey: EngagementSurveyTeamAverage | undefined;
  surveyPeriod?: string;
  surveyPending?: boolean;
  surveyFailed?: boolean;
  annualSurvey?: { year: number; result?: EngagementSurveyTeamYearAverage; failed: boolean };
}

const PULSE_STATUS = {
  loading: "Loading survey results…",
  empty: "No responses for this period",
  suppressed: "Result withheld to protect respondent privacy",
  failed: "Could not load survey results",
};

const PulseReading = ({
  title,
  score,
  count,
  status,
}: {
  title: string;
  score?: number | null;
  count?: number | null;
  status: keyof typeof PULSE_STATUS;
}) => (
  <InfoCallout
    tone={score == null ? "info" : score >= 8.5 ? "success" : "warning"}
    className="mt-3"
    label={title}
    value={score == null ? undefined : `${score.toFixed(1)}/10`}
  >
    <span role="status" className="text-muted-foreground text-xs">
      {score == null ? PULSE_STATUS[status] : `${count} responses`}
    </span>
  </InfoCallout>
);

/** Uppercase micro-label shared by every scorecard metric card. */
const MICRO_LABEL = "font-semibold uppercase tracking-wider";

const ENGAGEMENT_COMPONENTS = [
  { key: "score_speed", label: "On-time decisions", weight: 40 },
  { key: "score_approval_rate", label: "Approval rate", weight: 20 },
  { key: "score_responsiveness", label: "Responsiveness", weight: 20 },
  { key: "score_consistency", label: "Consistency", weight: 20 },
] as const;

function SeniorityMix({ junior, mid, senior, unset }: Scorecard["seniority"]) {
  const segments = [
    { count: junior, label: "Junior", stroke: "stroke-tone-info-text" },
    { count: mid, label: "Mid", stroke: "stroke-tone-accent-text" },
    { count: senior, label: "Senior", stroke: "stroke-tone-success-text" },
    { count: unset, label: "Unset", stroke: "stroke-muted-foreground" },
  ].filter(({ count }) => count > 0);
  const total = segments.reduce((sum, { count }) => sum + count, 0);

  if (!total)
    return <p className="text-muted-foreground text-sm">No seniority data for this team</p>;

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <div className="relative grid size-24 shrink-0 place-items-center">
        <svg
          viewBox="0 0 96 96"
          className="absolute inset-0 size-full -rotate-90"
          aria-hidden="true"
        >
          {segments.map(({ count, label, stroke }, index) => {
            const start = segments.slice(0, index).reduce((sum, segment) => sum + segment.count, 0);
            return (
              <circle
                key={label}
                cx="48"
                cy="48"
                r="40"
                pathLength={total}
                fill="none"
                strokeWidth="10"
                strokeDasharray={count + " " + total}
                strokeDashoffset={-start}
                className={stroke}
              />
            );
          })}
        </svg>
        <p className="text-center font-mono text-xl font-semibold tabular-nums">
          {total}
          <span className="text-muted-foreground block font-sans text-xs font-normal">people</span>
        </p>
      </div>
      <ul className="min-w-28 flex-1 space-y-1.5 text-sm">
        {segments.map(({ count, label }) => (
          <li key={label} className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{label}</span>
            <span className="font-mono tabular-nums">
              {count} ({Math.round((100 * count) / total)}%)
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Headline SLA metrics, grouped so each card answers a decision, not a KPI wall. */
export const ScorecardOverview: React.FC<ScorecardOverviewProps> = ({
  scorecard,
  engagement,
  engagementTrend,
  survey,
  surveyPeriod,
  surveyPending,
  surveyFailed,
  annualSurvey,
}) => {
  const { leave, overtime, team_size, seniority, targets } = scorecard;
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Leave decided within 2 business days"
          labelClassName={MICRO_LABEL + " leading-snug break-words whitespace-normal"}
          value={leave.pct_within_2_days !== null ? `${leave.pct_within_2_days}%` : "—"}
          icon={CheckCircle2}
          iconWellClass={slaWell(leave.pct_within_2_days)}
          iconColorClass={slaTone(leave.pct_within_2_days) ?? "text-tone-info-text"}
          valueColorClass={slaTone(leave.pct_within_2_days) ?? "text-muted-foreground font-normal"}
          trend={
            leave.decided_count === 0
              ? "No decisions yet this month"
              : leave.within_2_days != null
                ? `${leave.within_2_days} of ${leave.decided_count} submitted this month, decided in time`
                : `${leave.decided_count} requests submitted this month`
          }
          progressPercent={leave.pct_within_2_days ?? undefined}
          progressColorClass={slaBar(leave.pct_within_2_days)}
        />
        <StatCard
          label="Pending leave at month-end"
          labelClassName={MICRO_LABEL + " leading-snug break-words whitespace-normal"}
          value={leave.pending_at_month_end}
          icon={Hourglass}
          iconWellClass={`border ${
            leave.pending_at_month_end === 0 ? toneSurfaceClass.success : toneSurfaceClass.danger
          }`}
          iconColorClass={
            leave.pending_at_month_end === 0 ? toneTextClass.success : toneTextClass.danger
          }
          valueColorClass={
            leave.pending_at_month_end === 0 ? toneTextClass.success : toneTextClass.danger
          }
          trend="Target: 0"
        />
        <StatCard
          label="Overtime decided within 2 working days"
          labelClassName={MICRO_LABEL + " leading-snug break-words whitespace-normal"}
          value={overtime.pct_within_sla != null ? `${overtime.pct_within_sla}%` : "—"}
          icon={CalendarClock}
          iconWellClass={slaWell(overtime.pct_within_sla ?? null, targets?.ot_within_sla_pct)}
          iconColorClass={
            slaTone(overtime.pct_within_sla ?? null, targets?.ot_within_sla_pct) ??
            "text-tone-info-text"
          }
          valueColorClass={
            slaTone(overtime.pct_within_sla ?? null, targets?.ot_within_sla_pct) ??
            "text-muted-foreground font-normal"
          }
          trend={
            overtime.decided_count === 0
              ? "No decisions yet this month"
              : overtime.within_sla != null
                ? `${overtime.within_sla} of ${overtime.decided_count} decided in time · average ${overtime.avg_turnaround_days}d`
                : `${overtime.decided_count} requests submitted this month · average ${overtime.avg_turnaround_days}d`
          }
          progressDisplay="ring"
          progressPercent={
            overtime.pct_within_sla != null && targets?.ot_within_sla_pct
              ? (100 * overtime.pct_within_sla) / targets.ot_within_sla_pct
              : undefined
          }
        />
        <StatCard
          label="Team size"
          labelClassName={MICRO_LABEL + " leading-snug break-words whitespace-normal"}
          value={team_size}
          icon={Users}
          iconWellClass={`border ${toneSurfaceClass.accent}`}
          iconColorClass={toneTextClass.accent}
          footer={
            <>
              <span className="text-muted-foreground">Active direct reports</span>
              <Link
                to="/team"
                className="text-primary inline-flex min-h-6 shrink-0 items-center text-xs font-semibold whitespace-nowrap hover:underline"
              >
                View Roster →
              </Link>
            </>
          }
        />
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <GlassCard animateOnMount={false} className="min-w-0">
          <section aria-labelledby="tl-approval-engagement">
            <h2
              id="tl-approval-engagement"
              className="bg-muted/40 border-border border-b px-4 py-3 text-sm font-semibold"
            >
              Approval engagement (automated)
            </h2>
            <div className="p-4">
              <div className="flex flex-wrap items-baseline gap-2">
                <p className="font-mono text-2xl font-bold tabular-nums">
                  {engagement?.engagement_score == null
                    ? "—"
                    : (engagement.engagement_score / 10).toFixed(1) + "/10"}
                </p>
                <p className="text-muted-foreground text-xs">Approval score</p>
              </div>
              {engagementTrend?.length ? (
                <ScorecardTrendPlot
                  label="Approval engagement over six months"
                  points={engagementTrend.map((point) => ({
                    ...point,
                    value: point.value == null ? null : Number((point.value / 10).toFixed(1)),
                  }))}
                  maximum={10}
                  unit="/10"
                />
              ) : null}
              <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                {ENGAGEMENT_COMPONENTS.map(({ key, label, weight }) => {
                  const value = engagement?.[key];
                  return (
                    <div
                      key={key}
                      className="border-border bg-muted/40 flex flex-wrap justify-between gap-x-2 gap-y-1 rounded-lg border p-2 text-xs"
                    >
                      <dt className="text-muted-foreground">
                        {label} ({weight}%)
                      </dt>
                      <dd className="font-mono font-medium tabular-nums">
                        {value == null ? "—" : value + "%"}
                      </dd>
                    </div>
                  );
                })}
              </dl>
              <PulseReading
                title={`Monthly pulse survey${surveyPeriod ? ` · ${surveyPeriod}` : ""}`}
                score={surveyFailed ? undefined : survey?.average_score}
                count={survey?.response_count}
                status={
                  surveyFailed
                    ? "failed"
                    : surveyPending
                      ? "loading"
                      : survey?.response_count
                        ? "suppressed"
                        : "empty"
                }
              />
              {annualSurvey && (
                <PulseReading
                  title={`Annual pulse survey · ${annualSurvey.year}`}
                  score={annualSurvey.failed ? undefined : annualSurvey.result?.average_score}
                  count={annualSurvey.result?.response_count}
                  status={
                    annualSurvey.failed
                      ? "failed"
                      : annualSurvey.result?.state === "suppressed"
                        ? "suppressed"
                        : annualSurvey.result
                          ? "empty"
                          : "loading"
                  }
                />
              )}
              <Link
                to="/engagement/metrics"
                className="text-primary mt-3 inline-flex min-h-6 items-center text-xs font-medium hover:underline"
              >
                View full engagement metrics →
              </Link>
            </div>
          </section>
        </GlassCard>
        <GlassCard animateOnMount={false} className="min-w-0">
          <section aria-labelledby="tl-seniority-mix">
            <h2
              id="tl-seniority-mix"
              className="bg-muted/40 border-border border-b px-4 py-3 text-sm font-semibold"
            >
              Seniority mix
            </h2>
            <div className="p-4">
              <SeniorityMix {...seniority} />
            </div>
          </section>
        </GlassCard>
      </div>
    </>
  );
};
