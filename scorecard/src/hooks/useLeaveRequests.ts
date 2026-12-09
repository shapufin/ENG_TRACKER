import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  HISTORICAL_ARCHIVE_BASELINE,
  INITIAL_LEAVE_EMPLOYEES,
  INITIAL_LEAVE_RECORDS,
} from '@/src/data/mockLeaveData';
import { applyBalanceDelta, balanceDelta } from '@/src/lib/leaveBalance';
import { captureById, restoreById } from '@/src/lib/undoById';
import {
  countWorkingDays,
  exportLeaveRequestsCsv,
  formatMonthHeading,
  rangesOverlap,
} from '@/src/lib/utils';
import type {
  EmployeeLeaveSummary,
  EmployeeSortKey,
  LeaveEmployee,
  LeaveFilters,
  LeaveRecord,
  LeaveStatus,
  LeaveType,
  LeaveViewMode,
  MonthlyLeaveSection,
  SortDirection,
} from '@/src/types/leaveRequests';

const DEFAULT_FILTERS: LeaveFilters = {
  viewMode: 'by-employee',
  status: 'all',
  type: 'all',
  manager: 'all',
  lineManager: 'all',
  team: 'all',
  search: '',
  startDate: '',
  endDate: '',
  lowBalanceOnly: false,
  sortKey: 'pending',
  sortDirection: 'desc',
};

/**
 * Modular state & mutation adapter for the Leave Requests workspace.
 * Replace local setRecords/setEmployees calls with Django REST Framework API calls
 * while keeping all presentational components untouched.
 */
