import { formatResolutionHours, formatSlaPct } from '@/src/lib/performanceUtils';
import { SLA_TEXT_CLASS, slaBand } from '@/src/lib/slaBands';
import { cn } from '@/src/lib/utils';

interface MemberKpiStripProps {
  totalTickets: number;
  closedTickets: number;
  openTickets: number;
  avgResolutionHours: number | null;
  teamAvgResolutionHours: number | null;
  medianP50Hours: number | null;
  p90Hours: number | null;
  slaPct: number | null;
  slaMetCount: number;
  slaBreachedCount: number;
  periodLabel: string;
}

export function MemberKpiStrip({
  totalTickets,
  closedTickets,
  openTickets,
  avgResolutionHours,
  teamAvgResolutionHours,
  medianP50Hours,
  p90Hours,
  slaPct,
  slaMetCount,
  slaBreachedCount,
  periodLabel,
}: MemberKpiStripProps) {
  const closedRatio = totalTickets > 0 ? closedTickets / totalTickets : 0;
  const vsTeamDelta =
    avgResolutionHours !== null && teamAvgResolutionHours !== null
      ? avgResolutionHours - teamAvgResolutionHours
      : null;

  const slaColor = SLA_TEXT_CLASS[slaBand(slaPct)];

  return (
    <section
      aria-label="Member performance KPIs"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
    >
      {/* Consolidates all 6 original cramped KPI cards into 4 balanced executive cells */}
      <div className="grid grid-cols-1 divide-y divide-slate-200/80 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
        {/* 1. Total & Closed Tickets */}
        <div className="flex flex-col justify-between p-4 sm:border-b sm:border-r sm:border-slate-200/80 lg:border-b-0 lg:border-r-0 lg:px-5 lg:py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Total tickets</span>
            <span className="font-mono text-[11px] font-medium text-emerald-700 tabular-nums">
              {closedTickets} closed
            </span>
          </div>
          <div className="mt-2 font-mono text-[26px] font-bold tracking-tight text-slate-900 tabular-nums leading-none">
            {totalTickets}
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full origin-left rounded-full bg-emerald-600 transition-transform duration-300"
                style={{ transform: `scaleX(${closedRatio})` }}
              />
            </div>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
              {openTickets} open · {periodLabel}
            </span>
          </div>
        </div>

        {/* 2. Avg Resolution vs Team Benchmark */}
        <div className="flex flex-col justify-between p-4 sm:border-b sm:border-slate-200/80 lg:border-b-0 lg:px-5 lg:py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Avg resolution</span>
            {vsTeamDelta !== null && (
              <span
                className={cn(
                  'font-mono text-[11px] font-semibold tabular-nums',
                  vsTeamDelta <= 0 ? 'text-emerald-700' : 'text-amber-700'
                )}
              >
                {vsTeamDelta <= 0 ? '' : '+'}
                {vsTeamDelta.toFixed(1)}h vs team
              </span>
            )}
          </div>
          <div className="mt-2 font-mono text-[26px] font-bold tracking-tight text-slate-900 tabular-nums leading-none">
            {formatResolutionHours(avgResolutionHours)}
          </div>
          <p className="mt-2 text-xs text-slate-500 tabular-nums">
            Team avg: <span className="font-mono">{formatResolutionHours(teamAvgResolutionHours)}</span>
          </p>
        </div>

        {/* 3. Resolution Percentiles (P50 & P90 unified cleanly) */}
        <div className="flex flex-col justify-between p-4 sm:border-r sm:border-slate-200/80 lg:border-r-0 lg:px-5 lg:py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Resolution percentiles</span>
            <span className="text-[11px] text-slate-400">Typical / Tail</span>
          </div>
          <div className="mt-2 flex items-baseline gap-3 tabular-nums leading-none">
            <div>
              <span className="font-mono text-[24px] font-bold tracking-tight text-slate-900">
                {formatResolutionHours(medianP50Hours)}
              </span>
              <span className="ml-1 text-[11px] font-medium text-slate-400">P50</span>
            </div>
            <span className="text-slate-200" aria-hidden="true">
              /
            </span>
            <div>
              <span className="font-mono text-lg font-semibold text-slate-700">
                {formatResolutionHours(p90Hours)}
              </span>
              <span className="ml-1 text-[11px] font-medium text-slate-400">P90</span>
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Median &amp; 90th percentile turnaround
          </p>
        </div>

        {/* 4. SLA Compliance */}
        <div className="flex flex-col justify-between p-4 lg:px-5 lg:py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">SLA compliance</span>
            {slaBreachedCount > 0 ? (
              <span className="font-mono text-[11px] font-semibold text-red-700 tabular-nums">
                {slaBreachedCount} breached
              </span>
            ) : (
              slaPct !== null && (
                <span className="text-[11px] font-medium text-emerald-700">Zero breaches</span>
              )
            )}
          </div>
          <div
            className={cn(
              'mt-2 font-mono text-[26px] font-bold tracking-tight tabular-nums leading-none',
              slaColor
            )}
          >
            {formatSlaPct(slaPct)}
          </div>
          <p className="mt-2 text-xs text-slate-500 tabular-nums">
            {slaPct !== null
              ? `${slaMetCount} on target out of ${slaMetCount + slaBreachedCount}`
              : 'No SLA tickets in this period'}
          </p>
        </div>
      </div>
    </section>
  );
}
