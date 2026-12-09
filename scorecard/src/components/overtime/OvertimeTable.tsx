import { Fragment, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  CopyPlus,
  Download,
  Eye,
  Inbox,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { copyText } from '@/src/lib/copyText';
import { Button } from '@/src/components/ui/button';
import { Checkbox } from '@/src/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/src/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/src/components/ui/tooltip';
import {
  classifyShiftBand,
  formatDayWithWeekday,
  formatHours,
  formatOvertimeDate,
  getEvidenceTypeLabel,
  getPayrollLabel,
  getShiftBandLabel,
} from '@/src/lib/overtimeUtils';
import { cn } from '@/src/lib/utils';
import type {
  OvertimeColumnVisibility,
  OvertimeDayGroup,
  OvertimeEntry,
  OvertimeSortKey,
  OvertimeStatus,
  OvertimeViewMode,
  SortDirection,
} from '@/src/types/overtime';

interface OvertimeTableProps {
  viewMode: OvertimeViewMode;
  entries: OvertimeEntry[];
  dayGroups: OvertimeDayGroup[];
  columns: OvertimeColumnVisibility;
  sortKey: OvertimeSortKey;
  sortDirection: SortDirection;
  selectedIds: Set<string>;
  hasActiveFilters: boolean;
  onToggleSort: (key: OvertimeSortKey) => void;
  onToggleEntry: (id: string) => void;
  onToggleBatch: (ids: string[]) => void;
  onClearSelection: () => void;
  onInspectEntry: (id: string) => void;
  onEditEntry: (entry: OvertimeEntry) => void;
  onDuplicateEntry: (entry: OvertimeEntry) => void;
  onApprove: (ids: string[]) => void;
  onReject: (ids: string[]) => void;
  onRevertPending: (ids: string[]) => void;
  onDelete: (ids: string[]) => void;
  onExportSelected: () => void;
  onResetFilters: () => void;
  onOpenAddModal: () => void;
}

function SortIcon({
  field,
  activeField,
  direction,
}: {
  field: OvertimeSortKey;
  activeField: OvertimeSortKey;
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

function StatusCell({
  status,
  sublabel,
}: {
  status: OvertimeStatus;
  sublabel?: string;
}) {
  if (status === 'approved') {
    return (
      <div>
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
          <span>Approved</span>
        </span>
        {sublabel && <div className="mt-0.5 text-[11px] text-slate-400">{sublabel}</div>}
      </div>
    );
  }
  if (status === 'pending') {
    return (
      <div>
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
          <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
          <span>Pending</span>
        </span>
        {sublabel && <div className="mt-0.5 text-[11px] text-amber-700/80">{sublabel}</div>}
      </div>
    );
  }
  return (
    <div>
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
        <XCircle className="h-3.5 w-3.5 text-red-600 shrink-0" />
        <span>Rejected</span>
      </span>
      {sublabel && <div className="mt-0.5 text-[11px] text-slate-400">{sublabel}</div>}
    </div>
  );
}

function TicketReference({ ticketId }: { ticketId: string }) {
  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    void copyText(ticketId).then((ok) =>
      ok ? toast.success(`Copied ${ticketId}`) : toast.error('Could not copy to clipboard')
    );
  };

  return (
    <div className="group/ticket inline-flex items-center gap-1.5">
      <span className="font-mono text-xs font-medium text-slate-800">{ticketId}</span>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={handleCopy}
            aria-label={`Copy ${ticketId}`}
            className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-300 opacity-0 transition-all hover:bg-slate-100 hover:text-slate-700 group-hover/ticket:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer"
          >
            <Copy className="h-3 w-3" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Copy reference</TooltipContent>
      </Tooltip>
    </div>
  );
}

export function OvertimeTable({
  viewMode,
  entries,
  dayGroups,
  columns,
  sortKey,
  sortDirection,
  selectedIds,
  hasActiveFilters,
  onToggleSort,
  onToggleEntry,
  onToggleBatch,
  onClearSelection,
  onInspectEntry,
  onEditEntry,
  onDuplicateEntry,
  onApprove,
  onReject,
  onRevertPending,
  onDelete,
  onExportSelected,
  onResetFilters,
  onOpenAddModal,
}: OvertimeTableProps) {
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => {
    // Auto-expand the first multi-block group so users immediately see the clean hierarchy
    const firstMulti = dayGroups.find((g) => g.entries.length > 1);
    return new Set(firstMulti ? [firstMulti.groupKey] : []);
  });

  const toggleGroupExpand = (key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (entries.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
          <Inbox className="h-5 w-5" />
        </div>
        <h3 className="mt-4 text-sm font-semibold text-slate-900">No overtime entries found</h3>
        <p className="mt-1 max-w-sm text-xs text-slate-500">
          {hasActiveFilters
            ? 'No overtime blocks match your active status, client, payroll, or search filters.'
            : 'No overtime blocks have been logged in this reporting period yet.'}
        </p>
        <div className="mt-4 flex items-center gap-2">
          {hasActiveFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onResetFilters}
              className="gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset filters</span>
            </Button>
          )}
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={onOpenAddModal}
            className="gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Entry</span>
          </Button>
        </div>
      </div>
    );
  }

  const allIds = entries.map((e) => e.id);
  const allSelected = allIds.length > 0 && allIds.every((id) => selectedIds.has(id));
  const someSelected = allIds.some((id) => selectedIds.has(id)) && !allSelected;
  const selectedArray = Array.from(selectedIds);
  const totalHours = entries.reduce((sum, e) => sum + e.hours, 0);

  const renderEntryRow = (entry: OvertimeEntry, isNestedChild = false) => {
    const isSelected = selectedIds.has(entry.id);
    const band = classifyShiftBand(entry.date, entry.startTime, entry.endTime);

    return (
      <tr
        key={entry.id}
        onClick={() => onInspectEntry(entry.id)}
        className={cn(
          'group cursor-pointer border-b border-slate-100 transition-colors duration-150 last:border-b-0',
          isSelected
            ? 'bg-blue-50/50 hover:bg-blue-50/80'
            : isNestedChild
            ? 'bg-slate-50/55 hover:bg-slate-100/70'
            : 'bg-white hover:bg-slate-50/85'
        )}
      >
        {/* Checkbox */}
        <td
          className="w-10 px-4 py-3 sm:pl-5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className={cn(isNestedChild && 'pl-3')}>
            <Checkbox
              checked={isSelected}
              onCheckedChange={() => onToggleEntry(entry.id)}
              aria-label={`Select overtime ${entry.ticketId}`}
            />
          </div>
        </td>

        {/* Date */}
        <td className="px-3 py-3 whitespace-nowrap">
          {isNestedChild ? (
            <div className="flex items-center gap-1.5 pl-4 text-xs text-slate-400">
              <span className="h-px w-2.5 bg-slate-300" aria-hidden="true" />
              <span className="font-mono text-[11px] text-slate-500">
                {entry.startTime}–{entry.endTime}
              </span>
            </div>
          ) : (
            <div>
              <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                {formatOvertimeDate(entry.date)}
              </div>
              <div className="text-[11px] text-slate-400">{formatDayWithWeekday(entry.date)}</div>
            </div>
          )}
        </td>

        {/* Employee */}
        {columns.employee && (
          <td className="px-3 py-3 whitespace-nowrap">
            {isNestedChild ? (
              <span className="text-xs text-slate-400">Same shift day</span>
            ) : (
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200/80">
                  {entry.employeeInitials}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-900">
                    {entry.employeeName}
                  </div>
                </div>
              </div>
            )}
          </td>
        )}

        {/* Client (zero-pill crisp monospace) */}
        {columns.client && (
          <td className="px-3 py-3 whitespace-nowrap">
            <span className="font-mono text-xs font-semibold text-slate-800">{entry.client}</span>
          </td>
        )}

        {/* Ticket ID (zero-pill monospace + hover copy) */}
        {columns.ticketId && (
          <td className="px-3 py-3 whitespace-nowrap">
            <TicketReference ticketId={entry.ticketId} />
          </td>
        )}

        {/* Hours & Time Block (zero pill box) */}
        {columns.hours && (
          <td className="px-3 py-3 whitespace-nowrap">
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                {formatHours(entry.hours)}
              </span>
              {band !== 'day' && (
                <span className="text-[11px] font-medium text-slate-400">
                  · {getShiftBandLabel(band)}
                </span>
              )}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
              {entry.startTime}–{entry.endTime}
              {entry.overnight ? ' (+1d)' : ''}
            </div>
          </td>
        )}

        {/* Payroll */}
        {columns.payroll && (
          <td className="px-3 py-3 whitespace-nowrap">
            <span
              className={cn(
                'text-xs',
                entry.payroll === 'next_month' ? 'font-medium text-amber-700' : 'text-slate-600'
              )}
            >
              {getPayrollLabel(entry.payroll)}
            </span>
          </td>
        )}

        {/* Optional Evidence Type column */}
        {columns.evidence && (
          <td className="px-3 py-3 whitespace-nowrap">
            <span className="text-xs text-slate-600">{getEvidenceTypeLabel(entry.evidenceType)}</span>
          </td>
        )}

        {/* Status */}
        {columns.status && (
          <td className="px-3 py-3 whitespace-nowrap">
            <StatusCell status={entry.status} />
          </td>
        )}

        {/* Sticky Actions (never clipped!) */}
        <td
          className={cn(
            'sticky right-0 px-4 py-3 text-right sm:pr-5 transition-colors',
            isSelected
              ? 'bg-blue-50/90 group-hover:bg-blue-50'
              : isNestedChild
              ? 'bg-slate-50/95 group-hover:bg-slate-100/95'
              : 'bg-white group-hover:bg-slate-50/95'
          )}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="inline-flex items-center justify-end gap-1">
            {entry.status === 'pending' && (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => onApprove([entry.id])}
                      aria-label={`Approve ${entry.ticketId}`}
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
                      onClick={() => onReject([entry.id])}
                      aria-label={`Reject ${entry.ticketId}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-700 transition-colors hover:bg-red-100 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5 stroke-[2.25]" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Reject</TooltipContent>
                </Tooltip>
              </>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`Actions for ${entry.ticketId}`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onClick={() => onInspectEntry(entry.id)} className="gap-2">
                  <Eye className="h-3.5 w-3.5 text-slate-500" />
                  <span>View details</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onEditEntry(entry)} className="gap-2">
                  <Pencil className="h-3.5 w-3.5 text-slate-500" />
                  <span>Edit entry</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onDuplicateEntry(entry)} className="gap-2">
                  <CopyPlus className="h-3.5 w-3.5 text-slate-500" />
                  <span>Duplicate block</span>
                </DropdownMenuItem>
                {entry.status !== 'pending' && (
                  <DropdownMenuItem
                    onClick={() => onRevertPending([entry.id])}
                    className="gap-2"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
                    <span>Revert to pending</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => onDelete([entry.id])}
                  className="gap-2 text-red-600 focus:text-red-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete entry</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className="relative">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
              <th className="w-10 px-4 py-2.5 sm:pl-5">
                <Checkbox
                  checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                  onCheckedChange={() => onToggleBatch(allIds)}
                  aria-label="Select all visible overtime entries"
                />
              </th>
              <th className="px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => onToggleSort('date')}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                >
                  <span>Date</span>
                  <SortIcon field="date" activeField={sortKey} direction={sortDirection} />
                </button>
              </th>
              {columns.employee && (
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleSort('employee')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Employee</span>
                    <SortIcon field="employee" activeField={sortKey} direction={sortDirection} />
                  </button>
                </th>
              )}
              {columns.client && (
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleSort('client')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Client</span>
                    <SortIcon field="client" activeField={sortKey} direction={sortDirection} />
                  </button>
                </th>
              )}
              {columns.ticketId && (
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleSort('ticketId')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                  >
                    <span>Ticket / Ref</span>
                    <SortIcon field="ticketId" activeField={sortKey} direction={sortDirection} />
                  </button>
                </th>
              )}
              {columns.hours && (
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleSort('hours')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Hours</span>
                    <SortIcon field="hours" activeField={sortKey} direction={sortDirection} />
                  </button>
                </th>
              )}
              {columns.payroll && <th className="px-3 py-2.5">Payroll</th>}
              {columns.evidence && <th className="px-3 py-2.5">Evidence</th>}
              {columns.status && (
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleSort('status')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Status</span>
                    <SortIcon field="status" activeField={sortKey} direction={sortDirection} />
                  </button>
                </th>
              )}
              <th className="sticky right-0 bg-slate-50/95 px-4 py-2.5 text-right sm:pr-5">
                <span>Actions</span>
              </th>
            </tr>
          </thead>

          <tbody>
            {viewMode === 'all-entries'
              ? entries.map((entry) => renderEntryRow(entry, false))
              : dayGroups.map((group) => {
                  // Single-block days render directly without artificial nesting
                  if (group.entries.length === 1) {
                    return renderEntryRow(group.entries[0], false);
                  }

                  const isExpanded = expandedGroups.has(group.groupKey);
                  const allGroupSelected = group.entryIds.every((id) => selectedIds.has(id));
                  const someGroupSelected =
                    group.entryIds.some((id) => selectedIds.has(id)) && !allGroupSelected;
                  const pendingIds = group.entries
                    .filter((e) => e.status === 'pending')
                    .map((e) => e.id);

                  const timeSummary = group.entries
                    .map((e) => `${e.startTime}–${e.endTime}`)
                    .join(', ');
                  const payrollValues = Array.from(
                    new Set(group.entries.map((e) => getPayrollLabel(e.payroll)))
                  );

                  return (
                    <Fragment key={group.groupKey}>
                      <tr
                        onClick={() => toggleGroupExpand(group.groupKey)}
                        className={cn(
                          'group cursor-pointer border-b border-slate-100 transition-colors duration-150',
                          allGroupSelected
                            ? 'bg-blue-50/45 hover:bg-blue-50/75'
                            : 'bg-white hover:bg-slate-50/90'
                        )}
                      >
                        <td
                          className="w-10 px-4 py-3 sm:pl-5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Checkbox
                            checked={
                              allGroupSelected
                                ? true
                                : someGroupSelected
                                ? 'indeterminate'
                                : false
                            }
                            onCheckedChange={() => onToggleBatch(group.entryIds)}
                            aria-label={`Select all ${group.entries.length} blocks on ${formatOvertimeDate(
                              group.date
                            )}`}
                          />
                        </td>

                        {/* Date + Expand chevron + Block count */}
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            )}
                            <div>
                              <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                                {formatOvertimeDate(group.date)}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {formatDayWithWeekday(group.date)} ·{' '}
                                <span className="font-medium text-blue-700">
                                  {group.entries.length} blocks
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>

                        {columns.employee && (
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200/80">
                                {group.employeeInitials}
                              </div>
                              <span className="text-sm font-medium text-slate-900">
                                {group.employeeName}
                              </span>
                            </div>
                          </td>
                        )}

                        {columns.client && (
                          <td className="px-3 py-3 whitespace-nowrap">
                            <span className="font-mono text-xs font-semibold text-slate-800">
                              {group.clients.join(', ')}
                            </span>
                          </td>
                        )}

                        {columns.ticketId && (
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="font-mono text-xs text-slate-600">
                              {group.entries.map((e) => e.ticketId).join(' · ')}
                            </div>
                          </td>
                        )}

                        {columns.hours && (
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="flex items-baseline gap-1.5">
                              <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                                {formatHours(group.totalHours)}
                              </span>
                              {(group.hasWeekend || group.hasNightShift) && (
                                <span className="text-[11px] font-medium text-slate-400">
                                  · {group.hasWeekend ? 'Weekend' : 'Night'}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 max-w-[180px] truncate font-mono text-[11px] text-slate-500 tabular-nums">
                              {timeSummary}
                            </div>
                          </td>
                        )}

                        {columns.payroll && (
                          <td className="px-3 py-3 whitespace-nowrap text-xs text-slate-600">
                            {payrollValues.join(' / ')}
                          </td>
                        )}

                        {columns.evidence && (
                          <td className="px-3 py-3 whitespace-nowrap text-xs text-slate-500">
                            {group.entries.length} refs
                          </td>
                        )}

                        {columns.status && (
                          <td className="px-3 py-3 whitespace-nowrap">
                            <StatusCell
                              status={group.dominantStatus}
                              sublabel={
                                group.pendingCount > 0 && group.approvedCount > 0
                                  ? `${group.pendingCount} pending · ${group.approvedCount} appr`
                                  : undefined
                              }
                            />
                          </td>
                        )}

                        <td
                          className={cn(
                            'sticky right-0 px-4 py-3 text-right sm:pr-5 transition-colors',
                            allGroupSelected
                              ? 'bg-blue-50/90 group-hover:bg-blue-50'
                              : 'bg-white group-hover:bg-slate-50/95'
                          )}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            {pendingIds.length > 0 && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    type="button"
                                    onClick={() => onApprove(pendingIds)}
                                    aria-label={`Approve all pending blocks on ${formatOvertimeDate(
                                      group.date
                                    )}`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 transition-colors hover:bg-emerald-100 cursor-pointer"
                                  >
                                    <Check className="h-3.5 w-3.5 stroke-[2.25]" />
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>Approve pending blocks</TooltipContent>
                              </Tooltip>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleGroupExpand(group.groupKey)}
                              className="rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                            >
                              {isExpanded ? 'Collapse' : 'Expand'}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && group.entries.map((child) => renderEntryRow(child, true))}
                    </Fragment>
                  );
                })}
          </tbody>
        </table>
      </div>

      {/* Footer Totals */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-slate-50/40 px-4 py-3 text-xs text-slate-500 sm:px-5 tabular-nums">
        <div className="flex flex-wrap items-center gap-2">
          <span>
            Showing <strong className="font-semibold text-slate-800">{entries.length}</strong>{' '}
            {entries.length === 1 ? 'entry' : 'entries'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono font-semibold text-slate-800">
            {formatHours(totalHours)} total
          </span>
        </div>
        <div className="text-[11px] text-slate-400">
          {viewMode === 'grouped-by-day'
            ? 'Same-day overtime blocks are grouped automatically · click any row to inspect'
            : 'Click any row to inspect evidence or select rows for bulk review'}
        </div>
      </div>

      {/* Floating Bulk Action Bar */}
      <AnimatePresence>
        {selectedArray.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 shadow-xl shadow-slate-900/10"
          >
            <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
              {selectedArray.length} selected
            </span>
            <span className="h-4 w-px bg-slate-200" aria-hidden="true" />
            <Button
              type="button"
              variant="approve"
              size="xs"
              onClick={() => onApprove(selectedArray)}
              className="gap-1"
            >
              <Check className="h-3.5 w-3.5 stroke-[2.25]" />
              <span>Approve</span>
            </Button>
            <Button
              type="button"
              variant="reject"
              size="xs"
              onClick={() => onReject(selectedArray)}
              className="gap-1"
            >
              <X className="h-3.5 w-3.5 stroke-[2.25]" />
              <span>Reject</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onExportSelected}
              className="gap-1"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => onDelete(selectedArray)}
              className="gap-1 text-red-600 hover:bg-red-50 hover:text-red-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Clear selection"
              className="ml-0.5 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
