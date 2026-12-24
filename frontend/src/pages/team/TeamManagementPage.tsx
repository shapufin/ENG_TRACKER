import { toast } from "sonner";
import React, { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTeamManagement } from "@/hooks/useTeamManagement";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { AnimatePresence } from "framer-motion";
import { PageShell } from "@/components/layout/PageShell";
import { GlassCard } from "@/components/ui/GlassCard";
import { Input } from "@/components/ui/input";
import { LoadingStateWrapper } from "@/components/ui/LoadingStateWrapper";
import { Chip } from "@/components/ui/Chip";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

import { usePermissions } from "@/context/PermissionContext";
import { Users, Clock, Calendar as CalendarIcon, Columns3 } from "lucide-react";
import { ColumnVisibilityMenu } from "@/components/ui/ColumnVisibilityMenu";
import {
  clearStoredColumnVisibility,
  readStoredColumnOverride,
  writeStoredColumnOverride,
} from "@/components/ui/columnVisibilityStorage";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import type { OvertimeLog, StandbyLog, LeaveRequest } from "@/types";
import { RecordDetailModal, type RecordDetailSiblings } from "@/components/team/RecordDetailModal";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TeamBulkOperationsPanel } from "@/components/team/TeamBulkOperationsPanel";
import { useTeamPageData } from "./hooks/useTeamPageData";
import { useTeamColumns } from "./hooks/useTeamColumns";
import { useTeamBulkActions } from "./hooks/useTeamBulkActions";
import { TeamOverviewCard } from "./components/TeamOverviewCard";
import { TeamFilterBar, type TeamGroupingMode } from "./components/TeamFilterBar";
import { TeamExportDialog } from "./components/TeamExportDialog";
import { TeamExportMenu } from "./components/TeamExportMenu";
import { TeamOvertimeBlockRows } from "./components/TeamOvertimeBlockRows";
import { TeamGroupedTables, type MonthlyTableSection } from "./components/TeamGroupedTables";
import { handleRejectConfirm } from "./teamManagementHelpers";
import { overtimeService } from "@/services/overtimeService";
import { standbyService } from "@/services/standbyService";
import {
  buildMonthlyStandbySections,
  buildStandbyRotations,
  collapseSameDayStandbyLogs,
  pendingIdsOf,
  selectedPendingRecordIds,
  selectedRecordIds,
  type StandbyRotationLog,
} from "@/lib/standbyDayGroups";
import {
  buildMonthlyOvertimeSections,
  collapseSameDayOvertimeLogs,
  type DayGroupedOvertimeLog,
} from "@/lib/overtimeDayGroups";
import {
  buildLeaveRangeClusters,
  buildMonthlyLeaveSections,
  type ClusteredLeaveRequest,
} from "@/lib/leaveRangeGroups";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { LAYOUT_ID } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { RowSelectionState } from "@tanstack/react-table";

/** Any row the Team Overview table can render, whichever tab is active. */
type TeamRow = DayGroupedOvertimeLog | StandbyRotationLog | ClusteredLeaveRequest;

// eslint-disable-next-line react-refresh/only-export-components -- card spec shared with the card-id guard test
export const TEAM_OVERTIME_CARD = {
  title: "user_name",
  hero: "hours",
  status: "status",
  meta: ["client_name", "date", "payroll_ticket"],
};
// eslint-disable-next-line react-refresh/only-export-components -- card spec shared with the card-id guard test
export const TEAM_OVERTIME_DAY_CARD = {
  title: "user_name",
  hero: "hours",
  status: "status",
  meta: ["date", "blocks", "client_name", "payroll_ticket"],
};
// eslint-disable-next-line react-refresh/only-export-components -- card spec shared with the card-id guard test
export const TEAM_STANDBY_CARD = {
  title: "user_name",
  hero: "hours",
  status: "status",
  meta: ["date"],
};
// eslint-disable-next-line react-refresh/only-export-components -- card spec shared with the card-id guard test
export const TEAM_STANDBY_ROTATION_CARD = {
  title: "user_name",
  hero: "hours",
  status: "status",
  meta: ["date", "breakdown"],
};
// eslint-disable-next-line react-refresh/only-export-components -- card spec shared with the card-id guard test
export const TEAM_LEAVE_CARD = {
  title: "user_name",
  hero: "days_requested",
  status: "status",
  meta: ["request_type", "start_date", "end_date", "user_leave_balance"],
};
// eslint-disable-next-line react-refresh/only-export-components -- card spec shared with the card-id guard test
export const TEAM_LEAVE_RANGE_CARD = {
  title: "user_name",
  hero: "days_requested",
  status: "status",
  meta: ["request_type", "start_date", "end_date", "user_leave_balance"],
};

/** One Columns menu for the whole Team page; the v2 override is shared by every tab. */
const TEAM_COLUMNS_STORAGE_KEY = "team-overview-columns";

