import { formatResolutionHours, formatSlaPct } from '@/src/lib/performanceUtils';
import { SLA_TEXT_CLASS, slaBand } from '@/src/lib/slaBands';
import { cn } from '@/src/lib/utils';

interface TeamKpiStripProps {
  totalTickets: number;
  closedTickets: number;
  ticketDeltaPct: number | null;
  membersWithData: number;
  totalMembers: number;
  avgResolutionHours: number | null;
  medianP50Hours: number | null;
  p90Hours: number | null;
  slaPct: number | null;
  slaMetCount: number;
  slaBreachedCount: number;
  periodLabel: string;
  onFocusWithData: () => void;
  onFocusWatchSla: () => void;
}

export function TeamKpiStrip({
  totalTickets,
  closedTickets,
  ticketDeltaPct,
  membersWithData,
  totalMembers,
  avgResolutionHours,
  medianP50Hours,
  p90Hours,
  slaPct,
  slaMetCount,
  slaBreachedCount,
  periodLabel,
  onFocusWithData,
  onFocusWatchSla,
}: TeamKpiStripProps) {
  const coverageRatio = totalMembers > 0 ? membersWithData / totalMembers : 0;
  const slaColor = SLA_TEXT_CLASS[slaBand(slaPct)];

  return (
    <section
      aria-label="Team performance KPIs"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
    >
      <div className="grid grid-cols-1 divide-y divide-slate-200/80 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
        {/* 1. Total Tickets */}
        <div className="flex flex-col justify-between p-4 sm:border-b sm:border-r sm:border-slate-200/80 lg:border-b-0 lg:border-r-0 lg:px-5 lg:py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Total tickets</span>
            {ticketDeltaPct !== null && (
              <span
                className={cn(
                  'font-mono text-[11px] font-semibold tabular-nums',
                  ticketDeltaPct >= 0 ? 'text-blue-700' : 'text-slate-500'
                )}
              >
                {ticketDeltaPct >= 0 ? '+' : ''}
                {ticketDeltaPct.toFixed(1)}% MoM
              </span>
            )}
          </div>
          <div className="mt-2 font-mono text-[26px] font-bold tracking-tight text-slate-900 tabular-nums leading-none">
            {totalTickets}
          </div>
          <p className="mt-2 text-xs text-slate-500 tabular-nums">
            {closedTickets} closed · {periodLabel}
          </p>
        </div>

        {/* 2. Members With Data */}
        <button
          type="button"
          onClick={onFocusWithData}
          className="flex flex-col justify-between p-4 text-left transition-colors hover:bg-slate-50/80 sm:border-b sm:border-slate-200/80 lg:border-b-0 lg:px-5 lg:py-4 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Members with data</span>
            <span className="font-mono text-[11px] font-medium text-slate-600 tabular-nums">
              {Math.round(coverageRatio * 100)}%
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5 font-mono leading-none tabular-nums">
            <span className="text-[26px] font-bold tracking-tight text-slate-900">
              {membersWithData}
            </span>
            <span className="text-sm font-medium text-slate-400">/ {totalMembers}</span>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full origin-left rounded-full bg-blue-600 transition-transform duration-300"
              style={{ transform: `scaleX(${coverageRatio})` }}
            />
          </div>
        </button>

        {/* 3. Avg Resolution + Percentiles */}
        <div className="flex flex-col justify-between p-4 sm:border-r sm:border-slate-200/80 lg:border-r-0 lg:px-5 lg:py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Avg resolution</span>
            <span className="text-[11px] text-slate-400">Per ticket</span>
          </div>
          <div className="mt-2 font-mono text-[26px] font-bold tracking-tight text-slate-900 tabular-nums leading-none">
            {formatResolutionHours(avgResolutionHours)}
          </div>
          <p className="mt-2 font-mono text-xs text-slate-500 tabular-nums">
            P50 {formatResolutionHours(medianP50Hours)} · P90 {formatResolutionHours(p90Hours)}
          </p>
        </div>

        {/* 4. SLA Compliance */}
        <button
          type="button"
          onClick={onFocusWatchSla}
          className="flex flex-col justify-between p-4 text-left transition-colors hover:bg-slate-50/80 lg:px-5 lg:py-4 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">SLA compliance</span>
            {slaBreachedCount > 0 && (
              <span className="font-mono text-[11px] font-medium text-amber-700 tabular-nums">
                {slaBreachedCount} breached
              </span>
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
              ? `${slaMetCount} on target · click to watch SLA`
              : 'No SLA records imported yet'}
          </p>
        </button>
      </div>
    </section>
  );
}
