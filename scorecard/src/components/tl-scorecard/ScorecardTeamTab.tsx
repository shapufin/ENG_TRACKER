import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  CalendarClock,
  CheckCircle2,
  Eye,
  EyeOff,
  FileClock,
  History,
  Repeat,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { ProgressRing } from '@/src/components/tl-scorecard/ScorecardMicroCharts';
import {
  ELEVATED_CARD_CLASS,
  IconWell,
  SectionBand,
  TINTED_HEADER_CLASS,
} from '@/src/components/tl-scorecard/ScorecardSectionPrimitives';
import { Button } from '@/src/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import { formatLeke, formatScorecardDate } from '@/src/hooks/useTlScorecard';
import { cn } from '@/src/lib/utils';
import type {
  QuickActionModalType,
  ScorecardMember,
  SeniorityLevel,
} from '@/src/types/tlScorecard';

interface ScorecardTeamTabProps {
  members: ScorecardMember[];
  governanceByMember: Record<string, string[]>;
  recurringSchedule: string;
  openPips: number;
  openAbsences: number;
  goalsDoneCount: number;
  finalReviewDoneCount: number;
  onUpdateSeniority: (memberId: string, seniority: SeniorityLevel) => void;
  onLogMeetingForMember: (memberId: string) => void;
  onJumpToMemberRecords: (memberId: string) => void;
  onOpenModal: (modal: QuickActionModalType) => void;
}

type TeamFilterScope = 'all' | 'due_today' | 'pending_epr';
type SortField = 'name' | 'leave' | 'next_1on1' | 'wage';

