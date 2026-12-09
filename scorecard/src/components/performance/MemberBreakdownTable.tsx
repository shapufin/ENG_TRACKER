import { useEffect, useRef } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Inbox,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/src/components/ui/tooltip';
import { formatResolutionHours, formatSlaPct } from '@/src/lib/performanceUtils';
import {
  SLA_BAR_CLASS,
  SLA_TARGET_PCT,
  SLA_TEXT_CLASS,
  slaBand,
} from '@/src/lib/slaBands';
import { cn } from '@/src/lib/utils';
import type { MemberPeriodMetrics, MemberSortKey, SortDirection } from '@/src/types/performance';

interface MemberBreakdownTableProps {
  rows: MemberPeriodMetrics[];
  totalMemberCount: number;
  withDataCount: number;
  search: string;
  scopeFilter: 'all' | 'with-data' | 'watch';
  sortKey: MemberSortKey;
  sortDirection: SortDirection;
  onSearchChange: (val: string) => void;
  onScopeFilterChange: (scope: 'all' | 'with-data' | 'watch') => void;
  onToggleSort: (key: MemberSortKey) => void;
  onOpenMember: (memberId: string) => void;
  onQuickImportMember: (memberId: string) => void;
}

function SortIcon({
  field,
  activeField,
  direction,
}: {
  field: MemberSortKey;
  activeField: MemberSortKey;
  direction: SortDirection;
}) {
  if (field !== activeField) return <ArrowUpDown className="h-3 w-3 text-slate-300" />;
  return direction === 'asc' ? (
    <ArrowUp className="h-3 w-3 text-blue-600" />
  ) : (
    <ArrowDown className="h-3 w-3 text-blue-600" />
  );
}

