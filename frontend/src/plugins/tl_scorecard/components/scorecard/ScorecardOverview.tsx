import React from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Handshake,
  TriangleAlert,
  Users,
} from "lucide-react";
import { InfoCallout } from "@/components/ui/InfoCallout";
import { type Tone, toneFillClass, toneTextClass } from "@/components/ui/tone";
import { currentBusinessMonthKey, currentBusinessYear } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import type {
  ApprovalEngagementScore,
  EngagementSurveyTeamAverage,
  EngagementTrendPoint,
  EngagementSurveyTeamYearAverage,
  Scorecard,
} from "../../types/tlScorecard";
import {
  DonutBreakdown,
  MetricTile,
  MiniSparkline,
  ProgressRing,
  SCORECARD_CARD_CLASS,
  SCORECARD_TINTED_HEADER_CLASS,
  SCORECARD_WELL_CLASS,
  SectionBand,
} from "./primitives";

interface ScorecardOverviewProps {
  scorecard: Scorecard;
  engagement: ApprovalEngagementScore | undefined;
  engagementTrend?: EngagementTrendPoint[];
  survey: EngagementSurveyTeamAverage | undefined;
  surveyYear?: EngagementSurveyTeamYearAverage;
  surveyYearLoading?: boolean;
  surveyYearError?: boolean;
  onOpenTeam?: () => void;
}

const pctToTone = (pct: number | null | undefined, target = 94): Tone => {
  if (pct == null) return "neutral";
  if (pct >= target) return "success";
  if (pct >= 80) return "warning";
  return "danger";
};

// Weights mirror SCORE_PARTS in plugins/engagement (see docs/engagement-metrics.md).
// Kept as labels here on purpose: the scorecard must not import plugins/engagement.
const ENGAGEMENT_FACTORS = [
  { key: "score_speed", label: "On-time decisions", weight: "40%" },
  { key: "score_approval_rate", label: "Approval rate", weight: "20%" },
  { key: "score_responsiveness", label: "Responsiveness", weight: "20%" },
  { key: "score_consistency", label: "Decision consistency", weight: "20%" },
] as const;

/**
 * Band 1 ("Approvals & Engagement"): compact SLA + 1-on-1 + team tiles,
 * followed by the Approval engagement & Seniority mix cards.
 */
