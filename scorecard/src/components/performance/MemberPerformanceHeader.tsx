import {
  ArrowLeft,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Upload,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Button } from '@/src/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/src/components/ui/tooltip';
import { MONTH_OPTIONS_2026 } from '@/src/lib/performanceUtils';
import { cn } from '@/src/lib/utils';
import type { MemberPeriodMode, PerformanceMember } from '@/src/types/performance';

interface MemberPerformanceHeaderProps {
  member: PerformanceMember;
  allMembers: PerformanceMember[];
  memberIndex: number;
  periodMode: MemberPeriodMode;
  selectedMonth: string;
  onBackToTeam: () => void;
  onSelectMember: (memberId: string) => void;
  onStepMember: (delta: -1 | 1) => void;
  onPeriodModeChange: (mode: MemberPeriodMode) => void;
  onMonthChange: (monthKey: string) => void;
  onDownloadYearPack: () => void;
  onOpenImport: () => void;
}

export function MemberPerformanceHeader({
  member,
  allMembers,
  memberIndex,
  periodMode,
  selectedMonth,
  onBackToTeam,
  onSelectMember,
  onStepMember,
  onPeriodModeChange,
  onMonthChange,
  onDownloadYearPack,
  onOpenImport,
}: MemberPerformanceHeaderProps) {
  return (
    <header className="space-y-3">
      {/* Top Breadcrumb + Quick Member Stepper */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={onBackToTeam}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-slate-500" />
            <span>Back to Team</span>
          </button>

          <span className="text-slate-300" aria-hidden="true">
            /
          </span>

          <Select value={member.id} onValueChange={onSelectMember}>
            <SelectTrigger
              aria-label="Switch team member"
              className="h-8 w-[180px] border-slate-200 bg-white text-xs font-medium"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {allMembers.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="hidden items-center gap-1 sm:flex">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => onStepMember(-1)}
                  disabled={memberIndex <= 0}
                  aria-label="Previous member"
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Previous member</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => onStepMember(1)}
                  disabled={memberIndex >= allMembers.length - 1}
                  aria-label="Next member"
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Next member</TooltipContent>
            </Tooltip>
            <span className="ml-1 font-mono text-[11px] text-slate-400 tabular-nums">
              {memberIndex + 1}/{allMembers.length}
            </span>
          </div>
        </div>
      </div>

      {/* Main Executive Row */}
      <div className="flex flex-col gap-3.5 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-sm font-bold text-slate-800 ring-1 ring-slate-200">
            {member.initials}
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold tracking-tight text-slate-900 sm:text-[26px]">
              {member.name}
            </h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span className="font-mono text-slate-400">{member.handle}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono font-semibold text-slate-700">{member.team}</span>
              <span aria-hidden="true">·</span>
              <span>{member.role}</span>
            </div>
          </div>
        </div>

        {/* Consolidated Period Controls (Monthly/Yearly moved cleanly here!) + Export & Import */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Member reporting cadence"
            className="inline-flex items-center rounded-lg border border-slate-200/90 bg-slate-100/80 p-0.5"
          >
            {(
              [
                { id: 'monthly' as const, label: 'Monthly' },
                { id: 'yearly' as const, label: 'Yearly' },
              ] as const
            ).map((tab) => {
              const isActive = periodMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onPeriodModeChange(tab.id)}
                  className={cn(
                    'relative h-8 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                    isActive ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  {isActive && (
                    <motion.span
                      layoutId="member-period-pill"
                      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                      className="absolute inset-0 rounded-md bg-white shadow-xs ring-1 ring-slate-200/80"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {periodMode === 'monthly' && (
            <Select value={selectedMonth} onValueChange={onMonthChange}>
              <SelectTrigger
                aria-label="Select month"
                className="w-[158px] text-xs font-medium shrink-0"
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

          <Button
            type="button"
            variant="outline"
            size="default"
            onClick={onDownloadYearPack}
            className="gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4 text-slate-500" />
            <span>Download year pack</span>
          </Button>

          <Button
            type="button"
            variant="primary"
            size="default"
            onClick={onOpenImport}
            className="gap-1.5 whitespace-nowrap shrink-0"
          >
            <Upload className="h-4 w-4" />
            <span>Import for member</span>
          </Button>
        </div>
      </div>
    </header>
  );
}
