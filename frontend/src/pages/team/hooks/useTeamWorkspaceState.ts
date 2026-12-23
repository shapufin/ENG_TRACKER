import { useCallback, useEffect, useMemo, useState } from "react";
import type { RowSelectionState } from "@tanstack/react-table";
import {
  clearStoredColumnVisibility,
  readStoredColumnOverride,
  writeStoredColumnOverride,
} from "@/components/ui/columnVisibilityStorage";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import type { TeamGroupingMode } from "../components/TeamFilterBar";

export type TeamTab = "overtime" | "standby" | "leave";

const TEAM_COLUMNS_STORAGE_KEY = "team-overview-columns";

const LEGACY_TABLE_VISIBILITY_KEYS = [
  "table-visibility-team-overview-overtime",
  "table-visibility-team-overview-standby",
  "table-visibility-team-overview-leave",
];

export const useTeamWorkspaceState = () => {
  const [activeTab, setActiveTab] = useState<TeamTab>("overtime");
  const [filterStatus, setFilterStatus] = useState<"all" | "pending" | "approved" | "rejected">(
    "all"
  );
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearchQuery = useDebouncedValue(searchQuery, 250);
  const isSearchDebouncing = searchQuery !== debouncedSearchQuery;
  const [filterTeam, setFilterTeam] = useState("all");
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [groupingByTab, setGroupingByTab] = useState<Record<TeamTab, TeamGroupingMode>>({
    overtime: "range",
    standby: "range",
    leave: "range",
  });
  const memberGroupMode = groupingByTab[activeTab];
  const isRangeMode = memberGroupMode === "range";
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [columnVisibility, setColumnVisibility] = useState<Record<string, boolean>>(() =>
    readStoredColumnOverride(TEAM_COLUMNS_STORAGE_KEY)
  );
  const effectiveColumnVisibility = useMemo<Record<string, boolean>>(
    () => ({ client_name: false, ...columnVisibility }),
    [columnVisibility]
  );

  useEffect(() => {
    for (const key of LEGACY_TABLE_VISIBILITY_KEYS) {
      try {
        localStorage.removeItem(key);
      } catch {
        // localStorage may be unavailable; cleanup is best-effort.
      }
    }
  }, []);

  const handleActiveTabChange = (tab: TeamTab) => {
    setRowSelection({});
    setExpandedRowId(null);
    setActiveTab(tab);
  };

  const handleFilterStatusChange = (status: "all" | "pending" | "approved" | "rejected") => {
    setRowSelection({});
    setFilterStatus(status);
  };

  const handleFilterTeamChange = (team: string) => {
    setRowSelection({});
    setFilterTeam(team);
  };

  const handleDateFromChange = (date: string) => {
    setRowSelection({});
    setDateFrom(date);
  };

  const handleDateToChange = (date: string) => {
    setRowSelection({});
    setDateTo(date);
  };

  const handleSearchChange = (query: string) => {
    setRowSelection({});
    setSearchQuery(query);
  };

  const handleMemberGroupModeChange = (mode: TeamGroupingMode) => {
    setRowSelection({});
    setExpandedRowId(null);
    setGroupingByTab((previous) => ({ ...previous, [activeTab]: mode }));
  };

  const handleResetFilters = () => {
    setRowSelection({});
    setSearchQuery("");
    setFilterStatus("all");
    setFilterTeam("all");
    setDateFrom("");
    setDateTo("");
  };

  const handleColumnVisibilityChange = useCallback((next: Record<string, boolean>) => {
    setColumnVisibility(next);
    writeStoredColumnOverride(TEAM_COLUMNS_STORAGE_KEY, next);
  }, []);

  const handleResetColumnVisibility = useCallback(() => {
    setColumnVisibility({});
    clearStoredColumnVisibility(TEAM_COLUMNS_STORAGE_KEY);
  }, []);

  return {
    activeTab,
    setActiveTab,
    handleActiveTabChange,
    filterStatus,
    handleFilterStatusChange,
    dateFrom,
    dateTo,
    handleDateFromChange,
    handleDateToChange,
    searchQuery,
    handleSearchChange,
    debouncedSearchQuery,
    isSearchDebouncing,
    filterTeam,
    handleFilterTeamChange,
    rowSelection,
    setRowSelection,
    memberGroupMode,
    isRangeMode,
    handleMemberGroupModeChange,
    handleResetFilters,
    expandedRowId,
    setExpandedRowId,
    effectiveColumnVisibility,
    handleColumnVisibilityChange,
    handleResetColumnVisibility,
  };
};
