import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { SLA_TARGET_PCT } from '@/src/lib/slaBands';
import { restoreRemoved } from '@/src/lib/undoById';
import {
  buildSampleImportBatch,
  INITIAL_PERFORMANCE_DOCUMENTS,
  INITIAL_PERFORMANCE_MEMBERS,
  INITIAL_TICKET_RECORDS,
} from '@/src/data/mockPerformanceData';
import {
  CHRONOLOGICAL_MONTHS_2026,
  computeResolutionStats,
  downloadPerformanceDocument,
  exportTeamSummaryCsv,
  exportTicketsCsv,
  getMonthLabel,
  getPriorityRank,
  getTicketPriorityLabel,
  getTicketStatusLabel,
} from '@/src/lib/performanceUtils';
import type {
  BreakdownItem,
  MemberPeriodMetrics,
  MemberPeriodMode,
  MemberSortKey,
  MonthlyTrendPoint,
  PerformanceDocument,
  PerformanceTab,
  SortDirection,
  TicketFilters,
  TicketPriority,
  TicketRecord,
  TicketSortKey,
  TicketStatus,
} from '@/src/types/performance';

const DEFAULT_TICKET_FILTERS: TicketFilters = {
  search: '',
  status: 'all',
  priority: 'all',
  category: 'all',
  assignee: 'all',
  requester: 'all',
  sla: 'all',
};

/**
 * Unified DRF-ready state adapter linking Team Performance and Individual Member Performance.
 * Replace local state/mutations with Django REST Framework API calls without modifying UI components.
 */