export function ScorecardTeamTab({
  members,
  governanceByMember,
  recurringSchedule,
  openPips,
  openAbsences,
  goalsDoneCount,
  finalReviewDoneCount,
  onUpdateSeniority,
  onLogMeetingForMember,
  onJumpToMemberRecords,
  onOpenModal,
}: ScorecardTeamTabProps) {
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<TeamFilterScope>('all');
  const [showWages, setShowWages] = useState(true);
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const searchInputRef = useRef<HTMLInputElement>(null);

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

  const dueTodayCount = useMemo(
    () => members.filter((m) => m.oneOnOneStatus === 'due_today').length,
    [members]
  );
  const pendingEprCount = useMemo(
    () => members.filter((m) => m.eprStepsDone < 3).length,
    [members]
  );

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = members.filter((m) => {
      if (scope === 'due_today' && m.oneOnOneStatus !== 'due_today') return false;
      if (scope === 'pending_epr' && m.eprStepsDone >= 3) return false;
      if (q) {
        const hay = `${m.name} ${m.employeeCode} ${m.email} ${m.seniority}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortField === 'leave') cmp = a.leaveDaysTaken - b.leaveDaysTaken;
      else if (sortField === 'next_1on1') cmp = a.nextOneOnOneDate.localeCompare(b.nextOneOnOneDate);
      else if (sortField === 'wage') cmp = a.monthlyWageLeke - b.monthlyWageLeke;
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [members, scope, search, sortField, sortDir]);

  const openGovernanceTotal = openPips + openAbsences;
  const eprPct = Math.round((finalReviewDoneCount / Math.max(1, members.length)) * 100);

  return (
    <div className="space-y-6">
      {/* ===================================================================== */}
      {/* BAND 1: COMPACT TEAM SNAPSHOT                                         */}
      {/* ===================================================================== */}
      <SectionBand
        title="Team Snapshot"
        description="Direct reporting headcount, 1-on-1s due today, EPR completion, and open governance flags"
      >
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className={cn(ELEVATED_CARD_CLASS, 'flex items-center justify-between gap-3 p-3.5 sm:p-4')}>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <IconWell tone="blue" className="h-6 w-6">
                  <Users className="h-3.5 w-3.5" />
                </IconWell>
                <span className="truncate text-xs font-semibold text-slate-600">
                  Direct reports
                </span>
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums leading-none">
                {members.length}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">Active direct reporting line</p>
            </div>
          </div>

          <div className={cn(ELEVATED_CARD_CLASS, 'flex items-center justify-between gap-3 p-3.5 sm:p-4')}>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <IconWell tone={dueTodayCount > 0 ? 'amber' : 'emerald'} className="h-6 w-6">
                  <CalendarClock className="h-3.5 w-3.5" />
                </IconWell>
                <span className="truncate text-xs font-semibold text-slate-600">
                  1-on-1s due today
                </span>
              </div>
              <div
                className={cn(
                  'mt-2 font-mono text-2xl font-bold tabular-nums leading-none',
                  dueTodayCount > 0 ? 'text-amber-700' : 'text-emerald-700'
                )}
              >
                {dueTodayCount}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                {dueTodayCount > 0 ? 'Log today to hit 100% cadence' : 'All 1:1s on schedule'}
              </p>
            </div>
          </div>

          <div className={cn(ELEVATED_CARD_CLASS, 'flex items-center justify-between gap-3 p-3.5 sm:p-4')}>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <IconWell tone="emerald" className="h-6 w-6">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                </IconWell>
                <span className="truncate text-xs font-semibold text-slate-600">
                  EPR cycle progress
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums leading-none">
                  {finalReviewDoneCount}/{members.length}
                </span>
                <span className="text-[11px] font-semibold text-emerald-700">
                  {goalsDoneCount}/{members.length} goals
                </span>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                {pendingEprCount > 0
                  ? `${pendingEprCount} awaiting Final Review`
                  : 'All 2026 cycles done'}
              </p>
            </div>
            <ProgressRing
              percent={eprPct}
              size={46}
              strokeWidth={4.5}
              indicatorClass="stroke-blue-600"
              label={`${eprPct}%`}
              labelClass="text-[10px] font-bold text-slate-700"
            />
          </div>

          <div className={cn(ELEVATED_CARD_CLASS, 'flex items-center justify-between gap-3 p-3.5 sm:p-4')}>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <IconWell tone={openGovernanceTotal > 0 ? 'red' : 'emerald'} className="h-6 w-6">
                  <ShieldCheck className="h-3.5 w-3.5" />
                </IconWell>
                <span className="truncate text-xs font-semibold text-slate-600">
                  Open governance
                </span>
              </div>
              <div
                className={cn(
                  'mt-2 font-mono text-2xl font-bold tabular-nums leading-none',
                  openGovernanceTotal > 0 ? 'text-red-700' : 'text-emerald-700'
                )}
              >
                {openGovernanceTotal}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {openPips} PIPs · {openAbsences} open absences
              </p>
            </div>
          </div>
        </div>
      </SectionBand>

      {/* ===================================================================== */}
      {/* BAND 2: DIRECT REPORTS ROSTER (LAPTOP-NATIVE WIDTH, ZERO SCROLL)      */}
      {/* ===================================================================== */}
      <SectionBand
        divider
        title="Direct Reports Roster"
        description={`Recurring 1-on-1 schedule: ${recurringSchedule}`}
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setShowWages((v) => !v)}
              className="h-7 gap-1.5 bg-white text-xs shadow-2xs"
            >
              {showWages ? (
                <>
                  <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                  <span>Hide pay</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5 text-slate-500" />
                  <span>Show pay</span>
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="xs"
              onClick={() => onOpenModal('recurring_1on1')}
              className="h-7 gap-1.5 text-xs shadow-xs"
            >
              <Repeat className="h-3.5 w-3.5" />
              <span>Set recurring 1-on-1</span>
            </Button>
          </>
        }
      >
        <div className={cn(ELEVATED_CARD_CLASS, 'overflow-hidden')}>
          {/* Compact Tinted Filter Toolbar */}
          <div
            className={cn(
              TINTED_HEADER_CLASS,
              'flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between'
            )}
          >
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search team members..."
                className="h-8 w-full rounded-lg border border-slate-200/90 bg-white pl-8 pr-8 text-xs text-slate-800 placeholder:text-slate-400 shadow-2xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-slate-200 bg-slate-50 px-1 font-mono text-[10px] text-slate-400">
                  /
                </kbd>
              )}
            </div>

            <div className="inline-flex items-center rounded-lg border border-slate-200/90 bg-white p-0.5 text-xs shadow-2xs">
              {(
                [
                  { id: 'all', label: `All (${members.length})` },
                  { id: 'due_today', label: `Due today (${dueTodayCount})` },
                  { id: 'pending_epr', label: `Pending EPR (${pendingEprCount})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setScope(opt.id)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                    scope === opt.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Laptop-Optimized Roster Table */}
          <div className="overflow-x-auto bg-white">
            <table className="w-full min-w-[820px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50/60 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 pl-4 pr-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                    >
                      <span>Employee</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-2.5 py-2.5">Seniority</th>
                  <th className="px-2.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort('leave')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                    >
                      <span>Leave</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-2.5 py-2.5">EPR</th>
                  <th className="px-2.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort('next_1on1')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                    >
                      <span>Next 1:1</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-2.5 py-2.5">Governance</th>
                  <th className="px-2.5 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('wage')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                    >
                      <span>Wage</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="sticky right-0 bg-slate-50/95 py-2.5 pl-2.5 pr-4 text-right backdrop-blur-sm">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredMembers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      No team members match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredMembers.map((member) => {
                    const flags = governanceByMember[member.id] ?? [];
                    const isDueToday = member.oneOnOneStatus === 'due_today';

                    return (
                      <tr
                        key={member.id}
                        className="group transition-colors hover:bg-slate-50/80"
                      >
                        <td className="py-2.5 pl-4 pr-2.5">
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200/80">
                              {member.initials}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-slate-900">
                                {member.name}
                              </div>
                              <div className="truncate text-[11px] text-slate-500">
                                {member.employeeCode ? `${member.employeeCode} · ` : ''}
                                {member.email}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="px-2.5 py-2.5">
                          <Select
                            value={member.seniority}
                            onValueChange={(val) =>
                              onUpdateSeniority(member.id, val as SeniorityLevel)
                            }
                          >
                            <SelectTrigger
                              aria-label={`Seniority for ${member.name}`}
                              className={cn(
                                'h-7 w-[92px] border-slate-200/85 bg-white px-2 text-xs font-medium shadow-2xs hover:bg-slate-50',
                                member.seniority === 'unset'
                                  ? 'text-slate-400'
                                  : member.seniority === 'senior'
                                  ? 'text-emerald-700'
                                  : member.seniority === 'mid'
                                  ? 'text-slate-800'
                                  : 'text-blue-700'
                              )}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="unset">Unset</SelectItem>
                              <SelectItem value="junior">Junior</SelectItem>
                              <SelectItem value="mid">Mid</SelectItem>
                              <SelectItem value="senior">Senior</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>

                        <td className="px-2.5 py-2.5 font-mono font-medium text-slate-700 tabular-nums whitespace-nowrap">
                          {member.leaveDaysTaken} d
                        </td>

                        <td className="px-2.5 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <div className="flex items-center gap-1" aria-hidden="true">
                              {[1, 2, 3].map((step) => (
                                <span
                                  key={step}
                                  className={cn(
                                    'h-1.5 w-3.5 rounded-full',
                                    member.eprStepsDone >= step
                                      ? 'bg-emerald-500'
                                      : 'bg-slate-200'
                                  )}
                                />
                              ))}
                            </div>
                            <span className="font-mono text-[11px] font-medium text-slate-600 tabular-nums">
                              {member.eprStepsDone}/3
                            </span>
                          </div>
                        </td>

                        <td className="px-2.5 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-medium text-slate-800 tabular-nums">
                              {formatScorecardDate(member.nextOneOnOneDate)}
                            </span>
                            <span
                              className={cn(
                                'text-[11px] font-semibold',
                                isDueToday ? 'text-amber-700' : 'text-slate-400'
                              )}
                            >
                              {isDueToday ? 'Due' : 'Next'}
                            </span>
                          </div>
                        </td>

                        <td className="px-2.5 py-2.5">
                          {flags.length === 0 ? (
                            <span className="text-slate-400">Clear</span>
                          ) : (
                            <span className="font-semibold text-red-700">
                              {flags.join(', ')}
                            </span>
                          )}
                        </td>

                        <td className="px-2.5 py-2.5 text-right font-mono font-medium text-slate-800 tabular-nums whitespace-nowrap">
                          {showWages ? formatLeke(member.monthlyWageLeke) : '•••••• Lekë'}
                        </td>

                        <td className="sticky right-0 bg-white py-2.5 pl-2.5 pr-4 text-right transition-colors group-hover:bg-slate-50/95">
                          <div className="inline-flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant={isDueToday ? 'primary' : 'outline'}
                              size="xs"
                              onClick={() => onLogMeetingForMember(member.id)}
                              className="h-7 gap-1 px-2 text-[11px] whitespace-nowrap"
                            >
                              <CalendarClock className="h-3 w-3" />
                              <span>Log 1:1</span>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              title={`View ${member.name}'s activity records`}
                              onClick={() => onJumpToMemberRecords(member.id)}
                              className="h-7 px-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"
                            >
                              <History className="h-3.5 w-3.5" />
                              <span className="sr-only">View records</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/75 bg-slate-50/75 px-4 py-2 text-[11px] text-slate-500">
            <span className="font-mono tabular-nums">
              Showing {filteredMembers.length} of {members.length} direct reports
            </span>
            <span className="inline-flex items-center gap-1.5">
              <FileClock className="h-3.5 w-3.5 text-slate-400" />
              <span>Seniority edits and logged 1:1s sync to Overview &amp; Records immediately</span>
            </span>
          </div>
        </div>
      </SectionBand>
    </div>
  );
}
