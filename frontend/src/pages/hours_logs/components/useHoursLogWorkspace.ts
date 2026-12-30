import { useCallback, useMemo, useState } from "react";

export type HoursLogViewMode = "grouped" | "all";
export type HoursLogStatusFilter = "pending" | "approved" | "rejected" | null;
export type HoursLogPayrollFilter = "same_month" | "next_month" | "unassigned" | null;

export interface HoursLogMixSegment {
  key: string;
  label: string;
  hours: number;
  count: number;
  /** Underlying facet keys (differs from `key` for an aggregated "Other" bucket). */
  targetKeys: string[];
}

export interface HoursLogKpis {
  totalHours: number;
  totalEntries: number;
  approvedHours: number;
  approvedCount: number;
  approvedPercent: number;
  pendingHours: number;
  pendingCount: number;
  rejectedHours: number;
  rejectedCount: number;
  mixSegments: HoursLogMixSegment[];
}

export interface UseHoursLogWorkspaceOptions<T> {
  logs: T[];
  getHours: (row: T) => number;
  getDate: (row: T) => string;
  getStatus: (row: T) => string | undefined;
  getPayrollCode: (row: T) => "same_month" | "next_month" | "unassigned";
  getFacetKey: (row: T) => string;
  getFacetLabel: (key: string, row?: T) => string;
  matchesSearch: (row: T, normalizedQuery: string) => boolean;
  onScopeReset?: () => void;
}

/** Rejected hours are never worked time: they add up only while Rejected is selected. */
export const countedHours = (
  hours: number,
  rowStatus: string | undefined,
  filter: HoursLogStatusFilter
) => (Number.isFinite(hours) && (rowStatus !== "rejected" || filter === "rejected") ? hours : 0);

