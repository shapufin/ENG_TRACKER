import { ChevronRight } from 'lucide-react';
import { formatResolutionHours, formatSlaPct } from '@/src/lib/performanceUtils';
import { SLA_BAR_CLASS, SLA_TEXT_CLASS, slaBand } from '@/src/lib/slaBands';
import { cn } from '@/src/lib/utils';
import type { MemberPeriodMetrics } from '@/src/types/performance';

interface TeamSlaStandingsCardProps {
  metrics: MemberPeriodMetrics[];
  onSelectMember: (memberId: string) => void;
}

export function TeamSlaStandingsCard({ metrics, onSelectMember }: TeamSlaStandingsCardProps) {
  const populated = metrics
    .filter((m) => m.hasData)
    .sort((a, b) => (b.slaPct ?? 0) - (a.slaPct ?? 0) || b.tickets - a.tickets);

  const onTargetCount = populated.filter((m) => slaBand(m.slaPct) === 'on-target').length;
  const watchCount = populated.filter((m) => slaBand(m.slaPct) === 'watch').length;
  const riskCount = populated.filter((m) => slaBand(m.slaPct) === 'risk').length;

  return (
    <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">SLA standings</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Ranked compliance &amp; resolution pace
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
            {populated.length}/{metrics.length}
          </span>
        </div>

        {/* Quiet 3-tier summary row */}
        <div className="mt-3 flex items-center gap-2 border-b border-slate-100 pb-3 text-[11px] text-slate-500 tabular-nums">
          <span>
            <strong className="font-mono font-semibold text-emerald-700">{onTargetCount}</strong>{' '}
            ≥94%
          </span>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span>
            <strong className="font-mono font-semibold text-amber-700">{watchCount}</strong>{' '}
            88–93%
          </span>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span>
            <strong className="font-mono font-semibold text-red-700">{riskCount}</strong> &lt;88%
          </span>
        </div>

        {/* Ranked list */}
        {populated.length > 0 ? (
          <div className="mt-2 divide-y divide-slate-100">
            {populated.slice(0, 5).map((row, idx) => {
              const band = slaBand(row.slaPct);
              const barColor = SLA_BAR_CLASS[band];
              const textColor = SLA_TEXT_CLASS[band];

              return (
                <button
                  key={row.member.id}
                  type="button"
                  onClick={() => onSelectMember(row.member.id)}
                  className="group flex w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:bg-slate-50/80 -mx-2 px-2 rounded-lg cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums w-4">
                        {idx + 1}.
                      </span>
                      <span className="truncate text-xs font-medium text-slate-900 group-hover:text-blue-700">
                        {row.member.name}
                      </span>
                    </div>
                    <div className="mt-1.5 ml-6 h-1 w-full max-w-[140px] overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={cn('h-full origin-left rounded-full', barColor)}
                        style={{ transform: `scaleX(${Math.min(1, (row.slaPct ?? 0) / 100)})` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 text-right tabular-nums">
                    <div>
                      <div className={cn('font-mono text-xs font-bold', textColor)}>
                        {formatSlaPct(row.slaPct)}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400">
                        {row.tickets}t · {formatResolutionHours(row.avgResolutionHours)}
                      </div>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-600" />
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="mt-6 rounded-lg border border-dashed border-slate-200 px-3 py-8 text-center text-xs text-slate-400">
            Import member CSV files to populate team SLA standings.
          </div>
        )}
      </div>

      <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-400">
        Click any member to inspect 12-month history &amp; tickets
      </p>
    </section>
  );
}
