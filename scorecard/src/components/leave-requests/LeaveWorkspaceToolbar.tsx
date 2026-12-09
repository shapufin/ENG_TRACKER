import { useEffect, useRef } from 'react';
import {
  Calendar,
  Filter,
  List,
  RotateCcw,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Button } from '@/src/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/src/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import {
  LEAVE_LINE_MANAGERS,
  LEAVE_MANAGERS,
} from '@/src/data/mockLeaveData';
import { cn, formatDateDisplay, getLeaveTypeLabel } from '@/src/lib/utils';
import type {
  LeaveFilters,
  LeaveStatus,
  LeaveType,
  LeaveViewMode,
} from '@/src/types/leaveRequests';

interface LeaveWorkspaceToolbarProps {
  filters: LeaveFilters;
  totalRecordCount: number;
  employeeCount: number;
  filteredRecordCount: number;
  statusCounts: { total: number; pending: number; approved: number; rejected: number };
  typeCounts: { vacation: number; sick: number; recovery: number };
  hasActiveFilters: boolean;
  onViewModeChange: (mode: LeaveViewMode) => void;
  onSearchChange: (val: string) => void;
  onStatusChange: (status: 'all' | LeaveStatus) => void;
  onTypeChange: (type: 'all' | LeaveType) => void;
  onManagerChange: (val: string) => void;
  onLineManagerChange: (val: string) => void;
  onDateRangeChange: (start: string, end: string) => void;
  onResetFilters: () => void;
}

const DATE_PRESETS = [
  { label: 'Dec 2026', start: '2026-12-01', end: '2026-12-31' },
  { label: 'Q4 2026', start: '2026-10-01', end: '2026-12-31' },
  { label: 'Summer (Jun–Aug)', start: '2026-06-01', end: '2026-08-31' },
  { label: 'Full Year 2026', start: '2026-01-01', end: '2026-12-31' },
];