const LEGACY_TABLE_VISIBILITY_KEYS = [
  "table-visibility-team-overview-overtime",
  "table-visibility-team-overview-standby",
  "table-visibility-team-overview-leave",
];

const pluralize = (n: number, singular: string, plural?: string) =>
  `${n} ${n === 1 ? singular : (plural ?? `${singular}s`)}`;

const buildOvertimeSections = (
  rows: DayGroupedOvertimeLog[]
): MonthlyTableSection<DayGroupedOvertimeLog>[] =>
  buildMonthlyOvertimeSections(rows).map((s) => ({
    key: s.monthKey,
    title: s.monthLabel,
    rows: s.rows,
    summary: `${s.totalBlocks} ${s.totalBlocks === 1 ? "block" : "blocks"} · ${s.totalHours.toFixed(1)}h`,
    pendingLabel: s.pendingCount > 0 ? `${s.pendingCount} pending` : undefined,
  }));

const buildStandbySections = (
  rows: StandbyRotationLog[]
): MonthlyTableSection<StandbyRotationLog>[] =>
  buildMonthlyStandbySections(rows).map((s) => ({
    key: s.monthKey,
    title: s.monthLabel,
    rows: s.rows,
    summary: `${s.totalShifts} ${s.totalShifts === 1 ? "shift" : "shifts"} · ${s.totalHours.toFixed(0)}h`,
    pendingLabel: s.pendingCount > 0 ? `${s.pendingCount} pending` : undefined,
  }));

const buildLeaveSections = (
  rows: ClusteredLeaveRequest[]
): MonthlyTableSection<ClusteredLeaveRequest>[] =>
  buildMonthlyLeaveSections(rows).map((s) => ({
    key: s.monthKey,
    title: s.monthLabel,
    rows: s.rows,
    summary: `${s.totalRequests} ${s.totalRequests === 1 ? "request" : "requests"} · ${s.totalDays}d`,
    pendingLabel: s.pendingCount > 0 ? `${s.pendingCount} pending` : undefined,
  }));

const getLeaveRowClassName = (row: ClusteredLeaveRequest) =>
  cn("hover:bg-table-hover", row.cluster_id && "shadow-[inset_3px_0_0_hsl(var(--tone-info-text))]");

const QUICK_REJECTION_REASONS = [
  "Missing ticket reference",
  "Outside approved window",
  "Insufficient details",
  "Duplicate entry",
];

