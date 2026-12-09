import { useMemo, useState } from 'react';
import {
  Calendar,
  CalendarCheck2,
  CalendarClock,
  CheckCircle2,
  Clock3,
  FileText,
  Pencil,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { ProgressRing } from '@/src/components/tl-scorecard/ScorecardMicroCharts';
import {
  ELEVATED_CARD_CLASS,
  RECESSED_WELL_CLASS,
  SectionBand,
  TINTED_HEADER_CLASS,
} from '@/src/components/tl-scorecard/ScorecardSectionPrimitives';
import { Button } from '@/src/components/ui/button';
import { formatLongDate } from '@/src/hooks/useTlScorecard';
import { cn } from '@/src/lib/utils';
import type {
  HrbpMeeting,
  HrbpPartnershipState,
  QuickActionModalType,
} from '@/src/types/tlScorecard';

interface ScorecardPartnershipTabProps {
  partnership: HrbpPartnershipState;
  onMarkSlotHeld: () => void;
  onOpenModal: (modal: QuickActionModalType) => void;
  onEditMeeting: (meeting: HrbpMeeting) => void;
}

export function ScorecardPartnershipTab({
  partnership,
  onMarkSlotHeld,
  onOpenModal,
  onEditMeeting,
}: ScorecardPartnershipTabProps) {
  const [search, setSearch] = useState('');

  const lastMeeting = partnership.meetings[0] ?? null;
  const targetAnnualSessions = 10; // Mar–Dec 2026 monthly slots
  const cadenceCompletionPct = Math.min(
    100,
    Math.round((partnership.meetings.length / targetAnnualSessions) * 100)
  );

  const filteredMeetings = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return partnership.meetings;
    return partnership.meetings.filter((m) =>
      `${m.title} ${m.notes} ${formatLongDate(m.date)} ${m.date}`.toLowerCase().includes(q)
    );
  }, [partnership.meetings, search]);

  return (
    <div className="space-y-6">
      {/* ===================================================================== */}
      {/* BAND 1: COMPACT HRBP PARTNERSHIP HERO CARD                            */}
      {/* ===================================================================== */}
      <SectionBand
        title="HRBP Partnership"
        description="Assigned HR Business Partner, monthly cadence completion, active slot, and EPR calibration milestones"
      >
        <div className={cn(ELEVATED_CARD_CLASS, 'overflow-hidden')}>
          {/* Compact Tinted Identity Header */}
          <div
            className={cn(
              TINTED_HEADER_CLASS,
              'flex flex-col gap-3 py-3 lg:flex-row lg:items-center lg:justify-between'
            )}
          >
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white font-mono text-xs font-bold text-blue-700 ring-1 ring-blue-200/80 shadow-2xs">
                {partnership.partnerInitials}
              </span>
              <div>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <h3 className="text-sm font-bold tracking-tight text-slate-900 sm:text-[15px]">
                    {partnership.partnerName}
                  </h3>
                  <span className="text-xs font-semibold text-emerald-700">On track</span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  HR Business Partner · {partnership.cadenceRule} · Paired since{' '}
                  {partnership.pairedSince}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onOpenModal('hrbp_summary')}
                className="h-7 gap-1 bg-white text-xs shadow-2xs"
              >
                <FileText className="h-3.5 w-3.5 text-slate-500" />
                <span>Year-end summary</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onOpenModal('hrbp_schedule')}
                className="h-7 gap-1 bg-white text-xs shadow-2xs"
              >
                <CalendarClock className="h-3.5 w-3.5 text-slate-500" />
                <span>Change schedule</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                size="xs"
                onClick={() => onOpenModal('log_hrbp_meeting')}
                className="h-7 gap-1 text-xs shadow-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Log meeting</span>
              </Button>
            </div>
          </div>

          {/* 3 Compact Recessed Status Wells */}
          <div className="grid grid-cols-1 gap-3.5 bg-white p-4 md:grid-cols-3">
            {/* Well 1: Annual Cadence Progress Ring + Last Held */}
            <div className={cn(RECESSED_WELL_CLASS, 'flex items-center justify-between gap-3')}>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-slate-600">Last meeting held</div>
                <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                  {lastMeeting ? formatLongDate(lastMeeting.date) : '—'}
                </div>
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {partnership.meetings.length} of {targetAnnualSessions} annual sessions logged
                </p>
              </div>
              <ProgressRing
                percent={cadenceCompletionPct}
                size={48}
                strokeWidth={4.5}
                indicatorClass="stroke-emerald-600"
                label={`${partnership.meetings.length}/${targetAnnualSessions}`}
                labelClass="text-[10px] font-bold text-slate-700"
              />
            </div>

            {/* Well 2: This Month's Slot */}
            <div className={cn(RECESSED_WELL_CLASS, 'flex flex-col justify-between')}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-600">
                  This month&apos;s slot
                </span>
                <span
                  className={cn(
                    'text-[11px] font-semibold',
                    partnership.nextSlotStatus === 'held'
                      ? 'text-emerald-700'
                      : partnership.nextSlotStatus === 'rescheduled'
                      ? 'text-blue-700'
                      : 'text-amber-700'
                  )}
                >
                  {partnership.nextSlotStatus === 'held'
                    ? 'Held'
                    : partnership.nextSlotStatus === 'rescheduled'
                    ? 'Rescheduled'
                    : 'Due soon'}
                </span>
              </div>

              <div className="mt-1 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  <span>{formatLongDate(partnership.nextSlotDate)}</span>
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {partnership.nextSlotStatus !== 'held' ? (
                  <>
                    <Button
                      type="button"
                      variant="primary"
                      size="xs"
                      onClick={onMarkSlotHeld}
                      className="h-6 gap-1 px-2 text-[11px]"
                    >
                      <CalendarCheck2 className="h-3 w-3" />
                      <span>Mark held</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => onOpenModal('hrbp_schedule')}
                      className="h-6 bg-white px-2 text-[11px]"
                    >
                      Reschedule
                    </Button>
                  </>
                ) : (
                  <span className="text-[11px] font-medium text-emerald-700">
                    Synced to Overview HRBP metric &amp; history
                  </span>
                )}
              </div>
            </div>

            {/* Well 3: EPR Milestones */}
            <div className={cn(RECESSED_WELL_CLASS, 'flex flex-col justify-between gap-2')}>
              <div className="text-[11px] font-semibold text-slate-600">EPR milestones</div>
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200/70 bg-white px-2.5 py-1.5">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Mid-year EPR</span>
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-700">Logged</span>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200/70 bg-white px-2.5 py-1.5">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                    {partnership.yearEndEprLogged ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Clock3 className="h-3.5 w-3.5 text-amber-600" />
                    )}
                    <span>Year-end EPR</span>
                  </span>
                  {partnership.yearEndEprLogged ? (
                    <span className="text-[11px] font-semibold text-emerald-700">Logged</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenModal('hrbp_summary')}
                      className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
                    >
                      Log summary →
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </SectionBand>

      {/* ===================================================================== */}
      {/* BAND 2: HIGH-DENSITY CADENCE MEETING HISTORY                          */}
      {/* ===================================================================== */}
      <SectionBand
        divider
        title="Cadence Meeting History"
        description={`${partnership.meetings.length} monthly alignment sessions logged with ${partnership.partnerName}`}
        actions={
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search session notes or dates..."
              className="h-7 w-full rounded-lg border border-slate-200/90 bg-white pl-8 pr-7 text-xs text-slate-800 placeholder:text-slate-400 shadow-2xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        }
      >
        <div className={cn(ELEVATED_CARD_CLASS, 'overflow-hidden')}>
          <div
            className={cn(
              TINTED_HEADER_CLASS,
              'hidden grid-cols-[118px_minmax(0,1fr)_110px_72px] items-center gap-3 py-2 text-[11px] font-semibold text-slate-500 sm:grid'
            )}
          >
            <div>Date</div>
            <div>Session &amp; Follow-ups</div>
            <div>Notes SLA</div>
            <div className="text-right">Action</div>
          </div>

          <div className="divide-y divide-slate-100 bg-white">
            {filteredMeetings.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500">
                No cadence meetings match &ldquo;{search}&rdquo;.
              </div>
            ) : (
              filteredMeetings.map((meeting) => (
                <div
                  key={meeting.id}
                  className="grid grid-cols-1 items-center gap-2 px-4 py-2.5 transition-colors hover:bg-slate-50/80 sm:grid-cols-[118px_minmax(0,1fr)_110px_72px] sm:gap-3"
                >
                  <div className="font-mono text-xs font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                    {formatLongDate(meeting.date)}
                  </div>

                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-slate-900">
                      {meeting.title}
                    </div>
                    <p className="truncate text-[11px] text-slate-500">{meeting.notes}</p>
                  </div>

                  <div className="whitespace-nowrap">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 text-[11px] font-semibold',
                        meeting.notesSharedIn24h ? 'text-emerald-700' : 'text-amber-700'
                      )}
                    >
                      {meeting.notesSharedIn24h ? (
                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                      ) : (
                        <Clock3 className="h-3 w-3 shrink-0" />
                      )}
                      <span>{meeting.notesSharedIn24h ? 'Shared <24h' : 'Pending'}</span>
                    </span>
                  </div>

                  <div className="sm:text-right">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => onEditMeeting(meeting)}
                      className="h-6 gap-1 bg-white px-2 text-[11px] text-slate-700 hover:text-slate-900"
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Edit</span>
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </SectionBand>
    </div>
  );
}