export function useLeaveRequests() {
  const [employees, setEmployees] = useState<LeaveEmployee[]>(INITIAL_LEAVE_EMPLOYEES);
  const [records, setRecords] = useState<LeaveRecord[]>(INITIAL_LEAVE_RECORDS);
  const [filters, setFilters] = useState<LeaveFilters>(DEFAULT_FILTERS);
  const [inspectedEmployeeId, setInspectedEmployeeId] = useState<string | null>(null);
  const [selectedRecordIds, setSelectedRecordIds] = useState<Set<string>>(new Set());

  const employeesById = useMemo(() => {
    const map: Record<string, LeaveEmployee> = {};
    for (const emp of employees) map[emp.id] = emp;
    return map;
  }, [employees]);

  // Global KPI stats across organization (baseline + live state deltas)
  const kpis = useMemo(() => {
    const baseVac = HISTORICAL_ARCHIVE_BASELINE.approvedVacationCount;
    const baseSick = HISTORICAL_ARCHIVE_BASELINE.approvedSickCount;
    const baseRec = HISTORICAL_ARCHIVE_BASELINE.approvedRecoveryCount;

    const livePending = records.filter((r) => r.status === 'pending').length;
    const liveApproved = records.filter((r) => r.status === 'approved').length;
    const liveRejected = records.filter((r) => r.status === 'rejected').length;

    const liveVacation = records.filter((r) => r.type === 'vacation').length;
    const liveSick = records.filter((r) => r.type === 'sick').length;
    const liveRecovery = records.filter((r) => r.type === 'recovery').length;

    const total = baseVac + baseSick + baseRec + records.length;
    const approved = baseVac + baseSick + baseRec + liveApproved;
    const pending = livePending;
    const rejected = liveRejected;

    const vacation = baseVac + liveVacation;
    const sick = baseSick + liveSick;
    const recovery = baseRec + liveRecovery;

    const exhaustedCount = employees.filter((e) => e.balanceLeft <= 0).length;
    const lowBalanceCount = employees.filter((e) => e.balanceLeft > 0 && e.balanceLeft <= 5).length;

    return {
      total,
      pending,
      approved,
      rejected,
      vacation,
      sick,
      recovery,
      exhaustedCount,
      lowBalanceCount,
      totalLowWatch: exhaustedCount + lowBalanceCount,
    };
  }, [records, employees]);

  // Filtered individual leave records
  const filteredRecords = useMemo(() => {
    const q = filters.search.trim().toLowerCase();

    return records
      .filter((rec) => {
        const emp = employeesById[rec.employeeId];
        if (!emp) return false;
        if (filters.status !== 'all' && rec.status !== filters.status) return false;
        if (filters.type !== 'all' && rec.type !== filters.type) return false;
        if (filters.manager !== 'all' && emp.manager !== filters.manager) return false;
        if (filters.lineManager !== 'all' && emp.lineManager !== filters.lineManager) return false;
        if (filters.team !== 'all' && emp.team !== filters.team) return false;
        if (filters.lowBalanceOnly && emp.balanceLeft > 5) return false;

        if (filters.startDate || filters.endDate) {
          const rangeStart = filters.startDate || '1900-01-01';
          const rangeEnd = filters.endDate || '2999-12-31';
          if (!rangesOverlap(rec.startDate, rec.endDate, rangeStart, rangeEnd)) return false;
        }

        if (q) {
          const haystack = [
            emp.name,
            emp.handle,
            emp.team,
            emp.manager,
            emp.lineManager,
            rec.reason ?? '',
            rec.importSource ?? '',
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }

        return true;
      })
      .sort((a, b) => {
        // Always float pending first when status is all, then newest startDate first
        if (filters.status === 'all' && a.status !== b.status) {
          if (a.status === 'pending') return -1;
          if (b.status === 'pending') return 1;
        }
        return b.startDate.localeCompare(a.startDate);
      });
  }, [records, employeesById, filters]);

  // Per-employee rollup summaries for "By Employee" view
  const employeeSummaries = useMemo<EmployeeLeaveSummary[]>(() => {
    const filteredByEmp = new Map<string, LeaveRecord[]>();
    for (const rec of filteredRecords) {
      const list = filteredByEmp.get(rec.employeeId) ?? [];
      list.push(rec);
      filteredByEmp.set(rec.employeeId, list);
    }

    const allByEmp = new Map<string, LeaveRecord[]>();
    for (const rec of records) {
      const list = allByEmp.get(rec.employeeId) ?? [];
      list.push(rec);
      allByEmp.set(rec.employeeId, list);
    }

    const summaries: EmployeeLeaveSummary[] = [];

    for (const emp of employees) {
      const matched = filteredByEmp.get(emp.id) ?? [];
      if (matched.length === 0) continue;

      const allForEmp = [...(allByEmp.get(emp.id) ?? [])].sort((a, b) =>
        b.startDate.localeCompare(a.startDate)
      );

      const pendingList = matched.filter((r) => r.status === 'pending');
      const approvedList = matched.filter((r) => r.status === 'approved');

      summaries.push({
        employee: emp,
        filteredRequests: matched,
        allRequests: allForEmp,
        requestCount: matched.length,
        vacationCount: matched.filter((r) => r.type === 'vacation').length,
        sickCount: matched.filter((r) => r.type === 'sick').length,
        recoveryCount: matched.filter((r) => r.type === 'recovery').length,
        daysTaken: matched.reduce((s, r) => s + r.days, 0),
        pendingCount: pendingList.length,
        pendingDays: pendingList.reduce((s, r) => s + r.days, 0),
        approvedDays: approvedList.reduce((s, r) => s + r.days, 0),
        nextPending: pendingList[0] ?? null,
      });
    }

    const dir = filters.sortDirection === 'asc' ? 1 : -1;
    return summaries.sort((a, b) => {
      switch (filters.sortKey) {
        case 'employee':
          return a.employee.name.localeCompare(b.employee.name) * dir;
        case 'team':
          return (
            (a.employee.team.localeCompare(b.employee.team) ||
              a.employee.name.localeCompare(b.employee.name)) * dir
          );
        case 'requests':
          return (a.requestCount - b.requestCount || a.employee.name.localeCompare(b.employee.name)) * dir;
        case 'daysTaken':
          return (a.daysTaken - b.daysTaken || a.employee.name.localeCompare(b.employee.name)) * dir;
        case 'pending':
          return (
            (a.pendingCount - b.pendingCount ||
              a.daysTaken - b.daysTaken ||
              b.employee.name.localeCompare(a.employee.name)) * dir
          );
        case 'balanceLeft':
          return (
            (a.employee.balanceLeft - b.employee.balanceLeft ||
              a.employee.name.localeCompare(b.employee.name)) * dir
          );
        default:
          return 0;
      }
    });
  }, [employees, filteredRecords, records, filters.sortKey, filters.sortDirection]);

  // Reverse-chronological Monthly sections for "All Requests" view
  const monthlySections = useMemo<MonthlyLeaveSection[]>(() => {
    const map = new Map<string, Array<{ record: LeaveRecord; employee: LeaveEmployee }>>();
    for (const rec of filteredRecords) {
      const emp = employeesById[rec.employeeId];
      if (!emp) continue;
      const monthKey = rec.startDate.slice(0, 7);
      const list = map.get(monthKey) ?? [];
      list.push({ record: rec, employee: emp });
      map.set(monthKey, list);
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([monthKey, items]) => ({
        monthKey,
        monthLabel: formatMonthHeading(monthKey),
        items,
        totalDays: items.reduce((s, i) => s + i.record.days, 0),
        pendingCount: items.filter((i) => i.record.status === 'pending').length,
        itemIds: items.map((i) => i.record.id),
      }));
  }, [filteredRecords, employeesById]);

  // Inspected employee full summary (works even if filters change while modal is open)
  const inspectedEmployeeSummary = useMemo<EmployeeLeaveSummary | null>(() => {
    if (!inspectedEmployeeId) return null;
    const emp = employeesById[inspectedEmployeeId];
    if (!emp) return null;
    const allForEmp = records
      .filter((r) => r.employeeId === emp.id)
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
    const pendingList = allForEmp.filter((r) => r.status === 'pending');
    const approvedList = allForEmp.filter((r) => r.status === 'approved');
    return {
      employee: emp,
      filteredRequests: allForEmp,
      allRequests: allForEmp,
      requestCount: allForEmp.length,
      vacationCount: allForEmp.filter((r) => r.type === 'vacation').length,
      sickCount: allForEmp.filter((r) => r.type === 'sick').length,
      recoveryCount: allForEmp.filter((r) => r.type === 'recovery').length,
      daysTaken: allForEmp.reduce((s, r) => s + r.days, 0),
      pendingCount: pendingList.length,
      pendingDays: pendingList.reduce((s, r) => s + r.days, 0),
      approvedDays: approvedList.reduce((s, r) => s + r.days, 0),
      nextPending: pendingList[0] ?? null,
    };
  }, [inspectedEmployeeId, employeesById, records]);

  // Find teammates in the same team overlapping a given leave record
  const findTeamOverlaps = useCallback(
    (target: LeaveRecord): Array<{ record: LeaveRecord; employee: LeaveEmployee }> => {
      const targetEmp = employeesById[target.employeeId];
      if (!targetEmp) return [];
      const matches: Array<{ record: LeaveRecord; employee: LeaveEmployee }> = [];
      for (const rec of records) {
        if (rec.id === target.id || rec.employeeId === target.employeeId) continue;
        if (rec.status === 'rejected') continue;
        const peer = employeesById[rec.employeeId];
        if (!peer || peer.team !== targetEmp.team) continue;
        if (rangesOverlap(target.startDate, target.endDate, rec.startDate, rec.endDate)) {
          matches.push({ record: rec, employee: peer });
        }
      }
      return matches;
    },
    [records, employeesById]
  );

  // Filter helpers
  const updateFilter = useCallback(
    <K extends keyof LeaveFilters>(key: K, value: LeaveFilters[K]) => {
      setFilters((prev) => ({ ...prev, [key]: value }));
    },
    []
  );

  const setViewMode = useCallback((viewMode: LeaveViewMode) => {
    setFilters((prev) => ({ ...prev, viewMode }));
    setSelectedRecordIds(new Set());
  }, []);

  const toggleSort = useCallback((key: EmployeeSortKey) => {
    setFilters((prev) => {
      if (prev.sortKey === key) {
        const nextDir: SortDirection = prev.sortDirection === 'asc' ? 'desc' : 'asc';
        return { ...prev, sortDirection: nextDir };
      }
      return {
        ...prev,
        sortKey: key,
        sortDirection: key === 'employee' || key === 'team' ? 'asc' : 'desc',
      };
    });
  }, []);

  const resetFilters = useCallback(() => {
    setFilters((prev) => ({
      ...DEFAULT_FILTERS,
      viewMode: prev.viewMode,
    }));
  }, []);

  // Selection helpers (for All Requests bulk review)
  const toggleRecordSelection = useCallback((id: string) => {
    setSelectedRecordIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleGroupSelection = useCallback((ids: string[]) => {
    setSelectedRecordIds((prev) => {
      const next = new Set(prev);
      const allSelected = ids.every((id) => next.has(id));
      if (allSelected) ids.forEach((id) => next.delete(id));
      else ids.forEach((id) => next.add(id));
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedRecordIds(new Set());
  }, []);

  // Optimistic Status Mutation (Approve / Reject / Revert) with live balance sync + Undo toast
  const mutateLeaveStatus = useCallback(
    (ids: string[], nextStatus: LeaveStatus, rejectionReason?: string) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const prevById = captureById(records, ids);

      // Balance change per employee; the balance may go negative (warned, never clamped)
      const balanceDeltaByEmp = new Map<string, number>();
      for (const rec of records) {
        if (!idSet.has(rec.id)) continue;
        const delta = balanceDelta(rec, nextStatus);
        if (delta !== 0) {
          balanceDeltaByEmp.set(rec.employeeId, (balanceDeltaByEmp.get(rec.employeeId) ?? 0) + delta);
        }
      }

      const updatedRecords = records.map((rec) => {
        if (!idSet.has(rec.id)) return rec;
        return {
          ...rec,
          status: nextStatus,
          rejectionReason:
            nextStatus === 'rejected'
              ? rejectionReason?.trim() || 'Declined by manager'
              : undefined,
          reviewedBy: nextStatus === 'pending' ? undefined : 'You (HR / Manager)',
          reviewedAt: nextStatus === 'pending' ? undefined : '04/12/2026 09:25',
        };
      });

      setRecords(updatedRecords);

      if (balanceDeltaByEmp.size > 0) {
        setEmployees((curr) =>
          curr.map((emp) => {
            const delta = balanceDeltaByEmp.get(emp.id);
            if (!delta) return emp;
            return { ...emp, balanceLeft: applyBalanceDelta(emp.balanceLeft, delta) };
          })
        );

        const overdrawn = employees
          .filter((emp) => {
            const delta = balanceDeltaByEmp.get(emp.id);
            return delta !== undefined && applyBalanceDelta(emp.balanceLeft, delta) < 0;
          })
          .map((emp) => emp.name);
        if (overdrawn.length > 0) {
          toast.warning(`Balance below zero: ${overdrawn.join(', ')}`, {
            description: 'Approved days exceed the remaining balance. The overdraft is recorded.',
          });
        }
      }

      setSelectedRecordIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });

      const verb =
        nextStatus === 'approved'
          ? 'Approved'
          : nextStatus === 'rejected'
          ? 'Rejected'
          : 'Reopened';

      toast.success(`${verb} ${ids.length} leave ${ids.length === 1 ? 'request' : 'requests'}`, {
        description: rejectionReason
          ? `Reason: ${rejectionReason}`
          : 'Leave balances and request counters updated.',
        action: {
          label: 'Undo',
          onClick: () => {
            setRecords((curr) => restoreById(curr, prevById));
            // Reverse only this action's balance change, so later edits are kept.
            setEmployees((curr) =>
              curr.map((emp) => {
                const delta = balanceDeltaByEmp.get(emp.id);
                if (!delta) return emp;
                return { ...emp, balanceLeft: applyBalanceDelta(emp.balanceLeft, -delta) };
              })
            );
            toast.info('Change reverted');
          },
        },
      });
    },
    [records, employees]
  );

  // Add new leave request
  const addLeaveRequest = useCallback(
    (payload: {
      employeeId: string;
      type: LeaveType;
      startDate: string;
      endDate: string;
      reason: string;
    }) => {
      const safeEnd = payload.endDate >= payload.startDate ? payload.endDate : payload.startDate;
      const days = countWorkingDays(payload.startDate, safeEnd);
      const newRec: LeaveRecord = {
        id: `LV-2026-${Math.floor(110 + Math.random() * 800)}`,
        employeeId: payload.employeeId,
        startDate: payload.startDate,
        endDate: safeEnd,
        days,
        type: payload.type,
        status: 'pending',
        reason: payload.reason.trim() || 'Logged directly via Leave Requests.',
        submittedAt: '04/12/2026 09:30',
      };
      setRecords((prev) => [newRec, ...prev]);
      const emp = employeesById[payload.employeeId];
      toast.success(`Logged ${days}d leave for ${emp?.name ?? 'employee'}`);
    },
    [employeesById]
  );

  // Step through employees while modal is open
  const stepInspectedEmployee = useCallback(
    (delta: -1 | 1) => {
      if (!inspectedEmployeeId) return;
      const idx = employeeSummaries.findIndex((s) => s.employee.id === inspectedEmployeeId);
      if (idx === -1) return;
      const next = idx + delta;
      if (next >= 0 && next < employeeSummaries.length) {
        setInspectedEmployeeId(employeeSummaries[next].employee.id);
      }
    },
    [inspectedEmployeeId, employeeSummaries]
  );

  const exportCsv = useCallback(
    (scope: 'filtered' | 'pending' | 'all' | 'employee', employeeId?: string) => {
      let target: LeaveRecord[] = filteredRecords;
      let filename = 'leave-requests-filtered.csv';

      if (scope === 'pending') {
        target = records.filter((r) => r.status === 'pending');
        filename = 'leave-requests-pending.csv';
      } else if (scope === 'all') {
        target = records;
        filename = 'leave-requests-all-2026.csv';
      } else if (scope === 'employee' && employeeId) {
        target = records.filter((r) => r.employeeId === employeeId);
        const emp = employeesById[employeeId];
        filename = `leave-history-${(emp?.handle ?? employeeId).replace('@', '')}.csv`;
      }

      if (target.length === 0) {
        toast.info('No matching leave records to export');
        return;
      }

      exportLeaveRequestsCsv(target, employeesById, filename);
      toast.success(`Exported ${target.length} records`, { description: filename });
    },
    [filteredRecords, records, employeesById]
  );

  const hasActiveFilters =
    filters.status !== 'all' ||
    filters.type !== 'all' ||
    filters.manager !== 'all' ||
    filters.lineManager !== 'all' ||
    filters.team !== 'all' ||
    filters.search.trim().length > 0 ||
    filters.startDate.length > 0 ||
    filters.endDate.length > 0 ||
    filters.lowBalanceOnly;

  const inspectedEmployeeIndex = inspectedEmployeeId
    ? employeeSummaries.findIndex((s) => s.employee.id === inspectedEmployeeId)
    : -1;

  return {
    employees,
    records,
    employeesById,
    filters,
    kpis,
    filteredRecords,
    employeeSummaries,
    monthlySections,
    inspectedEmployeeId,
    inspectedEmployeeSummary,
    inspectedEmployeeIndex,
    selectedRecordIds,
    hasActiveFilters,
    updateFilter,
    setViewMode,
    toggleSort,
    resetFilters,
    setInspectedEmployeeId,
    stepInspectedEmployee,
    toggleRecordSelection,
    toggleGroupSelection,
    clearSelection,
    mutateLeaveStatus,
    addLeaveRequest,
    findTeamOverlaps,
    exportCsv,
  };
}
