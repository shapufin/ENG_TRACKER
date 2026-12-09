import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Award,
  CalendarCheck,
  CalendarOff,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Handshake,
  PhoneCall,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  DonutBreakdown,
  MiniSparkline,
  ProgressRing,
} from '@/src/components/tl-scorecard/ScorecardMicroCharts';
import {
  ELEVATED_CARD_CLASS,
  ELEVATED_INTERACTIVE_CARD_CLASS,
  IconWell,
  SectionBand,
  TINTED_HEADER_CLASS,
} from '@/src/components/tl-scorecard/ScorecardSectionPrimitives';
import { Button } from '@/src/components/ui/button';
import { SCORECARD_MONTHLY_TREND } from '@/src/data/mockTlScorecardData';
import { cn } from '@/src/lib/utils';
import type {
  QuickActionModalType,
  RecordCategory,
  ScorecardMember,
  ScorecardRecord,
  ScorecardTab,
} from '@/src/types/tlScorecard';

interface ScorecardOverviewTabProps {
  members: ScorecardMember[];
  records: ScorecardRecord[];
  metrics: {
    teamSize: number;
    leaveSlaPct: number;
    leaveSubmitted: number;
    pendingLeaveMonthEnd: number;
    overtimeSlaPct: number;
    overtimeSubmitted: number;
    overtimeAvgDays: number;
    engagementScore: number;
    oneOnOneMet: number;
    oneOnOneDue: number;
    oneOnOneCompliancePct: number;
    managerSyncsThisMonth: number;
    managerSyncsYtd: number;
    hrbpThisMonthCount: number;
    hrbpSharedIn24h: number;
    reviewsYtd: number;
    juniorCount: number;
    midCount: number;
    seniorCount: number;
    unsetCount: number;
    goalsDoneCount: number;
    midYearDoneCount: number;
    finalReviewDoneCount: number;
    openIdleFlags: number;
    resolvedIdleFlags: number;
    openAbsences: number;
    activePips: number;
    promotionsCount: number;
    promotionRatioPct: number;
    escalationRisks: number;
  };
  onSwitchTab: (tab: ScorecardTab) => void;
  onJumpToCategory: (category: RecordCategory) => void;
  onOpenModal: (modal: QuickActionModalType, memberId?: string) => void;
  onCompleteEprStep: (memberId: string) => void;
  onToggleRecordComplete: (recordId: string) => void;
}

