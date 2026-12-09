import {
  BarChart3,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FolderKanban,
  HelpCircle,
  LayoutGrid,
  ListChecks,
  Users,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Button } from '@/src/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/src/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/src/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import { SCORECARD_MONTHS } from '@/src/hooks/useTlScorecard';
import { cn } from '@/src/lib/utils';
import { nextIndex } from '@/src/lib/keyboardNav';
import type { ScorecardTab } from '@/src/types/tlScorecard';

interface TlScorecardHeaderProps {
  activeTab: ScorecardTab;
  selectedMonth: string;
  selectedYear: string;
  teamSize: number;
  totalRecords: number;
  hrbpMeetingCount: number;
  onTabChange: (tab: ScorecardTab) => void;
  onMonthChange: (month: string) => void;
  onYearChange: (year: string) => void;
  onExportCsv: (scope: 'summary' | 'records' | 'partnership') => void;
  onOpenVisualize: () => void;
}

const SUBTITLES: Record<ScorecardTab, string> = {
  overview: 'Approvals, cadence compliance, risk radar, and 2026 EPR execution',
  team: 'Direct reports leave, EPR milestones, 1-on-1 cadence, governance, and pay',
  records: 'Activity ledger, shared notes compliance, and governance audit trail',
  partnership: 'HRBP cadence sessions, EPR milestones, and year-end alignment',
};

export function TlScorecardHeader({
  activeTab,
  selectedMonth,
  selectedYear,
  teamSize,
  totalRecords,
  hrbpMeetingCount,
  onTabChange,
  onMonthChange,
  onYearChange,
  onExportCsv,
  onOpenVisualize,
}: TlScorecardHeaderProps) {
  const tabs: Array<{
    id: ScorecardTab;
    label: string;
    count?: number;
    icon: typeof LayoutGrid;
  }> = [
    { id: 'overview', label: 'Overview', icon: LayoutGrid },
    { id: 'team', label: 'Team', count: teamSize, icon: Users },
    { id: 'records', label: 'Records', count: totalRecords, icon: ListChecks },
    { id: 'partnership', label: 'Partnership log', count: hrbpMeetingCount, icon: FolderKanban },
  ];

  return (
    <header className="border-b border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
      <div className="mx-auto max-w-[1360px] px-4 pt-3.5 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 pb-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-[22px]">
                TL Scorecard
              </h1>
              <span className="font-mono text-xs font-semibold text-emerald-700 whitespace-nowrap">
                {selectedMonth} {selectedYear} · Q4 Active
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {SUBTITLES[activeTab]} ·{' '}
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {teamSize} direct reports
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div className="flex items-center gap-1 rounded-lg border border-slate-200/85 bg-slate-50/90 p-0.5">
              {activeTab !== 'partnership' && (
                <Select value={selectedMonth} onValueChange={onMonthChange} disabled>
                  <SelectTrigger
                    aria-label="Select month"
                    className="h-7 w-[114px] border-0 bg-white px-2.5 text-xs font-medium shadow-2xs"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SCORECARD_MONTHS.map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              <Select value={selectedYear} onValueChange={onYearChange} disabled>
                <SelectTrigger
                  aria-label="Select year"
                  className="h-7 w-[74px] border-0 bg-white px-2 font-mono text-xs font-medium shadow-2xs"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="2026">2026</SelectItem>
                  <SelectItem value="2025">2025</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Scorecard methodology"
                  className="h-8 w-8 shrink-0"
                >
                  <HelpCircle className="h-3.5 w-3.5 text-slate-500" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80">
                <div className="space-y-2.5 text-xs">
                  <div className="font-semibold text-slate-900">TL Scorecard Methodology</div>
                  <p className="text-slate-500 leading-relaxed">
                    Approval Engagement (0–10) is computed automatically from four weighted signals:
                  </p>
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-1 font-mono text-[11px]">
                    <div className="flex justify-between py-1.5">
                      <span className="font-sans text-slate-600">On-time decisions (≤ 2d)</span>
                      <span className="font-semibold text-slate-900">40%</span>
                    </div>
                    <div className="flex justify-between py-1.5">
                      <span className="font-sans text-slate-600">Approval rate</span>
                      <span className="font-semibold text-slate-900">20%</span>
                    </div>
                    <div className="flex justify-between py-1.5">
                      <span className="font-sans text-slate-600">Response speed</span>
                      <span className="font-semibold text-slate-900">20%</span>
                    </div>
                    <div className="flex justify-between py-1.5">
                      <span className="font-sans text-slate-600">Cadence consistency</span>
                      <span className="font-semibold text-slate-900">20%</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Annual benchmarks: 100% 1:1 compliance · ≥ 26 manager syncs · ≥ 12 management
                    reviews · 0 escalations.
                  </p>
                </div>
              </PopoverContent>
            </Popover>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 px-2.5 text-xs whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5 text-slate-500" />
                  <span>Export</span>
                  <ChevronDown className="h-3 w-3 text-slate-400" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>Export CSV</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => onExportCsv('summary')} className="gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-slate-500" />
                  <span>Team scorecard summary</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onExportCsv('records')} className="gap-2">
                  <ListChecks className="h-4 w-4 text-slate-500" />
                  <span>All activity records</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onExportCsv('partnership')} className="gap-2">
                  <FolderKanban className="h-4 w-4 text-slate-500" />
                  <span>HRBP partnership log</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={onOpenVisualize}
              className="h-8 gap-1.5 px-3 text-xs whitespace-nowrap shrink-0 shadow-xs"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Visualize</span>
            </Button>
          </div>
        </div>

        <nav
          role="tablist"
          aria-label="TL Scorecard sections"
          className="-mb-px flex items-center gap-1.5 overflow-x-auto border-t border-slate-100"
          onKeyDown={(e) => {
            const current = tabs.findIndex((t) => t.id === activeTab);
            const next = nextIndex(current, e.key, tabs.length);
            if (next === null) return;
            e.preventDefault();
            onTabChange(tabs[next].id);
            e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
          }}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                onClick={() => onTabChange(tab.id)}
                className={cn(
                  'relative inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                  isActive ? 'text-blue-700' : 'text-slate-500 hover:text-slate-900'
                )}
              >
                <Icon
                  className={cn(
                    'h-3.5 w-3.5 shrink-0',
                    isActive ? 'text-blue-600' : 'text-slate-400'
                  )}
                />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={cn(
                      'font-mono text-[11px] tabular-nums',
                      isActive ? 'text-blue-600' : 'text-slate-400'
                    )}
                  >
                    {tab.count}
                  </span>
                )}
                {isActive && (
                  <motion.span
                    layoutId="tl-scorecard-nav-underline"
                    transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                    className="absolute inset-x-0 bottom-0 h-[2.5px] rounded-t-full bg-blue-600"
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