export function LeaveWorkspaceToolbar({
  filters,
  totalRecordCount,
  employeeCount,
  filteredRecordCount,
  statusCounts,
  typeCounts,
  hasActiveFilters,
  onViewModeChange,
  onSearchChange,
  onStatusChange,
  onTypeChange,
  onManagerChange,
  onLineManagerChange,
  onDateRangeChange,
  onResetFilters,
}: LeaveWorkspaceToolbarProps) {
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (e.key === '/' && !isTyping) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const hasDateRange = Boolean(filters.startDate || filters.endDate);
  const dateLabel = hasDateRange
    ? `${filters.startDate ? formatDateDisplay(filters.startDate).slice(0, 5) : '…'} – ${
        filters.endDate ? formatDateDisplay(filters.endDate).slice(0, 5) : '…'
      }`
    : 'Date range';

  return (
    <div className="border-b border-slate-200/80 bg-white">
      {/* Tier 1: Smooth Spring View Mode Switcher + Live Scope Readout */}
      <div className="flex flex-col gap-2.5 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div
          role="tablist"
          aria-label="Leave view mode"
          className="grid w-full grid-cols-2 rounded-lg border border-slate-200/90 bg-slate-100/80 p-1 sm:inline-flex sm:w-auto sm:items-center"
        >
          {(
            [
              {
                id: 'by-employee' as const,
                label: 'By Employee',
                count: employeeCount,
                icon: Users,
              },
              {
                id: 'all-requests' as const,
                label: 'All Requests',
                count: totalRecordCount,
                icon: List,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = filters.viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onViewModeChange(tab.id)}
                className={cn(
                  'relative flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                  isActive ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="leave-view-mode-pill"
                    transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                    className="absolute inset-0 rounded-md bg-white shadow-xs ring-1 ring-slate-200/80"
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <Icon
                    className={cn(
                      'h-3.5 w-3.5 shrink-0',
                      isActive ? 'text-blue-600' : 'text-slate-400'
                    )}
                  />
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      'font-mono text-[11px] tabular-nums',
                      isActive ? 'text-slate-500' : 'text-slate-400'
                    )}
                  >
                    {tab.count}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 text-xs text-slate-500 sm:justify-end tabular-nums">
          <span>
            {filters.viewMode === 'by-employee' ? (
              <>
                <strong className="font-semibold text-slate-800">{employeeCount}</strong>{' '}
                {employeeCount === 1 ? 'employee' : 'employees'} ·{' '}
                <strong className="font-mono font-medium text-slate-700">
                  {filteredRecordCount}
                </strong>{' '}
                requests
              </>
            ) : (
              <>
                <strong className="font-mono font-semibold text-slate-800">
                  {filteredRecordCount}
                </strong>{' '}
                {filteredRecordCount === 1 ? 'request' : 'requests'} grouped by month
              </>
            )}
          </span>
        </div>
      </div>

      {/* Tier 2: Single Non-Wrapping Desktop Filter Row (zero orphan date picker!) */}
      <div className="px-4 py-3 sm:px-5">
        <div className="grid w-full grid-cols-2 gap-2 lg:flex lg:flex-nowrap lg:items-center">
          {/* Search */}
          <div className="relative col-span-2 lg:min-w-[200px] lg:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchRef}
              type="text"
              value={filters.search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search employee, handle, or team..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 transition-colors hover:border-slate-300 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            />
            {filters.search ? (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-400 sm:inline-block">
                /
              </kbd>
            )}
          </div>

          {/* Status */}
          <Select
            value={filters.status}
            onValueChange={(v) => onStatusChange(v as 'all' | LeaveStatus)}
          >
            <SelectTrigger
              aria-label="Filter by status"
              className={cn(
                'w-full text-xs font-medium lg:w-[138px] lg:shrink-0',
                filters.status !== 'all' && 'border-blue-300 bg-blue-50/70 text-blue-700'
              )}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="truncate">
                  <SelectValue placeholder="All Status" />
                </span>
              </div>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status ({statusCounts.total})</SelectItem>
              <SelectItem value="pending">Pending ({statusCounts.pending})</SelectItem>
              <SelectItem value="approved">Approved ({statusCounts.approved})</SelectItem>
              <SelectItem value="rejected">Rejected ({statusCounts.rejected})</SelectItem>
            </SelectContent>
          </Select>

          {/* Leave Type */}
          <Select
            value={filters.type}
            onValueChange={(v) => onTypeChange(v as 'all' | LeaveType)}
          >
            <SelectTrigger
              aria-label="Filter by leave type"
              className={cn(
                'w-full text-xs font-medium lg:w-[148px] lg:shrink-0',
                filters.type !== 'all' && 'border-blue-300 bg-blue-50/70 text-blue-700'
              )}
            >
              <SelectValue placeholder="All Types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              <SelectItem value="vacation">Vacation ({typeCounts.vacation})</SelectItem>
              <SelectItem value="sick">Sick Leave ({typeCounts.sick})</SelectItem>
              <SelectItem value="recovery">Recovery Holiday ({typeCounts.recovery})</SelectItem>
            </SelectContent>
          </Select>

          {/* Manager */}
          <Select value={filters.manager} onValueChange={onManagerChange}>
            <SelectTrigger
              aria-label="Filter by manager"
              className={cn(
                'w-full text-xs font-medium lg:w-[152px] lg:shrink-0',
                filters.manager !== 'all' && 'border-blue-300 bg-blue-50/70 text-blue-700'
              )}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="truncate">
                  <SelectValue placeholder="All Managers" />
                </span>
              </div>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Managers</SelectItem>
              {LEAVE_MANAGERS.map((m) => (
                <SelectItem key={m} value={m}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Line Manager */}
          <Select value={filters.lineManager} onValueChange={onLineManagerChange}>
            <SelectTrigger
              aria-label="Filter by line manager"
              className={cn(
                'w-full text-xs font-medium lg:w-[156px] lg:shrink-0',
                filters.lineManager !== 'all' && 'border-blue-300 bg-blue-50/70 text-blue-700'
              )}
            >
              <SelectValue placeholder="All Line Managers" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Line Managers</SelectItem>
              {LEAVE_LINE_MANAGERS.map((lm) => (
                <SelectItem key={lm} value={lm}>
                  {lm}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Date Range Popover */}
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                className={cn(
                  'col-span-2 h-9 w-full justify-start gap-1.5 px-3 text-xs font-medium lg:col-span-1 lg:w-auto lg:justify-center lg:shrink-0',
                  hasDateRange && 'border-blue-300 bg-blue-50/70 text-blue-700'
                )}
              >
                <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className={cn(hasDateRange && 'font-mono tabular-nums')}>
                  {dateLabel}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">Filter date range</span>
                  {hasDateRange && (
                    <button
                      type="button"
                      onClick={() => onDateRangeChange('', '')}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {DATE_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => onDateRangeChange(preset.start, preset.end)}
                      className={cn(
                        'rounded-md border px-2 py-1.5 text-left text-[11px] font-medium transition-colors cursor-pointer',
                        filters.startDate === preset.start && filters.endDate === preset.end
                          ? 'border-blue-300 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-slate-50/80 text-slate-600 hover:bg-slate-100'
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5">
                  <div>
                    <span className="mb-1 block text-[11px] text-slate-500">From</span>
                    <input
                      type="date"
                      value={filters.startDate}
                      onChange={(e) => onDateRangeChange(e.target.value, filters.endDate)}
                      className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 font-mono text-[11px] text-slate-800 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <span className="mb-1 block text-[11px] text-slate-500">To</span>
                    <input
                      type="date"
                      value={filters.endDate}
                      min={filters.startDate || undefined}
                      onChange={(e) => onDateRangeChange(filters.startDate, e.target.value)}
                      className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 font-mono text-[11px] text-slate-800 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>

        {/* Progressive-Disclosure Active Filter Strip */}
        {hasActiveFilters && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-slate-700 tabular-nums">
                {filteredRecordCount} matching {filteredRecordCount === 1 ? 'request' : 'requests'}
              </span>
              {filters.status !== 'all' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Status:{' '}
                    <strong className="font-medium text-slate-800 capitalize">
                      {filters.status}
                    </strong>
                  </span>
                </>
              )}
              {filters.type !== 'all' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Type:{' '}
                    <strong className="font-medium text-slate-800">
                      {getLeaveTypeLabel(filters.type)}
                    </strong>
                  </span>
                </>
              )}
              {filters.lowBalanceOnly && (
                <>
                  <span aria-hidden="true">·</span>
                  <strong className="font-medium text-red-700">Low balance (≤ 5d)</strong>
                </>
              )}
              {filters.manager !== 'all' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Manager: <strong className="font-medium text-slate-800">{filters.manager}</strong>
                  </span>
                </>
              )}
              {filters.lineManager !== 'all' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Line manager:{' '}
                    <strong className="font-medium text-slate-800">{filters.lineManager}</strong>
                  </span>
                </>
              )}
              {hasDateRange && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-slate-800">{dateLabel}</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center gap-1 font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset filters</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
