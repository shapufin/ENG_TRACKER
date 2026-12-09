import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  Clock,
  Inbox,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/src/components/ui/tooltip';
import { cn, formatCompactRange } from '@/src/lib/utils';
import type {
  EmployeeLeaveSummary,
  EmployeeSortKey,
  SortDirection,
} from '@/src/types/leaveRequests';

interface EmployeesLeaveTableProps {
  summaries: EmployeeLeaveSummary[];
  sortKey: EmployeeSortKey;
  sortDirection: SortDirection;
  inspectedEmployeeId: string | null;
  hasActiveFilters: boolean;
  onToggleSort: (key: EmployeeSortKey) => void;
  onInspectEmployee: (employeeId: string) => void;
  onResetFilters: () => void;
}

function SortIcon({
  field,
  activeField,
  direction,
}: {
  field: EmployeeSortKey;
  activeField: EmployeeSortKey;
  direction: SortDirection;
}) {
  if (field !== activeField) {
    return <ArrowUpDown className="h-3 w-3 text-slate-300" />;
  }
  return direction === 'asc' ? (
    <ArrowUp className="h-3 w-3 text-blue-600" />
  ) : (
    <ArrowDown className="h-3 w-3 text-blue-600" />
  );
}

function formatTypeMix(summary: EmployeeLeaveSummary): string {
  const parts: string[] = [];
  if (summary.vacationCount > 0) parts.push(`${summary.vacationCount} vac`);
  if (summary.sickCount > 0) parts.push(`${summary.sickCount} sick`);
  if (summary.recoveryCount > 0) parts.push(`${summary.recoveryCount} rec`);
  return parts.join(' · ') || '—';
}

