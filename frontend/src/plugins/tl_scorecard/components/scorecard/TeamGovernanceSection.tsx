import React from "react";
import {
  Award,
  ClipboardList,
  Info,
  PhoneCall,
  Plus,
  ShieldAlert,
  UserMinus,
  UserPlus,
  UsersRound,
  UserX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Tone } from "@/components/ui/tone";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { currentBusinessMonthKey } from "@/lib/date-format-utils";
import type {
  CompleteEprStagePayload,
  EPRCycle,
  EPRStage,
  EprProgress,
  EscalationCandidate,
  PIPRecord,
  Scorecard,
} from "../../types/tlScorecard";
import { MINUTES_RULE_TEXT } from "../../types/tlScorecard";
import { EPRSection } from "../EPRSection";
import { EscalationsPanel } from "../EscalationsPanel";
import { PIPListPanel } from "../PIPListPanel";
import { MetricTile, ProgressRing, SectionBand } from "./primitives";

interface TeamGovernanceSectionProps {
  scorecard: Scorecard;
  escalations: EscalationCandidate[] | undefined;
  pipRecords: PIPRecord[] | undefined;
  eprCycles: EPRCycle[] | undefined;
  /** Per-stage due dates for the tracker year (`epr-progress`). */
  eprProgress?: EprProgress;
  eprYear?: number;
  canApprovePip: boolean;
  isApprovingPip: boolean;
  onApprovePip: (id: number) => void;
  onParseGoals: (cycleId: number, stage: EPRStage, file: File) => Promise<string[]>;
  onCompleteStage: (cycleId: number, data: CompleteEprStagePayload) => Promise<void>;
  onLogMeeting: () => void;
  onLogReview: () => void;
  onFlagIdle: () => void;
  onFlagAbsence: () => void;
  onNominatePromotion: () => void;
  onOpenPip: () => void;
  onStartEprCycle: () => void;
}

const pctTone = (pct: number | null | undefined, target = 100): Tone => {
  if (pct == null) return "neutral";
  if (pct >= target) return "success";
  if (pct >= 80) return "warning";
  return "danger";
};

/**
 * Bands 2–4 of the TL Scorecard Overview:
 * - Band 2: Meetings and reviews
 * - Band 3: Risk & Flagging Radar
 * - Band 4: Action Queues (Escalations, PIPs, EPR Cycles)
 */
