import { ChevronDown, Clock, Download, FileSpreadsheet, Plus } from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/src/components/ui/dropdown-menu';
import { cn } from '@/src/lib/utils';

interface LeavePageHeaderProps {
  pendingCount: number;
  isPendingActive: boolean;
  onTogglePending: () => void;
  onExport: (scope: 'filtered' | 'pending' | 'all') => void;
  onOpenLogModal: () => void;
}

export function LeavePageHeader({
  pendingCount,
  isPendingActive,
  onTogglePending,
  onExport,
  onOpenLogModal,
}: LeavePageHeaderProps) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[26px]">
          Leave Requests
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Review employee leave submissions, balances, and team coverage
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {pendingCount > 0 && (
          <button
            type="button"
            onClick={onTogglePending}
            aria-pressed={isPendingActive}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              isPendingActive
                ? 'border-amber-300 bg-amber-100/80 text-amber-900'
                : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100/70'
            )}
          >
            <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
            <span>Pending review</span>
            <span className="font-mono tabular-nums">({pendingCount})</span>
          </button>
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
            <DropdownMenuLabel>Export scope</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onExport('filtered')} className="gap-2">
              <FileSpreadsheet className="h-4 w-4 text-slate-500" />
              <span>Current filtered view</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onExport('pending')} className="gap-2">
              <Clock className="h-4 w-4 text-amber-600" />
              <span>Pending only ({pendingCount})</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onExport('all')} className="gap-2">
              <Download className="h-4 w-4 text-slate-500" />
              <span>All 2026 records</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button
          type="button"
          variant="default"
          size="default"
          onClick={onOpenLogModal}
          className="gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Log leave</span>
        </Button>
      </div>
    </header>
  );
}