export function MemberBreakdownTable({
  rows,
  totalMemberCount,
  withDataCount,
  search,
  scopeFilter,
  sortKey,
  sortDirection,
  onSearchChange,
  onScopeFilterChange,
  onToggleSort,
  onOpenMember,
  onQuickImportMember,
}: MemberBreakdownTableProps) {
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

  const maxTickets = Math.max(1, ...rows.map((r) => r.tickets));
  const hasFilters = search.trim().length > 0 || scopeFilter !== 'all';

  return (
    <section
      aria-label="Member performance breakdown"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
    >
      {/* Integrated Toolbar (Single-Elevation — no nested cards!) */}
      <div className="flex flex-col gap-3 border-b border-slate-200/80 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Member Breakdown</h2>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {totalMemberCount} members · {withDataCount} with imported ticket data
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {/* Quick Scope Segmented Filter */}
          <div
            role="group"
            aria-label="Filter members"
            className="inline-flex items-center rounded-lg border border-slate-200/90 bg-slate-100/80 p-0.5 text-xs"
          >
            {(
              [
                { id: 'all' as const, label: 'All' },
                { id: 'with-data' as const, label: `With data (${withDataCount})` },
                { id: 'watch' as const, label: `SLA < ${SLA_TARGET_PCT}%` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onScopeFilterChange(opt.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer',
                  scopeFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchRef}
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search member or team..."
              className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-8 text-xs text-slate-900 placeholder:text-slate-400 transition-colors hover:border-slate-300 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            />
            {search ? (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:inline-block">
                /
              </kbd>
            )}
          </div>
        </div>
      </div>

      {/* Full-bleed Table */}
      {rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
            <Inbox className="h-5 w-5" />
          </div>
          <h3 className="mt-3 text-sm font-semibold text-slate-900">No matching members</h3>
          <p className="mt-1 text-xs text-slate-500">
            No team members match your active search or SLA filter.
          </p>
          {hasFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                onSearchChange('');
                onScopeFilterChange('all');
              }}
              className="mt-3 gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset filters</span>
            </Button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="px-4 py-2.5 sm:pl-5">
                  <button
                    type="button"
                    onClick={() => onToggleSort('name')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Member</span>
                    <SortIcon field="name" activeField={sortKey} direction={sortDirection} />
                  </button>
                </th>
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleSort('tickets')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Tickets</span>
                    <SortIcon field="tickets" activeField={sortKey} direction={sortDirection} />
                  </button>
                </th>
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleSort('avgResolution')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                  >
                    <span>Avg resolution</span>
                    <SortIcon
                      field="avgResolution"
                      activeField={sortKey}
                      direction={sortDirection}
                    />
                  </button>
                </th>
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleSort('slaPct')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                  >
                    <span>SLA %</span>
                    <SortIcon field="slaPct" activeField={sortKey} direction={sortDirection} />
                  </button>
                </th>
                <th className="px-3 py-2.5">Fields</th>
                <th className="sticky right-0 bg-slate-50/95 px-4 py-2.5 text-right sm:pr-5">
                  <span>Performance</span>
                </th>
              </tr>
            </thead>

            <tbody>
              {rows.map((row) => {
                const { member } = row;
                const volRatio = row.tickets / maxTickets;
                const slaVal = row.slaPct;
                const band = slaBand(slaVal);
                const slaTextClass = SLA_TEXT_CLASS[band];
                const slaBarClass = SLA_BAR_CLASS[band];

                return (
                  <tr
                    key={member.id}
                    onClick={() => onOpenMember(member.id)}
                    className="group cursor-pointer border-b border-slate-100 bg-white transition-colors duration-150 last:border-b-0 hover:bg-slate-50/90"
                  >
                    {/* Member Identity */}
                    <td className="px-4 py-3 sm:pl-5">
                      <div className="flex items-center gap-3 min-w-[200px]">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/80">
                          {member.initials}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-slate-900 group-hover:text-blue-700">
                            {member.name}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                            <span className="font-mono font-medium text-slate-600">
                              {member.team}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{member.role}</span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Tickets + subtle volume bar */}
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="w-28">
                        <div className="flex items-baseline justify-between gap-2 tabular-nums">
                          <span className="font-mono text-xs font-bold text-slate-900">
                            {row.tickets}
                          </span>
                          {row.hasData && (
                            <span className="text-[11px] text-slate-400">
                              {row.closedTickets} closed
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full origin-left rounded-full bg-blue-600/80 transition-transform duration-300"
                            style={{ transform: `scaleX(${volRatio})` }}
                          />
                        </div>
                      </div>
                    </td>

                    {/* Avg Resolution + P50 */}
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                      <div className="font-mono text-xs font-semibold text-slate-900">
                        {formatResolutionHours(row.avgResolutionHours)}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                        {row.medianP50Hours !== null
                          ? `P50 ${formatResolutionHours(row.medianP50Hours)}`
                          : 'No resolved tickets'}
                      </div>
                    </td>

                    {/* SLA % */}
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="w-24">
                        <div className="flex items-baseline justify-between gap-1 tabular-nums">
                          <span className={cn('font-mono text-xs font-bold', slaTextClass)}>
                            {formatSlaPct(slaVal)}
                          </span>
                          {row.slaBreachedCount > 0 && (
                            <span className="font-mono text-[10px] text-red-600">
                              {row.slaBreachedCount} miss
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={cn('h-full origin-left rounded-full', slaBarClass)}
                            style={{ transform: `scaleX(${(slaVal ?? 0) / 100})` }}
                          />
                        </div>
                      </div>
                    </td>

                    {/* Discovered Fields (unboxed clean monospace + tooltip) */}
                    <td className="px-3 py-3 whitespace-nowrap">
                      {row.fieldCount > 0 ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span
                              onClick={(e) => e.stopPropagation()}
                              className="cursor-help font-mono text-xs text-slate-600 underline decoration-slate-300 decoration-dotted underline-offset-2"
                            >
                              {row.fieldCount} cols
                            </span>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs">
                            Discovered columns: {member.discoveredFields.join(', ')}
                          </TooltipContent>
                        </Tooltip>
                      ) : (
                        <span className="text-xs text-slate-400">No fields</span>
                      )}
                    </td>

                    {/* Sticky Right CTA (replaces tiny inline eye icon!) */}
                    <td
                      className="sticky right-0 bg-white px-4 py-3 text-right transition-colors group-hover:bg-slate-50/95 sm:pr-5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {!row.hasData && (
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => onQuickImportMember(member.id)}
                            className="h-7 gap-1 text-[11px]"
                          >
                            <Upload className="h-3 w-3 text-slate-500" />
                            <span>Import</span>
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => onOpenMember(member.id)}
                          className="h-8 gap-1 text-xs"
                        >
                          <span>View profile</span>
                          <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-slate-50/40 px-4 py-3 text-xs text-slate-500 sm:px-5 tabular-nums">
        <span>
          Showing <strong className="font-semibold text-slate-800">{rows.length}</strong> of{' '}
          <strong className="font-semibold text-slate-800">{totalMemberCount}</strong> members
        </span>
        <span className="text-[11px] text-slate-400">
          Click any row to open individual 12-month performance &amp; ticket records
        </span>
      </div>
    </section>
  );
}