function roundHours(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatHoursValue(value: number): string {
  return String(roundHours(value));
}

export function useHoursLogWorkspace<T>({
  logs,
  getHours,
  getDate,
  getStatus,
  getPayrollCode,
  getFacetKey,
  getFacetLabel,
  matchesSearch,
  onScopeReset,
}: UseHoursLogWorkspaceOptions<T>) {
  const [viewMode, setViewModeState] = useState<HoursLogViewMode>("grouped");
  const [search, setSearchState] = useState("");
  const [status, setStatusState] = useState<HoursLogStatusFilter>(null);
  const [payroll, setPayrollState] = useState<HoursLogPayrollFilter>(null);
  const [facetKeys, setFacetKeysState] = useState<string[]>([]);

  const setViewMode = useCallback(
    (next: HoursLogViewMode) => {
      if (next !== viewMode) {
        setViewModeState(next);
        onScopeReset?.();
      }
    },
    [viewMode, onScopeReset]
  );

  const setSearch = useCallback(
    (next: string) => {
      setSearchState(next);
      onScopeReset?.();
    },
    [onScopeReset]
  );

  const setStatus = useCallback(
    (next: HoursLogStatusFilter) => {
      setStatusState(next);
      onScopeReset?.();
    },
    [onScopeReset]
  );

  const toggleStatus = useCallback(
    (target: Exclude<HoursLogStatusFilter, null>) => {
      setStatusState((prev) => (prev === target ? null : target));
      onScopeReset?.();
    },
    [onScopeReset]
  );

  const setPayroll = useCallback(
    (next: HoursLogPayrollFilter) => {
      setPayrollState(next);
      onScopeReset?.();
    },
    [onScopeReset]
  );

  const toggleFacetKeys = useCallback(
    (targetKeys: string[]) => {
      setFacetKeysState((prev) => {
        const same = prev.length === targetKeys.length && targetKeys.every((k) => prev.includes(k));
        return same ? [] : targetKeys;
      });
      onScopeReset?.();
    },
    [onScopeReset]
  );

  const setFacetKeys = useCallback(
    (next: string[]) => {
      setFacetKeysState(next);
      onScopeReset?.();
    },
    [onScopeReset]
  );

  const resetFilters = useCallback(() => {
    setSearchState("");
    setStatusState(null);
    setPayrollState(null);
    setFacetKeysState([]);
    onScopeReset?.();
  }, [onScopeReset]);

  // Compute KPIs from raw loaded logs BEFORE table-local filters.
  const kpis = useMemo<HoursLogKpis>(() => {
    let totalHours = 0;
    let approvedHours = 0;
    let approvedCount = 0;
    let pendingHours = 0;
    let pendingCount = 0;
    let rejectedHours = 0;
    let rejectedCount = 0;

    const bucketMap = new Map<string, { label: string; hours: number; count: number }>();

    for (const row of logs) {
      const h = getHours(row);
      const safeHours = Number.isFinite(h) ? h : 0;

      const rowStatus = getStatus(row);
      if (rowStatus !== "rejected") totalHours += safeHours;
      if (rowStatus === "approved") {
        approvedHours += safeHours;
        approvedCount += 1;
      } else if (rowStatus === "pending") {
        pendingHours += safeHours;
        pendingCount += 1;
      } else if (rowStatus === "rejected") {
        rejectedHours += safeHours;
        rejectedCount += 1;
      }

      const fKey = getFacetKey(row);
      const existing = bucketMap.get(fKey);
      if (existing) {
        existing.hours += countedHours(h, rowStatus, status);
        existing.count += 1;
      } else {
        bucketMap.set(fKey, {
          label: getFacetLabel(fKey, row),
          hours: countedHours(h, rowStatus, status),
          count: 1,
        });
      }
    }

    const sortedBuckets = Array.from(bucketMap.entries())
      .map(([key, val]) => ({
        key,
        label: val.label,
        hours: roundHours(val.hours),
        count: val.count,
        targetKeys: [key],
      }))
      .sort((a, b) => b.hours - a.hours || a.label.localeCompare(b.label));

    let mixSegments: HoursLogMixSegment[];
    if (sortedBuckets.length <= 4) {
      mixSegments = sortedBuckets;
    } else {
      const topThree = sortedBuckets.slice(0, 3);
      const rest = sortedBuckets.slice(3);
      mixSegments = [
        ...topThree,
        {
          key: "__other__",
          label: "Other",
          hours: roundHours(rest.reduce((acc, s) => acc + s.hours, 0)),
          count: rest.reduce((acc, s) => acc + s.count, 0),
          targetKeys: rest.map((s) => s.key),
        },
      ];
    }

    const roundedTotal = roundHours(totalHours);
    const roundedApproved = roundHours(approvedHours);

    return {
      totalHours: roundedTotal,
      totalEntries: logs.length,
      approvedHours: roundedApproved,
      approvedCount,
      approvedPercent: roundedTotal > 0 ? Math.round((roundedApproved / roundedTotal) * 100) : 0,
      pendingHours: roundHours(pendingHours),
      pendingCount,
      rejectedHours: roundHours(rejectedHours),
      rejectedCount,
      mixSegments,
    };
  }, [logs, status, getHours, getStatus, getFacetKey, getFacetLabel]);

  const statusCounts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const row of logs) {
      const s = getStatus(row);
      if (s === "pending") pending += 1;
      else if (s === "approved") approved += 1;
      else if (s === "rejected") rejected += 1;
    }
    return { all: logs.length, pending, approved, rejected };
  }, [logs, getStatus]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((row) => {
      if (status && getStatus(row) !== status) return false;
      if (payroll && getPayrollCode(row) !== payroll) return false;
      if (facetKeys.length > 0 && !facetKeys.includes(getFacetKey(row))) return false;
      if (q && !matchesSearch(row, q)) return false;
      return true;
    });
  }, [
    logs,
    search,
    status,
    payroll,
    facetKeys,
    getStatus,
    getPayrollCode,
    getFacetKey,
    matchesSearch,
  ]);

  const filteredStats = useMemo(() => {
    let hours = 0;
    const dates = new Set<string>();
    for (const row of filteredLogs) {
      hours += countedHours(getHours(row), getStatus(row), status);
      const d = getDate(row);
      if (d) dates.add(d);
    }
    return {
      hours: roundHours(hours),
      blocks: filteredLogs.length,
      days: dates.size,
    };
  }, [filteredLogs, status, getHours, getStatus, getDate]);

  const activeFilterCount =
    (search.trim() ? 1 : 0) + (status ? 1 : 0) + (payroll ? 1 : 0) + (facetKeys.length > 0 ? 1 : 0);

  return {
    viewMode,
    setViewMode,
    search,
    setSearch,
    status,
    setStatus,
    toggleStatus,
    payroll,
    setPayroll,
    facetKeys,
    setFacetKeys,
    toggleFacetKeys,
    resetFilters,
    kpis,
    statusCounts,
    filteredLogs,
    filteredStats,
    activeFilterCount,
  };
}