export const TeamGovernanceSection: React.FC<TeamGovernanceSectionProps> = ({
  scorecard,
  escalations,
  pipRecords,
  eprCycles,
  eprProgress,
  eprYear,
  canApprovePip,
  isApprovingPip,
  onApprovePip,
  onParseGoals,
  onCompleteStage,
  onLogMeeting,
  onLogReview,
  onFlagIdle,
  onFlagAbsence,
  onNominatePromotion,
  onOpenPip,
  onStartEprCycle,
}) => {
  const { meetings, idle, absences, pip, promotion, targets } = scorecard;
  const notStarted = scorecard.month.slice(0, 7) > currentBusinessMonthKey();
  const NOT_STARTED = "Month has not started";

  const syncYtd = scorecard.tl_sync_ytd;
  const syncExpected = scorecard.tl_sync_expected_ytd;
  const syncTarget = targets?.tl_sync_per_year;
  const syncFullTarget = targets?.tl_sync_full_year;
  const reviewTarget = targets?.reviews_per_year;

  const onboardingTrend = (() => {
    if (meetings.onboarding_due === undefined && meetings.onboarding_pct === undefined) {
      return undefined;
    }
    if (
      meetings.onboarding_due === null ||
      (meetings.onboarding_pct === null && meetings.onboarding_due == null)
    ) {
      return "Not shown";
    }
    if (meetings.onboarding_due === 0) {
      return "No joiners due this month";
    }
    return `${meetings.onboarding_done} of ${meetings.onboarding_due} joiners met · Target: 100%`;
  })();

  const escalationCount = escalations?.length ?? scorecard.escalation_count;

  return (
    <div className="space-y-6">
      {/* BAND 2: CADENCE & TEAM SYNCS */}
      <SectionBand
        divider
        title="Meetings and reviews"
        description={
          reviewTarget === 0
            ? "Meetings with your squad and your Manager"
            : "Meetings, and the monthly management review you report to Ops/GM"
        }
        actions={
          <>
            <Button variant="outline" size="control-xs" onClick={onLogMeeting}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Log meeting
            </Button>
            {reviewTarget !== 0 && (
              <Button
                variant="outline"
                size="control-xs"
                onClick={onLogReview}
                title="Record a monthly management review you delivered to Ops/GM. It only logs that it happened and counts toward the 12-per-year target."
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Log monthly management review
              </Button>
            )}
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <MetricTile
            label="Onboarding 1-on-1s within 14 days"
            value={meetings.onboarding_pct != null ? `${meetings.onboarding_pct}%` : "—"}
            tone={pctTone(meetings.onboarding_pct)}
            icon={<UserPlus className="h-3.5 w-3.5" aria-hidden="true" />}
            subtext={onboardingTrend}
            caption="Counted in the month a joiner's 14 days end"
            trailing={
              meetings.onboarding_pct != null ? (
                <ProgressRing
                  percent={meetings.onboarding_pct}
                  tone={pctTone(meetings.onboarding_pct)}
                  label={`${meetings.onboarding_pct}%`}
                  ariaLabel="Onboarding 1-on-1 compliance"
                />
              ) : undefined
            }
          />

          <MetricTile
            label="Manager meetings"
            value={notStarted ? "—" : meetings.tl_sync_count}
            period={notStarted ? undefined : "this month"}
            tone="info"
            icon={<PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />}
            subtext={
              notStarted
                ? NOT_STARTED
                : syncYtd != null && syncExpected != null && syncTarget != null
                  ? `${syncYtd} this year · target ${syncTarget} · ${
                      syncYtd >= syncExpected ? "on pace" : `${syncExpected} needed by now`
                    }`
                  : syncYtd != null
                    ? `${syncYtd} this year`
                    : undefined
            }
            caption={
              syncTarget != null
                ? syncFullTarget != null
                  ? `Judged against ${syncTarget} (biweekly). ${syncFullTarget} is the weekly figure, for reference.`
                  : `Annual target ${syncTarget} · about ${Math.round(syncTarget / 12)} a month`
                : undefined
            }
          />

          <MetricTile
            label="Squad meetings with HBPR"
            value={`${meetings.team_meetings_with_hrbp}/${meetings.team_meetings_held}`}
            period="this month"
            tone="accent"
            icon={<UsersRound className="h-3.5 w-3.5" aria-hidden="true" />}
            subtext={`Minutes within 24 working-day hours: ${meetings.team_meeting_notes_within_24h}`}
            trailing={
              <TooltipProvider delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger
                    type="button"
                    aria-label="How the 24 hours are counted"
                    className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex h-6 w-6 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none"
                  >
                    <Info className="h-3.5 w-3.5" aria-hidden="true" />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">{MINUTES_RULE_TEXT}</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            }
          />

          {reviewTarget !== 0 && (
            <MetricTile
              label="Management reviews (YTD)"
              value={scorecard.review_deliveries_ytd}
              tone="info"
              icon={<ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />}
              subtext={
                reviewTarget != null
                  ? `Report to Ops/GM, not a meeting · target ${reviewTarget}/year`
                  : "Report to Ops/GM, not a meeting"
              }
            />
          )}
        </div>
      </SectionBand>

      {/* BAND 3: RISK & FLAGGING RADAR */}
      <SectionBand
        divider
        title="Risk & Flagging Radar"
        description="Idle risk, absences, PIPs, promotions, and escalations"
        actions={
          <>
            <Button variant="outline" size="control-xs" onClick={onFlagIdle}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Flag idle risk
            </Button>
            <Button variant="outline" size="control-xs" onClick={onFlagAbsence}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Flag absence
            </Button>
            <Button variant="outline" size="control-xs" onClick={onNominatePromotion}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Nominate promotion
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
          <MetricTile
            label="Open idle flags"
            value={idle.open_count}
            tone={idle.open_count === 0 ? "success" : "warning"}
            icon={<UserX className="h-3.5 w-3.5" aria-hidden="true" />}
            secondaryLine={`${idle.resolved_count} resolved`}
          />

          <MetricTile
            label="Absences unaddressed >5 days"
            value={absences.breached_5_day_sla}
            tone={absences.breached_5_day_sla === 0 ? "success" : "danger"}
            icon={<UserMinus className="h-3.5 w-3.5" aria-hidden="true" />}
            subtext={`${absences.open_count} open total`}
          />

          <MetricTile
            label="Active PIPs"
            value={pip.active_count}
            tone={pip.pending_approval_count === 0 ? "neutral" : "warning"}
            icon={<ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />}
            secondaryLine={`${pip.pending_approval_count} pending HR approval`}
          />

          <MetricTile
            label="Promotion ratio"
            value={promotion.promoted_pct !== null ? `${promotion.promoted_pct}%` : "—"}
            tone="accent"
            icon={<Award className="h-3.5 w-3.5" aria-hidden="true" />}
            subtext={`Target: ${promotion.target_pct}%/year · ${promotion.promoted_count} promoted`}
            trailing={
              promotion.promoted_pct !== null ? (
                <ProgressRing
                  percent={promotion.promoted_pct}
                  tone="accent"
                  label={`${promotion.promoted_pct}%`}
                  ariaLabel="Promotion ratio"
                />
              ) : undefined
            }
          />

          <MetricTile
            label="Escalation risks"
            value={escalationCount}
            tone={escalationCount === 0 ? "success" : "danger"}
            icon={<ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />}
            subtext="Target: 0"
          />
        </div>
      </SectionBand>

      {/* BAND 4: ACTION QUEUES */}
      <SectionBand
        divider
        title="Action Queues"
        description="Escalations, performance plans, and EPR cycles awaiting action"
        actions={
          <>
            <Button variant="outline" size="control-xs" onClick={onOpenPip}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Open PIP
            </Button>
            <Button variant="outline" size="control-xs" onClick={onStartEprCycle}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Start EPR cycle
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
          {(escalations || pipRecords) && (
            <div className={eprCycles ? "space-y-4 lg:col-span-4" : "space-y-4 lg:col-span-12"}>
              {escalations && <EscalationsPanel candidates={escalations} />}
              {pipRecords && (
                <PIPListPanel
                  records={pipRecords}
                  canApprove={canApprovePip}
                  isApproving={isApprovingPip}
                  onApprove={onApprovePip}
                />
              )}
            </div>
          )}
          {eprCycles && (
            <div className={escalations || pipRecords ? "lg:col-span-8" : "lg:col-span-12"}>
              <EPRSection
                cycles={eprCycles}
                teamSize={scorecard.team_size}
                year={eprYear}
                dueDates={
                  eprProgress && {
                    goal_setting: eprProgress.stages.goal_setting.due_date,
                    mid_year: eprProgress.stages.mid_year.due_date,
                    final_review: eprProgress.stages.final_review.due_date,
                  }
                }
                onParseGoals={onParseGoals}
                onCompleteStage={onCompleteStage}
              />
            </div>
          )}
        </div>
      </SectionBand>
    </div>
  );
};
