import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Inbox,
  List,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { copyText } from '@/src/lib/copyText';
import { isActivationKey } from '@/src/lib/keyboardNav';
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
  formatResolutionHours,
  getMonthLabel,
  getTicketPriorityLabel,
  getTicketStatusLabel,
} from '@/src/lib/performanceUtils';
import { cn } from '@/src/lib/utils';
import type {
  PerformanceDocument,
  SlaOutcome,
  SortDirection,
  TicketFilters,
  TicketPriority,
  TicketRecord,
  TicketSortKey,
  TicketStatus,
} from '@/src/types/performance';

interface TicketRecordsWorkspaceProps {
  tickets: TicketRecord[];
  totalFilteredCount: number;
  documents: PerformanceDocument[];
  filters: TicketFilters;
  filterOptions: {
    categories: string[];
    assignees: string[];
    requesters: string[];
  };
  hasActiveFilters: boolean;
  page: number;
  pageSize: number;
  totalPages: number;
  sortKey: TicketSortKey;
  sortDirection: SortDirection;
  onUpdateFilter: <K extends keyof TicketFilters>(key: K, val: TicketFilters[K]) => void;
  onResetFilters: () => void;
  onToggleSort: (key: TicketSortKey) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onInspectTicket: (ticket: TicketRecord) => void;
  onExportFilteredTickets: () => void;
  onDownloadDocument: (doc: PerformanceDocument) => void;
  onDeleteDocument: (docId: string) => void;
  onOpenImport: () => void;
}

function SortIcon({
  field,
  activeField,
  direction,
}: {
  field: TicketSortKey;
  activeField: TicketSortKey;
  direction: SortDirection;
}) {
  if (field !== activeField) return <ArrowUpDown className="h-3 w-3 text-slate-300" />;
  return direction === 'asc' ? (
    <ArrowUp className="h-3 w-3 text-blue-600" />
  ) : (
    <ArrowDown className="h-3 w-3 text-blue-600" />
  );
}

function PriorityText({ priority }: { priority: TicketPriority }) {
  const cls =
    priority === 'critical'
      ? 'font-semibold text-red-700'
      : priority === 'high'
      ? 'font-semibold text-amber-700'
      : priority === 'medium'
      ? 'font-medium text-blue-700'
      : 'text-slate-500';
  return <span className={cn('text-xs whitespace-nowrap', cls)}>{getTicketPriorityLabel(priority)}</span>;
}

function SlaText({ sla }: { sla: SlaOutcome }) {
  if (sla === 'met') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
        <span>Met</span>
      </span>
    );
  }
  if (sla === 'breached') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 whitespace-nowrap">
        <XCircle className="h-3.5 w-3.5 text-red-600 shrink-0" />
        <span>Breached</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 whitespace-nowrap">
      <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
      <span>Pending</span>
    </span>
  );
}

