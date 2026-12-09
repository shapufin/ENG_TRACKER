import { useEffect, useMemo, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  RotateCcw,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/src/components/ui/tooltip';
import {
  cn,
  formatCompactRange,
  formatDateDisplay,
  getLeaveTypeLabel,
  parseLeaveReason,
} from '@/src/lib/utils';
import type {
  EmployeeLeaveSummary,
  LeaveEmployee,
  LeaveRecord,
  LeaveStatus,
} from '@/src/types/leaveRequests';

interface EmployeeVacationsModalProps {
  summary: EmployeeLeaveSummary | null;
  currentIndex: number;
  totalEmployees: number;
  findTeamOverlaps: (
    target: LeaveRecord
  ) => Array<{ record: LeaveRecord; employee: LeaveEmployee }>;
  onClose: () => void;
  onStepEmployee: (delta: -1 | 1) => void;
  onApprove: (ids: string[]) => void;
  onReject: (ids: string[], reason?: string) => void;
  onRevertPending: (ids: string[]) => void;
  onExportEmployee: (employeeId: string) => void;
}

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const QUICK_REJECT_REASONS = [
  'Insufficient paid balance',
  'Team coverage conflict',
  'Year-end freeze window',
];

function StatusBadgeText({ status }: { status: LeaveStatus }) {
  if (status === 'approved') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
        <span>Approved</span>
      </span>
    );
  }
  if (status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 whitespace-nowrap">
        <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
        <span>Pending</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 whitespace-nowrap">
      <XCircle className="h-3.5 w-3.5 text-red-600 shrink-0" />
      <span>Rejected</span>
    </span>
  );
}

