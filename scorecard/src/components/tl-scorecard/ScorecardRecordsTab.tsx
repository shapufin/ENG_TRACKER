import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CalendarOff,
  Check,
  CheckCircle2,
  Clock3,
  Columns3,
  Download,
  FileText,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { ProgressRing } from '@/src/components/tl-scorecard/ScorecardMicroCharts';
import {
  ELEVATED_CARD_CLASS,
  IconWell,
  TINTED_HEADER_CLASS,
} from '@/src/components/tl-scorecard/ScorecardSectionPrimitives';
import { Button } from '@/src/components/ui/button';
import { Checkbox } from '@/src/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/src/components/ui/popover';
import { cn } from '@/src/lib/utils';
import type {
  QuickActionModalType,
  RecordCategory,
  RecordState,
  ScorecardMember,
  ScorecardRecord,
} from '@/src/types/tlScorecard';

interface ScorecardRecordsTabProps {
  activeCategory: RecordCategory;
  onCategoryChange: (cat: RecordCategory) => void;
  categoryCounts: Record<RecordCategory, number>;
  resolvedRatePct: number;
  filteredRecords: ScorecardRecord[];
  members: ScorecardMember[];
  search: string;
  onSearchChange: (v: string) => void;
  stateFilter: 'all' | RecordState;
  onStateFilterChange: (v: 'all' | RecordState) => void;
  memberFilter: string;
  onMemberFilterChange: (v: string) => void;
  dateFilter: string;
  onDateFilterChange: (v: string) => void;
  onToggleRecordComplete: (recordId: string) => void;
  onExportCsv: () => void;
  onOpenModal: (modal: QuickActionModalType) => void;
}

const CATEGORY_META: Array<{
  id: RecordCategory;
  label: string;
  ctaLabel: string;
  modal: QuickActionModalType;
  icon: typeof Users;
}> = [
  { id: 'meetings', label: 'Meetings', ctaLabel: 'Log meeting', modal: 'log_meeting', icon: Users },
  { id: 'idle_flags', label: 'Idle flags', ctaLabel: 'Flag idle risk', modal: 'flag_idle', icon: Clock3 },
  { id: 'absences', label: 'Absences', ctaLabel: 'Flag absence', modal: 'flag_absence', icon: CalendarOff },
  { id: 'reviews', label: 'Reviews', ctaLabel: 'Log review', modal: 'log_review', icon: FileText },
  { id: 'promotions', label: 'Promotions', ctaLabel: 'Nominate promotion', modal: 'nominate_promotion', icon: Award },
  { id: 'pips', label: 'PIPs', ctaLabel: 'Open PIP', modal: 'open_pip', icon: AlertTriangle },
];

