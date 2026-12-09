import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  Inbox,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Button } from '@/src/components/ui/button';
import { Checkbox } from '@/src/components/ui/checkbox';
import { isActivationKey } from '@/src/lib/keyboardNav';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/src/components/ui/tooltip';
import {
  cn,
  formatCompactRange,
  getLeaveTypeLabel,
  parseLeaveReason,
} from '@/src/lib/utils';
import type {
  LeaveEmployee,
  LeaveRecord,
  LeaveStatus,
  MonthlyLeaveSection,
} from '@/src/types/leaveRequests';

interface AllLeaveRequestsViewProps {
  sections: MonthlyLeaveSection[];
  selectedIds: Set<string>;
  hasActiveFilters: boolean;
  findTeamOverlaps: (
    target: LeaveRecord
  ) => Array<{ record: LeaveRecord; employee: LeaveEmployee }>;
  onToggleRecord: (id: string) => void;
  onToggleGroup: (ids: string[]) => void;
  onClearSelection: () => void;
  onInspectEmployee: (employeeId: string) => void;
  onApprove: (ids: string[]) => void;
  onReject: (ids: string[], reason?: string) => void;
  onRevertPending: (ids: string[]) => void;
  onResetFilters: () => void;
}

function StatusLabel({ status }: { status: LeaveStatus }) {
  if (status === 'approved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
        <span>Approved</span>
      </span>
    );
  }
  if (status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
        <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
        <span>Pending</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
      <XCircle className="h-3.5 w-3.5 text-red-600 shrink-0" />
      <span>Rejected</span>
    </span>
  );
}

