import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  CURRENT_OVERTIME_USER,
  INITIAL_OVERTIME_ENTRIES,
} from '@/src/data/mockOvertimeData';
import { captureById, restoreById, restoreRemoved } from '@/src/lib/undoById';
import {
  calculateShiftDuration,
  classifyShiftBand,
  exportOvertimeCsv,
  exportOvertimeJson,
  formatHours,
  timeBlocksOverlap,
} from '@/src/lib/overtimeUtils';
import type {
  OvertimeColumnVisibility,
  OvertimeDayGroup,
  OvertimeEntry,
  OvertimeFilters,
  OvertimeFormPayload,
  OvertimeSortKey,
  OvertimeStatus,
  OvertimeViewMode,
  SortDirection,
} from '@/src/types/overtime';

const DEFAULT_FILTERS: OvertimeFilters = {
  viewMode: 'grouped-by-day',
  status: 'all',
  client: 'all',
  payroll: 'all',
  search: '',
  startDate: '2026-11-01',
  endDate: '2026-11-30',
  sortKey: 'date',
  sortDirection: 'desc',
};

const DEFAULT_COLUMNS: OvertimeColumnVisibility = {
  employee: true,
  client: true,
  ticketId: true,
  hours: true,
  payroll: true,
  evidence: false,
  status: true,
};

/**
 * Modular DRF-ready state & mutation adapter for the Overtime page.
 * Swap local state mutations with Django REST Framework API calls without
 * modifying any presentational component.
 */