export function ScorecardOverviewTab({
  members,
  records,
  metrics,
  onSwitchTab,
  onJumpToCategory,
  onOpenModal,
  onCompleteEprStep,
  onToggleRecordComplete,
}: ScorecardOverviewTabProps) {
  const [eprSearch, setEprSearch] = useState('');
  const [eprFilter, setEprFilter] = useState<'all' | 'pending' | 'done'>('all');

  const activeEscalations = records.filter(
    (r) =>
      r.state === 'needs_attention' &&
      (r.category === 'pips' || r.category === 'idle_flags' || r.category === 'absences')
  );

  const filteredEprMembers = members.filter((m) => {
    if (eprFilter === 'pending' && m.eprStepsDone >= 3) return false;
    if (eprFilter === 'done' && m.eprStepsDone < 3) return false;
    if (eprSearch.trim()) {
      return m.name.toLowerCase().includes(eprSearch.trim().toLowerCase());
    }
    return true;
  });

  const pendingFinalCount = members.filter((m) => m.eprStepsDone < 3).length;
  const engagementFactors = [
    { label: 'On-time decisions', weight: '40%', pct: 100 },
    { label: 'Approval rate', weight: '20%', pct: 94 },
    { label: 'Responsiveness', weight: '20%', pct: 92 },
    { label: 'Cadence consistency', weight: '20%', pct: Math.round(metrics.oneOnOneCompliancePct) },
  ];

  const recentEngagementTrend = SCORECARD_MONTHLY_TREND.slice(-6).map((p) => p.engagement);

  const senioritySegments = [
    { label: 'Junior', value: metrics.juniorCount, color: 'var(--swatch-blue)', textClass: 'text-blue-700' },
    { label: 'Mid', value: metrics.midCount, color: 'var(--swatch-slate)', textClass: 'text-slate-800' },
    { label: 'Senior', value: metrics.seniorCount, color: 'var(--swatch-emerald)', textClass: 'text-emerald-700' },
    { label: 'Unset', value: metrics.unsetCount, color: 'var(--swatch-slate-light)', textClass: 'text-slate-500' },
  ];

  return (
    <div className="space-y-6">
      {/* BAND 1: COMPACT EXECUTIVE SUMMARY & ENGAGEMENT */}
      <SectionBand
        title="Approvals & Engagement"
        description="Monthly decision SLAs, 1-on-1 coverage, automated engagement index, and team seniority mix"
      >
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className={cn(ELEVATED_CARD_CLASS, 'flex items-center justify-between gap-3 p-3.5 sm:p-4')}>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <IconWell tone="emerald" className="h-6 w-6">
                  <CalendarCheck className="h-3.5 w-3.5" />
                </IconWell>
                <span className="truncate text-xs font-semibold text-slate-600">
                  Leave decided ≤ 2d
                </span>
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-emerald-700 tabular-nums leading-none">
                {metrics.leaveSlaPct}%
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {metrics.leaveSubmitted}/{metrics.leaveSubmitted} on time · {metrics.pendingLeaveMonthEnd} pending
              </p>
            </div>
            <ProgressRing
              percent={metrics.leaveSlaPct}
              size={48}
              strokeWidth={4.5}
              indicatorClass="stroke-emerald-600"
              label={`${metrics.leaveSlaPct}%`}
              labelClass="text-[10px] font-bold text-emerald-700"
            />
          </div>

          <div className={cn(ELEVATED_CARD_CLASS, 'flex items-center justify-between gap-3 p-3.5 sm:p-4')}>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <IconWell tone="emerald" className="h-6 w-6">
                  <Clock3 className="h-3.5 w-3.5" />
                </IconWell>
                <span className="truncate text-xs font-semibold text-slate-600">
                  Overtime ≤ 2d
                </span>
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-emerald-700 tabular-nums leading-none">
                {metrics.overtimeSlaPct}%
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {metrics.overtimeSubmitted}/{metrics.overtimeSubmitted} in time · avg {metrics.overtimeAvgDays}d
              </p>
            </div>
            <ProgressRing
              percent={metrics.overtimeSlaPct}
              size={48}
              strokeWidth={4.5}
              indicatorClass="stroke-emerald-600"
              label={`${metrics.overtimeAvgDays}d`}
              labelClass="text-[10px] font-bold text-slate-700"
            />
          </div>

          <button
            type="button"
            onClick={() => onSwitchTab('team')}
            className={cn(
              ELEVATED_INTERACTIVE_CARD_CLASS,
              'group flex items-center justify-between gap-3 p-3.5 text-left sm:p-4 cursor-pointer'
            )}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <IconWell
                  tone={metrics.oneOnOneCompliancePct >= 100 ? 'emerald' : 'amber'}
                  className="h-6 w-6"
                >
                  <Users className="h-3.5 w-3.5" />
                </IconWell>
                <span className="truncate text-xs font-semibold text-slate-600">
                  1-on-1 compliance
                </span>
              </div>
              <div
                className={cn(
                  'mt-2 font-mono text-2xl font-bold tracking-tight tabular-nums leading-none',
                  metrics.oneOnOneCompliancePct >= 100 ? 'text-emerald-700' : 'text-amber-700'
                )}
              >
                {metrics.oneOnOneCompliancePct.toFixed(1)}%
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {metrics.oneOnOneMet} of {metrics.oneOnOneDue} met · target 100%
              </p>
            </div>
            <ProgressRing
              percent={metrics.oneOnOneCompliancePct}
              size={48}
              strokeWidth={4.5}
              indicatorClass={
                metrics.oneOnOneCompliancePct >= 100 ? 'stroke-emerald-600' : 'stroke-blue-600'
              }
              label={`${metrics.oneOnOneMet}/${metrics.oneOnOneDue}`}
              labelClass="text-[10px] font-bold text-slate-700"
            />
          </button>

          <button
            type="button"
            onClick={() => onSwitchTab('team')}
            className={cn(
              ELEVATED_INTERACTIVE_CARD_CLASS,
              'group flex items-center justify-between gap-3 p-3.5 text-left sm:p-4 cursor-pointer'
            )}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <IconWell tone="blue" className="h-6 w-6">
                  <UserCheck className="h-3.5 w-3.5" />
                </IconWell>
                <span className="truncate text-xs font-semibold text-slate-600">
                  Direct reports
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold tracking-tight text-slate-900 tabular-nums leading-none">
                  {metrics.teamSize}
                </span>
                <span className="text-[11px] font-semibold text-blue-600 group-hover:text-blue-700">
                  Roster →
                </span>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {metrics.finalReviewDoneCount}/{metrics.teamSize} EPR final · {metrics.promotionsCount} promoted
              </p>
            </div>
            <ProgressRing
              percent={(metrics.finalReviewDoneCount / Math.max(1, metrics.teamSize)) * 100}
              size={48}
              strokeWidth={4.5}
              indicatorClass="stroke-blue-600"
              label={`${metrics.finalReviewDoneCount}/${metrics.teamSize}`}
              labelClass="text-[10px] font-bold text-slate-700"
            />
          </button>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
          <div className={cn(ELEVATED_CARD_CLASS, 'flex flex-col overflow-hidden lg:col-span-7')}>
            <div className={cn(TINTED_HEADER_CLASS, 'flex items-center justify-between gap-3')}>
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold text-slate-900 sm:text-[13px]">
                  Approval engagement
                </h3>
                <span className="text-[11px] font-semibold text-emerald-700">Strong pace</span>
              </div>
              <button
                type="button"
                onClick={() => onOpenModal('visualize')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer whitespace-nowrap"
              >
                <span>12-month trend</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="flex flex-1 flex-col justify-between gap-3.5 p-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="flex shrink-0 items-center gap-3.5 sm:border-r sm:border-slate-100 sm:pr-4">
                  <ProgressRing
                    percent={metrics.engagementScore * 10}
                    size={62}
                    strokeWidth={5.5}
                    indicatorClass="stroke-emerald-600"
                    label={metrics.engagementScore.toFixed(1)}
                    labelClass="text-sm font-bold text-slate-900"
                  />
                  <div>
                    <div className="text-[11px] font-semibold text-slate-700">
                      6-month trajectory
                    </div>
                    <MiniSparkline
                      values={recentEngagementTrend}
                      width={108}
                      height={26}
                      className="mt-1"
                    />
                    <div className="mt-1 text-[10px] font-medium text-amber-700">
                      Pulse survey: awaiting responses
                    </div>
                  </div>
                </div>

                <div className="grid flex-1 grid-cols-2 gap-x-4 gap-y-2.5">
                  {engagementFactors.map((f) => (
                    <div key={f.label}>
                      <div className="flex items-baseline justify-between gap-1 text-[11px]">
                        <span className="truncate font-medium text-slate-600">{f.label}</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {f.pct}%
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full origin-left rounded-full bg-blue-600"
                            style={{ transform: `scaleX(${f.pct / 100})` }}
                          />
                        </div>
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {f.weight}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className={cn(ELEVATED_CARD_CLASS, 'flex flex-col overflow-hidden lg:col-span-5')}>
            <div className={cn(TINTED_HEADER_CLASS, 'flex items-center justify-between gap-3')}>
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold text-slate-900 sm:text-[13px]">
                  Seniority mix
                </h3>
                <span className="font-mono text-[11px] font-semibold text-slate-500 tabular-nums">
                  {metrics.juniorCount}/{metrics.midCount}/{metrics.seniorCount}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onSwitchTab('team')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer whitespace-nowrap"
              >
                <span>Update on Team</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="flex flex-1 items-center gap-5 p-4">
              <DonutBreakdown
                segments={senioritySegments}
                centerValue={metrics.teamSize}
                centerSublabel="team"
                size={84}
                strokeWidth={10}
              />

              <div className="grid flex-1 grid-cols-2 gap-2.5">
                {senioritySegments.map((seg) => (
                  <div
                    key={seg.label}
                    className="flex items-center justify-between rounded-lg border border-slate-200/75 bg-slate-50/75 px-2.5 py-2"
                  >
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span>{seg.label}</span>
                    </span>
                    <span className={cn('font-mono text-sm font-bold tabular-nums', seg.textClass)}>
                      {seg.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </SectionBand>

      {/* BAND 2: CADENCE & TEAM SYNCS */}
      <SectionBand
        divider
        title="Cadence & Team Syncs"
        description="One-on-ones, onboarding touchpoints, manager syncs, HRBP meetings, and monthly Ops/GM reviews"
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onOpenModal('log_meeting')}
              className="h-7 gap-1 bg-white text-xs shadow-2xs"
            >
              <Plus className="h-3.5 w-3.5 text-slate-500" />
              <span>Log meeting</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onOpenModal('log_review')}
              className="h-7 gap-1 bg-white text-xs shadow-2xs"
            >
              <Plus className="h-3.5 w-3.5 text-slate-500" />
              <span>Monthly review</span>
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-5">
          <button
            type="button"
            onClick={() => onJumpToCategory('meetings')}
            className={cn(
              ELEVATED_INTERACTIVE_CARD_CLASS,
              'group flex flex-col justify-between p-3.5 text-left cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between gap-1.5">
              <IconWell tone={metrics.oneOnOneCompliancePct >= 100 ? 'emerald' : 'amber'}>
                <Users className="h-3.5 w-3.5" />
              </IconWell>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 transition-colors group-hover:text-blue-600" />
            </div>
            <div className="mt-2.5">
              <div className="text-[11px] font-semibold text-slate-600">1-on-1 compliance</div>
              <div
                className={cn(
                  'mt-1 font-mono text-xl font-bold tabular-nums leading-none',
                  metrics.oneOnOneCompliancePct >= 100 ? 'text-emerald-700' : 'text-amber-700'
                )}
              >
                {metrics.oneOnOneCompliancePct.toFixed(1)}%
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {metrics.oneOnOneMet} of {metrics.oneOnOneDue} met · target 100%
              </div>
            </div>
          </button>

          <div className={cn(ELEVATED_CARD_CLASS, 'flex flex-col justify-between p-3.5')}>
            <IconWell tone="slate">
              <UserPlus className="h-3.5 w-3.5" />
            </IconWell>
            <div className="mt-2.5">
              <div className="text-[11px] font-semibold text-slate-600">Onboarding 1:1s (14d)</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-400 leading-none">—</div>
              <div className="mt-1.5 text-[11px] text-slate-400">No joiners due this month</div>
            </div>
          </div>

          <div className={cn(ELEVATED_CARD_CLASS, 'flex flex-col justify-between p-3.5')}>
            <div className="flex items-center justify-between gap-1.5">
              <IconWell tone="blue">
                <PhoneCall className="h-3.5 w-3.5" />
              </IconWell>
              <span className="text-[11px] font-semibold text-emerald-700">On pace</span>
            </div>
            <div className="mt-2.5">
              <div className="text-[11px] font-semibold text-slate-600">Manager syncs</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums leading-none">
                {metrics.managerSyncsThisMonth}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {metrics.managerSyncsYtd} of 26 YTD target
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onSwitchTab('partnership')}
            className={cn(
              ELEVATED_INTERACTIVE_CARD_CLASS,
              'group flex flex-col justify-between p-3.5 text-left cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between gap-1.5">
              <IconWell tone="blue">
                <Handshake className="h-3.5 w-3.5" />
              </IconWell>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 transition-colors group-hover:text-blue-600" />
            </div>
            <div className="mt-2.5">
              <div className="text-[11px] font-semibold text-slate-600">Meetings with HRBP</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums leading-none">
                {metrics.hrbpThisMonthCount}/1
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {metrics.hrbpSharedIn24h} notes &lt;24h · open log
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onJumpToCategory('reviews')}
            className={cn(
              ELEVATED_INTERACTIVE_CARD_CLASS,
              'group flex flex-col justify-between p-3.5 text-left cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between gap-1.5">
              <IconWell tone="emerald">
                <ClipboardCheck className="h-3.5 w-3.5" />
              </IconWell>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 transition-colors group-hover:text-blue-600" />
            </div>
            <div className="mt-2.5">
              <div className="text-[11px] font-semibold text-slate-600">Management reviews</div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums leading-none">
                {metrics.reviewsYtd}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                Target ≥12/yr · YTD met
              </div>
            </div>
          </button>
        </div>
      </SectionBand>

      {/* BAND 3: RISK & FLAGGING RADAR */}
      <SectionBand
        divider
        title="Risk & Flagging Radar"
        description="Idle utilization flags, unaddressed absences > 5 days, active PIPs, promotion ratio, and live escalations"
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onOpenModal('flag_idle')}
              className="h-7 gap-1 bg-white text-xs shadow-2xs"
            >
              <Plus className="h-3.5 w-3.5 text-slate-500" />
              <span>Flag idle</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onOpenModal('flag_absence')}
              className="h-7 gap-1 bg-white text-xs shadow-2xs"
            >
              <Plus className="h-3.5 w-3.5 text-slate-500" />
              <span>Flag absence</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onOpenModal('nominate_promotion')}
              className="h-7 gap-1 bg-white text-xs shadow-2xs"
            >
              <Plus className="h-3.5 w-3.5 text-slate-500" />
              <span>Nominate promotion</span>
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-5">
          <button
            type="button"
            onClick={() => onJumpToCategory('idle_flags')}
            className={cn(
              ELEVATED_INTERACTIVE_CARD_CLASS,
              'group flex flex-col justify-between p-3.5 text-left cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between gap-1.5">
              <IconWell tone={metrics.openIdleFlags > 0 ? 'amber' : 'slate'}>
                <UserMinus className="h-3.5 w-3.5" />
              </IconWell>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 transition-colors group-hover:text-blue-600" />
            </div>
            <div className="mt-2.5">
              <div className="text-[11px] font-semibold text-slate-600">Open idle flags</div>
              <div
                className={cn(
                  'mt-1 font-mono text-xl font-bold tabular-nums leading-none',
                  metrics.openIdleFlags > 0 ? 'text-amber-700' : 'text-slate-900'
                )}
              >
                {metrics.openIdleFlags}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {metrics.resolvedIdleFlags} resolved to date
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onJumpToCategory('absences')}
            className={cn(
              ELEVATED_INTERACTIVE_CARD_CLASS,
              'group flex flex-col justify-between p-3.5 text-left cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between gap-1.5">
              <IconWell tone={metrics.openAbsences > 0 ? 'amber' : 'slate'}>
                <CalendarOff className="h-3.5 w-3.5" />
              </IconWell>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 transition-colors group-hover:text-blue-600" />
            </div>
            <div className="mt-2.5">
              <div className="text-[11px] font-semibold text-slate-600">Absences &gt; 5d</div>
              <div
                className={cn(
                  'mt-1 font-mono text-xl font-bold tabular-nums leading-none',
                  metrics.openAbsences > 0 ? 'text-amber-700' : 'text-slate-900'
                )}
              >
                {metrics.openAbsences}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500">Unaddressed open</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onJumpToCategory('pips')}
            className={cn(
              ELEVATED_INTERACTIVE_CARD_CLASS,
              'group flex flex-col justify-between p-3.5 text-left cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between gap-1.5">
              <IconWell tone={metrics.activePips > 0 ? 'red' : 'slate'}>
                <AlertTriangle className="h-3.5 w-3.5" />
              </IconWell>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 transition-colors group-hover:text-blue-600" />
            </div>
            <div className="mt-2.5">
              <div className="text-[11px] font-semibold text-slate-600">Active PIPs</div>
              <div
                className={cn(
                  'mt-1 font-mono text-xl font-bold tabular-nums leading-none',
                  metrics.activePips > 0 ? 'text-red-700' : 'text-slate-900'
                )}
              >
                {metrics.activePips}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500">Pending HR approval</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onJumpToCategory('promotions')}
            className={cn(
              ELEVATED_INTERACTIVE_CARD_CLASS,
              'group flex flex-col justify-between p-3.5 text-left cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between gap-1.5">
              <IconWell tone="blue">
                <Award className="h-3.5 w-3.5" />
              </IconWell>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-300 transition-colors group-hover:text-blue-600" />
            </div>
            <div className="mt-2.5">
              <div className="text-[11px] font-semibold text-slate-600">Promotion ratio</div>
              <div className="mt-1 font-mono text-xl font-bold text-blue-700 tabular-nums leading-none">
                {metrics.promotionRatioPct}%
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {metrics.promotionsCount} promoted · target 3%/yr
              </div>
            </div>
          </button>

          <div className={cn(ELEVATED_CARD_CLASS, 'flex flex-col justify-between p-3.5')}>
            <IconWell tone={metrics.escalationRisks > 0 ? 'red' : 'emerald'}>
              <ShieldCheck className="h-3.5 w-3.5" />
            </IconWell>
            <div className="mt-2.5">
              <div className="text-[11px] font-semibold text-slate-600">Escalation risks</div>
              <div
                className={cn(
                  'mt-1 font-mono text-xl font-bold tabular-nums leading-none',
                  metrics.escalationRisks > 0 ? 'text-red-700' : 'text-emerald-700'
                )}
              >
                {metrics.escalationRisks}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500">
                {metrics.escalationRisks === 0 ? 'All SLAs clear' : 'Requires follow-up'}
              </div>
            </div>
          </div>
        </div>
      </SectionBand>

      {/* BAND 4: COMPACT ACTION QUEUES */}
      <SectionBand
        divider
        title="Action Queues"
        description="Live governance escalations, active PIPs, and 2026 EPR review steps awaiting sign-off"
        actions={
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => onOpenModal('open_pip')}
            className="h-7 gap-1 bg-white text-xs shadow-2xs"
          >
            <Plus className="h-3.5 w-3.5 text-slate-500" />
            <span>Open PIP</span>
          </Button>
        }
      >
        <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
          <div className={cn(ELEVATED_CARD_CLASS, 'flex flex-col overflow-hidden lg:col-span-4')}>
            <div className={cn(TINTED_HEADER_CLASS, 'flex items-center justify-between gap-2')}>
              <h3 className="text-xs font-semibold text-slate-900 sm:text-[13px]">
                Escalations &amp; PIPs
              </h3>
              <span
                className={cn(
                  'font-mono text-[11px] font-bold tabular-nums',
                  activeEscalations.length > 0 ? 'text-red-700' : 'text-emerald-700'
                )}
              >
                {activeEscalations.length} open
              </span>
            </div>

            <div className="flex-1 p-4">
              {activeEscalations.length === 0 ? (
                <div className="flex h-full min-h-[144px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center">
                  <IconWell tone="emerald" className="h-8 w-8 rounded-full">
                    <ShieldCheck className="h-4 w-4" />
                  </IconWell>
                  <div className="mt-2.5 text-xs font-semibold text-slate-900">
                    Nothing needs escalating
                  </div>
                  <p className="mt-1 max-w-[220px] text-[11px] text-slate-500">
                    Zero open PIPs, idle flags, or unaddressed absence breaches.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {activeEscalations.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                          <span className="truncate">{item.memberName}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {item.typeLabel} · <span className="font-mono">{item.date}</span>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => onToggleRecordComplete(item.id)}
                        className="h-7 shrink-0 text-[11px]"
                      >
                        Resolve
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className={cn(ELEVATED_CARD_CLASS, 'flex flex-col overflow-hidden lg:col-span-8')}>
            <div className={cn(TINTED_HEADER_CLASS, 'flex flex-wrap items-center justify-between gap-2')}>
              <div className="flex items-baseline gap-2">
                <h3 className="text-xs font-semibold text-slate-900 sm:text-[13px]">
                  EPR Cycles (2026)
                </h3>
                <span className="text-[11px] text-slate-500">Final Reviews due 31 Dec</span>
              </div>

              <div className="inline-flex rounded-lg border border-slate-200/90 bg-white p-0.5 text-xs shadow-2xs">
                {(
                  [
                    { id: 'all' as const, label: `All (${members.length})` },
                    { id: 'pending' as const, label: `Final (${pendingFinalCount})` },
                    { id: 'done' as const, label: `Done (${metrics.finalReviewDoneCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setEprFilter(tab.id)}
                    className={cn(
                      'h-6 rounded-md px-2 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer',
                      eprFilter === tab.id
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2.5 border-b border-slate-200/75 bg-white px-4 py-3 md:flex-row md:items-center md:justify-between">
              <div className="grid flex-1 grid-cols-3 gap-2.5">
                {[
                  { label: 'Goals', done: metrics.goalsDoneCount, total: metrics.teamSize },
                  { label: 'Mid-year', done: metrics.midYearDoneCount, total: metrics.teamSize },
                  { label: 'Final', done: metrics.finalReviewDoneCount, total: metrics.teamSize },
                ].map((stage) => {
                  const ratio = stage.done / Math.max(1, stage.total);
                  return (
                    <div
                      key={stage.label}
                      className="rounded-lg border border-slate-200/75 bg-slate-50/75 px-2.5 py-1.5"
                    >
                      <div className="flex items-baseline justify-between gap-1 text-[11px] tabular-nums">
                        <span className="font-semibold text-slate-700">{stage.label}</span>
                        <span className="font-mono font-bold text-slate-900">
                          {stage.done}/{stage.total}
                        </span>
                      </div>
                      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-slate-200/80">
                        <div
                          className={cn(
                            'h-full origin-left rounded-full transition-transform duration-300',
                            ratio >= 1 ? 'bg-emerald-600' : 'bg-blue-600'
                          )}
                          style={{ transform: `scaleX(${ratio})` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="relative w-full md:w-52 shrink-0">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={eprSearch}
                  onChange={(e) => setEprSearch(e.target.value)}
                  placeholder="Filter direct report..."
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50/60 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
                {eprSearch && (
                  <button
                    type="button"
                    onClick={() => setEprSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="divide-y divide-slate-100 bg-white">
              {filteredEprMembers.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-slate-500">
                  No direct reports match this EPR filter.
                </div>
              ) : (
                filteredEprMembers.map((m) => {
                  const isDone = m.eprStepsDone >= 3;
                  return (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-slate-50/80"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200/80">
                          {m.initials}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-slate-900">
                            {m.name}
                          </div>
                          <div className="text-[11px] text-emerald-700 tabular-nums">
                            {m.confirmedGoals}/{m.totalGoals} goals confirmed
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        <div className="hidden items-center gap-1 sm:flex">
                          {[1, 2, 3].map((step) => (
                            <div
                              key={step}
                              className={cn(
                                'h-1.5 w-6 rounded-full',
                                m.eprStepsDone >= step
                                  ? 'bg-emerald-600'
                                  : step === 3
                                  ? 'bg-blue-200'
                                  : 'bg-slate-200'
                              )}
                            />
                          ))}
                          <span className="ml-1 font-mono text-[11px] text-slate-500 tabular-nums">
                            {m.eprStepsDone}/3
                          </span>
                        </div>

                        {isDone ? (
                          <span className="inline-flex h-7 items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                            <span>Done</span>
                          </span>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => onCompleteEprStep(m.id)}
                            className="h-7 gap-1 border-blue-200 bg-blue-50/70 text-[11px] font-semibold text-blue-700 hover:bg-blue-100/80"
                          >
                            <Check className="h-3 w-3 stroke-[2.5]" />
                            <span>Complete</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </SectionBand>
    </div>
  );
}
