import {
  Calendar,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Upload,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import { MONTH_OPTIONS_2026 } from '@/src/lib/performanceUtils';
import { cn } from '@/src/lib/utils';
import type { PerformanceTab } from '@/src/types/performance';

interface TeamPerformanceHeaderProps {
  activeTab: PerformanceTab;
  selectedMonth: string;
  documentCount: number;
  onTabChange: (tab: PerformanceTab) => void;
  onMonthChange: (monthKey: string) => void;
  onExportCsv: (scope: 'summary' | 'tickets') => void;
  onOpenImportModal: () => void;
}

export function TeamPerformanceHeader({
  activeTab,
  selectedMonth,
  documentCount,
  onTabChange,
  onMonthChange,
  onExportCsv,
  onOpenImportModal,
}: TeamPerformanceHeaderProps) {
  return (
    <header className="flex flex-col gap-3.5 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[26px]">
          Team Performance
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Review ticket volume, resolution speed, and SLA compliance across your team
        </p>
      </div>

      {/* Consolidated Period Switcher + Month Selector + Export / Import */}
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <div
          role="tablist"
          aria-label="Team performance view"
          className="inline-flex items-center rounded-lg border border-slate-200/90 bg-slate-100/80 p-0.5"
        >
          {(
            [
              { id: 'monthly' as const, label: 'Monthly' },
              { id: 'yearly' as const, label: 'Yearly' },
              { id: 'documents' as const, label: `Documents (${documentCount})` },
            ] as const
          ).map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onTabChange(tab.id)}
                className={cn(
                  'relative h-8 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                  isActive ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="team-perf-tab-pill"
                    transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                    className="absolute inset-0 rounded-md bg-white shadow-xs ring-1 ring-slate-200/80"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {activeTab !== 'yearly' && (
          <Select value={selectedMonth} onValueChange={onMonthChange}>
            <SelectTrigger
              aria-label="Select month"
              className="w-[162px] text-xs font-medium shrink-0"
            >
              <div className="flex items-center gap-1.5 truncate">
                <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <SelectValue />
              </div>
            </SelectTrigger>
            <SelectContent>
              {MONTH_OPTIONS_2026.map((m) => (
                <SelectItem key={m.key} value={m.key}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="default"
              className="gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4 text-slate-500" />
              <span>Export CSV</span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>Export report</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onExportCsv('summary')} className="gap-2">
              <FileSpreadsheet className="h-4 w-4 text-slate-500" />
              <span>Team summary CSV</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onExportCsv('tickets')} className="gap-2">
              <FileText className="h-4 w-4 text-slate-500" />
              <span>All ticket records CSV</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button
          type="button"
          variant="primary"
          size="default"
          onClick={onOpenImportModal}
          className="gap-1.5 whitespace-nowrap shrink-0"
        >
          <Upload className="h-4 w-4" />
          <span>Import CSV</span>
        </Button>
      </div>
    </header>
  );
}