export function EmployeesLeaveTable({
  summaries,
  sortKey,
  sortDirection,
  inspectedEmployeeId,
  hasActiveFilters,
  onToggleSort,
  onInspectEmployee,
  onResetFilters,
}: EmployeesLeaveTableProps) {
  if (summaries.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
          <Inbox className="h-5 w-5" />
        </div>
        <h3 className="mt-4 text-sm font-semibold text-slate-900">No matching employees</h3>
        <p className="mt-1 max-w-sm text-xs text-slate-500">
          {hasActiveFilters
            ? 'No leave records match your active status, type, manager, or date filters.'
            : 'No employee leave submissions found.'}
        </p>
        {hasActiveFilters && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onResetFilters}
            className="mt-4 gap-1.5"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset filters</span>
          </Button>
        )}
      </div>
    );
  }

  const totalDays = summaries.reduce((s, item) => s + item.daysTaken, 0);
  const totalRequests = summaries.reduce((s, item) => s + item.requestCount, 0);

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
              <th className="px-4 py-2.5 sm:pl-5">
                <button
                  type="button"
                  onClick={() => onToggleSort('employee')}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                >
                  <span>Employee</span>
                  <SortIcon field="employee" activeField={sortKey} direction={sortDirection} />
                </button>
              </th>
              <th className="px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => onToggleSort('team')}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                >
                  <span>Team &amp; manager</span>
                  <SortIcon field="team" activeField={sortKey} direction={sortDirection} />
                </button>
              </th>
              <th className="px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => onToggleSort('requests')}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                >
                  <span>Requests</span>
                  <SortIcon field="requests" activeField={sortKey} direction={sortDirection} />
                </button>
              </th>
              <th className="px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => onToggleSort('daysTaken')}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                >
                  <span>Days logged</span>
                  <SortIcon field="daysTaken" activeField={sortKey} direction={sortDirection} />
                </button>
              </th>
              <th className="px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => onToggleSort('pending')}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                >
                  <span>Pending</span>
                  <SortIcon field="pending" activeField={sortKey} direction={sortDirection} />
                </button>
              </th>
              <th className="px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => onToggleSort('balanceLeft')}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                >
                  <span>Balance left</span>
                  <SortIcon field="balanceLeft" activeField={sortKey} direction={sortDirection} />
                </button>
              </th>
              <th className="sticky right-0 bg-slate-50/95 px-4 py-2.5 text-right sm:pr-5">
                <span>Actions</span>
              </th>
            </tr>
          </thead>

          <tbody>
            {summaries.map((item) => {
              const { employee } = item;
              const isInspected = inspectedEmployeeId === employee.id;
              const isExhausted = employee.balanceLeft <= 0;
              const isLow = employee.balanceLeft > 0 && employee.balanceLeft <= 5;
              const exceedsBalance =
                item.nextPending &&
                item.nextPending.type === 'vacation' &&
                item.nextPending.days > employee.balanceLeft;
              const usedRatio = Math.min(
                1,
                Math.max(
                  0,
                  (employee.annualAllowance - employee.balanceLeft) /
                    Math.max(1, employee.annualAllowance)
                )
              );

              return (
                <tr
                  key={employee.id}
                  onClick={() => onInspectEmployee(employee.id)}
                  className={cn(
                    'group cursor-pointer border-b border-slate-100 transition-colors duration-150 last:border-b-0',
                    isInspected
                      ? 'bg-blue-50/50 hover:bg-blue-50/80'
                      : 'bg-white hover:bg-slate-50/90'
                  )}
                >
                  {/* Employee */}
                  <td className="px-4 py-3 sm:pl-5">
                    <div className="flex items-center gap-3 min-w-[185px]">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/80">
                        {employee.initials}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-slate-900">
                          {employee.name}
                        </div>
                        <div className="truncate font-mono text-[11px] text-slate-400">
                          {employee.handle}
                        </div>
                      </div>
                    </div>
                  </td>

                  {/* Team & Manager (Zero-pill monospace code) */}
                  <td className="px-3 py-3 whitespace-nowrap">
                    <div className="font-mono text-xs font-semibold text-slate-700">
                      {employee.team}
                    </div>
                    <div className="text-[11px] text-slate-400">{employee.manager}</div>
                  </td>

                  {/* Requests count + quiet mix */}
                  <td className="px-3 py-3 whitespace-nowrap">
                    <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {item.requestCount}{' '}
                      <span className="font-sans font-normal text-slate-500">
                        {item.requestCount === 1 ? 'request' : 'requests'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      {formatTypeMix(item)}
                    </div>
                  </td>

                  {/* Days Logged */}
                  <td className="px-3 py-3 whitespace-nowrap">
                    <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {item.daysTaken}d
                    </span>
                    <span className="ml-1.5 text-[11px] text-slate-400 tabular-nums">
                      / {employee.annualAllowance}d
                    </span>
                  </td>

                  {/* Pending (clean icon + text + date preview — no amber pill capsule) */}
                  <td className="px-3 py-3 whitespace-nowrap">
                    {item.pendingCount > 0 ? (
                      <div>
                        <div className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 tabular-nums">
                          <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                          <span>{item.pendingCount} pending</span>
                        </div>
                        {item.nextPending && (
                          <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                            {formatCompactRange(
                              item.nextPending.startDate,
                              item.nextPending.endDate
                            ).replace(/ \d{4}$/, '')}{' '}
                            · {item.nextPending.days}d
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-slate-300">—</span>
                    )}
                  </td>

                  {/* Balance Left (unboxed bold numeric + subtle progress bar) */}
                  <td className="px-3 py-3 whitespace-nowrap">
                    <div className="w-24">
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={cn(
                            'font-mono text-xs font-bold tabular-nums',
                            isExhausted
                              ? 'text-red-700'
                              : isLow
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          )}
                        >
                          {employee.balanceLeft}d left
                        </span>
                        {exceedsBalance && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span
                                className="inline-flex text-red-600 cursor-help"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <AlertTriangle className="h-3.5 w-3.5" />
                              </span>
                            </TooltipTrigger>
                            <TooltipContent className="max-w-xs">
                              Pending request ({item.nextPending?.days}d) exceeds remaining paid
                              balance ({employee.balanceLeft}d)
                            </TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={cn(
                            'h-full rounded-full origin-left transition-transform duration-300',
                            isExhausted
                              ? 'bg-red-600'
                              : isLow
                              ? 'bg-amber-500'
                              : 'bg-emerald-600'
                          )}
                          style={{ transform: `scaleX(${usedRatio})` }}
                        />
                      </div>
                    </div>
                  </td>

                  {/* Sticky Actions (clean button, no dot scatter) */}
                  <td
                    className={cn(
                      'sticky right-0 px-4 py-3 text-right sm:pr-5 transition-colors',
                      isInspected
                        ? 'bg-blue-50/90 group-hover:bg-blue-50'
                        : 'bg-white group-hover:bg-slate-50'
                    )}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      type="button"
                      variant={item.pendingCount > 0 ? 'primary' : 'outline'}
                      size="sm"
                      onClick={() => onInspectEmployee(employee.id)}
                      className="h-8 gap-1.5 text-xs"
                    >
                      <Calendar className="h-3.5 w-3.5" />
                      <span>{item.pendingCount > 0 ? 'Review leave' : 'View vacations'}</span>
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Footer Totals */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-slate-50/40 px-4 py-3 text-xs text-slate-500 sm:px-5 tabular-nums">
        <div className="flex flex-wrap items-center gap-2">
          <span>
            Showing <strong className="font-semibold text-slate-800">{summaries.length}</strong>{' '}
            {summaries.length === 1 ? 'employee' : 'employees'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono font-medium text-slate-700">{totalRequests} requests</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono font-medium text-slate-700">{totalDays}d total</span>
        </div>
        <div className="text-[11px] text-slate-400">
          Click any employee row to review pending submissions &amp; full 2026 history
        </div>
      </div>
    </div>
  );
}