export function TicketRecordsWorkspace({
  tickets,
  totalFilteredCount,
  documents,
  filters,
  filterOptions,
  hasActiveFilters,
  page,
  pageSize,
  totalPages,
  sortKey,
  sortDirection,
  onUpdateFilter,
  onResetFilters,
  onToggleSort,
  onPageChange,
  onPageSizeChange,
  onInspectTicket,
  onExportFilteredTickets,
  onDownloadDocument,
  onDeleteDocument,
  onOpenImport,
}: TicketRecordsWorkspaceProps) {
  const [subTab, setSubTab] = useState<'records' | 'documents'>('records');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (e.key === '/' && !isTyping && subTab === 'records') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [subTab]);

  const extraFilterCount =
    (filters.assignee !== 'all' ? 1 : 0) + (filters.requester !== 'all' ? 1 : 0);

  const handleCopyId = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    void copyText(id).then((ok) =>
      ok ? toast.success(`Copied ${id}`) : toast.error('Could not copy to clipboard')
    );
  };

  const rangeStart = totalFilteredCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(totalFilteredCount, page * pageSize);

  return (
    <section
      aria-label="Ticket records and documents"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
    >
      {/* Tier 1: Unified Ticket Records / Documents Tab Header */}
      <div className="flex flex-col gap-2.5 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div
          role="tablist"
          aria-label="Member records section"
          className="inline-flex items-center rounded-lg border border-slate-200/90 bg-slate-100/80 p-1"
        >
          {(
            [
              { id: 'records' as const, label: 'Ticket Records', count: totalFilteredCount, icon: List },
              { id: 'documents' as const, label: 'Documents', count: documents.length, icon: FileText },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setSubTab(tab.id)}
                className={cn(
                  'relative flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                  isActive ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="member-records-tab-pill"
                    transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                    className="absolute inset-0 rounded-md bg-white shadow-xs ring-1 ring-slate-200/80"
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <Icon
                    className={cn('h-3.5 w-3.5', isActive ? 'text-blue-600' : 'text-slate-400')}
                  />
                  <span>{tab.label}</span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {tab.count}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'records' && totalFilteredCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onExportFilteredTickets}
              className="h-8 gap-1.5 text-xs"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              <span>Export rows</span>
            </Button>
          )}
          {subTab === 'documents' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenImport}
              className="h-8 gap-1.5 text-xs"
            >
              <Upload className="h-3.5 w-3.5 text-slate-500" />
              <span>Import CSV</span>
            </Button>
          )}
        </div>
      </div>

      {subTab === 'records' ? (
        <>
          {/* Tier 2: Single Non-Wrapping Filter Row */}
          <div className="border-b border-slate-200/80 px-4 py-3 sm:px-5">
            <div className="grid w-full grid-cols-2 gap-2 lg:flex lg:flex-nowrap lg:items-center">
              <div className="relative col-span-2 lg:min-w-[200px] lg:flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchRef}
                  type="text"
                  value={filters.search}
                  onChange={(e) => onUpdateFilter('search', e.target.value)}
                  placeholder="Search ticket ID, title, or requester..."
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 transition-colors hover:border-slate-300 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
                {filters.search ? (
                  <button
                    type="button"
                    onClick={() => onUpdateFilter('search', '')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:inline-block">
                    /
                  </kbd>
                )}
              </div>

              <Select
                value={filters.status}
                onValueChange={(v) => onUpdateFilter('status', v as 'all' | TicketStatus)}
              >
                <SelectTrigger
                  aria-label="Filter ticket status"
                  className={cn(
                    'w-full text-xs font-medium lg:w-[126px] lg:shrink-0',
                    filters.status !== 'all' && 'border-blue-300 bg-blue-50/70 text-blue-700'
                  )}
                >
                  <SelectValue placeholder="All status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All status</SelectItem>
                  <SelectItem value="open">Open</SelectItem>
                  <SelectItem value="closed">Closed</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={filters.priority}
                onValueChange={(v) => onUpdateFilter('priority', v as 'all' | TicketPriority)}
              >
                <SelectTrigger
                  aria-label="Filter priority"
                  className={cn(
                    'w-full text-xs font-medium lg:w-[128px] lg:shrink-0',
                    filters.priority !== 'all' && 'border-blue-300 bg-blue-50/70 text-blue-700'
                  )}
                >
                  <SelectValue placeholder="All priority" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All priority</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="low">Low</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={filters.category}
                onValueChange={(v) => onUpdateFilter('category', v)}
              >
                <SelectTrigger
                  aria-label="Filter category"
                  className={cn(
                    'w-full text-xs font-medium lg:w-[154px] lg:shrink-0',
                    filters.category !== 'all' && 'border-blue-300 bg-blue-50/70 text-blue-700'
                  )}
                >
                  <SelectValue placeholder="All category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All category</SelectItem>
                  {filterOptions.categories.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={filters.sla}
                onValueChange={(v) => onUpdateFilter('sla', v as 'all' | SlaOutcome)}
              >
                <SelectTrigger
                  aria-label="Filter SLA"
                  className={cn(
                    'w-full text-xs font-medium lg:w-[118px] lg:shrink-0',
                    filters.sla !== 'all' && 'border-blue-300 bg-blue-50/70 text-blue-700'
                  )}
                >
                  <SelectValue placeholder="All SLA" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All SLA</SelectItem>
                  <SelectItem value="met">SLA Met</SelectItem>
                  <SelectItem value="breached">Breached</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                </SelectContent>
              </Select>

              {/* Assignee + Requester neatly tucked into More Filters Popover */}
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className={cn(
                      'col-span-2 h-9 w-full justify-center gap-1.5 px-3 text-xs font-medium lg:col-span-1 lg:w-auto lg:shrink-0',
                      extraFilterCount > 0 && 'border-blue-300 bg-blue-50/70 text-blue-700'
                    )}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span>People</span>
                    {extraFilterCount > 0 && (
                      <span className="font-mono text-[11px]">({extraFilterCount})</span>
                    )}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-64">
                  <div className="space-y-3">
                    <div className="text-xs font-semibold text-slate-900">Filter by people</div>
                    <div>
                      <span className="mb-1 block text-[11px] text-slate-500">Assignee</span>
                      <Select
                        value={filters.assignee}
                        onValueChange={(v) => onUpdateFilter('assignee', v)}
                      >
                        <SelectTrigger className="w-full text-xs">
                          <SelectValue placeholder="All assignee" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All assignee</SelectItem>
                          {filterOptions.assignees.map((a) => (
                            <SelectItem key={a} value={a}>
                              {a}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <span className="mb-1 block text-[11px] text-slate-500">Requester</span>
                      <Select
                        value={filters.requester}
                        onValueChange={(v) => onUpdateFilter('requester', v)}
                      >
                        <SelectTrigger className="w-full text-xs">
                          <SelectValue placeholder="All requester" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All requester</SelectItem>
                          {filterOptions.requesters.map((r) => (
                            <SelectItem key={r} value={r}>
                              {r}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
            </div>

            {hasActiveFilters && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
                <span className="tabular-nums">
                  Showing <strong className="font-semibold text-slate-800">{totalFilteredCount}</strong>{' '}
                  matching {totalFilteredCount === 1 ? 'ticket' : 'tickets'}
                </span>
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

          {/* Ticket Table */}
          {tickets.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
                <Inbox className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-sm font-semibold text-slate-900">
                {hasActiveFilters ? 'No matching tickets' : 'No ticket records for this period'}
              </h3>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                {hasActiveFilters
                  ? 'Clear or adjust one of your status, priority, category, or SLA filters.'
                  : 'Import a ServiceNow CSV batch for this member to populate metrics and records.'}
              </p>
              <div className="mt-4 flex items-center gap-2">
                {hasActiveFilters ? (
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
                ) : (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={onOpenImport}
                    className="gap-1.5"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Import for member</span>
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1040px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                      <th className="px-4 py-2.5 sm:pl-5">
                        <button
                          type="button"
                          onClick={() => onToggleSort('ticketId')}
                          className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                        >
                          <span>Ticket ID</span>
                          <SortIcon
                            field="ticketId"
                            activeField={sortKey}
                            direction={sortDirection}
                          />
                        </button>
                      </th>
                      <th className="px-3 py-2.5">Title</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => onToggleSort('priority')}
                          className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                        >
                          <span>Priority</span>
                          <SortIcon
                            field="priority"
                            activeField={sortKey}
                            direction={sortDirection}
                          />
                        </button>
                      </th>
                      <th className="px-3 py-2.5">Category</th>
                      <th className="px-3 py-2.5">Requester</th>
                      <th className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => onToggleSort('created')}
                          className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                        >
                          <span>Created</span>
                          <SortIcon
                            field="created"
                            activeField={sortKey}
                            direction={sortDirection}
                          />
                        </button>
                      </th>
                      <th className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => onToggleSort('resolutionHours')}
                          className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                        >
                          <span>Resolution</span>
                          <SortIcon
                            field="resolutionHours"
                            activeField={sortKey}
                            direction={sortDirection}
                          />
                        </button>
                      </th>
                      <th className="sticky right-0 bg-slate-50/95 px-4 py-2.5 text-right sm:pr-5">
                        <button
                          type="button"
                          onClick={() => onToggleSort('sla')}
                          className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                        >
                          <span>SLA</span>
                          <SortIcon field="sla" activeField={sortKey} direction={sortDirection} />
                        </button>
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {tickets.map((t) => (
                      <tr
                        key={t.id}
                        tabIndex={0}
                        onClick={() => onInspectTicket(t)}
                        onKeyDown={(e) => {
                          // Only the row itself; Enter on the inner Copy button must not open the ticket.
                          if (e.target === e.currentTarget && isActivationKey(e.key)) {
                            e.preventDefault();
                            onInspectTicket(t);
                          }
                        }}
                        className="group cursor-pointer border-b border-slate-100 bg-white transition-colors last:border-b-0 hover:bg-slate-50/90"
                      >
                        <td className="px-4 py-3 whitespace-nowrap sm:pl-5">
                          <div className="inline-flex items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-slate-800">
                              {t.ticketId}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => handleCopyId(e, t.ticketId)}
                              aria-label={`Copy ${t.ticketId}`}
                              className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-300 opacity-0 transition-all hover:bg-slate-100 hover:text-slate-700 group-hover:opacity-100 cursor-pointer"
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                        <td className="max-w-[260px] px-3 py-3">
                          <div className="truncate text-xs font-medium text-slate-900">
                            {t.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            Assignee: {t.assignee}
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={cn(
                              'text-xs font-medium',
                              t.status === 'closed'
                                ? 'text-slate-700'
                                : t.status === 'open'
                                ? 'text-blue-700'
                                : 'text-slate-400'
                            )}
                          >
                            {getTicketStatusLabel(t.status)}
                          </span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <PriorityText priority={t.priority} />
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-xs text-slate-600">
                          {t.category}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-xs text-slate-600">
                          {t.requester}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap font-mono text-[11px] text-slate-500 tabular-nums">
                          <div>{t.createdAt}</div>
                          {t.resolvedAt && (
                            <div className="text-[10px] text-slate-400">→ {t.resolvedAt.slice(5)}</div>
                          )}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap font-mono text-xs font-semibold text-slate-900 tabular-nums">
                          <div>{formatResolutionHours(t.resolutionHours)}</div>
                          <div className="text-[10px] font-normal text-slate-400">
                            Target {t.slaTargetHours}h
                          </div>
                        </td>
                        <td className="sticky right-0 bg-white px-4 py-3 text-right transition-colors group-hover:bg-slate-50/95 sm:pr-5">
                          <SlaText sla={t.sla} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Clean Pagination Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 bg-slate-50/40 px-4 py-3 text-xs text-slate-500 sm:px-5 tabular-nums">
                <div>
                  Showing{' '}
                  <strong className="font-mono font-semibold text-slate-800">
                    {rangeStart}–{rangeEnd}
                  </strong>{' '}
                  of{' '}
                  <strong className="font-mono font-semibold text-slate-800">
                    {totalFilteredCount}
                  </strong>{' '}
                  {totalFilteredCount === 1 ? 'result' : 'results'}
                </div>

                <div className="flex items-center gap-2">
                  <Select
                    value={String(pageSize)}
                    onValueChange={(v) => onPageSizeChange(Number(v))}
                  >
                    <SelectTrigger aria-label="Rows per page" className="h-8 w-[104px] text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="10">10 / page</SelectItem>
                      <SelectItem value="25">25 / page</SelectItem>
                      <SelectItem value="50">50 / page</SelectItem>
                    </SelectContent>
                  </Select>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => onPageChange(page - 1)}
                      aria-label="Previous page"
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="px-2 font-mono text-xs text-slate-700">
                      {page} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => onPageChange(page + 1)}
                      aria-label="Next page"
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </>
      ) : (
        /* Integrated Member Documents Tab */
        <div>
          {documents.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
                <FileText className="h-5 w-5" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-slate-900">
                No documents added for this period
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Upload or import a CSV batch for this member to archive source spreadsheets here.
              </p>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={onOpenImport}
                className="mt-4 gap-1.5"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import CSV</span>
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {documents.map((doc) => (
                <div
                  key={doc.id}
                  className="flex flex-col gap-2 px-4 py-3 transition-colors hover:bg-slate-50/80 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
                      <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate font-mono text-xs font-semibold text-slate-900">
                        {doc.fileName}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500 tabular-nums">
                        <span>{getMonthLabel(doc.monthKey)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{doc.rowCount} tickets</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{doc.sizeLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>Uploaded {doc.uploadedAt}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => onDownloadDocument(doc)}
                      className="h-7 gap-1 text-xs"
                    >
                      <Download className="h-3.5 w-3.5 text-slate-500" />
                      <span>Download</span>
                    </Button>
                    <button
                      type="button"
                      onClick={() => onDeleteDocument(doc.id)}
                      aria-label={`Remove ${doc.fileName}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