export function AllLeaveRequestsView({
  sections,
  selectedIds,
  hasActiveFilters,
  findTeamOverlaps,
  onToggleRecord,
  onToggleGroup,
  onClearSelection,
  onInspectEmployee,
  onApprove,
  onReject,
  onRevertPending,
  onResetFilters,
}: AllLeaveRequestsViewProps) {
  const [collapsedMonths, setCollapsedMonths] = useState<Set<string>>(new Set());

  const toggleMonth = (key: string) => {
    setCollapsedMonths((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (sections.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
          <Inbox className="h-5 w-5" />
        </div>
        <h3 className="mt-4 text-sm font-semibold text-slate-900">No matching leave requests</h3>
        <p className="mt-1 max-w-sm text-xs text-slate-500">
          {hasActiveFilters
            ? 'Try clearing or widening one of your active filters.'
            : 'No leave requests logged yet.'}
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

  const allSelectedIds = Array.from(selectedIds);
  const totalRequests = sections.reduce((s, m) => s + m.items.length, 0);
  const totalDays = sections.reduce((s, m) => s + m.totalDays, 0);

  return (
    <div className="relative">
      {/* Shared Desktop Column Header */}
      <div className="hidden border-b border-slate-200 bg-slate-50/70 px-5 py-2.5 text-xs font-semibold text-slate-600 md:grid md:grid-cols-[minmax(200px,1.35fr)_175px_150px_110px_130px] md:items-center md:gap-4">
        <span className="pl-7">Employee</span>
        <span>Dates &amp; type</span>
        <span>Duration &amp; source</span>
        <span>Status</span>
        <span className="text-right">Actions</span>
      </div>

      <div className="divide-y divide-slate-200">
        {sections.map((section) => {
          const isCollapsed = collapsedMonths.has(section.monthKey);
          const allMonthSelected = section.itemIds.every((id) => selectedIds.has(id));
          const someMonthSelected =
            section.itemIds.some((id) => selectedIds.has(id)) && !allMonthSelected;

          return (
            <div key={section.monthKey} className="bg-white">
              {/* Collapsible Monthly Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50/90 px-4 py-2.5 sm:px-5">
                <div className="flex items-center gap-2.5">
                  <Checkbox
                    checked={
                      allMonthSelected ? true : someMonthSelected ? 'indeterminate' : false
                    }
                    onCheckedChange={() => onToggleGroup(section.itemIds)}
                    aria-label={`Select all requests in ${section.monthLabel}`}
                  />
                  <button
                    type="button"
                    onClick={() => toggleMonth(section.monthKey)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 hover:text-blue-700 cursor-pointer"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    <span>{section.monthLabel}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                  <span>
                    {section.items.length}{' '}
                    {section.items.length === 1 ? 'request' : 'requests'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-medium text-slate-700">
                    {section.totalDays}d
                  </span>
                  {section.pendingCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-amber-700">
                        {section.pendingCount} pending
                      </span>
                    </>
                  )}
                </div>
              </div>

              {!isCollapsed && (
                <div className="divide-y divide-slate-100">
                  {section.items.map(({ record, employee }) => {
                    const isSelected = selectedIds.has(record.id);
                    const { sourceTag, customNote } = parseLeaveReason(
                      record.reason,
                      record.importSource
                    );
                    const overlaps = findTeamOverlaps(record);

                    return (
                      <div
                        key={record.id}
                        tabIndex={0}
                        onClick={() => onInspectEmployee(employee.id)}
                        onKeyDown={(e) => {
                          if (e.target === e.currentTarget && isActivationKey(e.key)) {
                            e.preventDefault();
                            onInspectEmployee(employee.id);
                          }
                        }}
                        className={cn(
                          'group cursor-pointer px-4 py-3 transition-colors duration-150 sm:px-5',
                          'flex flex-col gap-2.5 md:grid md:grid-cols-[minmax(200px,1.35fr)_175px_150px_110px_130px] md:items-center md:gap-4',
                          isSelected
                            ? 'bg-blue-50/50 hover:bg-blue-50/80'
                            : 'bg-white hover:bg-slate-50/80'
                        )}
                      >
                        {/* Col 1: Checkbox + Employee */}
                        <div className="flex items-center justify-between gap-2 md:justify-start min-w-0">
                          <div className="flex items-center gap-3 min-w-0">
                            <div onClick={(e) => e.stopPropagation()}>
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={() => onToggleRecord(record.id)}
                                aria-label={`Select leave ${record.id} for ${employee.name}`}
                              />
                            </div>
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/80">
                              {employee.initials}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-sm font-medium text-slate-900">
                                  {employee.name}
                                </span>
                                {overlaps.length > 0 && (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <span
                                        className="inline-flex text-amber-600 shrink-0 cursor-help"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <AlertTriangle className="h-3.5 w-3.5" />
                                      </span>
                                    </TooltipTrigger>
                                    <TooltipContent className="max-w-xs">
                                      Same-team overlap in {employee.team}:{' '}
                                      {overlaps.map((o) => o.employee.name).join(', ')}
                                    </TooltipContent>
                                  </Tooltip>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                                <span className="truncate font-mono text-[11px] font-medium text-slate-600">
                                  {employee.team}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="truncate text-slate-400">{employee.manager}</span>
                              </div>
                            </div>
                          </div>

                          <div className="md:hidden shrink-0">
                            <StatusLabel status={record.status} />
                          </div>
                        </div>

                        {/* Col 2: Date Range & Type (no bright blue capsule) */}
                        <div className="flex items-center justify-between gap-2 pl-7 text-xs md:block md:pl-0">
                          <div className="font-mono font-medium text-slate-800 tabular-nums whitespace-nowrap">
                            {formatCompactRange(record.startDate, record.endDate).replace(
                              / \d{4}$/,
                              ''
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 md:mt-0.5">
                            {getLeaveTypeLabel(record.type)}
                          </div>
                        </div>

                        {/* Col 3: Duration + Source / Note */}
                        <div className="hidden md:block min-w-0">
                          <div className="flex items-baseline gap-1.5 whitespace-nowrap">
                            <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                              {record.days}d
                            </span>
                            <span
                              className={cn(
                                'font-mono text-[11px] tabular-nums',
                                employee.balanceLeft <= 0
                                  ? 'font-semibold text-red-700'
                                  : 'text-slate-400'
                              )}
                            >
                              ({employee.balanceLeft}d left)
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-400">
                            {customNote ?? sourceTag ?? 'Direct submission'}
                          </div>
                        </div>

                        {/* Col 4: Status */}
                        <div className="hidden md:block">
                          <StatusLabel status={record.status} />
                        </div>

                        {/* Col 5: Quick Actions */}
                        <div
                          className="flex items-center justify-between gap-2 pl-7 md:justify-end md:pl-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center gap-1.5 text-xs md:hidden tabular-nums">
                            <span className="font-mono font-semibold text-slate-900">
                              {record.days}d
                            </span>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {sourceTag ?? 'Direct'}
                            </span>
                          </div>

                          <div className="flex items-center gap-1">
                            {record.status === 'pending' ? (
                              <>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      onClick={() => onApprove([record.id])}
                                      aria-label={`Approve leave for ${employee.name}`}
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 transition-colors hover:bg-emerald-100 cursor-pointer"
                                    >
                                      <Check className="h-3.5 w-3.5 stroke-[2.25]" />
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent>Approve</TooltipContent>
                                </Tooltip>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      onClick={() => onReject([record.id])}
                                      aria-label={`Reject leave for ${employee.name}`}
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-700 transition-colors hover:bg-red-100 cursor-pointer"
                                    >
                                      <X className="h-3.5 w-3.5 stroke-[2.25]" />
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent>Reject</TooltipContent>
                                </Tooltip>
                              </>
                            ) : (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    type="button"
                                    onClick={() => onRevertPending([record.id])}
                                    aria-label={`Reopen leave ${record.id}`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 opacity-0 transition-all hover:bg-slate-100 hover:text-slate-800 group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>Revert to pending</TooltipContent>
                              </Tooltip>
                            )}

                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  onClick={() => onInspectEmployee(employee.id)}
                                  aria-label={`Open leave history for ${employee.name}`}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>Open employee history</TooltipContent>
                            </Tooltip>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-slate-50/40 px-4 py-3 text-xs text-slate-500 sm:px-5 tabular-nums">
        <div className="flex flex-wrap items-center gap-2">
          <span>
            Showing <strong className="font-semibold text-slate-800">{totalRequests}</strong>{' '}
            {totalRequests === 1 ? 'request' : 'requests'} across{' '}
            <strong className="font-semibold text-slate-800">{sections.length}</strong>{' '}
            {sections.length === 1 ? 'month' : 'months'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono font-medium text-slate-700">{totalDays}d total</span>
        </div>
        <div className="text-[11px] text-slate-400">
          Select multiple requests for bulk approval or click a row to view full employee balance
        </div>
      </div>

      {/* Floating Bulk Action Bar when checkboxes are selected */}
      <AnimatePresence>
        {allSelectedIds.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 shadow-xl shadow-slate-900/10"
          >
            <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
              {allSelectedIds.length} selected
            </span>
            <span className="h-4 w-px bg-slate-200" aria-hidden="true" />
            <Button
              type="button"
              variant="approve"
              size="xs"
              onClick={() => onApprove(allSelectedIds)}
              className="gap-1"
            >
              <Check className="h-3.5 w-3.5 stroke-[2.25]" />
              <span>Approve</span>
            </Button>
            <Button
              type="button"
              variant="reject"
              size="xs"
              onClick={() => onReject(allSelectedIds)}
              className="gap-1"
            >
              <X className="h-3.5 w-3.5 stroke-[2.25]" />
              <span>Reject</span>
            </Button>
            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Clear selection"
              className="ml-1 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