export function ScorecardRecordsTab({
  activeCategory,
  onCategoryChange,
  categoryCounts,
  resolvedRatePct,
  filteredRecords,
  members,
  search,
  onSearchChange,
  stateFilter,
  onStateFilterChange,
  memberFilter,
  onMemberFilterChange,
  dateFilter,
  onDateFilterChange,
  onToggleRecordComplete,
  onExportCsv,
  onOpenModal,
}: ScorecardRecordsTabProps) {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [visibleCols, setVisibleCols] = useState({
    date: true,
    type: true,
    with: true,
    notes: true,
    state: true,
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const currentMeta =
    CATEGORY_META.find((c) => c.id === activeCategory) ?? CATEGORY_META[0];

  const activeMemberObj = useMemo(
    () => (memberFilter !== 'all' ? members.find((m) => m.id === memberFilter) ?? null : null),
    [memberFilter, members]
  );

  const visibleColCount = Object.values(visibleCols).filter(Boolean).length;

  const totalInCategory = categoryCounts[activeCategory];
  const liveNeedsAttention = filteredRecords.filter((r) => r.state === 'needs_attention').length;
  const liveCompleted = filteredRecords.filter((r) => r.state === 'completed').length;

  const isUnfiltered =
    !search && stateFilter === 'all' && memberFilter === 'all' && !dateFilter;
  const kpiNeedsAttention =
    isUnfiltered && activeCategory === 'meetings'
      ? Math.max(0, totalInCategory - liveCompleted)
      : liveNeedsAttention;
  const kpiCompleted =
    isUnfiltered && activeCategory === 'reviews'
      ? totalInCategory
      : liveCompleted;

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[216px_minmax(0,1fr)]">
      {/* ===================================================================== */}
      {/* SLIM ELEVATED LEFT CATEGORY RAIL (216px for 1280px laptop comfort)    */}
      {/* ===================================================================== */}
      <aside className={cn(ELEVATED_CARD_CLASS, 'overflow-hidden lg:sticky lg:top-4')}>
        <div className={cn(TINTED_HEADER_CLASS, 'px-3.5 py-2.5')}>
          <div className="text-xs font-semibold text-slate-900">Record categories</div>
        </div>

        <nav aria-label="Record categories" className="space-y-0.5 p-2">
          {CATEGORY_META.map((cat) => {
            const Icon = cat.icon;
            const isSelected = activeCategory === cat.id;
            const count = categoryCounts[cat.id];
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onCategoryChange(cat.id)}
                className={cn(
                  'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer',
                  isSelected
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-700 hover:bg-slate-100/90 hover:text-slate-900'
                )}
              >
                <span className="flex items-center gap-2 truncate">
                  <Icon
                    className={cn(
                      'h-3.5 w-3.5 shrink-0',
                      isSelected ? 'text-blue-300' : 'text-slate-400'
                    )}
                  />
                  <span className="truncate">{cat.label}</span>
                </span>
                <span
                  className={cn(
                    'font-mono text-[11px] font-semibold tabular-nums',
                    isSelected ? 'text-slate-200' : 'text-slate-400'
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Compact Resolved Rate Ring Footer */}
        <div className="flex items-center justify-between gap-2.5 border-t border-slate-200/80 bg-slate-50/85 px-3.5 py-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-800">Resolved rate</div>
            <div className="mt-0.5 text-[10px] text-slate-500">All 6 categories</div>
          </div>
          <ProgressRing
            percent={resolvedRatePct}
            size={40}
            strokeWidth={4}
            indicatorClass="stroke-blue-600"
            label={`${resolvedRatePct}%`}
            labelClass="text-[9px] font-bold text-slate-800"
          />
        </div>
      </aside>

      {/* ===================================================================== */}
      {/* RIGHT WORKSPACE: 3 COMPACT KPIS + LAPTOP-OPTIMIZED LEDGER             */}
      {/* ===================================================================== */}
      <div className="min-w-0 space-y-4">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <div className={cn(ELEVATED_CARD_CLASS, 'flex items-center justify-between gap-3 p-3.5')}>
            <div>
              <div className="text-xs font-semibold text-slate-600">
                Total {currentMeta.label.toLowerCase()}
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums leading-none">
                {totalInCategory}
              </div>
            </div>
            <IconWell tone="blue" className="h-8 w-8">
              <FileText className="h-4 w-4" />
            </IconWell>
          </div>

          <div className={cn(ELEVATED_CARD_CLASS, 'flex items-center justify-between gap-3 p-3.5')}>
            <div>
              <div className="text-xs font-semibold text-slate-600">Needs attention</div>
              <div
                className={cn(
                  'mt-1.5 font-mono text-2xl font-bold tabular-nums leading-none',
                  kpiNeedsAttention > 0 ? 'text-amber-700' : 'text-slate-900'
                )}
              >
                {kpiNeedsAttention}
              </div>
            </div>
            <IconWell tone={kpiNeedsAttention > 0 ? 'amber' : 'slate'} className="h-8 w-8">
              <Clock3 className="h-4 w-4" />
            </IconWell>
          </div>

          <div className={cn(ELEVATED_CARD_CLASS, 'flex items-center justify-between gap-3 p-3.5')}>
            <div>
              <div className="text-xs font-semibold text-slate-600">Completed</div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-emerald-700 tabular-nums leading-none">
                {kpiCompleted}
              </div>
            </div>
            <IconWell tone="emerald" className="h-8 w-8">
              <CheckCircle2 className="h-4 w-4" />
            </IconWell>
          </div>
        </div>

        {/* Compact Elevated Ledger Card */}
        <section className={cn(ELEVATED_CARD_CLASS, 'overflow-hidden')}>
          <div
            className={cn(
              TINTED_HEADER_CLASS,
              'flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between'
            )}
          >
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 className="text-xs font-semibold text-slate-900 sm:text-[13px]">
                {currentMeta.label} records
              </h2>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                Showing {filteredRecords.length} of {totalInCategory}
              </span>
              {activeMemberObj && (
                <span className="inline-flex items-center gap-1 border-l border-slate-300 pl-2.5 text-xs font-semibold text-blue-700">
                  <span>{activeMemberObj.name}</span>
                  <button
                    type="button"
                    onClick={() => onMemberFilterChange('all')}
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
                    aria-label="Clear member filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={onExportCsv}
                className="h-7 gap-1 bg-white text-xs shadow-2xs"
              >
                <Download className="h-3.5 w-3.5 text-slate-500" />
                <span>Export</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                size="xs"
                onClick={() => onOpenModal(currentMeta.modal)}
                className="h-7 gap-1 text-xs shadow-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{currentMeta.ctaLabel}</span>
              </Button>
            </div>
          </div>

          {/* Integrated Compact Filter Toolbar */}
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/75 bg-white px-4 py-2.5">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search records or members..."
                className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50/60 pl-8 pr-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-slate-200 bg-white px-1 font-mono text-[10px] text-slate-400">
                  /
                </kbd>
              )}
            </div>

            <div className="inline-flex items-center rounded-lg border border-slate-200/90 bg-slate-50/70 p-0.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'needs_attention', label: 'Attention' },
                  { id: 'completed', label: 'Done' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onStateFilterChange(opt.id)}
                  className={cn(
                    'rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                    stateFilter === opt.id
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="relative flex items-center">
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => onDateFilterChange(e.target.value)}
                aria-label="Filter by date"
                className="h-8 rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
              />
              {dateFilter && (
                <button
                  type="button"
                  onClick={() => onDateFilterChange('')}
                  aria-label="Clear date filter"
                  className="ml-1 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <Popover>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" size="xs" className="h-8 gap-1 px-2.5 text-xs">
                  <Columns3 className="h-3.5 w-3.5 text-slate-500" />
                  <span>{visibleColCount}/5</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-48 p-3">
                <div className="mb-2 text-xs font-semibold text-slate-700">Visible columns</div>
                <div className="space-y-2">
                  {(
                    [
                      ['date', 'Date'],
                      ['type', 'Type'],
                      ['with', 'With'],
                      ['notes', 'Notes'],
                      ['state', 'State'],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                    >
                      <Checkbox
                        checked={visibleCols[key]}
                        onCheckedChange={(checked) =>
                          setVisibleCols((prev) => ({ ...prev, [key]: Boolean(checked) }))
                        }
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {/* Laptop-Friendly Collision-Free Table */}
          <div className="overflow-x-auto bg-white">
            <table className="w-full min-w-[700px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50/75 text-[11px] font-semibold text-slate-500">
                  {visibleCols.date && <th className="w-[106px] py-2.5 pl-4 pr-2.5">Date</th>}
                  {visibleCols.type && <th className="w-[155px] px-2.5 py-2.5">Type</th>}
                  {visibleCols.with && <th className="w-[185px] px-2.5 py-2.5">With</th>}
                  {visibleCols.notes && <th className="px-2.5 py-2.5">Notes</th>}
                  {visibleCols.state && <th className="w-[116px] px-2.5 py-2.5">State</th>}
                  <th className="sticky right-0 w-[124px] bg-slate-50/95 py-2.5 pl-2.5 pr-4 text-right backdrop-blur-sm">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td
                      colSpan={visibleColCount + 1}
                      className="px-4 py-10 text-center text-slate-500"
                    >
                      <div className="mx-auto flex max-w-sm flex-col items-center gap-1.5">
                        <ShieldAlert className="h-5 w-5 text-slate-300" />
                        <div className="font-semibold text-slate-800">
                          No {currentMeta.label.toLowerCase()} records found
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {activeMemberObj || search || dateFilter || stateFilter !== 'all'
                            ? 'Clear your active filters to view all items.'
                            : `Log a new entry using "${currentMeta.ctaLabel}" above.`}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredRecords.map((rec) => {
                    const isCompleted = rec.state === 'completed';
                    const actionLabel = isCompleted
                      ? 'Reopen'
                      : rec.category === 'meetings'
                      ? 'Share notes'
                      : 'Resolve';

                    return (
                      <tr
                        key={rec.id}
                        className="group transition-colors hover:bg-slate-50/80"
                      >
                        {visibleCols.date && (
                          <td className="py-2.5 pl-4 pr-2.5 font-mono font-medium text-slate-700 tabular-nums whitespace-nowrap">
                            {rec.date}
                          </td>
                        )}

                        {visibleCols.type && (
                          <td className="px-2.5 py-2.5 font-medium text-slate-700 whitespace-nowrap">
                            {rec.typeLabel}
                          </td>
                        )}

                        {visibleCols.with && (
                          <td className="px-2.5 py-2.5 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200/80">
                                {rec.memberInitials}
                              </span>
                              <span className="font-semibold text-slate-900">
                                {rec.memberName}
                              </span>
                            </div>
                          </td>
                        )}

                        {visibleCols.notes && (
                          <td
                            className="max-w-[230px] truncate px-2.5 py-2.5 text-slate-500"
                            title={rec.notes}
                          >
                            {rec.notes}
                          </td>
                        )}

                        {visibleCols.state && (
                          <td className="px-2.5 py-2.5 whitespace-nowrap">
                            <span
                              className={cn(
                                'inline-flex items-center gap-1.5 text-xs font-semibold',
                                isCompleted ? 'text-emerald-700' : 'text-amber-700'
                              )}
                            >
                              {isCompleted ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              ) : (
                                <Clock3 className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span>{rec.stateLabel}</span>
                            </span>
                          </td>
                        )}

                        <td className="sticky right-0 bg-white py-2.5 pl-2.5 pr-4 text-right transition-colors group-hover:bg-slate-50/95">
                          <Button
                            type="button"
                            variant={isCompleted ? 'ghost' : 'outline'}
                            size="xs"
                            onClick={() => onToggleRecordComplete(rec.id)}
                            className={cn(
                              'h-7 gap-1 px-2 text-[11px] whitespace-nowrap',
                              isCompleted ? 'text-slate-500 hover:text-slate-900' : ''
                            )}
                          >
                            {isCompleted ? (
                              <RotateCcw className="h-3 w-3" />
                            ) : (
                              <Check className="h-3 w-3 text-emerald-600" />
                            )}
                            <span>{actionLabel}</span>
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
