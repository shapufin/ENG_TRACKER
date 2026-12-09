import {
  Calendar,
  ChevronDown,
  Download,
  FileJson,
  FileSpreadsheet,
  Plus,
} from 'lucide-react';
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
import { formatOvertimeDate } from '@/src/lib/overtimeUtils';
import { cn } from '@/src/lib/utils';

interface OvertimeHeaderProps {
  startDate: string;
  endDate: string;
  entryCount: number;
  onDateRangeChange: (start: string, end: string) => void;
  onExport: (format: 'csv' | 'json', scope: 'filtered' | 'all') => void;
  onOpenAddModal: () => void;
}

const PERIOD_PRESETS = [
  { label: 'Current Month (Nov)', start: '2026-11-01', end: '2026-11-30' },
  { label: 'Previous Month (Oct)', start: '2026-10-01', end: '2026-10-31' },
  { label: 'Q4 2026 (Oct–Dec)', start: '2026-10-01', end: '2026-12-31' },
  { label: 'Full Year 2026', start: '2026-01-01', end: '2026-12-31' },
];

export function OvertimeHeader({
  startDate,
  endDate,
  entryCount,
  onDateRangeChange,
  onExport,
  onOpenAddModal,
}: OvertimeHeaderProps) {
  const periodLabel =
    startDate && endDate
      ? `${formatOvertimeDate(startDate)} – ${formatOvertimeDate(endDate)}`
      : 'All dates';

  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[26px]">
          Overtime
        </h1>
        <p className="mt-1 text-sm text-slate-500 tabular-nums">
          Showing <span className="font-mono text-xs text-slate-700">{startDate || 'all'}</span> to{' '}
          <span className="font-mono text-xs text-slate-700">{endDate || 'present'}</span>
          <span className="mx-1.5 text-slate-300" aria-hidden="true">
            ·
          </span>
          <span>
            {entryCount} {entryCount === 1 ? 'logged block' : 'logged blocks'}
          </span>
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {/* Consolidated Date Range + Quick Period Popover */}
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="default"
              className="gap-1.5 font-normal whitespace-nowrap shrink-0"
            >
              <Calendar className="h-4 w-4 text-slate-500 shrink-0" />
              <span className="font-mono text-xs font-medium text-slate-800 tabular-nums">
                {periodLabel}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-72">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">Reporting period</span>
                {(startDate !== '2026-11-01' || endDate !== '2026-11-30') && (
                  <button
                    type="button"
                    onClick={() => onDateRangeChange('2026-11-01', '2026-11-30')}
                    className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    Current month
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-1.5">
                {PERIOD_PRESETS.map((preset) => {
                  const isActive = startDate === preset.start && endDate === preset.end;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => onDateRangeChange(preset.start, preset.end)}
                      className={cn(
                        'rounded-md border px-2.5 py-1.5 text-left text-xs font-medium transition-colors cursor-pointer',
                        isActive
                          ? 'border-blue-300 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100'
                      )}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5">
                <div>
                  <span className="mb-1 block text-[11px] text-slate-500">From</span>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => onDateRangeChange(e.target.value, endDate)}
                    className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 font-mono text-[11px] text-slate-800 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <span className="mb-1 block text-[11px] text-slate-500">To</span>
                  <input
                    type="date"
                    value={endDate}
                    min={startDate || undefined}
                    onChange={(e) => onDateRangeChange(startDate, e.target.value)}
                    className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 font-mono text-[11px] text-slate-800 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </PopoverContent>
        </Popover>

        {/* Consolidated Export Menu (replaces 2 separate CSV & JSON buttons in toolbar) */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="default"
              className="gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4 text-slate-500" />
              <span>Export</span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>Filtered period</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => onExport('csv', 'filtered')} className="gap-2">
              <FileSpreadsheet className="h-4 w-4 text-slate-500" />
              <span>Export CSV</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onExport('json', 'filtered')} className="gap-2">
              <FileJson className="h-4 w-4 text-slate-500" />
              <span>Export JSON</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Full archive</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => onExport('csv', 'all')} className="gap-2">
              <Download className="h-4 w-4 text-slate-500" />
              <span>All 2026 records (CSV)</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Primary CTA */}
        <Button
          type="button"
          variant="primary"
          size="default"
          onClick={onOpenAddModal}
          className="gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Add Entry</span>
        </Button>
      </div>
    </header>
  );
}
