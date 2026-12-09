import { cn } from '@/src/lib/utils';
import type { LeaveStatus, LeaveType } from '@/src/types/leaveRequests';

interface LeaveKpiStripProps {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  vacation: number;
  sick: number;
  recovery: number;
  exhaustedCount: number;
  lowBalanceCount: number;
  activeStatus: 'all' | LeaveStatus;
  activeType: 'all' | LeaveType;
  lowBalanceOnly: boolean;
  onSelectStatus: (status: 'all' | LeaveStatus) => void;
  onSelectType: (type: 'all' | LeaveType) => void;
  onToggleLowBalance: () => void;
}

export function LeaveKpiStrip({
  total,
  pending,
  approved,
  rejected,
  vacation,
  sick,
  recovery,
  exhaustedCount,
  lowBalanceCount,
  activeStatus,
  activeType,
  lowBalanceOnly,
  onSelectStatus,
  onSelectType,
  onToggleLowBalance,
}: LeaveKpiStripProps) {
  const safeTotal = Math.max(1, vacation + sick + recovery);
  const vacPct = (vacation / safeTotal) * 100;
  const sickPct = (sick / safeTotal) * 100;
  const recPct = (recovery / safeTotal) * 100;
  const totalWatch = exhaustedCount + lowBalanceCount;

  return (
    <section
      aria-label="Leave summary metrics"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
    >
      <div className="grid grid-cols-1 divide-y divide-slate-200/80 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
        {/* 1. Total Submissions (replaces separate Total + Approved + Rejected boxes) */}
        <button
          type="button"
          onClick={() => onSelectStatus('all')}
          className={cn(
            'flex flex-col justify-between p-4 text-left transition-colors sm:border-b sm:border-r sm:border-slate-200/80 lg:border-b-0 lg:border-r-0 lg:px-5 lg:py-4 cursor-pointer',
            activeStatus === 'all' && activeType === 'all' && !lowBalanceOnly
              ? 'bg-slate-50/70'
              : 'hover:bg-slate-50/80'
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Total requests</span>
            <span className="font-mono text-[11px] font-medium text-emerald-700 tabular-nums">
              {approved} approved
            </span>
          </div>
          <div className="mt-2 font-mono text-[26px] font-bold tracking-tight text-slate-900 tabular-nums leading-none">
            {total}
          </div>
          <p className="mt-2 text-xs text-slate-500 tabular-nums">
            {rejected === 0 ? '0 rejected' : `${rejected} rejected`} · 2026 cycle
          </p>
        </button>

        {/* 2. Pending Review */}
        <button
          type="button"
          onClick={() => onSelectStatus(activeStatus === 'pending' ? 'all' : 'pending')}
          className={cn(
            'flex flex-col justify-between p-4 text-left transition-colors sm:border-b sm:border-slate-200/80 lg:border-b-0 lg:px-5 lg:py-4 cursor-pointer',
            activeStatus === 'pending' ? 'bg-amber-50/55' : 'hover:bg-slate-50/80'
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Pending review</span>
            {pending > 0 && (
              <span className="text-[11px] font-medium text-amber-700">Action needed</span>
            )}
          </div>
          <div
            className={cn(
              'mt-2 font-mono text-[26px] font-bold tracking-tight tabular-nums leading-none',
              pending > 0 ? 'text-amber-700' : 'text-slate-900'
            )}
          >
            {pending}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {pending > 0 ? 'Click to filter pending queue' : 'All submissions reviewed'}
          </p>
        </button>

        {/* 3. Leave Mix (combines Vacation + Sick Leave + orphan Recovery Holiday cleanly) */}
        <div className="flex flex-col justify-between p-4 sm:border-r sm:border-slate-200/80 lg:border-r-0 lg:px-5 lg:py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Leave type mix</span>
            {activeType !== 'all' && (
              <button
                type="button"
                onClick={() => onSelectType('all')}
                className="text-[11px] font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
            <button
              type="button"
              onClick={() => onSelectType(activeType === 'vacation' ? 'all' : 'vacation')}
              className={cn(
                'inline-flex items-baseline gap-1 text-left transition-colors cursor-pointer',
                activeType === 'vacation' ? 'text-blue-700' : 'hover:text-blue-700'
              )}
            >
              <span className="font-mono text-lg font-bold text-slate-900">{vacation}</span>
              <span className="text-xs text-slate-500">Vac</span>
            </button>

            <span className="text-slate-200" aria-hidden="true">
              ·
            </span>

            <button
              type="button"
              onClick={() => onSelectType(activeType === 'sick' ? 'all' : 'sick')}
              className={cn(
                'inline-flex items-baseline gap-1 text-left transition-colors cursor-pointer',
                activeType === 'sick' ? 'text-amber-700' : 'hover:text-amber-700'
              )}
            >
              <span className="font-mono text-lg font-bold text-slate-900">{sick}</span>
              <span className="text-xs text-slate-500">Sick</span>
            </button>

            <span className="text-slate-200" aria-hidden="true">
              ·
            </span>

            <button
              type="button"
              onClick={() => onSelectType(activeType === 'recovery' ? 'all' : 'recovery')}
              className={cn(
                'inline-flex items-baseline gap-1 text-left transition-colors cursor-pointer',
                activeType === 'recovery' ? 'text-emerald-700' : 'hover:text-emerald-700'
              )}
            >
              <span className="font-mono text-lg font-bold text-slate-400">{recovery}</span>
              <span className="text-xs text-slate-400">Rec</span>
            </button>
          </div>

          {/* Hairline composition bar */}
          <div className="mt-2.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            {vacPct > 0 && (
              <div style={{ width: `${vacPct}%` }} className="h-full bg-blue-600" />
            )}
            {sickPct > 0 && (
              <div style={{ width: `${Math.max(sickPct, 2)}%` }} className="h-full bg-amber-500" />
            )}
            {recPct > 0 && (
              <div style={{ width: `${Math.max(recPct, 2)}%` }} className="h-full bg-emerald-600" />
            )}
          </div>
        </div>

        {/* 4. Low Balance Watch (surfaces 0d exhausted & <= 5d balances immediately) */}
        <button
          type="button"
          onClick={onToggleLowBalance}
          className={cn(
            'flex flex-col justify-between p-4 text-left transition-colors lg:px-5 lg:py-4 cursor-pointer',
            lowBalanceOnly ? 'bg-red-50/50' : 'hover:bg-slate-50/80'
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Low balance watch</span>
            {exhaustedCount > 0 && (
              <span className="font-mono text-[11px] font-semibold text-red-700 tabular-nums">
                {exhaustedCount} at 0d
              </span>
            )}
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={cn(
                'font-mono text-[26px] font-bold tracking-tight tabular-nums leading-none',
                exhaustedCount > 0 ? 'text-red-700' : 'text-slate-900'
              )}
            >
              {totalWatch}
            </span>
            <span className="text-xs text-slate-500">
              {totalWatch === 1 ? 'employee' : 'employees'}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500 tabular-nums">
            {lowBalanceCount} with 1–5d remaining · click to filter
          </p>
        </button>
      </div>
    </section>
  );
}