export function usePerformance() {
  const [members] = useState(INITIAL_PERFORMANCE_MEMBERS);
  const [tickets, setTickets] = useState<TicketRecord[]>(INITIAL_TICKET_RECORDS);
  const [documents, setDocuments] = useState<PerformanceDocument[]>(INITIAL_PERFORMANCE_DOCUMENTS);

  // Interlinked route state: null = Team Performance, memberId = Individual Member Performance
  const [activeMemberId, setActiveMemberId] = useState<string | null>(null);

  // Team Performance controls
  const [teamTab, setTeamTab] = useState<PerformanceTab>('monthly');
  const [selectedMonth, setSelectedMonth] = useState<string>('2026-11');
  const [memberSearch, setMemberSearch] = useState<string>('');
  const [memberScopeFilter, setMemberScopeFilter] = useState<'all' | 'with-data' | 'watch'>('all');
  const [memberSortKey, setMemberSortKey] = useState<MemberSortKey>('tickets');
  const [memberSortDirection, setMemberSortDirection] = useState<SortDirection>('desc');

  // Individual Member controls
  const [memberPeriodMode, setMemberPeriodMode] = useState<MemberPeriodMode>('monthly');
  const [breakdownStatusFilter, setBreakdownStatusFilter] = useState<'all' | TicketStatus>('all');
  const [ticketFilters, setTicketFilters] = useState<TicketFilters>(DEFAULT_TICKET_FILTERS);
  const [ticketSortKey, setTicketSortKey] = useState<TicketSortKey>('created');
  const [ticketSortDirection, setTicketSortDirection] = useState<SortDirection>('desc');
  const [ticketPage, setTicketPage] = useState<number>(1);
  const [ticketPageSize, setTicketPageSize] = useState<number>(10);

  // Navigate between Team <-> Individual Member smoothly
  const openMemberPerformance = useCallback((memberId: string) => {
    setActiveMemberId(memberId);
    setBreakdownStatusFilter('all');
    setTicketFilters(DEFAULT_TICKET_FILTERS);
    setTicketPage(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const backToTeam = useCallback(() => {
    setActiveMemberId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const stepActiveMember = useCallback(
    (delta: -1 | 1) => {
      if (!activeMemberId) return;
      const idx = members.findIndex((m) => m.id === activeMemberId);
      if (idx === -1) return;
      const nextIdx = idx + delta;
      if (nextIdx >= 0 && nextIdx < members.length) {
        openMemberPerformance(members[nextIdx].id);
      }
    },
    [activeMemberId, members, openMemberPerformance]
  );

  // ==================== TEAM PERFORMANCE COMPUTATIONS ====================

  const teamPeriodTickets = useMemo(() => {
    if (teamTab === 'yearly') return tickets;
    return tickets.filter((t) => t.monthKey === selectedMonth);
  }, [tickets, teamTab, selectedMonth]);

  // Previous month comparison for Team KPI delta
  const prevMonthKey = useMemo(() => {
    const idx = CHRONOLOGICAL_MONTHS_2026.findIndex((m) => m.key === selectedMonth);
    return idx > 0 ? CHRONOLOGICAL_MONTHS_2026[idx - 1].key : null;
  }, [selectedMonth]);

  const teamKpis = useMemo(() => {
    const stats = computeResolutionStats(teamPeriodTickets);
    const membersWithDataSet = new Set(teamPeriodTickets.map((t) => t.memberId));

    let ticketDeltaPct: number | null = null;
    if (teamTab === 'monthly' && prevMonthKey) {
      const prevCount = tickets.filter((t) => t.monthKey === prevMonthKey).length;
      if (prevCount > 0) {
        ticketDeltaPct = ((stats.total - prevCount) / prevCount) * 100;
      }
    }

    return {
      ...stats,
      membersWithData: membersWithDataSet.size,
      totalMembers: members.length,
      ticketDeltaPct,
    };
  }, [teamPeriodTickets, teamTab, prevMonthKey, tickets, members.length]);

  // 6-Month (Monthly) or 12-Month (Yearly) Team Trend Series
  const teamTrendSeries = useMemo<MonthlyTrendPoint[]>(() => {
    const months =
      teamTab === 'yearly'
        ? CHRONOLOGICAL_MONTHS_2026
        : (() => {
            const endIdx = CHRONOLOGICAL_MONTHS_2026.findIndex((m) => m.key === selectedMonth);
            const safeEnd = endIdx === -1 ? CHRONOLOGICAL_MONTHS_2026.length - 1 : endIdx;
            const start = Math.max(0, safeEnd - 5);
            return CHRONOLOGICAL_MONTHS_2026.slice(start, safeEnd + 1);
          })();

    return months.map((m) => {
      const monthTickets = tickets.filter((t) => t.monthKey === m.key);
      const stats = computeResolutionStats(monthTickets);
      return {
        monthKey: m.key,
        label: m.shortLabel,
        tickets: stats.total,
        avgResolutionHours: stats.avgResolutionHours,
        slaPct: stats.slaPct,
      };
    });
  }, [tickets, teamTab, selectedMonth]);

  // Member Breakdown rows (all 8 members, filtered & sorted)
  const allMemberMetrics = useMemo<MemberPeriodMetrics[]>(() => {
    return members.map((member) => {
      const mTickets = teamPeriodTickets.filter((t) => t.memberId === member.id);
      const stats = computeResolutionStats(mTickets);
      return {
        member,
        tickets: stats.total,
        closedTickets: stats.closedTickets,
        openTickets: stats.openTickets,
        avgResolutionHours: stats.avgResolutionHours,
        medianP50Hours: stats.medianP50Hours,
        p90Hours: stats.p90Hours,
        slaPct: stats.slaPct,
        slaMetCount: stats.slaMetCount,
        slaBreachedCount: stats.slaBreachedCount,
        fieldCount: stats.total > 0 ? member.discoveredFields.length : 0,
        hasData: stats.total > 0,
      };
    });
  }, [members, teamPeriodTickets]);

  const filteredMemberMetrics = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const dir = memberSortDirection === 'asc' ? 1 : -1;

    return allMemberMetrics
      .filter((row) => {
        if (memberScopeFilter === 'with-data' && !row.hasData) return false;
        if (memberScopeFilter === 'watch' && (row.slaPct === null || row.slaPct >= SLA_TARGET_PCT)) return false;
        if (q) {
          const hay = `${row.member.name} ${row.member.handle} ${row.member.team} ${row.member.role}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (memberSortKey) {
          case 'name':
            return a.member.name.localeCompare(b.member.name) * dir;
          case 'tickets':
            return (a.tickets - b.tickets || a.member.name.localeCompare(b.member.name)) * dir;
          case 'avgResolution': {
            const av = a.avgResolutionHours ?? 999;
            const bv = b.avgResolutionHours ?? 999;
            return (av - bv) * dir;
          }
          case 'slaPct': {
            const av = a.slaPct ?? -1;
            const bv = b.slaPct ?? -1;
            return (av - bv) * dir;
          }
          default:
            return 0;
        }
      });
  }, [allMemberMetrics, memberSearch, memberScopeFilter, memberSortKey, memberSortDirection]);

  const toggleMemberSort = useCallback((key: MemberSortKey) => {
    setMemberSortKey((prev) => {
      if (prev === key) {
        setMemberSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
        return prev;
      }
      setMemberSortDirection(key === 'name' || key === 'avgResolution' ? 'asc' : 'desc');
      return key;
    });
  }, []);

  // Team Documents (filtered by month if monthly)
  const teamDocuments = useMemo(() => {
    if (teamTab === 'yearly') return documents;
    return documents.filter((d) => d.monthKey === selectedMonth || d.memberId === null);
  }, [documents, teamTab, selectedMonth]);

  // ==================== INDIVIDUAL MEMBER COMPUTATIONS ====================

  const activeMember = useMemo(
    () => (activeMemberId ? members.find((m) => m.id === activeMemberId) ?? null : null),
    [activeMemberId, members]
  );

  const activeMemberIndex = useMemo(
    () => (activeMemberId ? members.findIndex((m) => m.id === activeMemberId) : -1),
    [activeMemberId, members]
  );

  const memberAllTickets = useMemo(() => {
    if (!activeMemberId) return [];
    return tickets.filter((t) => t.memberId === activeMemberId);
  }, [tickets, activeMemberId]);

  const memberPeriodTickets = useMemo(() => {
    if (!activeMemberId) return [];
    if (memberPeriodMode === 'yearly') return memberAllTickets;
    return memberAllTickets.filter((t) => t.monthKey === selectedMonth);
  }, [activeMemberId, memberAllTickets, memberPeriodMode, selectedMonth]);

  const memberKpis = useMemo(() => {
    const stats = computeResolutionStats(memberPeriodTickets);
    // Compute team benchmark avg for the same period mode
    const teamRefTickets =
      memberPeriodMode === 'yearly'
        ? tickets
        : tickets.filter((t) => t.monthKey === selectedMonth);
    const teamStats = computeResolutionStats(teamRefTickets);

    return {
      ...stats,
      teamAvgResolutionHours: teamStats.avgResolutionHours,
      teamSlaPct: teamStats.slaPct,
    };
  }, [memberPeriodTickets, memberPeriodMode, tickets, selectedMonth]);

  // 12-Month Individual Trend + Team Avg benchmark line
  const member12MonthTrend = useMemo<MonthlyTrendPoint[]>(() => {
    if (!activeMemberId) return [];
    return CHRONOLOGICAL_MONTHS_2026.map((m) => {
      const mTickets = memberAllTickets.filter((t) => t.monthKey === m.key);
      const tTickets = tickets.filter((t) => t.monthKey === m.key);
      const mStats = computeResolutionStats(mTickets);
      const tStats = computeResolutionStats(tTickets);
      return {
        monthKey: m.key,
        label: m.shortLabel,
        tickets: mStats.total,
        avgResolutionHours: mStats.avgResolutionHours,
        slaPct: mStats.slaPct,
        teamAvgHours: tStats.avgResolutionHours,
      };
    });
  }, [activeMemberId, memberAllTickets, tickets]);

  // "Where the tickets went" 3-way distribution (Status, Priority, Category)
  const memberBreakdowns = useMemo(() => {
    const scoped =
      breakdownStatusFilter === 'all'
        ? memberPeriodTickets
        : memberPeriodTickets.filter((t) => t.status === breakdownStatusFilter);
    const total = Math.max(1, scoped.length);

    const statusOrder: TicketStatus[] = ['closed', 'open', 'cancelled', 'other'];
    const statusItems: BreakdownItem[] = statusOrder
      .map((st) => {
        const count = scoped.filter((t) => t.status === st).length;
        return { key: st, label: getTicketStatusLabel(st), count, pct: (count / total) * 100 };
      })
      .filter((item) => item.count > 0);

    const priorityOrder: TicketPriority[] = ['critical', 'high', 'medium', 'low'];
    const priorityItems: BreakdownItem[] = priorityOrder
      .map((pr) => {
        const count = scoped.filter((t) => t.priority === pr).length;
        return { key: pr, label: getTicketPriorityLabel(pr), count, pct: (count / total) * 100 };
      })
      .filter((item) => item.count > 0);

    const catMap = new Map<string, number>();
    for (const t of scoped) {
      catMap.set(t.category, (catMap.get(t.category) ?? 0) + 1);
    }
    const categoryItems: BreakdownItem[] = Array.from(catMap.entries())
      .map(([cat, count]) => ({ key: cat, label: cat, count, pct: (count / total) * 100 }))
      .sort((a, b) => b.count - a.count);

    return {
      totalScoped: scoped.length,
      statusItems,
      priorityItems,
      categoryItems,
    };
  }, [memberPeriodTickets, breakdownStatusFilter]);

  // Ticket filter dropdown options derived from active member's period tickets
  const ticketFilterOptions = useMemo(() => {
    const categories = Array.from(new Set(memberPeriodTickets.map((t) => t.category))).sort();
    const assignees = Array.from(new Set(memberPeriodTickets.map((t) => t.assignee))).sort();
    const requesters = Array.from(new Set(memberPeriodTickets.map((t) => t.requester))).sort();
    return { categories, assignees, requesters };
  }, [memberPeriodTickets]);

  const filteredMemberTickets = useMemo(() => {
    const q = ticketFilters.search.trim().toLowerCase();
    const dir = ticketSortDirection === 'asc' ? 1 : -1;

    return memberPeriodTickets
      .filter((t) => {
        if (ticketFilters.status !== 'all' && t.status !== ticketFilters.status) return false;
        if (ticketFilters.priority !== 'all' && t.priority !== ticketFilters.priority) return false;
        if (ticketFilters.category !== 'all' && t.category !== ticketFilters.category) return false;
        if (ticketFilters.assignee !== 'all' && t.assignee !== ticketFilters.assignee) return false;
        if (ticketFilters.requester !== 'all' && t.requester !== ticketFilters.requester)
          return false;
        if (ticketFilters.sla !== 'all' && t.sla !== ticketFilters.sla) return false;
        if (q) {
          const hay = `${t.ticketId} ${t.title} ${t.category} ${t.requester} ${t.assignee}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (ticketSortKey) {
          case 'ticketId':
            return a.ticketId.localeCompare(b.ticketId) * dir;
          case 'created':
            return a.createdAt.localeCompare(b.createdAt) * dir;
          case 'resolutionHours': {
            const av = a.resolutionHours ?? 999;
            const bv = b.resolutionHours ?? 999;
            return (av - bv) * dir;
          }
          case 'priority':
            return (getPriorityRank(a.priority) - getPriorityRank(b.priority)) * dir;
          case 'sla':
            return a.sla.localeCompare(b.sla) * dir;
          default:
            return 0;
        }
      });
  }, [memberPeriodTickets, ticketFilters, ticketSortKey, ticketSortDirection]);

  const paginatedMemberTickets = useMemo(() => {
    const start = (ticketPage - 1) * ticketPageSize;
    return filteredMemberTickets.slice(start, start + ticketPageSize);
  }, [filteredMemberTickets, ticketPage, ticketPageSize]);

  const totalTicketPages = Math.max(1, Math.ceil(filteredMemberTickets.length / ticketPageSize));

  const memberDocuments = useMemo(() => {
    if (!activeMemberId) return [];
    return documents.filter((d) => {
      if (d.memberId !== activeMemberId) return false;
      if (memberPeriodMode === 'monthly' && d.monthKey !== selectedMonth) return false;
      return true;
    });
  }, [documents, activeMemberId, memberPeriodMode, selectedMonth]);

  const updateTicketFilter = useCallback(
    <K extends keyof TicketFilters>(key: K, value: TicketFilters[K]) => {
      setTicketFilters((prev) => ({ ...prev, [key]: value }));
      setTicketPage(1);
    },
    []
  );

  const resetTicketFilters = useCallback(() => {
    setTicketFilters(DEFAULT_TICKET_FILTERS);
    setTicketPage(1);
  }, []);

  const toggleTicketSort = useCallback((key: TicketSortKey) => {
    setTicketSortKey((prev) => {
      if (prev === key) {
        setTicketSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
        return prev;
      }
      setTicketSortDirection(key === 'ticketId' ? 'asc' : 'desc');
      return key;
    });
  }, []);

  const hasActiveTicketFilters =
    ticketFilters.search.trim().length > 0 ||
    ticketFilters.status !== 'all' ||
    ticketFilters.priority !== 'all' ||
    ticketFilters.category !== 'all' ||
    ticketFilters.assignee !== 'all' ||
    ticketFilters.requester !== 'all' ||
    ticketFilters.sla !== 'all';

  // ==================== ACTIONS & MUTATIONS ====================

  const importTicketsForMember = useCallback(
    (memberId: string, monthKey: string, batchSize: number, customFileName?: string) => {
      const target = members.find((m) => m.id === memberId);
      if (!target) return;
      const { tickets: newTickets, doc } = buildSampleImportBatch(target, monthKey, batchSize);
      const finalDoc = customFileName ? { ...doc, fileName: customFileName } : doc;

      setTickets((prev) => [...newTickets, ...prev]);
      setDocuments((prev) => [finalDoc, ...prev]);

      // The file is not parsed: rows are generated sample data, so the toast must say so.
      toast.success(`Added ${newTickets.length} sample tickets for ${target.name}`, {
        description: `${getMonthLabel(monthKey)} · ${finalDoc.fileName}`,
      });
    },
    [members]
  );

  const deleteDocument = useCallback(
    (docId: string) => {
      const removed = documents.filter((d) => d.id === docId);
      setDocuments((curr) => curr.filter((d) => d.id !== docId));
      toast.success('Document removed', {
        action: {
          label: 'Undo',
          onClick: () => setDocuments((curr) => restoreRemoved(curr, removed)),
        },
      });
    },
    [documents]
  );

  const handleExportTeamCsv = useCallback(
    (scope: 'summary' | 'tickets') => {
      const periodSlug = teamTab === 'yearly' ? '2026-full-year' : selectedMonth;
      if (scope === 'summary') {
        exportTeamSummaryCsv(filteredMemberMetrics, `team-performance-${periodSlug}.csv`);
        toast.success('Exported team performance CSV', {
          description: `team-performance-${periodSlug}.csv`,
        });
      } else {
        exportTicketsCsv(teamPeriodTickets, `team-tickets-${periodSlug}.csv`);
        toast.success(`Exported ${teamPeriodTickets.length} team tickets`, {
          description: `team-tickets-${periodSlug}.csv`,
        });
      }
    },
    [filteredMemberMetrics, teamPeriodTickets, teamTab, selectedMonth]
  );

  const handleDownloadYearPack = useCallback(() => {
    if (!activeMember) return;
    const filename = `${activeMember.handle.replace('@', '')}-2026-year-pack.csv`;
    exportTicketsCsv(memberAllTickets, filename);
    toast.success(`Downloaded ${memberAllTickets.length} tickets for ${activeMember.name}`, {
      description: `${memberAllTickets.length} tickets · ${filename}`,
    });
  }, [activeMember, memberAllTickets]);

  const handleExportMemberTickets = useCallback(() => {
    if (!activeMember) return;
    const slug = memberPeriodMode === 'yearly' ? '2026' : selectedMonth;
    const filename = `${activeMember.handle.replace('@', '')}-tickets-${slug}.csv`;
    exportTicketsCsv(filteredMemberTickets, filename);
    toast.success(`Exported ${filteredMemberTickets.length} tickets`, { description: filename });
  }, [activeMember, filteredMemberTickets, memberPeriodMode, selectedMonth]);

  const handleDownloadDocument = useCallback((doc: PerformanceDocument) => {
    downloadPerformanceDocument(doc);
    toast.success(`Downloaded ${doc.fileName}`);
  }, []);

  return {
    members,
    activeMemberId,
    activeMember,
    activeMemberIndex,
    openMemberPerformance,
    backToTeam,
    stepActiveMember,

    // Team state
    teamTab,
    setTeamTab,
    selectedMonth,
    setSelectedMonth,
    teamKpis,
    teamTrendSeries,
    allMemberMetrics,
    filteredMemberMetrics,
    memberSearch,
    setMemberSearch,
    memberScopeFilter,
    setMemberScopeFilter,
    memberSortKey,
    memberSortDirection,
    toggleMemberSort,
    teamDocuments,

    // Member state
    memberPeriodMode,
    setMemberPeriodMode,
    memberKpis,
    member12MonthTrend,
    breakdownStatusFilter,
    setBreakdownStatusFilter,
    memberBreakdowns,
    ticketFilters,
    ticketFilterOptions,
    filteredMemberTickets,
    paginatedMemberTickets,
    ticketPage,
    setTicketPage,
    ticketPageSize,
    setTicketPageSize: (size: number) => {
      setTicketPageSize(size);
      setTicketPage(1);
    },
    totalTicketPages,
    ticketSortKey,
    ticketSortDirection,
    toggleTicketSort,
    updateTicketFilter,
    resetTicketFilters,
    hasActiveTicketFilters,
    memberDocuments,

    // Mutations & exports
    importTicketsForMember,
    deleteDocument,
    handleExportTeamCsv,
    handleDownloadYearPack,
    handleExportMemberTickets,
    handleDownloadDocument,
  };
}