// fallow-ignore-next-line complexity
const TeamManagementPage: React.FC = () => {
  const {
    overtimeLogs,
    standbyLogs,
    leaveRequests,
    teamMembers,
    teamBalances,
    isLoadingOvertime,
    isLoadingStandby,
    isLoadingLeave,
    otApproveMutation,
    otRejectMutation,
    sbApproveMutation,
    sbRejectMutation,
    leaveApproveMutation,
    leaveRejectMutation,
  } = useTeamManagement();

  const { canManageTeam } = usePermissions();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"overtime" | "standby" | "leave">("overtime");
  const [filterStatus, setFilterStatus] = useState<"all" | "pending" | "approved" | "rejected">(
    "all"
  );
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  // Debounce filtering/grouping work so the row model and visible rows update
  // after typing pauses. The search input itself still updates immediately.
  const debouncedSearchQuery = useDebouncedValue(searchQuery, 250);
  const isSearchDebouncing = searchQuery !== debouncedSearchQuery;
  const [filterTeam, setFilterTeam] = useState("all");
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [groupingByTab, setGroupingByTab] = useState<
    Record<"overtime" | "standby" | "leave", TeamGroupingMode>
  >({
    overtime: "range",
    standby: "range",
    leave: "range",
  });
  const memberGroupMode = groupingByTab[activeTab];
  const isRangeMode = memberGroupMode === "range";

  useEffect(() => {
    for (const key of LEGACY_TABLE_VISIBILITY_KEYS) {
      try {
        localStorage.removeItem(key);
      } catch {
        // localStorage may be unavailable; cleanup is best-effort.
      }
    }
  }, []);

  const [selectedRecord, setSelectedRecord] = useState<
    OvertimeLog | StandbyLog | LeaveRequest | null
  >(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectingRecord, setRejectingRecord] = useState<{
    id: number;
    type: "overtime" | "standby" | "leave";
    /** Single same-day block inside an expanded group row — never bulk-reject. */
    single?: boolean;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [bulkRejectReason, setBulkRejectReason] = useState("");
  const [isGroupedMutating, setIsGroupedMutating] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [columnVisibility, setColumnVisibility] = useState<Record<string, boolean>>(() =>
    readStoredColumnOverride(TEAM_COLUMNS_STORAGE_KEY)
  );
  // The mockup has no Client column: hidden by default, still toggleable via Columns.
  // A stored user choice (`true` pins it on, `false` keeps it off) wins over the default.
  const effectiveColumnVisibility = useMemo<Record<string, boolean>>(
    () => ({ client_name: false, ...columnVisibility }),
    [columnVisibility]
  );

  const {
    confirmAction,
    setConfirmAction,
    handleBulkAction,
    confirmBulkAction,
    isApproving,
    isRejecting,
    isDeleting,
  } = useTeamBulkActions(activeTab, () => setRowSelection({}));

  const {
    membersData,
    userMetaMap,
    availableTeams,
    vacationDaysLeft,
    overtimeHours,
    pendingOvertimeHours,
    standbyHours,
    pendingStandbyHours,
    filteredOvertime,
    filteredStandby,
    filteredLeaves,
  } = useTeamPageData(
    overtimeLogs,
    standbyLogs,
    leaveRequests,
    teamMembers,
    teamBalances,
    filterStatus,
    filterTeam,
    dateFrom,
    dateTo,
    debouncedSearchQuery
  );

  const displayOvertime = useMemo(
    () => (isRangeMode ? collapseSameDayOvertimeLogs(filteredOvertime) : filteredOvertime),
    [filteredOvertime, isRangeMode]
  );

  const displayStandby = useMemo(() => {
    const collapsed = collapseSameDayStandbyLogs(filteredStandby);
    return isRangeMode ? buildStandbyRotations(collapsed) : collapsed;
  }, [filteredStandby, isRangeMode]);

  const displayLeaves = useMemo(
    () => (isRangeMode ? buildLeaveRangeClusters(filteredLeaves) : filteredLeaves),
    [filteredLeaves, isRangeMode]
  );

  const selectedCount = useMemo(
    () => Object.keys(rowSelection).filter((k) => rowSelection[k]).length,
    [rowSelection]
  );

  const totalPendingCount = useMemo(() => {
    const otP = overtimeLogs.filter((l) => l.status === "pending").length;
    const sbP = standbyLogs.filter((l) => l.status === "pending").length;
    const lvP = leaveRequests.filter((l) => l.status === "pending").length;
    return otP + sbP + lvP;
  }, [overtimeLogs, standbyLogs, leaveRequests]);

  const statusCounts = useMemo(() => {
    const source =
      activeTab === "overtime"
        ? overtimeLogs
        : activeTab === "standby"
          ? standbyLogs
          : leaveRequests;
    return {
      all: source.length,
      pending: source.filter((r) => r.status === "pending").length,
      approved: source.filter((r) => r.status === "approved").length,
      rejected: source.filter((r) => r.status === "rejected").length,
    };
  }, [activeTab, overtimeLogs, standbyLogs, leaveRequests]);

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

  const handleSearchChange = (q: string) => {
    setRowSelection({});
    setSearchQuery(q);
  };

  const handleMemberGroupModeChange = (mode: TeamGroupingMode) => {
    setRowSelection({});
    setExpandedRowId(null);
    setGroupingByTab((prev) => ({ ...prev, [activeTab]: mode }));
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

  const handleReject = useCallback(
    (id: number, type: "overtime" | "standby" | "leave", single = false) => {
      setRejectingRecord({ id, type, single });
      setRejectOpen(true);
    },
    []
  );

  // Keep the values the wrappers read in refs so the wrapper objects stay
  // identical between renders. `useMutation` returns a new object every render,
  // and an unstable `mutate` invalidated every column memo downstream of it.
  const otApproveState = useRef({
    displayOvertime,
    isGroupedMutating,
    mutate: otApproveMutation.mutate,
  });
  const sbApproveState = useRef({
    displayStandby,
    isGroupedMutating,
    mutate: sbApproveMutation.mutate,
  });
  useEffect(() => {
    otApproveState.current = {
      displayOvertime,
      isGroupedMutating,
      mutate: otApproveMutation.mutate,
    };
  }, [displayOvertime, isGroupedMutating, otApproveMutation.mutate]);
  useEffect(() => {
    sbApproveState.current = {
      displayStandby,
      isGroupedMutating,
      mutate: sbApproveMutation.mutate,
    };
  }, [displayStandby, isGroupedMutating, sbApproveMutation.mutate]);

  const wrappedOtApproveMutate = useCallback(
    (id: number) => {
      const { displayOvertime: rows, isGroupedMutating: mutating, mutate } = otApproveState.current;
      const target = rows.find((l) => l.id === id) as DayGroupedOvertimeLog | undefined;
      if (target?.blocks && target.blocks.length > 1) {
        const ids = pendingIdsOf(target);
        if (ids.length === 0 || mutating) return;
        setIsGroupedMutating(true);
        overtimeService
          .bulkApprove(ids)
          .then((res) => {
            queryClient.invalidateQueries({ queryKey: ["team", "overtime"] });
            queryClient.invalidateQueries({ queryKey: ["dashboard"] });
            if (res?.failed_ids?.length) {
              toast.warning(`${res.failed_ids.length} block(s) could not be approved.`);
            }
          })
          .catch(() => toast.error("Could not approve this day. Refresh and try again."))
          .finally(() => setIsGroupedMutating(false));
      } else {
        mutate(id);
      }
    },
    [queryClient]
  );

  const wrappedSbApproveMutate = useCallback(
    (id: number) => {
      const { displayStandby: rows, isGroupedMutating: mutating, mutate } = sbApproveState.current;
      const target = rows.find((l) => l.id === id) as StandbyRotationLog | undefined;
      if (target?.segment_ids && target.segment_ids.length > 1) {
        const ids = pendingIdsOf(target);
        if (ids.length === 0 || mutating) return;
        setIsGroupedMutating(true);
        standbyService
          .bulkApprove(ids)
          .then((res) => {
            queryClient.invalidateQueries({ queryKey: ["team", "standby"] });
            queryClient.invalidateQueries({ queryKey: ["dashboard"] });
            if (res?.failed_ids?.length) {
              toast.warning(`${res.failed_ids.length} shift(s) could not be approved.`);
            }
          })
          .catch(() => toast.error("Could not approve this rotation. Refresh and try again."))
          .finally(() => setIsGroupedMutating(false));
      } else {
        mutate(id);
      }
    },
    [queryClient]
  );

  const wrappedOtApprove = useMemo(
    () => ({
      mutate: wrappedOtApproveMutate,
      isPending: otApproveMutation.isPending || isGroupedMutating,
    }),
    [wrappedOtApproveMutate, otApproveMutation.isPending, isGroupedMutating]
  );

  const wrappedSbApprove = useMemo(
    () => ({
      mutate: wrappedSbApproveMutate,
      isPending: sbApproveMutation.isPending || isGroupedMutating,
    }),
    [wrappedSbApproveMutate, sbApproveMutation.isPending, isGroupedMutating]
  );

  const { getOvertimeColumns, getStandbyColumns, getLeaveColumns } = useTeamColumns(
    setSelectedRecord,
    handleReject,
    wrappedOtApprove,
    otRejectMutation,
    wrappedSbApprove,
    sbRejectMutation,
    leaveApproveMutation,
    leaveRejectMutation,
    isRangeMode,
    userMetaMap
  );

  const canExpandOvertimeRow = useCallback(
    (row: OvertimeLog) => ((row as DayGroupedOvertimeLog).blocks?.length ?? 0) > 1,
    []
  );
  const renderOvertimeBlocks = useCallback(
    (row: OvertimeLog) => (
      <TeamOvertimeBlockRows
        log={row as DayGroupedOvertimeLog}
        approve={{
          mutate: otApproveMutation.mutate,
          isPending: otApproveMutation.isPending || isGroupedMutating,
        }}
        onReject={(id) => handleReject(id, "overtime", true)}
        onView={setSelectedRecord}
      />
    ),
    [otApproveMutation.mutate, otApproveMutation.isPending, isGroupedMutating, handleReject]
  );
  const toggleExpandedRow = useCallback(
    (id: string) => setExpandedRowId((prev) => (prev === id ? null : id)),
    []
  );

  const drawerSiblings = useMemo<RecordDetailSiblings | undefined>(() => {
    if (!selectedRecord) return undefined;
    if (activeTab === "overtime") {
      const rec = selectedRecord as OvertimeLog;
      const periodKey = rec.requested_processing_period ?? "";
      const sameDay = overtimeLogs.filter(
        (l) =>
          l.user === rec.user &&
          l.date === rec.date &&
          (l.requested_processing_period ?? "") === periodKey
      );
      if (sameDay.length <= 1) return undefined;
      return {
        title: `Same-day blocks (${sameDay.length})`,
        items: sameDay.map((b) => ({
          id: b.id,
          label: `${b.start_time?.slice(0, 5) ?? "Block"} – ${b.client_name || "Overtime"}`,
          meta: `${Number(b.hours)}h · ${b.status}`,
          active: b.id === rec.id,
          onSelect: () => setSelectedRecord(b),
        })),
      };
    }
    if (activeTab === "standby") {
      const rec = selectedRecord as StandbyRotationLog;
      const days =
        rec.days ?? standbyLogs.filter((l) => l.user === rec.user && l.date === rec.date);
      if (days.length <= 1) return undefined;
      return {
        title: `Rotation days (${days.length})`,
        items: days.map((d) => ({
          id: d.id,
          label: formatDateDDMMYYYY(d.date),
          meta: `${Number(d.hours)}h · ${d.status}`,
          active: d.id === rec.id,
        })),
      };
    }
    const rec = selectedRecord as LeaveRequest;
    const overlapping = leaveRequests.filter(
      (l) =>
        l.id !== rec.id &&
        l.status !== "rejected" &&
        l.status !== "cancelled" &&
        l.start_date <= rec.end_date &&
        l.end_date >= rec.start_date
    );
    if (overlapping.length === 0) return undefined;
    return {
      title: `Same-window absences (${overlapping.length})`,
      items: overlapping.map((l) => ({
        id: l.id,
        label: `${l.user_full_name || l.user_name || "Member"}${l.team_name === rec.team_name && l.team_name ? " · Same team" : ""}`,
        meta: `${formatDateDDMMYYYY(l.start_date)} – ${formatDateDDMMYYYY(l.end_date)}`,
        onSelect: () => setSelectedRecord(l),
      })),
    };
  }, [selectedRecord, activeTab, overtimeLogs, standbyLogs, leaveRequests]);

  const clearCollapsedSelection = useCallback((rowIds: string[]) => {
    const idSet = new Set(rowIds);
    setRowSelection((prev) => {
      const next: RowSelectionState = {};
      let changed = false;
      for (const [k, v] of Object.entries(prev)) {
        if (v && idSet.has(k)) {
          changed = true;
          continue;
        }
        if (v) next[k] = v;
      }
      // Returning `prev` keeps the selection identity, so collapsing a section
      // with nothing selected does not re-render every row in the table.
      return changed ? next : prev;
    });
  }, []);

  const overtimeColumnsBuilder = useCallback(() => getOvertimeColumns, [getOvertimeColumns]);
  const standbyColumnsBuilder = useCallback(() => getStandbyColumns, [getStandbyColumns]);
  const leaveColumnsBuilder = useCallback(() => getLeaveColumns, [getLeaveColumns]);

  const activeColumns =
    activeTab === "overtime"
      ? getOvertimeColumns
      : activeTab === "standby"
        ? getStandbyColumns
        : getLeaveColumns;

  // Footer counts come from the same filtered rows the table renders — never a
  // separate query. Month counts reuse the section builders so they match the
  // group rows exactly.
  const tableFooter = useMemo(() => {
    if (activeTab === "overtime") {
      const sections = buildMonthlyOvertimeSections(displayOvertime);
      const hours = sections.reduce((sum, s) => sum + s.totalHours, 0);
      if (!isRangeMode) {
        return (
          <>
            <span>
              Showing {pluralize(displayOvertime.length, "entry", "entries")} across{" "}
              {pluralize(sections.length, "month")}
            </span>
            <span aria-hidden="true">·</span>
            <span>{hours.toFixed(1)}h total</span>
          </>
        );
      }
      const blocks = (displayOvertime as DayGroupedOvertimeLog[]).reduce(
        (sum, r) => sum + (r.blocks?.length ?? 1),
        0
      );
      return (
        <>
          <span>
            Showing {pluralize(displayOvertime.length, "day")} ({pluralize(blocks, "block")}) across{" "}
            {pluralize(sections.length, "month")}
          </span>
          <span aria-hidden="true">·</span>
          <span>{hours.toFixed(1)}h total</span>
          <span className="text-muted-foreground ml-auto text-xs">
            Multiple overtime blocks on the same day are grouped automatically — click to expand
            individual blocks
          </span>
        </>
      );
    }
    if (activeTab === "standby") {
      const sections = buildMonthlyStandbySections(displayStandby);
      const days = (displayStandby as StandbyRotationLog[]).reduce(
        (sum, r) => sum + (r.day_count ?? 1),
        0
      );
      const shifts = (displayStandby as StandbyRotationLog[]).reduce(
        (sum, r) => sum + (r.segments?.length ?? 1),
        0
      );
      const hours = sections.reduce((sum, s) => sum + s.totalHours, 0);
      return (
        <>
          <span>
            Showing {pluralize(days, "day")} ({pluralize(shifts, "shift")}) across{" "}
            {pluralize(sections.length, "month")}
          </span>
          <span aria-hidden="true">·</span>
          <span>{hours.toFixed(0)}h total</span>
        </>
      );
    }
    const sections = buildMonthlyLeaveSections(displayLeaves);
    const totalDays = sections.reduce((sum, s) => sum + s.totalDays, 0);
    // Request count covers every row (rejected included); the day total drops rejected days and counts a multi-month request once per month — both on purpose.
    return (
      <>
        <span>
          Showing {pluralize(displayLeaves.length, "request")} across{" "}
          {pluralize(sections.length, "month")}
        </span>
        <span aria-hidden="true">·</span>
        <span>{totalDays}d total</span>
      </>
    );
  }, [activeTab, displayOvertime, displayStandby, displayLeaves, isRangeMode]);

  // Derived from the same memoized arrays the table renders, and memoized so a
  // single checkbox click does not re-scan every row three times per render.
  const activeRows = useMemo<TeamRow[]>(
    () =>
      activeTab === "overtime"
        ? displayOvertime
        : activeTab === "standby"
          ? displayStandby
          : displayLeaves,
    [activeTab, displayOvertime, displayStandby, displayLeaves]
  );
  const activeFilteredRows = useMemo<TeamRow[]>(
    () =>
      activeTab === "overtime"
        ? filteredOvertime
        : activeTab === "standby"
          ? filteredStandby
          : filteredLeaves,
    [activeTab, filteredOvertime, filteredStandby, filteredLeaves]
  );
  const activeSelectedRows = useMemo(
    () => activeRows.filter((r) => rowSelection[r.id.toString()]),
    [activeRows, rowSelection]
  );
  const selectedPendingCount = useMemo(
    () => selectedPendingRecordIds(activeRows, rowSelection).length,
    [activeRows, rowSelection]
  );
  const bulkTargetIds = useMemo(
    () =>
      confirmAction?.action === "delete"
        ? selectedRecordIds(activeRows, rowSelection)
        : selectedPendingRecordIds(activeRows, rowSelection),
    [confirmAction?.action, activeRows, rowSelection]
  );

  if (!canManageTeam) {
    return (
      <PageShell title="Team Overview">
        <GlassCard className="p-8 text-center">
          <Users className="text-muted-foreground mx-auto mb-4 h-12 w-12" />
          <h2 className="mb-2 text-xl font-semibold">Access Denied</h2>
          <p className="text-muted-foreground">
            You don&apos;t have permission to access this page.
          </p>
        </GlassCard>
      </PageShell>
    );
  }

  const rangeGroupLabel =
    activeTab === "overtime" ? "By Day" : activeTab === "standby" ? "By Rotation" : "By Month";

  return (
    <PageShell
      title="Team Overview"
      subtitle="Comprehensive team management with filters, bulk operations, and full request history"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Chip
            pressed={filterStatus === "pending"}
            onClick={() => handleFilterStatusChange(filterStatus === "pending" ? "all" : "pending")}
          >
            Pending ({totalPendingCount})
          </Chip>
          <TeamExportMenu
            activeTab={activeTab}
            filteredRows={activeFilteredRows}
            selectedRows={activeSelectedRows}
            onOpenReportDialog={() => setExportOpen(true)}
            disabled={isSearchDebouncing}
          />
        </div>
      }
    >
      <div className="space-y-6">
        <TeamOverviewCard
          memberCount={membersData.length}
          teamCount={availableTeams.length}
          vacationDaysLeft={vacationDaysLeft}
          overtimeHours={overtimeHours}
          pendingOvertimeHours={pendingOvertimeHours}
          standbyHours={standbyHours}
          pendingStandbyHours={pendingStandbyHours}
          activeTab={activeTab}
          isTeamsActive={memberGroupMode === "team"}
          onSelectTeams={() =>
            handleMemberGroupModeChange(memberGroupMode === "team" ? "range" : "team")
          }
          onSelectLeave={() => {
            setRowSelection({});
            setActiveTab("leave");
          }}
          onSelectOvertime={() => {
            setRowSelection({});
            setActiveTab("overtime");
          }}
          onSelectStandby={() => {
            setRowSelection({});
            setActiveTab("standby");
          }}
        />

        <Tabs
          value={activeTab}
          layoutId={LAYOUT_ID.teamOverviewCategoryTab}
          onValueChange={(v: string) => {
            setRowSelection({});
            setExpandedRowId(null);
            setActiveTab(v as "overtime" | "standby" | "leave");
          }}
          className="space-y-4"
        >
          <TeamFilterBar
            searchQuery={searchQuery}
            onSearchQueryChange={handleSearchChange}
            filterStatus={filterStatus}
            onFilterStatusChange={handleFilterStatusChange}
            filterTeam={filterTeam}
            onFilterTeamChange={handleFilterTeamChange}
            dateFrom={dateFrom}
            onDateFromChange={handleDateFromChange}
            dateTo={dateTo}
            onDateToChange={handleDateToChange}
            memberGroupMode={memberGroupMode}
            onMemberGroupModeChange={handleMemberGroupModeChange}
            availableTeams={availableTeams}
            rangeGroupLabel={rangeGroupLabel}
            statusCounts={statusCounts}
            resultCount={
              activeTab === "overtime"
                ? filteredOvertime.length
                : activeTab === "standby"
                  ? filteredStandby.length
                  : filteredLeaves.length
            }
            onResetFilters={handleResetFilters}
            columnsMenu={
              <ColumnVisibilityMenu
                columns={activeColumns as AppColumnDef<OvertimeLog>[]}
                visibility={effectiveColumnVisibility}
                onVisibilityChange={handleColumnVisibilityChange}
                onReset={handleResetColumnVisibility}
                size="control-sm"
                icon={Columns3}
                className="h-9 gap-1.5 px-2.5 text-xs font-medium sm:px-3"
              />
            }
            tier1Left={
              <TabsList className="grid w-full grid-cols-3 md:inline-grid md:w-auto">
                <TabsTrigger value="overtime" density="compact" className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5" /> Overtime
                  {filteredOvertime.length > 0 && (
                    <span className="text-muted-foreground ml-0.5 font-mono text-xs font-medium tabular-nums">
                      {filteredOvertime.length}
                    </span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="standby" density="compact" className="flex items-center gap-2">
                  <Users className="h-3.5 w-3.5" /> Standby
                  {filteredStandby.length > 0 && (
                    <span className="text-muted-foreground ml-0.5 font-mono text-xs font-medium tabular-nums">
                      {filteredStandby.length}
                    </span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="leave" density="compact" className="flex items-center gap-2">
                  <CalendarIcon className="h-3.5 w-3.5" /> Leave
                  {filteredLeaves.length > 0 && (
                    <span className="text-muted-foreground ml-0.5 font-mono text-xs font-medium tabular-nums">
                      {filteredLeaves.length}
                    </span>
                  )}
                </TabsTrigger>
              </TabsList>
            }
          />

          <TeamExportDialog
            open={exportOpen}
            onOpenChange={setExportOpen}
            initialStartDate={dateFrom}
            initialEndDate={dateTo}
            initialStatus={filterStatus === "pending" ? "pending" : "approved"}
          />

          <AnimatePresence>
            {selectedCount > 0 && (
              <TeamBulkOperationsPanel
                selectedCount={selectedCount}
                pendingSelectedCount={selectedPendingCount}
                onClear={() => setRowSelection({})}
                onApprove={() => handleBulkAction("approve", selectedCount)}
                onReject={() => handleBulkAction("reject", selectedCount)}
                onDelete={() => handleBulkAction("delete", selectedCount)}
                canManage={canManageTeam}
                isApproving={isApproving}
                isRejecting={isRejecting}
                isDeleting={isDeleting}
              />
            )}
          </AnimatePresence>

          <TabsContent value="overtime">
            <LoadingStateWrapper isLoading={isLoadingOvertime}>
              <TeamGroupedTables
                rows={displayOvertime}
                columnsBuilder={overtimeColumnsBuilder}
                emptyCopy="No matching overtime blocks"
                memberGroupMode={memberGroupMode}
                userMetaMap={userMetaMap}
                mobileCard={isRangeMode ? TEAM_OVERTIME_DAY_CARD : TEAM_OVERTIME_CARD}
                showColumnsMenu={false}
                enableSorting={false}
                enableColumnVisibility
                columnVisibility={effectiveColumnVisibility}
                onColumnVisibilityChange={handleColumnVisibilityChange}
                footer={tableFooter}
                onResetFilters={handleResetFilters}
                enableRowSelection
                rowSelectionDisabled={isSearchDebouncing}
                rowSelection={rowSelection}
                onRowSelectionChange={setRowSelection}
                buildSections={buildOvertimeSections}
                onSectionCollapse={clearCollapsedSelection}
                canExpandRow={isRangeMode ? canExpandOvertimeRow : undefined}
                renderExpandedRow={isRangeMode ? renderOvertimeBlocks : undefined}
                expandedRowId={expandedRowId}
                onToggleExpand={toggleExpandedRow}
              />
            </LoadingStateWrapper>
          </TabsContent>
          <TabsContent value="standby">
            <LoadingStateWrapper isLoading={isLoadingStandby}>
              <TeamGroupedTables
                rows={displayStandby}
                columnsBuilder={standbyColumnsBuilder}
                emptyCopy="No matching standby shifts"
                memberGroupMode={memberGroupMode}
                userMetaMap={userMetaMap}
                mobileCard={isRangeMode ? TEAM_STANDBY_ROTATION_CARD : TEAM_STANDBY_CARD}
                showColumnsMenu={false}
                enableSorting={false}
                enableColumnVisibility
                columnVisibility={effectiveColumnVisibility}
                onColumnVisibilityChange={handleColumnVisibilityChange}
                footer={tableFooter}
                onResetFilters={handleResetFilters}
                enableRowSelection
                rowSelectionDisabled={isSearchDebouncing}
                rowSelection={rowSelection}
                onRowSelectionChange={setRowSelection}
                buildSections={buildStandbySections}
                onSectionCollapse={clearCollapsedSelection}
              />
            </LoadingStateWrapper>
          </TabsContent>
          <TabsContent value="leave">
            <LoadingStateWrapper isLoading={isLoadingLeave}>
              <TeamGroupedTables
                rows={displayLeaves}
                columnsBuilder={leaveColumnsBuilder}
                emptyCopy="No matching leave requests"
                memberGroupMode={memberGroupMode}
                userMetaMap={userMetaMap}
                mobileCard={isRangeMode ? TEAM_LEAVE_RANGE_CARD : TEAM_LEAVE_CARD}
                showColumnsMenu={false}
                enableSorting={false}
                enableColumnVisibility
                columnVisibility={effectiveColumnVisibility}
                onColumnVisibilityChange={handleColumnVisibilityChange}
                footer={tableFooter}
                onResetFilters={handleResetFilters}
                enableRowSelection
                rowSelectionDisabled={isSearchDebouncing}
                rowSelection={rowSelection}
                onRowSelectionChange={setRowSelection}
                buildSections={buildLeaveSections}
                onSectionCollapse={clearCollapsedSelection}
                getRowClassName={getLeaveRowClassName}
              />
            </LoadingStateWrapper>
          </TabsContent>
        </Tabs>

        <ConfirmDialog
          open={rejectOpen}
          onOpenChange={setRejectOpen}
          title="Reject Entry"
          description="Provide a reason for rejection:"
          onConfirm={() => {
            if (!rejectingRecord) return;
            const { id, type } = rejectingRecord;
            if (type === "overtime") {
              const target = displayOvertime.find((l) => l.id === id) as
                | DayGroupedOvertimeLog
                | undefined;
              if (!rejectingRecord.single && target?.blocks && target.blocks.length > 1) {
                const ids = pendingIdsOf(target);
                if (ids.length === 0 || isGroupedMutating) return;
                setIsGroupedMutating(true);
                overtimeService
                  .bulkReject(ids, rejectReason)
                  .then((res) => {
                    queryClient.invalidateQueries({ queryKey: ["team", "overtime"] });
                    queryClient.invalidateQueries({ queryKey: ["dashboard"] });
                    if (res?.failed_ids?.length) {
                      toast.warning(`${res.failed_ids.length} block(s) could not be rejected.`);
                    }
                    setRejectOpen(false);
                    setRejectReason("");
                    setRejectingRecord(null);
                  })
                  .catch(() => toast.error("Could not reject this day. Refresh and try again."))
                  .finally(() => setIsGroupedMutating(false));
                return;
              }
            }
            if (type === "standby") {
              const target = displayStandby.find((l) => l.id === id);
              if (target?.segment_ids && target.segment_ids.length > 1) {
                const ids = pendingIdsOf(target);
                if (ids.length === 0 || isGroupedMutating) return;
                setIsGroupedMutating(true);
                standbyService
                  .bulkReject(ids, rejectReason)
                  .then((res) => {
                    queryClient.invalidateQueries({ queryKey: ["team", "standby"] });
                    queryClient.invalidateQueries({ queryKey: ["dashboard"] });
                    if (res?.failed_ids?.length) {
                      toast.warning(`${res.failed_ids.length} shift(s) could not be rejected.`);
                    }
                    setRejectOpen(false);
                    setRejectReason("");
                    setRejectingRecord(null);
                  })
                  .catch(() =>
                    toast.error("Could not reject this rotation. Refresh and try again.")
                  )
                  .finally(() => setIsGroupedMutating(false));
                return;
              }
            }
            handleRejectConfirm(
              rejectingRecord,
              rejectReason,
              {
                otReject: otRejectMutation,
                sbReject: sbRejectMutation,
                leaveReject: leaveRejectMutation,
              },
              () => {
                setRejectOpen(false);
                setRejectReason("");
                setRejectingRecord(null);
              }
            );
          }}
          isConfirming={
            otRejectMutation.isPending ||
            sbRejectMutation.isPending ||
            leaveRejectMutation.isPending
          }
          confirmLabel="Reject"
          variant="destructive"
        >
          <div className="space-y-2 pt-2">
            <div className="flex flex-wrap gap-1.5">
              {QUICK_REJECTION_REASONS.map((r) => (
                <Chip key={r} pressed={rejectReason === r} onClick={() => setRejectReason(r)}>
                  {r}
                </Chip>
              ))}
            </div>
            <Input
              placeholder="Rejection reason"
              aria-label="Rejection reason"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </div>
        </ConfirmDialog>

        <ConfirmDialog
          open={confirmAction?.open || false}
          onOpenChange={(open) => {
            if (!open) {
              setConfirmAction(null);
              setBulkRejectReason("");
            }
          }}
          onConfirm={() => {
            if (bulkTargetIds.length === 0) {
              toast.info("No matching records to update.");
              setConfirmAction(null);
              setBulkRejectReason("");
              return;
            }
            confirmBulkAction(bulkTargetIds, bulkRejectReason);
            setBulkRejectReason("");
          }}
          title={`Confirm ${confirmAction?.action}`}
          description={`Are you sure you want to ${confirmAction?.action} ${bulkTargetIds.length} ${bulkTargetIds.length === 1 ? "record" : "records"}?`}
          variant={confirmAction?.action === "reject" ? "destructive" : "default"}
        >
          {confirmAction?.action === "reject" && (
            <div className="space-y-2 pt-2">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_REJECTION_REASONS.map((r) => (
                  <Chip
                    key={r}
                    pressed={bulkRejectReason === r}
                    onClick={() => setBulkRejectReason(r)}
                  >
                    {r}
                  </Chip>
                ))}
              </div>
              <Input
                placeholder="Rejection reason"
                aria-label="Rejection reason"
                value={bulkRejectReason}
                onChange={(e) => setBulkRejectReason(e.target.value)}
              />
            </div>
          )}
        </ConfirmDialog>

        <RecordDetailModal
          open={selectedRecord !== null}
          onOpenChange={(open) => !open && setSelectedRecord(null)}
          record={selectedRecord}
          layout="panel"
          siblings={drawerSiblings}
        />
      </div>
    </PageShell>
  );
};

export default TeamManagementPage;