export function EmployeeVacationsModal({
  summary,
  currentIndex,
  totalEmployees,
  findTeamOverlaps,
  onClose,
  onStepEmployee,
  onApprove,
  onReject,
  onRevertPending,
  onExportEmployee,
}: EmployeeVacationsModalProps) {
  const [historyFilter, setHistoryFilter] = useState<'all' | 'approved' | 'rejected'>('all');
  const [activeMonthIdx, setActiveMonthIdx] = useState<number | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Reset local modal UI state when switching employees
  const employeeId = summary?.employee.id ?? null;
  useEffect(() => {
    setHistoryFilter('all');
    setActiveMonthIdx(null);
    setRejectingId(null);
    setRejectReason('');
  }, [employeeId]);

  // Keyboard navigation Left/Right to step between employees smoothly
  useEffect(() => {
    if (!summary) return;
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onStepEmployee(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onStepEmployee(1);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [summary, onStepEmployee]);

  // Compute 12-month visual rhythm for the employee's full 2026 history
  const monthlyRhythm = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, idx) => ({
      idx,
      label: MONTH_LABELS[idx],
      approvedDays: 0,
      pendingDays: 0,
      totalDays: 0,
    }));

    if (!summary) return months;
    for (const rec of summary.allRequests) {
      if (rec.status === 'rejected') continue;
      const monthNum = Number(rec.startDate.slice(5, 7));
      if (monthNum >= 1 && monthNum <= 12) {
        const slot = months[monthNum - 1];
        if (rec.status === 'pending') slot.pendingDays += rec.days;
        else slot.approvedDays += rec.days;
        slot.totalDays += rec.days;
      }
    }
    return months;
  }, [summary]);

  const pendingRecords = useMemo(
    () => (summary ? summary.allRequests.filter((r) => r.status === 'pending') : []),
    [summary]
  );

  const historyRecords = useMemo(() => {
    if (!summary) return [];
    return summary.allRequests.filter((rec) => {
      if (rec.status === 'pending') return false;
      if (historyFilter !== 'all' && rec.status !== historyFilter) return false;
      if (activeMonthIdx !== null) {
        const m = Number(rec.startDate.slice(5, 7)) - 1;
        if (m !== activeMonthIdx) return false;
      }
      return true;
    });
  }, [summary, historyFilter, activeMonthIdx]);

  if (!summary) return null;

  const { employee } = summary;
  const approvedCount = summary.allRequests.filter((r) => r.status === 'approved').length;
  const rejectedCount = summary.allRequests.filter((r) => r.status === 'rejected').length;
  const usedDays = Math.max(0, employee.annualAllowance - employee.balanceLeft);
  const usedPct = Math.min(1, usedDays / Math.max(1, employee.annualAllowance));
  const maxMonthDays = Math.max(5, ...monthlyRhythm.map((m) => m.totalDays));

  const submitRejection = (id: string) => {
    onReject([id], rejectReason.trim() || undefined);
    setRejectingId(null);
    setRejectReason('');
  };

  return (
    <DialogPrimitive.Root open={Boolean(summary)} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-[1.5px] transition-opacity" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[88vh] w-[calc(100%-1.5rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/15 focus:outline-none"
        >
          {/* 1. Compact Executive Header */}
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-700 ring-1 ring-slate-200">
                {employee.initials}
              </div>
              <div className="min-w-0">
                <DialogPrimitive.Title className="truncate text-base font-bold text-slate-900">
                  {employee.name}
                </DialogPrimitive.Title>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                  <span className="font-mono text-slate-400">{employee.handle}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-slate-700">{employee.team}</span>
                  <span aria-hidden="true">·</span>
                  <span>{employee.manager}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {totalEmployees > 1 && currentIndex >= 0 && (
                <div className="mr-1.5 flex items-center gap-1">
                  <span className="mr-1 font-mono text-[11px] text-slate-400 tabular-nums">
                    {currentIndex + 1}/{totalEmployees}
                  </span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => onStepEmployee(-1)}
                        disabled={currentIndex <= 0}
                        aria-label="Previous employee"
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>Previous employee (←)</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => onStepEmployee(1)}
                        disabled={currentIndex >= totalEmployees - 1}
                        aria-label="Next employee"
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>Next employee (→)</TooltipContent>
                  </Tooltip>
                </div>
              )}

              <DialogPrimitive.Close
                aria-label="Close modal"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </DialogPrimitive.Close>
            </div>
          </div>

          {/* 2. Scrollable Content Area */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            {/* Balance Summary + Interactive 12-Month Rhythm Strip */}
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 tabular-nums">
                  <span className="font-semibold text-slate-800">2026 Leave Balance</span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono text-slate-600">
                    {summary.requestCount}{' '}
                    {summary.requestCount === 1 ? 'request' : 'requests'} ({summary.daysTaken}d)
                  </span>
                </div>
                <div className="flex items-center gap-2 font-mono tabular-nums">
                  <span className="text-slate-500">
                    {usedDays}d / {employee.annualAllowance}d used
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={cn(
                      'font-bold',
                      employee.balanceLeft <= 0
                        ? 'text-red-700'
                        : employee.balanceLeft <= 5
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    )}
                  >
                    {employee.balanceLeft}d left
                  </span>
                </div>
              </div>

              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                <div
                  className={cn(
                    'h-full rounded-full origin-left transition-transform duration-300',
                    employee.balanceLeft <= 0
                      ? 'bg-red-600'
                      : employee.balanceLeft <= 5
                      ? 'bg-amber-500'
                      : 'bg-emerald-600'
                  )}
                  style={{ transform: `scaleX(${usedPct})` }}
                />
              </div>

              {/* 12-Month Interactive Rhythm Matrix */}
              <div className="mt-3.5 grid grid-cols-12 gap-1">
                {monthlyRhythm.map((m) => {
                  const hasDays = m.totalDays > 0;
                  const isSelected = activeMonthIdx === m.idx;
                  const heightPct = hasDays
                    ? Math.max(24, Math.round((m.totalDays / maxMonthDays) * 100))
                    : 0;

                  return (
                    <Tooltip key={m.label}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          disabled={!hasDays}
                          onClick={() =>
                            setActiveMonthIdx((prev) => (prev === m.idx ? null : m.idx))
                          }
                          className={cn(
                            'flex flex-col items-center rounded-md py-1 transition-colors',
                            hasDays ? 'cursor-pointer' : 'cursor-default',
                            isSelected
                              ? 'bg-blue-50 ring-1 ring-blue-300'
                              : hasDays
                              ? 'hover:bg-white'
                              : ''
                          )}
                        >
                          <div className="flex h-7 w-full items-end justify-center px-1">
                            {hasDays ? (
                              <div
                                style={{ height: `${heightPct}%` }}
                                className={cn(
                                  'w-full max-w-[16px] rounded-t-sm transition-all',
                                  m.pendingDays > 0
                                    ? 'bg-amber-500'
                                    : isSelected
                                    ? 'bg-blue-600'
                                    : 'bg-slate-700/80'
                                )}
                              />
                            ) : (
                              <div className="h-[2px] w-full max-w-[12px] rounded-full bg-slate-200" />
                            )}
                          </div>
                          <span
                            className={cn(
                              'mt-1 text-[10px] font-medium',
                              isSelected
                                ? 'text-blue-700 font-semibold'
                                : hasDays
                                ? 'text-slate-700'
                                : 'text-slate-400'
                            )}
                          >
                            {m.label}
                          </span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>
                        {hasDays
                          ? `${m.label} 2026: ${m.totalDays}d${
                              m.pendingDays > 0 ? ` (${m.pendingDays}d pending)` : ''
                            }`
                          : `${m.label} 2026: No leave`}
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            </div>

            {/* 3. Pinned Pending Review Zone (only when employee has pending requests) */}
            {pendingRecords.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                    <Clock className="h-3.5 w-3.5 text-amber-600" />
                    <span>Awaiting review ({pendingRecords.length})</span>
                  </h3>
                  {pendingRecords.length > 1 && (
                    <Button
                      type="button"
                      variant="approve"
                      size="xs"
                      onClick={() => onApprove(pendingRecords.map((r) => r.id))}
                      className="h-6 gap-1 text-[11px]"
                    >
                      <Check className="h-3 w-3 stroke-[2.25]" />
                      <span>Approve all</span>
                    </Button>
                  )}
                </div>

                {pendingRecords.map((rec) => {
                  const exceedsBalance =
                    rec.type === 'vacation' && rec.days > employee.balanceLeft;
                  const overlaps = findTeamOverlaps(rec);
                  const isRejecting = rejectingId === rec.id;

                  return (
                    <div
                      key={rec.id}
                      className="rounded-xl border border-amber-200/90 bg-amber-50/45 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                              {formatDateDisplay(rec.startDate)} → {formatDateDisplay(rec.endDate)}
                            </span>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                              {rec.days} {rec.days === 1 ? 'day' : 'days'}
                            </span>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-xs font-medium text-slate-600">
                              {getLeaveTypeLabel(rec.type)}
                            </span>
                          </div>
                          {rec.reason && (
                            <p className="mt-1 text-xs text-slate-600">{rec.reason}</p>
                          )}
                          <div className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
                            Submitted {rec.submittedAt}
                          </div>
                        </div>

                        <StatusBadgeText status={rec.status} />
                      </div>

                      {/* Smart Policy & Team Overlap Alerts */}
                      {(exceedsBalance || overlaps.length > 0) && (
                        <div className="mt-3 space-y-1.5 border-t border-amber-200/70 pt-2.5 text-xs">
                          {exceedsBalance && (
                            <div className="flex items-start gap-2 text-red-800">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                              <span>
                                <strong>Exceeds paid balance:</strong> Requesting {rec.days}d with{' '}
                                {employee.balanceLeft}d remaining — approval requires unpaid or
                                next-year advance override.
                              </span>
                            </div>
                          )}
                          {overlaps.length > 0 && (
                            <div className="flex items-start gap-2 text-amber-900">
                              <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                              <span>
                                <strong>{employee.team} overlap:</strong>{' '}
                                {overlaps
                                  .map(
                                    (o) =>
                                      `${o.employee.name} (${formatCompactRange(
                                        o.record.startDate,
                                        o.record.endDate
                                      ).replace(/ \d{4}$/, '')})`
                                  )
                                  .join(', ')}{' '}
                                also off during these dates.
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Inline Actions or Inline Rejection Reason Form */}
                      {isRejecting ? (
                        <div className="mt-3.5 space-y-2.5 border-t border-amber-200/70 pt-3">
                          <div className="flex flex-wrap gap-1.5">
                            {QUICK_REJECT_REASONS.map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setRejectReason(preset)}
                                className={cn(
                                  'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                                  rejectReason === preset
                                    ? 'border-red-300 bg-red-50 text-red-700'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                )}
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <input
                              type="text"
                              value={rejectReason}
                              onChange={(e) => setRejectReason(e.target.value)}
                              placeholder="Optional reason shown to employee..."
                              autoFocus
                              className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/15"
                            />
                            <div className="flex items-center gap-1.5 shrink-0">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setRejectingId(null);
                                  setRejectReason('');
                                }}
                                className="h-8 text-xs"
                              >
                                Cancel
                              </Button>
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                onClick={() => submitRejection(rec.id)}
                                className="h-8 text-xs"
                              >
                                Confirm reject
                              </Button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-3.5 flex items-center justify-end gap-2 border-t border-amber-200/60 pt-3">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setRejectingId(rec.id);
                              setRejectReason(
                                exceedsBalance ? 'Insufficient paid balance' : ''
                              );
                            }}
                            className="h-8 gap-1.5 border-slate-200 bg-white text-slate-700 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Reject</span>
                          </Button>
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            onClick={() => onApprove([rec.id])}
                            className="h-8 gap-1.5 px-4"
                          >
                            <Check className="h-3.5 w-3.5 stroke-[2.25]" />
                            <span>Approve</span>
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* 4. Clean Hairline-Divided History List (Zero Nested Cards & Zero Blue Pill Clutter!) */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-semibold text-slate-800">
                    Leave history
                    {activeMonthIdx !== null && (
                      <span className="ml-1.5 font-normal text-blue-700">
                        · {MONTH_LABELS[activeMonthIdx]} 2026
                      </span>
                    )}
                  </h3>
                  {activeMonthIdx !== null && (
                    <button
                      type="button"
                      onClick={() => setActiveMonthIdx(null)}
                      className="text-[11px] font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                    >
                      Show all months
                    </button>
                  )}
                </div>

                <div
                  className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]"
                  role="group"
                  aria-label="Filter leave history"
                >
                  {(
                    [
                      { id: 'all', label: `All (${approvedCount + rejectedCount})` },
                      { id: 'approved', label: `Approved (${approvedCount})` },
                      ...(rejectedCount > 0
                        ? [{ id: 'rejected', label: `Rejected (${rejectedCount})` }]
                        : []),
                    ] as Array<{ id: 'all' | 'approved' | 'rejected'; label: string }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setHistoryFilter(tab.id)}
                      className={cn(
                        'rounded-md px-2 py-1 font-medium transition-colors cursor-pointer tabular-nums',
                        historyFilter === tab.id
                          ? 'bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200/80'
                          : 'text-slate-500 hover:text-slate-800'
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {historyRecords.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-xs text-slate-400">
                  No historical leave records match this filter.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200/80 bg-white">
                  {historyRecords.map((rec) => {
                    const { sourceTag, customNote } = parseLeaveReason(
                      rec.reason,
                      rec.importSource
                    );

                    return (
                      <div
                        key={rec.id}
                        className="group flex flex-col gap-1.5 px-3.5 py-3 transition-colors hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            <span className="font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                              {formatCompactRange(rec.startDate, rec.endDate)}
                            </span>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-mono font-semibold text-slate-800 tabular-nums">
                              {rec.days}d
                            </span>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-slate-600">{getLeaveTypeLabel(rec.type)}</span>
                            {sourceTag && (
                              <>
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className="font-mono text-[11px] text-slate-400">
                                  {sourceTag}
                                </span>
                              </>
                            )}
                          </div>
                          {customNote && (
                            <p className="mt-1 truncate text-xs text-slate-500">{customNote}</p>
                          )}
                          {rec.status === 'rejected' && rec.rejectionReason && (
                            <p className="mt-1 text-xs text-red-700">
                              Declined: {rec.rejectionReason}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 sm:justify-end shrink-0">
                          <StatusBadgeText status={rec.status} />
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                onClick={() => onRevertPending([rec.id])}
                                aria-label={`Revert ${rec.id} to pending`}
                                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 opacity-60 transition-all hover:bg-slate-200/70 hover:text-slate-800 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
                              >
                                <RotateCcw className="h-3 w-3" />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>Revert to pending</TooltipContent>
                          </Tooltip>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* 5. Clean Modal Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onExportEmployee(employee.id)}
              className="gap-1.5 text-xs"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              <span>Export {employee.name.split(' ')[0]}&apos;s CSV</span>
            </Button>

            <div className="flex items-center gap-3">
              <span className="hidden text-[11px] text-slate-400 sm:inline">
                Use ← / → to switch employee
              </span>
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Close
              </Button>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
