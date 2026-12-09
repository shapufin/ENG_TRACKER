import { formatHours } from '@/src/lib/overtimeUtils';
import { cn } from '@/src/lib/utils';
import type { OvertimeStatus } from '@/src/types/overtime';

interface OvertimeKpiStripProps {
  totalHours: number;
  totalEntries: number;
  approvedHours: number;
  approvedCount: number;
  pendingHours: number;
  pendingCount: number;
  rejectedHours: number;
  rejectedCount: number;
  nightOrWeekendCount: number;
  clientBreakdown: Array<{ client: string; hours: number }>;
  activeStatus: 'all' | OvertimeStatus;
  activeClient: string;
  onSelectStatus: (status: 'all' | OvertimeStatus) => void;
  onSelectClient: (client: string) => void;
}

const CLIENT_BAR_COLORS = ['bg-blue-600', 'bg-slate-700', 'bg-emerald-600', 'bg-amber-500'];

export function OvertimeKpiStrip({
  totalHours,
  totalEntries,
  approvedHours,
  approvedCount,
  pendingHours,
  pendingCount,
  rejectedHours,
  rejectedCount,
  nightOrWeekendCount,
  clientBreakdown,
  activeStatus,
  activeClient,
  onSelectStatus,
  onSelectClient,
}: OvertimeKpiStripProps) {
  const safeTotal = Math.max(0.1, totalHours);
  const topClients = clientBreakdown.slice(0, 3);

  return (
    <section
      aria-label="Overtime summary metrics"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
    >
      <div className="grid grid-cols-1 divide-y divide-slate-200/80 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
        {/* 1. Total Hours & Entry Volume */}
        <button
          type="button"
          onClick={() => {
            onSelectStatus('all');
            onSelectClient('all');
          }}
          className={cn(
            'flex flex-col justify-between p-4 text-left transition-colors sm:border-b sm:border-r sm:border-slate-200/80 lg:border-b-0 lg:border-r-0 lg:px-5 lg:py-4 cursor-pointer',
            activeStatus === 'all' && activeClient === 'all'
              ? 'bg-slate-50/70'
              : 'hover:bg-slate-50/80'
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Total overtime</span>
            <span className="font-mono text-[11px] font-medium text-slate-600 tabular-nums">
              {totalEntries} {totalEntries === 1 ? 'entry' : 'entries'}
            </span>
          </div>
          <div className="mt-2 font-mono text-[26px] font-bold tracking-tight text-slate-900 tabular-nums leading-none">
            {formatHours(totalHours)}
          </div>
          <p className="mt-2 text-xs text-slate-500 tabular-nums">
            {nightOrWeekendCount} night / weekend{' '}
            {nightOrWeekendCount === 1 ? 'block' : 'blocks'}
          </p>
        </button>

        {/* 2. Approved Hours */}
        <button
          type="button"
          onClick={() => onSelectStatus(activeStatus === 'approved' ? 'all' : 'approved')}
          className={cn(
            'flex flex-col justify-between p-4 text-left transition-colors sm:border-b sm:border-slate-200/80 lg:border-b-0 lg:px-5 lg:py-4 cursor-pointer',
            activeStatus === 'approved' ? 'bg-emerald-50/50' : 'hover:bg-slate-50/80'
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Approved hours</span>
            <span className="font-mono text-[11px] font-medium text-emerald-700 tabular-nums">
              {approvedCount} approved
            </span>
          </div>
          <div className="mt-2 font-mono text-[26px] font-bold tracking-tight text-emerald-700 tabular-nums leading-none">
            {formatHours(approvedHours)}
          </div>
          <p className="mt-2 text-xs text-slate-500 tabular-nums">
            {totalHours > 0
              ? `${Math.round((approvedHours / totalHours) * 100)}% payroll ready`
              : 'No approved entries yet'}
          </p>
        </button>

        {/* 3. Pending & Rejected Queue */}
        <button
          type="button"
          onClick={() => onSelectStatus(activeStatus === 'pending' ? 'all' : 'pending')}
          className={cn(
            'flex flex-col justify-between p-4 text-left transition-colors sm:border-r sm:border-slate-200/80 lg:border-r-0 lg:px-5 lg:py-4 cursor-pointer',
            activeStatus === 'pending' ? 'bg-amber-50/55' : 'hover:bg-slate-50/80'
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Pending review</span>
            {pendingCount > 0 ? (
              <span className="text-[11px] font-medium text-amber-700">
                {pendingCount} awaiting
              </span>
            ) : (
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                {rejectedCount} rejected
              </span>
            )}
          </div>
          <div
            className={cn(
              'mt-2 font-mono text-[26px] font-bold tracking-tight tabular-nums leading-none',
              pendingHours > 0 ? 'text-amber-700' : 'text-slate-900'
            )}
          >
            {formatHours(pendingHours)}
          </div>
          <p className="mt-2 text-xs text-slate-500 tabular-nums">
            {rejectedCount > 0
              ? `${formatHours(rejectedHours)} rejected (${rejectedCount})`
              : pendingCount > 0
              ? 'Click to filter pending blocks'
              : '0h rejected · all caught up'}
          </p>
        </button>

        {/* 4. Client Mix (replaces redundant 5th card & zero-value icon box) */}
        <div className="flex flex-col justify-between p-4 lg:px-5 lg:py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Client mix</span>
            {activeClient !== 'all' && (
              <button
                type="button"
                onClick={() => onSelectClient('all')}
                className="text-[11px] font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {topClients.length > 0 ? (
            <>
              <div className="mt-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 tabular-nums">
                {topClients.map((item, idx) => {
                  const isActive = activeClient === item.client;
                  return (
                    <span key={item.client} className="inline-flex items-baseline gap-2.5">
                      {idx > 0 && (
                        <span className="text-slate-200" aria-hidden="true">
                          ·
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectClient(isActive ? 'all' : item.client)}
                        className={cn(
                          'inline-flex items-baseline gap-1 text-left transition-colors cursor-pointer',
                          isActive ? 'text-blue-700' : 'hover:text-blue-700'
                        )}
                      >
                        <span className="font-mono text-base font-bold text-slate-900">
                          {formatHours(item.hours)}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">{item.client}</span>
                      </button>
                    </span>
                  );
                })}
              </div>

              <div className="mt-2.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                {topClients.map((item, idx) => (
                  <div
                    key={item.client}
                    style={{ width: `${Math.max(4, (item.hours / safeTotal) * 100)}%` }}
                    className={cn(
                      'h-full transition-opacity',
                      CLIENT_BAR_COLORS[idx % CLIENT_BAR_COLORS.length],
                      activeClient !== 'all' && activeClient !== item.client && 'opacity-25'
                    )}
                  />
                ))}
              </div>
            </>
          ) : (
            <p className="mt-2 text-xs text-slate-400">No entries in selected period</p>
          )}
        </div>
      </div>
    </section>
  );
}
