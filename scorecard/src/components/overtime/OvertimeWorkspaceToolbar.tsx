import { useEffect, useRef } from 'react';
import {
  Building2,
  CalendarClock,
  Columns3,
  Filter,
  Layers,
  List,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Button } from '@/src/components/ui/button';
import { Checkbox } from '@/src/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/src/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import { formatHours, getPayrollLabel } from '@/src/lib/overtimeUtils';
import { cn } from '@/src/lib/utils';
import type {
  OvertimeColumnVisibility,
  OvertimeFilters,
  OvertimeStatus,
  OvertimeViewMode,
  PayrollMonth,
} from '@/src/types/overtime';

interface OvertimeWorkspaceToolbarProps {
  filters: OvertimeFilters;
  dayGroupCount: number;
  filteredEntryCount: number;
  filteredTotalHours: number;
  statusCounts: { total: number; pending: number; approved: number; rejected: number };
  availableClients: string[];
  columns: OvertimeColumnVisibility;
  visibleColumnCount: number;
  hasActiveFilters: boolean;
  onViewModeChange: (mode: OvertimeViewMode) => void;
  onSearchChange: (val: string) => void;
  onStatusChange: (status: 'all' | OvertimeStatus) => void;
  onClientChange: (client: string) => void;
  onPayrollChange: (payroll: 'all' | PayrollMonth) => void;
  onToggleColumn: (col: keyof OvertimeColumnVisibility) => void;
  onResetFilters: () => void;
}

const COLUMN_OPTIONS: Array<{ key: keyof OvertimeColumnVisibility; label: string }> = [
  { key: 'employee', label: 'Employee' },
  { key: 'client', label: 'Client' },
  { key: 'ticketId', label: 'Ticket / Reference' },
  { key: 'hours', label: 'Hours & Time Block' },
  { key: 'payroll', label: 'Payroll Period' },
  { key: 'evidence', label: 'Evidence Type' },
  { key: 'status', label: 'Status' },
];

export function OvertimeWorkspaceToolbar({
  filters,
  dayGroupCount,
  filteredEntryCount,
  filteredTotalHours,
  statusCounts,
  availableClients,
  columns,
  visibleColumnCount,
  hasActiveFilters,
  onViewModeChange,
  onSearchChange,
  onStatusChange,
  onClientChange,
  onPayrollChange,
  onToggleColumn,
  onResetFilters,
}: OvertimeWorkspaceToolbarProps) {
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

  return (
    <div className="border-b border-slate-200/80 bg-white">
      {/* Tier 1: Spring View Mode Switcher (Grouped by Day vs All Entries) + Live Scope */}
      <div className="flex flex-col gap-2.5 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div
          role="tablist"
          aria-label="Overtime view mode"
          className="grid w-full grid-cols-2 rounded-lg border border-slate-200/90 bg-slate-100/80 p-1 sm:inline-flex sm:w-auto sm:items-center"
        >
          {(
            [
              {
                id: 'grouped-by-day' as const,
                label: 'Grouped by Day',
                count: dayGroupCount,
                icon: Layers,
              },
              {
                id: 'all-entries' as const,
                label: 'All Entries',
                count: filteredEntryCount,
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
                    layoutId="overtime-view-mode-pill"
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

        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 sm:justify-end tabular-nums">
          <span>
            <strong className="font-mono font-semibold text-slate-900">
              {formatHours(filteredTotalHours)}
            </strong>{' '}
            across{' '}
            <strong className="font-semibold text-slate-800">{filteredEntryCount}</strong>{' '}
            {filteredEntryCount === 1 ? 'block' : 'blocks'}
            {filters.viewMode === 'grouped-by-day' && (
              <>
                {' '}
                · <strong className="font-semibold text-slate-800">{dayGroupCount}</strong>{' '}
                {dayGroupCount === 1 ? 'day' : 'days'}
              </>
            )}
          </span>
        </div>
      </div>

      {/* Tier 2: Single Non-Wrapping Desktop Filter & Columns Row */}
      <div className="px-4 py-3 sm:px-5">
        <div className="grid w-full grid-cols-2 gap-2 lg:flex lg:flex-nowrap lg:items-center">
          {/* Search */}
          <div className="relative col-span-2 lg:min-w-[220px] lg:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchRef}
              type="text"
              value={filters.search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search client, ticket ID, or notes..."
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
            onValueChange={(v) => onStatusChange(v as 'all' | OvertimeStatus)}
          >
            <SelectTrigger
              aria-label="Filter by status"
              className={cn(
                'w-full text-xs font-medium lg:w-[144px] lg:shrink-0',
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

          {/* Client */}
          <Select value={filters.client} onValueChange={onClientChange}>
            <SelectTrigger
              aria-label="Filter by client"
              className={cn(
                'w-full text-xs font-medium lg:w-[140px] lg:shrink-0',
                filters.client !== 'all' && 'border-blue-300 bg-blue-50/70 text-blue-700'
              )}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="truncate">
                  <SelectValue placeholder="All Clients" />
                </span>
              </div>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Clients</SelectItem>
              {availableClients.map((client) => (
                <SelectItem key={client} value={client}>
                  {client}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Payroll */}
          <Select
            value={filters.payroll}
            onValueChange={(v) => onPayrollChange(v as 'all' | PayrollMonth)}
          >
            <SelectTrigger
              aria-label="Filter by payroll period"
              className={cn(
                'w-full text-xs font-medium lg:w-[144px] lg:shrink-0',
                filters.payroll !== 'all' && 'border-blue-300 bg-blue-50/70 text-blue-700'
              )}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <CalendarClock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="truncate">
                  <SelectValue placeholder="All Payroll" />
                </span>
              </div>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Payroll</SelectItem>
              <SelectItem value="same_month">Same month</SelectItem>
              <SelectItem value="next_month">Next month</SelectItem>
            </SelectContent>
          </Select>

          {/* Columns Visibility Popover */}
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                className="col-span-2 h-9 w-full justify-center gap-1.5 px-3 text-xs font-medium lg:col-span-1 lg:w-auto lg:shrink-0"
              >
                <Columns3 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="whitespace-nowrap">Columns</span>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  ({visibleColumnCount}/8)
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-56">
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-slate-900">Visible columns</div>
                <div className="space-y-2">
                  {COLUMN_OPTIONS.map((opt) => (
                    <label
                      key={opt.key}
                      className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-700 hover:text-slate-900"
                    >
                      <Checkbox
                        checked={columns[opt.key]}
                        onCheckedChange={() => onToggleColumn(opt.key)}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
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
                {filteredEntryCount} matching {filteredEntryCount === 1 ? 'entry' : 'entries'}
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
              {filters.client !== 'all' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Client:{' '}
                    <strong className="font-mono font-medium text-slate-800">
                      {filters.client}
                    </strong>
                  </span>
                </>
              )}
              {filters.payroll !== 'all' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Payroll:{' '}
                    <strong className="font-medium text-slate-800">
                      {getPayrollLabel(filters.payroll)}
                    </strong>
                  </span>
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