export function useOvertime() {
  const [entries, setEntries] = useState<OvertimeEntry[]>(INITIAL_OVERTIME_ENTRIES);
  const [filters, setFilters] = useState<OvertimeFilters>(DEFAULT_FILTERS);
  const [columns, setColumns] = useState<OvertimeColumnVisibility>(DEFAULT_COLUMNS);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [inspectedEntryId, setInspectedEntryId] = useState<string | null>(null);

  // Entries inside the active date window (powers KPI strip accurately, fixing the "0" bug)
  const periodEntries = useMemo(() => {
    return entries.filter((entry) => {
      if (filters.startDate && entry.date < filters.startDate) return false;
      if (filters.endDate && entry.date > filters.endDate) return false;
      return true;
    });
  }, [entries, filters.startDate, filters.endDate]);

  // Live KPI metrics derived directly from the active date window
  const kpis = useMemo(() => {
    let totalHours = 0;
    let approvedHours = 0;
    let pendingHours = 0;
    let rejectedHours = 0;

    let approvedCount = 0;
    let pendingCount = 0;
    let rejectedCount = 0;
    let nightOrWeekendCount = 0;

    const hoursByClient = new Map<string, number>();

    for (const entry of periodEntries) {
      totalHours += entry.hours;
      if (entry.status === 'approved') {
        approvedHours += entry.hours;
        approvedCount += 1;
      } else if (entry.status === 'pending') {
        pendingHours += entry.hours;
        pendingCount += 1;
      } else {
        rejectedHours += entry.hours;
        rejectedCount += 1;
      }

      const band = classifyShiftBand(entry.date, entry.startTime, entry.endTime);
      if (band === 'night' || band === 'weekend') {
        nightOrWeekendCount += 1;
      }

      hoursByClient.set(entry.client, (hoursByClient.get(entry.client) ?? 0) + entry.hours);
    }

    const clientBreakdown = Array.from(hoursByClient.entries())
      .map(([client, hours]) => ({ client, hours }))
      .sort((a, b) => b.hours - a.hours);

    return {
      totalHours,
      totalEntries: periodEntries.length,
      approvedHours,
      approvedCount,
      pendingHours,
      pendingCount,
      rejectedHours,
      rejectedCount,
      nightOrWeekendCount,
      clientBreakdown,
    };
  }, [periodEntries]);

  // Available unique clients in the dataset
  const availableClients = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => set.add(e.client));
    return Array.from(set).sort();
  }, [entries]);

  // Filtered + sorted flat entries
  const filteredEntries = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    const dir = filters.sortDirection === 'asc' ? 1 : -1;

    return periodEntries
      .filter((entry) => {
        if (filters.status !== 'all' && entry.status !== filters.status) return false;
        if (filters.client !== 'all' && entry.client !== filters.client) return false;
        if (filters.payroll !== 'all' && entry.payroll !== filters.payroll) return false;
        if (q) {
          const haystack = [
            entry.client,
            entry.ticketId,
            entry.employeeName,
            entry.employeeHandle,
            entry.description,
            entry.date,
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (filters.sortKey) {
          case 'date':
            return (
              (a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)) * dir
            );
          case 'employee':
            return (
              (a.employeeName.localeCompare(b.employeeName) || b.date.localeCompare(a.date)) * dir
            );
          case 'client':
            return (a.client.localeCompare(b.client) || b.date.localeCompare(a.date)) * dir;
          case 'ticketId':
            return a.ticketId.localeCompare(b.ticketId) * dir;
          case 'hours':
            return (a.hours - b.hours || b.date.localeCompare(a.date)) * dir;
          case 'status':
            return (a.status.localeCompare(b.status) || b.date.localeCompare(a.date)) * dir;
          default:
            return 0;
        }
      });
  }, [periodEntries, filters]);

  // Same-day same-employee grouped rows (for "Grouped by Day" mode)
  const dayGroups = useMemo<OvertimeDayGroup[]>(() => {
    const map = new Map<string, OvertimeEntry[]>();
    for (const entry of filteredEntries) {
      const key = `${entry.date}__${entry.employeeId}`;
      const list = map.get(key) ?? [];
      list.push(entry);
      map.set(key, list);
    }

    const groups: OvertimeDayGroup[] = [];
    for (const [groupKey, list] of map.entries()) {
      const sortedBlocks = [...list].sort((a, b) => a.startTime.localeCompare(b.startTime));
      const first = sortedBlocks[0];
      const pendingCount = sortedBlocks.filter((e) => e.status === 'pending').length;
      const approvedCount = sortedBlocks.filter((e) => e.status === 'approved').length;
      const rejectedCount = sortedBlocks.filter((e) => e.status === 'rejected').length;

      let dominantStatus: OvertimeStatus = 'approved';
      if (pendingCount > 0) dominantStatus = 'pending';
      else if (rejectedCount === sortedBlocks.length) dominantStatus = 'rejected';

      const clients = Array.from(new Set(sortedBlocks.map((e) => e.client)));
      const bands = sortedBlocks.map((e) => classifyShiftBand(e.date, e.startTime, e.endTime));

      groups.push({
        groupKey,
        date: first.date,
        employeeId: first.employeeId,
        employeeName: first.employeeName,
        employeeInitials: first.employeeInitials,
        employeeHandle: first.employeeHandle,
        entries: sortedBlocks,
        entryIds: sortedBlocks.map((e) => e.id),
        totalHours: sortedBlocks.reduce((s, e) => s + e.hours, 0),
        clients,
        pendingCount,
        approvedCount,
        rejectedCount,
        dominantStatus,
        hasNightShift: bands.includes('night'),
        hasWeekend: bands.includes('weekend'),
      });
    }

    const dir = filters.sortDirection === 'asc' ? 1 : -1;
    return groups.sort((a, b) => {
      switch (filters.sortKey) {
        case 'date':
          return a.date.localeCompare(b.date) * dir;
        case 'employee':
          return (a.employeeName.localeCompare(b.employeeName) || b.date.localeCompare(a.date)) * dir;
        case 'client':
          return (
            ((a.clients[0] ?? '').localeCompare(b.clients[0] ?? '') ||
              b.date.localeCompare(a.date)) * dir
          );
        case 'hours':
          return (a.totalHours - b.totalHours || b.date.localeCompare(a.date)) * dir;
        case 'status':
          return (
            (a.dominantStatus.localeCompare(b.dominantStatus) || b.date.localeCompare(a.date)) *
            dir
          );
        default:
          return b.date.localeCompare(a.date);
      }
    });
  }, [filteredEntries, filters.sortKey, filters.sortDirection]);

  const inspectedEntry = useMemo(
    () => (inspectedEntryId ? entries.find((e) => e.id === inspectedEntryId) ?? null : null),
    [entries, inspectedEntryId]
  );

  // Filter & Column controls
  // A filter change clears the selection so bulk actions never act on rows the user cannot see.
  const updateFilter = useCallback(
    <K extends keyof OvertimeFilters>(key: K, value: OvertimeFilters[K]) => {
      setFilters((prev) => ({ ...prev, [key]: value }));
      setSelectedIds(new Set());
    },
    []
  );

  const setViewMode = useCallback((viewMode: OvertimeViewMode) => {
    setFilters((prev) => ({ ...prev, viewMode }));
    setSelectedIds(new Set());
  }, []);

  const toggleSort = useCallback((key: OvertimeSortKey) => {
    setFilters((prev) => {
      if (prev.sortKey === key) {
        const nextDir: SortDirection = prev.sortDirection === 'asc' ? 'desc' : 'asc';
        return { ...prev, sortDirection: nextDir };
      }
      return {
        ...prev,
        sortKey: key,
        sortDirection: key === 'client' || key === 'employee' ? 'asc' : 'desc',
      };
    });
  }, []);

  const toggleColumn = useCallback((col: keyof OvertimeColumnVisibility) => {
    setColumns((prev) => ({ ...prev, [col]: !prev[col] }));
  }, []);

  const resetFilters = useCallback(() => {
    setFilters((prev) => ({
      ...DEFAULT_FILTERS,
      viewMode: prev.viewMode,
    }));
    setSelectedIds(new Set());
  }, []);

  const visibleColumnCount = useMemo(() => {
    // Date is always visible (+1), plus toggled optional columns (out of 8 total)
    return 1 + Object.values(columns).filter(Boolean).length;
  }, [columns]);

  // Selection helpers
  const toggleEntrySelection = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleBatchSelection = useCallback((ids: string[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = ids.length > 0 && ids.every((id) => next.has(id));
      if (allSelected) ids.forEach((id) => next.delete(id));
      else ids.forEach((id) => next.add(id));
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  // Overlap helper for the Add/Edit modal
  const findSameDayOverlaps = useCallback(
    (date: string, startTime: string, endTime: string, excludeId?: string) => {
      if (!date || !startTime || !endTime) return [];
      return entries.filter((entry) => {
        if (entry.id === excludeId) return false;
        if (entry.date !== date) return false;
        if (entry.status === 'rejected') return false;
        return timeBlocksOverlap(startTime, endTime, entry.startTime, entry.endTime);
      });
    },
    [entries]
  );

  // Create or update overtime entry
  const saveOvertimeEntry = useCallback(
    (payload: OvertimeFormPayload) => {
      const calc = calculateShiftDuration(payload.startTime, payload.endTime);
      if (!calc) {
        toast.error('Please enter valid start and end times');
        return false;
      }

      if (payload.id) {
        // An edit to an approved entry changes approved hours, so it goes back to review.
        setEntries((prev) =>
          prev.map((e) =>
            e.id === payload.id
              ? {
                  ...e,
                  client: payload.client,
                  date: payload.date,
                  startTime: payload.startTime,
                  endTime: payload.endTime,
                  hours: calc.hours,
                  overnight: calc.overnight,
                  evidenceType: payload.evidenceType,
                  ticketId: payload.ticketId.trim() || 'UNSPECIFIED',
                  payroll: payload.payroll,
                  description: payload.description.trim(),
                  ...(e.status === 'approved'
                    ? { status: 'pending', reviewedBy: undefined, reviewedAt: undefined }
                    : {}),
                }
              : e
          )
        );
        toast.success('Overtime entry updated', {
          description: `${payload.client} · ${formatHours(calc.hours)} (${payload.startTime}–${payload.endTime})`,
        });
        return true;
      }

      const newEntry: OvertimeEntry = {
        id: `OT-2026-${Math.floor(100 + Math.random() * 890)}`,
        date: payload.date,
        employeeId: CURRENT_OVERTIME_USER.id,
        employeeName: CURRENT_OVERTIME_USER.name,
        employeeInitials: CURRENT_OVERTIME_USER.initials,
        employeeHandle: CURRENT_OVERTIME_USER.handle,
        client: payload.client,
        evidenceType: payload.evidenceType,
        ticketId: payload.ticketId.trim() || 'DIRECT-LOG',
        startTime: payload.startTime,
        endTime: payload.endTime,
        hours: calc.hours,
        overnight: calc.overnight,
        payroll: payload.payroll,
        status: 'pending',
        description: payload.description.trim() || 'Logged overtime block.',
        submittedAt: '06/12/2026 09:30',
      };

      setEntries((prev) => [newEntry, ...prev]);

      // Auto-expand active date window if user logs an entry outside the currently viewed month
      setFilters((prev) => {
        const next = { ...prev };
        if (prev.startDate && payload.date < prev.startDate) next.startDate = payload.date;
        if (prev.endDate && payload.date > prev.endDate) next.endDate = payload.date;
        return next;
      });

      toast.success(`Logged ${formatHours(calc.hours)} overtime for ${payload.client}`, {
        description: `${payload.startTime}–${payload.endTime} · ${newEntry.ticketId}`,
      });
      return true;
    },
    []
  );

  // Optimistic Status Mutation (Approve / Reject / Revert) with 1-click Undo
  const mutateStatus = useCallback(
    (ids: string[], nextStatus: OvertimeStatus, rejectionReason?: string) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const prevById = captureById(entries, ids);

      setEntries((curr) =>
        curr.map((e) => {
          if (!idSet.has(e.id)) return e;
          return {
            ...e,
            status: nextStatus,
            rejectionReason:
              nextStatus === 'rejected' ? rejectionReason?.trim() || 'Declined by manager' : undefined,
            reviewedBy: nextStatus === 'pending' ? undefined : 'Andrea Negro',
            reviewedAt: nextStatus === 'pending' ? undefined : '06/12/2026 09:40',
          };
        })
      );

      setSelectedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });

      const verb =
        nextStatus === 'approved' ? 'Approved' : nextStatus === 'rejected' ? 'Rejected' : 'Reopened';
      toast.success(`${verb} ${ids.length} overtime ${ids.length === 1 ? 'entry' : 'entries'}`, {
        description: rejectionReason ? `Reason: ${rejectionReason}` : 'Hours summary updated.',
        action: {
          label: 'Undo',
          onClick: () => {
            setEntries((curr) => restoreById(curr, prevById));
            toast.info('Change reverted');
          },
        },
      });
    },
    [entries]
  );

  // Optimistic Delete with Undo
  const deleteEntries = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const removed = entries.filter((e) => idSet.has(e.id));

      setEntries((curr) => curr.filter((e) => !idSet.has(e.id)));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      if (inspectedEntryId && idSet.has(inspectedEntryId)) {
        setInspectedEntryId(null);
      }

      toast.success(`Deleted ${ids.length} overtime ${ids.length === 1 ? 'entry' : 'entries'}`, {
        action: {
          label: 'Undo',
          onClick: () => {
            setEntries((curr) => restoreRemoved(curr, removed));
            toast.info('Entries restored');
          },
        },
      });
    },
    [entries, inspectedEntryId]
  );

  // Export CSV / JSON
  const exportData = useCallback(
    (format: 'csv' | 'json', scope: 'filtered' | 'selected' | 'all' = 'filtered') => {
      let target = filteredEntries;
      let suffix = 'filtered';
      if (scope === 'selected') {
        target = entries.filter((e) => selectedIds.has(e.id));
        suffix = 'selected';
      } else if (scope === 'all') {
        target = entries;
        suffix = 'all-2026';
      }

      if (target.length === 0) {
        toast.info('No overtime entries match this export scope');
        return;
      }

      const filename = `overtime-${suffix}.${format}`;
      if (format === 'csv') exportOvertimeCsv(target, filename);
      else exportOvertimeJson(target, filename);

      toast.success(`Exported ${target.length} entries as ${format.toUpperCase()}`, {
        description: filename,
      });
    },
    [filteredEntries, entries, selectedIds]
  );

  const hasActiveFilters =
    filters.status !== 'all' ||
    filters.client !== 'all' ||
    filters.payroll !== 'all' ||
    filters.search.trim().length > 0;

  return {
    entries,
    periodEntries,
    filteredEntries,
    dayGroups,
    filters,
    kpis,
    columns,
    visibleColumnCount,
    availableClients,
    selectedIds,
    inspectedEntryId,
    inspectedEntry,
    hasActiveFilters,
    updateFilter,
    setViewMode,
    toggleSort,
    toggleColumn,
    resetFilters,
    toggleEntrySelection,
    toggleBatchSelection,
    clearSelection,
    setInspectedEntryId,
    findSameDayOverlaps,
    saveOvertimeEntry,
    mutateStatus,
    deleteEntries,
    exportData,
  };
}