export const ScorecardOverview: React.FC<ScorecardOverviewProps> = ({
  scorecard,
  engagement,
  engagementTrend,
  survey,
  surveyYear,
  surveyYearLoading,
  surveyYearError,
  onOpenTeam,
}) => {
  const navigate = useNavigate();
  const { leave, overtime, meetings, team_size, seniority, targets } = scorecard;
  const selectedYear = Number(scorecard.month.slice(0, 4));
  const isHistoricalYear = selectedYear < currentBusinessYear();

  const notStarted = scorecard.month.slice(0, 7) > currentBusinessMonthKey();
  const oneOnOnePct = notStarted ? null : meetings.one_on_one_compliance_pct;
  const oneOnOneTarget = targets ? `Target: ${targets.one_on_one_pct}%` : undefined;
  const oneOnOneFraction =
    meetings.one_on_one_compliant != null && meetings.one_on_one_eligible != null
      ? `${meetings.one_on_one_compliant} of ${meetings.one_on_one_eligible} met`
      : undefined;

  const leaveTone = pctToTone(leave.pct_within_2_days);
  const otTone = pctToTone(overtime.pct_within_sla ?? null, targets?.ot_within_sla_pct);
  const oneOnOneTone = pctToTone(oneOnOnePct, targets?.one_on_one_pct ?? 100);

  const engagementScore = engagement?.engagement_score;
  const engagementTone = pctToTone(engagementScore, 80);
  const trendValues = (engagementTrend ?? [])
    .map((p) => p.engagement_score)
    .filter((v): v is number => v != null)
    .map((v) => v / 10);

  const senioritySegments: Array<{ label: string; value: number; tone: Tone }> = [
    { label: "Junior", value: seniority.junior, tone: "info" },
    { label: "Mid", value: seniority.mid, tone: "neutral" },
    { label: "Senior", value: seniority.senior, tone: "success" },
    { label: "Unset", value: seniority.unset, tone: "accent" },
  ];

  return (
    <SectionBand
      title="Approvals & Engagement"
      description="Monthly decision SLAs, 1-on-1 coverage, automated engagement index, and team seniority mix"
    >
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <MetricTile
          label="Leave decided ≤ 2d"
          value={leave.pct_within_2_days !== null ? `${leave.pct_within_2_days}%` : "—"}
          tone={leaveTone}
          icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
          subtext={
            leave.decided_count === 0
              ? "No decisions yet this month"
              : leave.within_2_days != null
                ? `${leave.within_2_days} of ${leave.decided_count} submitted this month, decided in time`
                : `${leave.decided_count} requests submitted this month`
          }
          secondaryLine={`${leave.pending_at_month_end} pending at month-end`}
          trailing={
            leave.pct_within_2_days !== null ? (
              <ProgressRing
                percent={leave.pct_within_2_days}
                tone={leaveTone}
                label={
                  leave.within_2_days != null
                    ? `${leave.within_2_days}/${leave.decided_count}`
                    : `${leave.pct_within_2_days}%`
                }
                ariaLabel="Leave decided within 2 business days"
              />
            ) : undefined
          }
        />

        <MetricTile
          label="Overtime decided within 2 working days"
          value={overtime.pct_within_sla != null ? `${overtime.pct_within_sla}%` : "—"}
          tone={otTone}
          icon={<CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />}
          subtext={
            overtime.decided_count === 0
              ? "No decisions yet this month"
              : overtime.within_sla != null
                ? `${overtime.within_sla} of ${overtime.decided_count} decided in time · average ${overtime.avg_turnaround_days}d`
                : `${overtime.decided_count} requests submitted this month · average ${overtime.avg_turnaround_days}d`
          }
          trailing={
            overtime.pct_within_sla != null ? (
              <ProgressRing
                percent={overtime.pct_within_sla}
                tone={otTone}
                label={`${overtime.avg_turnaround_days}d`}
                ariaLabel="Overtime turnaround SLA"
              />
            ) : undefined
          }
        />

        <MetricTile
          label="1-on-1 compliance (individual meetings)"
          value={oneOnOnePct !== null ? `${oneOnOnePct}%` : "—"}
          tone={oneOnOneTone}
          icon={<Handshake className="h-3.5 w-3.5" aria-hidden="true" />}
          subtext={
            notStarted
              ? "Month has not started"
              : [oneOnOneFraction, oneOnOneTarget].filter(Boolean).join(" · ") || undefined
          }
          trailing={
            oneOnOnePct !== null ? (
              <ProgressRing
                percent={oneOnOnePct}
                tone={oneOnOneTone}
                label={
                  meetings.one_on_one_compliant != null && meetings.one_on_one_eligible != null
                    ? `${meetings.one_on_one_compliant}/${meetings.one_on_one_eligible}`
                    : `${oneOnOnePct}%`
                }
                ariaLabel="1-on-1 compliance"
              />
            ) : undefined
          }
        />

        <MetricTile
          label="Direct reports"
          value={team_size}
          tone="info"
          icon={<Users className="h-3.5 w-3.5" aria-hidden="true" />}
          subtext="Active direct reports"
          secondaryLine="View Roster →"
          onClick={onOpenTeam ?? (() => navigate("/tl-scorecard?tab=team"))}
        />
      </div>

      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
        <div className={cn(SCORECARD_CARD_CLASS, "flex flex-col overflow-hidden lg:col-span-7")}>
          <div
            className={cn(SCORECARD_TINTED_HEADER_CLASS, "flex items-center justify-between gap-3")}
          >
            <div className="flex items-center gap-2">
              <h3 className="text-foreground text-xs font-semibold sm:text-sm">
                Approval engagement
              </h3>
              {engagementScore != null && (
                <span className={cn("text-xs font-semibold", toneTextClass[engagementTone])}>
                  {engagementScore >= 80 ? "Strong pace" : "Needs attention"}
                </span>
              )}
            </div>
            <Link
              to="/tl-scorecard/visualize"
              className="text-primary inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap hover:underline"
            >
              <span>12-month trend</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>

          <div className="flex flex-1 flex-col justify-between gap-3.5 p-4">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-stretch">
              <div className="sm:border-line-subtle flex shrink-0 items-center gap-3.5 sm:border-r sm:pr-4">
                <ProgressRing
                  percent={engagementScore ?? 0}
                  size={64}
                  strokeWidth={5.5}
                  tone={engagementTone}
                  label={engagementScore != null ? (engagementScore / 10).toFixed(1) : "—"}
                  ariaLabel="Approval engagement score"
                />
                <div className="min-w-0">
                  <p className="text-foreground text-xl leading-none font-bold tabular-nums">
                    {engagementScore != null ? `${(engagementScore / 10).toFixed(1)}/10` : "—"}
                  </p>
                  <p className="text-muted-foreground mt-1 text-xs font-semibold">
                    6-month trajectory
                  </p>
                  {trendValues.length >= 2 ? (
                    <MiniSparkline
                      values={trendValues}
                      width={108}
                      height={26}
                      tone={engagementTone}
                      ariaLabel="Approval engagement, last 6 months"
                      className="mt-1"
                    />
                  ) : (
                    <p className="text-muted-foreground mt-1 text-xs">Not enough history</p>
                  )}
                  {survey?.average_score != null ? (
                    <p
                      className={cn(
                        "mt-1 text-xs font-semibold tabular-nums",
                        toneTextClass[survey.average_score >= 8.5 ? "success" : "warning"]
                      )}
                    >
                      {`Pulse survey: ${survey.average_score.toFixed(1)}/10 · ${survey.response_count} ${
                        survey.response_count === 1 ? "response" : "responses"
                      }`}
                    </p>
                  ) : (
                    <p className={cn("mt-1 text-xs", toneTextClass.warning)}>
                      Pulse survey: awaiting responses
                    </p>
                  )}
                </div>
              </div>

              <div className="grid flex-1 grid-cols-2 gap-x-4 gap-y-2.5">
                {ENGAGEMENT_FACTORS.map((factor) => {
                  const value = engagement?.[factor.key] ?? null;
                  const fillTone = pctToTone(value, 80);
                  return (
                    <div key={factor.key} className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-muted-foreground truncate text-xs font-medium">
                          {factor.label}
                        </span>
                        <span className="text-foreground text-xs font-bold tabular-nums">
                          {value != null ? `${Math.round(value)}%` : "—"}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div
                          role="meter"
                          aria-label={factor.label}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={value ?? 0}
                          className="bg-surface-sunken h-1.5 flex-1 overflow-hidden rounded-full"
                        >
                          <div
                            className={cn(
                              "h-full origin-left rounded-full",
                              toneFillClass[fillTone]
                            )}
                            style={{ transform: `scaleX(${(value ?? 0) / 100})` }}
                          />
                        </div>
                        <span className="text-muted-foreground text-xs tabular-nums">
                          {factor.weight}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {isHistoricalYear &&
              (surveyYearLoading ? (
                <InfoCallout tone="neutral" label={`Loading ${selectedYear} annual pulse…`} />
              ) : surveyYearError ? (
                <InfoCallout
                  tone="danger"
                  label={`${selectedYear} annual pulse unavailable`}
                  icon={<TriangleAlert className="h-4 w-4" aria-hidden="true" />}
                />
              ) : surveyYear?.state === "available" ? (
                <InfoCallout
                  tone={surveyYear.average_score >= 8.5 ? "success" : "warning"}
                  label={`${selectedYear} annual pulse · ${surveyYear.response_count} ${
                    surveyYear.response_count === 1 ? "response" : "responses"
                  }`}
                  value={`${surveyYear.average_score.toFixed(1)}/10`}
                />
              ) : surveyYear?.state === "suppressed" ? (
                <InfoCallout
                  tone="neutral"
                  label={`${selectedYear} annual pulse withheld for privacy`}
                />
              ) : surveyYear?.state === "empty" ? (
                <InfoCallout tone="neutral" label={`No ${selectedYear} annual pulse responses`} />
              ) : null)}

            <div className="border-line-subtle border-t pt-2">
              <Link
                to="/engagement/metrics"
                className="text-primary inline-flex min-h-6 items-center text-xs font-medium hover:underline"
              >
                View full engagement metrics →
              </Link>
            </div>
          </div>
        </div>

        <div
          data-testid="seniority-mix-card"
          className={cn(SCORECARD_CARD_CLASS, "flex flex-col overflow-hidden lg:col-span-5")}
        >
          <div
            className={cn(SCORECARD_TINTED_HEADER_CLASS, "flex items-center justify-between gap-3")}
          >
            <div className="flex items-center gap-2">
              <h3 className="text-foreground text-xs font-semibold sm:text-sm">Seniority mix</h3>
              <span className="text-muted-foreground text-xs font-semibold tabular-nums">
                {seniority.junior}/{seniority.mid}/{seniority.senior}
              </span>
            </div>
            <Link
              to="/team"
              className="text-primary inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap hover:underline"
            >
              <span>Update on Team</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>

          <div className="flex flex-1 items-center p-4">
            <div className="flex w-full flex-col items-center gap-5 sm:flex-row">
              <DonutBreakdown
                segments={senioritySegments}
                centerValue={team_size}
                centerSublabel="team"
                ariaLabel={`Seniority mix: Junior ${seniority.junior}, Mid ${seniority.mid}, Senior ${seniority.senior}, Unset ${seniority.unset}`}
              />
              <div className="grid w-full flex-1 grid-cols-2 gap-2.5">
                {senioritySegments.map((seg) => (
                  <div
                    key={seg.label}
                    className={cn(
                      SCORECARD_WELL_CLASS,
                      "flex items-center justify-between px-2.5 py-2"
                    )}
                  >
                    <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs font-medium">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: `hsl(var(--tone-${seg.tone}-text))` }}
                      />
                      <span>{seg.label}</span>
                    </span>
                    <span className={cn("text-sm font-bold tabular-nums", toneTextClass[seg.tone])}>
                      {seg.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </SectionBand>
  );
};
