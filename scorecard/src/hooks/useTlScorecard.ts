import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { csvCell } from '@/src/lib/csvSafe';
import { oneOnOneCompliance } from '@/src/lib/scorecardRules';
import {
  HISTORICAL_RECORD_BASELINES,
  INITIAL_HRBP_PARTNERSHIP,
  INITIAL_SCORECARD_MEMBERS,
  INITIAL_SCORECARD_RECORDS,
} from '@/src/data/mockTlScorecardData';
import type {
  HrbpMeeting,
  HrbpPartnershipState,
  RecordCategory,
  RecordState,
  ScorecardMember,
  ScorecardRecord,
  ScorecardTab,
  SeniorityLevel,
} from '@/src/types/tlScorecard';

export const SCORECARD_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function formatScorecardDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

export function formatLongDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  if (!y || !m || !d) return iso;
  return `${months[m - 1]} ${d}, ${y}`;
}

export function formatLeke(amount: number): string {
  return `${amount.toLocaleString('fr-FR').replace(/\u202f/g, ' ')} Lekë`;
}

/**
 * Single DRF-ready state adapter powering all 4 TL Scorecard tabs (Overview, Team, Records, Partnership log)
 * so every action immediately synchronizes across tabs.
 */
export function useTlScorecard() {
  const [activeTab, setActiveTab] = useState<ScorecardTab>('overview');
  const [selectedMonth, setSelectedMonth] = useState<string>('December');
  const [selectedYear, setSelectedYear] = useState<string>('2026');

  const [members, setMembers] = useState<ScorecardMember[]>(INITIAL_SCORECARD_MEMBERS);
  const [records, setRecords] = useState<ScorecardRecord[]>(INITIAL_SCORECARD_RECORDS);
  const [partnership, setPartnership] = useState<HrbpPartnershipState>(INITIAL_HRBP_PARTNERSHIP);
  const [recurringSchedule, setRecurringSchedule] = useState<string>('Bi-weekly · Tuesdays 10:00');

  // Records tab filters (can be pre-set when jumping from Team tab!)
  const [activeCategory, setActiveCategory] = useState<RecordCategory>('meetings');
  const [recordsSearch, setRecordsSearch] = useState<string>('');
  const [recordsStateFilter, setRecordsStateFilter] = useState<'all' | RecordState>('all');
  const [recordsMemberFilter, setRecordsMemberFilter] = useState<string>('all');
  const [recordsDateFilter, setRecordsDateFilter] = useState<string>('');

  // Cross-tab jump helpers
  const jumpToMemberRecords = useCallback((memberId: string, category: RecordCategory = 'meetings') => {
    setActiveCategory(category);
    setRecordsMemberFilter(memberId);
    setRecordsStateFilter('all');
    setActiveTab('records');
  }, []);

  // Derived live metrics synchronized across Overview, Team, Records, and Partnership log
  const metrics = useMemo(() => {
    const teamSize = members.length;
    const { due: dueForOneOnOne, met: safeMet, pct: oneOnOneCompliancePct } = oneOnOneCompliance(members);

    // Seniority counts
    const juniorCount = members.filter((m) => m.seniority === 'junior').length;
    const midCount = members.filter((m) => m.seniority === 'mid').length;
    const seniorCount = members.filter((m) => m.seniority === 'senior').length;
    const unsetCount = members.filter((m) => m.seniority === 'unset').length;

    // EPR counts
    const goalsDoneCount = members.filter((m) => m.eprStepsDone >= 1).length;
    const midYearDoneCount = members.filter((m) => m.eprStepsDone >= 2).length;
    const finalReviewDoneCount = members.filter((m) => m.eprStepsDone >= 3).length;

    // Governance & Risk live counts from Records
    const openIdleFlags = records.filter(
      (r) => r.category === 'idle_flags' && r.state === 'needs_attention'
    ).length;
    const resolvedIdleFlags = records.filter(
      (r) => r.category === 'idle_flags' && r.state === 'completed'
    ).length;
    const openAbsences = records.filter(
      (r) => r.category === 'absences' && r.state === 'needs_attention'
    ).length;
    const activePips = records.filter(
      (r) => r.category === 'pips' && r.state === 'needs_attention'
    ).length;
    const promotionsCount = records.filter((r) => r.category === 'promotions').length;
    const promotionRatioPct =
      teamSize > 0 ? Math.round((promotionsCount / (teamSize + 1)) * 1000) / 10 : 0;

    const reviewsCount =
      HISTORICAL_RECORD_BASELINES.reviews +
      records.filter((r) => r.category === 'reviews').length;

    const hrbpThisMonthCount = partnership.nextSlotStatus === 'held' ? 1 : 0;
    const hrbpSharedIn24h = partnership.meetings.filter(
      (m) => m.date.startsWith('2026-12') && m.notesSharedIn24h
    ).length;

    const escalationRisks = openIdleFlags + activePips + openAbsences;

    // Category totals (matching screenshot baselines + live mutations)
    const categoryCounts: Record<RecordCategory, number> = {
      meetings:
        HISTORICAL_RECORD_BASELINES.meetings +
        records.filter((r) => r.category === 'meetings').length,
      idle_flags:
        HISTORICAL_RECORD_BASELINES.idle_flags +
        records.filter((r) => r.category === 'idle_flags').length,
      absences:
        HISTORICAL_RECORD_BASELINES.absences +
        records.filter((r) => r.category === 'absences').length,
      reviews: reviewsCount,
      promotions: promotionsCount,
      pips: records.filter((r) => r.category === 'pips').length,
    };

    const totalAllRecords = Object.values(categoryCounts).reduce((s, n) => s + n, 0);
    const liveCompleted = records.filter((r) => r.state === 'completed').length;
    const resolvedRatePct = Math.min(
      100,
      Math.round(((HISTORICAL_RECORD_BASELINES.reviews + liveCompleted) / Math.max(1, totalAllRecords)) * 100)
    );

    return {
      teamSize,
      leaveSlaPct: 100,
      leaveSubmitted: 3,
      pendingLeaveMonthEnd: 0,
      overtimeSlaPct: 100,
      overtimeSubmitted: 12,
      overtimeAvgDays: 0.1,
      engagementScore: 9.2,
      oneOnOneMet: safeMet,
      oneOnOneDue: dueForOneOnOne,
      oneOnOneCompliancePct,
      managerSyncsThisMonth: 0,
      managerSyncsYtd: 41,
      hrbpThisMonthCount,
      hrbpSharedIn24h,
      reviewsYtd: reviewsCount,
      juniorCount,
      midCount,
      seniorCount,
      unsetCount,
      goalsDoneCount,
      midYearDoneCount,
      finalReviewDoneCount,
      openIdleFlags,
      resolvedIdleFlags,
      openAbsences,
      activePips,
      promotionsCount,
      promotionRatioPct,
      escalationRisks,
      categoryCounts,
      totalAllRecords,
      resolvedRatePct,
    };
  }, [members, records, partnership]);

  // Governance flags per member (powers Team tab's Governance column dynamically)
  const governanceByMember = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const r of records) {
      if (!r.memberId || r.state !== 'needs_attention') continue;
      if (r.category === 'pips' || r.category === 'idle_flags' || r.category === 'absences') {
        const list = map[r.memberId] ?? [];
        list.push(r.typeLabel);
        map[r.memberId] = list;
      }
    }
    return map;
  }, [records]);

  // Filtered records for the active Records category
  const filteredRecords = useMemo(() => {
    const q = recordsSearch.trim().toLowerCase();
    return records
      .filter((r) => {
        if (r.category !== activeCategory) return false;
        if (recordsStateFilter !== 'all' && r.state !== recordsStateFilter) return false;
        if (recordsMemberFilter !== 'all' && r.memberId !== recordsMemberFilter) return false;
        if (recordsDateFilter && r.date !== recordsDateFilter) return false;
        if (q) {
          const hay = `${r.memberName} ${r.typeLabel} ${r.notes} ${r.date}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [records, activeCategory, recordsStateFilter, recordsMemberFilter, recordsDateFilter, recordsSearch]);

  // ==================== INTERACTIVE MUTATIONS ====================

  const completeEprStep = useCallback((memberId: string) => {
    const target = members.find((m) => m.id === memberId);
    if (!target || target.eprStepsDone >= 3) return;
    const prevSteps = target.eprStepsDone;
    const prevStage = target.eprStage;

    setMembers((curr) =>
      curr.map((m) =>
        m.id === memberId ? { ...m, eprStepsDone: 3, eprStage: 'completed' } : m
      )
    );

    const newRec: ScorecardRecord = {
      id: `rec-epr-${Date.now()}`,
      category: 'reviews',
      date: '2026-12-09',
      typeLabel: 'EPR Final Review',
      memberId: target.id,
      memberName: target.name,
      memberInitials: target.initials,
      notes: 'Completed 2026 Final Review step (5/5 goals confirmed).',
      state: 'completed',
      stateLabel: 'Completed',
    };
    setRecords((prev) => [newRec, ...prev]);

    toast.success(`Completed Final Review for ${target.name}`, {
      description: 'Updated Overview EPR progress, Team roster (3/3), and Records.',
      action: {
        label: 'Undo',
        onClick: () => {
          setMembers((curr) =>
            curr.map((m) =>
              m.id === memberId ? { ...m, eprStepsDone: prevSteps, eprStage: prevStage } : m
            )
          );
          setRecords((curr) => curr.filter((r) => r.id !== newRec.id));
        },
      },
    });
  }, [members]);

  const updateMemberSeniority = useCallback((memberId: string, seniority: SeniorityLevel) => {
    setMembers((curr) => curr.map((m) => (m.id === memberId ? { ...m, seniority } : m)));
  }, []);

  const addRecord = useCallback(
    (payload: {
      category: RecordCategory;
      memberId: string | null;
      typeLabel: string;
      date: string;
      notes: string;
      autoComplete?: boolean;
    }) => {
      const member = payload.memberId ? members.find((m) => m.id === payload.memberId) : null;
      const isComplete = Boolean(payload.autoComplete);
      const stateLabel =
        payload.category === 'meetings'
          ? isComplete
            ? 'Shared'
            : 'Not shared'
          : isComplete
          ? 'Completed'
          : 'Open';

      const newRec: ScorecardRecord = {
        id: `rec-${Date.now()}`,
        category: payload.category,
        date: payload.date,
        typeLabel: payload.typeLabel,
        memberId: member?.id ?? null,
        memberName: member?.name ?? 'Ops / GM Leadership',
        memberInitials: member?.initials ?? 'GM',
        notes: payload.notes.trim() || `${payload.typeLabel} logged via TL Scorecard.`,
        state: isComplete ? 'completed' : 'needs_attention',
        stateLabel,
      };

      setRecords((prev) => [newRec, ...prev]);

      // If logging a 1-on-1 meeting for a member, mark their December 1:1 as met & advance next date!
      if (payload.category === 'meetings' && member) {
        setMembers((curr) =>
          curr.map((m) =>
            m.id === member.id
              ? {
                  ...m,
                  oneOnOneMetThisMonth: true,
                  oneOnOneStatus: 'upcoming',
                  nextOneOnOneDate: '2026-12-23',
                }
              : m
          )
        );
      }

      toast.success(`Logged ${payload.typeLabel}`, {
        description: member ? `${member.name} · synced across Scorecard` : 'Synced to Overview & Records',
      });
    },
    [members]
  );

  const toggleRecordComplete = useCallback(
    (recordId: string) => {
      const target = records.find((r) => r.id === recordId);
      if (!target) return;
      const prevState = target.state;
      const prevLabel = target.stateLabel;
      const nextState: RecordState =
        target.state === 'completed' ? 'needs_attention' : 'completed';
      const nextLabel =
        target.category === 'meetings'
          ? nextState === 'completed'
            ? 'Shared'
            : 'Not shared'
          : nextState === 'completed'
          ? 'Resolved'
          : 'Open';

      setRecords((curr) =>
        curr.map((r) =>
          r.id === recordId ? { ...r, state: nextState, stateLabel: nextLabel } : r
        )
      );

      toast.success(
        nextState === 'completed'
          ? `Marked "${target.memberName}" as ${nextLabel}`
          : `Reopened record for ${target.memberName}`,
        {
          action: {
            label: 'Undo',
            onClick: () =>
              setRecords((curr) =>
                curr.map((r) =>
                  r.id === recordId ? { ...r, state: prevState, stateLabel: prevLabel } : r
                )
              ),
          },
        }
      );
    },
    [records]
  );

  // HRBP Partnership mutations
  const markHrbpSlotHeld = useCallback((notes?: string) => {
    const newMeeting: HrbpMeeting = {
      id: `hrbp-${Date.now()}`,
      date: partnership.nextSlotDate,
      title: 'Monthly HRBP Cadence — December review',
      notes: notes?.trim() || 'Reviewed year-end EPR completion, team retention, and Q1 planning.',
      notesSharedIn24h: true,
    };

    setPartnership((prev) => ({
      ...prev,
      nextSlotStatus: 'held',
      meetings: [newMeeting, ...prev.meetings],
    }));

    toast.success('HRBP cadence meeting logged', {
      description: 'Updated Overview HRBP syncs and Partnership log.',
    });
  }, [partnership.nextSlotDate]);

  const rescheduleHrbpSlot = useCallback((newDate: string, cadenceRule: string, reason?: string) => {
    setPartnership((prev) => ({
      ...prev,
      nextSlotDate: newDate,
      cadenceRule,
      nextSlotStatus: 'rescheduled',
    }));
    toast.success('HRBP schedule updated', {
      description: reason ? `${formatLongDate(newDate)} · ${reason}` : `${cadenceRule} · next ${formatLongDate(newDate)}`,
    });
  }, []);

  const saveHrbpMeeting = useCallback((meeting: Omit<HrbpMeeting, 'id'> & { id?: string }) => {
    if (meeting.id) {
      setPartnership((prev) => ({
        ...prev,
        meetings: prev.meetings.map((m) =>
          m.id === meeting.id ? { ...m, ...meeting, id: m.id } : m
        ),
      }));
      toast.success('Cadence meeting updated');
    } else {
      const created: HrbpMeeting = {
        ...meeting,
        id: `hrbp-${Date.now()}`,
      };
      setPartnership((prev) => ({
        ...prev,
        meetings: [created, ...prev.meetings],
      }));
      toast.success('Cadence meeting logged');
    }
  }, []);

  const saveYearEndHrbpSummary = useCallback((summaryNotes: string) => {
    setPartnership((prev) => ({
      ...prev,
      yearEndEprLogged: true,
      yearEndSummaryNotes: summaryNotes.trim() || 'Year-end EPR calibration summary submitted with HRBP.',
    }));
    toast.success('Year-end HRBP summary logged');
  }, []);

  // CSV Exports
  const exportSummaryCsv = useCallback(
    (scope: 'summary' | 'records' | 'partnership') => {
      let headers: string[] = [];
      let rows: Array<Array<string | number>> = [];
      let filename = `tl-scorecard-${selectedMonth.toLowerCase()}-${selectedYear}.csv`;

      if (scope === 'summary') {
        headers = ['Employee Code', 'Name', 'Email', 'Seniority', 'Leave (d)', 'EPR Steps', 'Next 1:1', 'Wage (Leke)'];
        rows = members.map((m) => [
          m.employeeCode,
          m.name,
          m.email,
          m.seniority,
          m.leaveDaysTaken,
          `${m.eprStepsDone}/3`,
          formatScorecardDate(m.nextOneOnOneDate),
          m.monthlyWageLeke,
        ]);
      } else if (scope === 'records') {
        filename = `tl-scorecard-records-${activeCategory}.csv`;
        headers = ['Date', 'Category', 'Type', 'With', 'State', 'Notes'];
        rows = records.map((r) => [r.date, r.category, r.typeLabel, r.memberName, r.stateLabel, r.notes]);
      } else {
        filename = `hrbp-partnership-log-${selectedYear}.csv`;
        headers = ['Date', 'Title', 'Notes Shared <24h', 'Notes'];
        rows = partnership.meetings.map((m) => [m.date, m.title, m.notesSharedIn24h ? 'Yes' : 'No', m.notes]);
      }

      const csv = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast.success(`Exported ${filename}`);
    },
    [members, records, partnership.meetings, selectedMonth, selectedYear, activeCategory]
  );

  return {
    activeTab,
    setActiveTab,
    selectedMonth,
    setSelectedMonth,
    selectedYear,
    setSelectedYear,
    members,
    records,
    partnership,
    recurringSchedule,
    setRecurringSchedule,
    metrics,
    governanceByMember,

    // Records state
    activeCategory,
    setActiveCategory,
    recordsSearch,
    setRecordsSearch,
    recordsStateFilter,
    setRecordsStateFilter,
    recordsMemberFilter,
    setRecordsMemberFilter,
    recordsDateFilter,
    setRecordsDateFilter,
    filteredRecords,

    // Actions
    jumpToMemberRecords,
    completeEprStep,
    updateMemberSeniority,
    addRecord,
    toggleRecordComplete,
    markHrbpSlotHeld,
    rescheduleHrbpSlot,
    saveHrbpMeeting,
    saveYearEndHrbpSummary,
    exportSummaryCsv,
  };
}
