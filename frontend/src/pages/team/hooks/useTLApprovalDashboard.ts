import { useState, useMemo, useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RowSelectionState } from "@tanstack/react-table";
import { useApprovalMutations } from "@/hooks/useApprovalMutations";
import { useTeamPendingQueries } from "@/hooks/useTeamPendingQueries";
import { usePendingMonths } from "@/hooks/usePendingMonths";
import { useScopedRowSelection } from "@/pages/admin/hooks/useScopedRowSelection";
import { useTLBulkMutations } from "./useTLBulkMutations";
import { useInvalidateVacationData } from "@/hooks/useInvalidateVacationData";
import { userService } from "@/services/userService";
import { extractApiErrorMessage } from "@/lib/apiFormError";
import { toast } from "sonner";
import { getNextPendingMonth, getMonthRange, toMonthKey } from "./pendingMonthNavigation";
import { currentBusinessMonthRange } from "@/lib/date-format-utils";
import { collapseSameDayStandbyLogs, type DayGroupedStandbyLog } from "@/lib/standbyDayGroups";
import type { OvertimeLog, StandbyLog, LeaveRequest } from "@/types";
import type { PendingStatType } from "@/components/team/TLApprovalStats";

export type Tab = "overtime" | "standby" | "leave";

export const useTLApprovalDashboard = (canManageTeam: boolean) => {
  const [activeTab, setActiveTab] = useState<Tab>("overtime");
  const initialDateRange = useMemo(() => currentBusinessMonthRange(), []);

  const [dateFrom, setDateFrom] = useState(initialDateRange.from);
  const [dateTo, setDateTo] = useState(initialDateRange.to);
  // Keys are record ids; a tick never outlives the date range it was made in.
  const selectionScope = `${dateFrom}|${dateTo}`;
  const selections = {
    overtime: useScopedRowSelection(selectionScope),
    standby: useScopedRowSelection(selectionScope),
    leave: useScopedRowSelection(selectionScope),
  };
  const rowSelection: Record<Tab, RowSelectionState> = {
    overtime: selections.overtime.rowSelection,
    standby: selections.standby.rowSelection,
    leave: selections.leave.rowSelection,
  };
  const [selectedRecord, setSelectedRecord] = useState<
    OvertimeLog | StandbyLog | LeaveRequest | null
  >(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectingRecord, setRejectingRecord] = useState<{ id: number; type: Tab } | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [finalizeOpen, setFinalizeOpen] = useState(false);

  const invalidateVacationData = useInvalidateVacationData();
  const queryClient = useQueryClient();

  const periodStatus = useQuery({
    queryKey: ["approval-period", dateFrom],
    queryFn: () => userService.getApprovalPeriodStatus(dateFrom),
    enabled: canManageTeam,
  });

  const finalizeMutation = useMutation({
    mutationFn: () => userService.finalizeApprovalPeriod(dateFrom),
    onSuccess: (result) => {
      setFinalizeOpen(false);
      toast.success(
        `Period finalized. New entries will be processed in ${result.requested_processing_period}.`
      );
      queryClient.invalidateQueries({ queryKey: ["approval-period"] });
      queryClient.invalidateQueries({ queryKey: ["team", "overtime"] });
      queryClient.invalidateQueries({ queryKey: ["team", "standby"] });
      queryClient.invalidateQueries({ queryKey: ["pending-months"] });
    },
    onError: (error) =>
      toast.error(extractApiErrorMessage(error, "Could not finalize this approval period.")),
  });

  const queries = useTeamPendingQueries({ dateFrom, dateTo, canManageTeam });
  const pendingMonths = usePendingMonths({ canManageTeam });

  // The standby tab shows one row per person-day (item 63); every action below goes
  // through these rows and expands a bundled day to the records it stands for.
  const standbyRows = useMemo(
    () => collapseSameDayStandbyLogs(queries.standby.data ?? []),
    [queries.standby.data]
  );
  const tabData = useMemo(() => ({ standby: standbyRows }), [standbyRows]);
  const pendingIdsOf = (row: DayGroupedStandbyLog) =>
    row.segments
      ? row.segments.filter((seg) => seg.status === "pending").map((seg) => seg.id)
      : [row.id];

  const refetchMap = {
    overtime: queries.overtime.refetch,
    standby: queries.standby.refetch,
    leave: queries.leave.refetch,
  };

  const { approveMutation, rejectMutation } = useApprovalMutations({
    invalidateVacationData,
    refetchMap,
  });

  const { bulkApproveMutation, bulkRejectMutation } = useTLBulkMutations({
    dateFrom,
    dateTo,
    invalidateVacationData,
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const getSelectedIds = (type: Tab, data: any[]) => {
    const selection = rowSelection[type];
    return data
      .filter((row) => selection[String(row.id)])
      .flatMap((row) =>
        type === "standby" ? pendingIdsOf(row as DayGroupedStandbyLog) : [row.id]
      );
  };

  const clearSelection = (type: Tab) => selections[type].clear();

  const handleRowSelectionChange = (type: Tab) => selections[type].setRowSelection;

  const handleApprove = (type: Tab, id: number) => {
    const day = type === "standby" ? standbyRows.find((row) => row.id === id) : undefined;
    if (day?.segments && day.segments.length > 1) {
      const ids = pendingIdsOf(day);
      if (ids.length > 0) bulkApproveMutation.mutate({ type, ids });
      return;
    }
    approveMutation.mutate({ type, id });
  };

  const handleReject = (id: number, type: Tab) => {
    setRejectingRecord({ id, type });
    setRejectOpen(true);
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handleBulkApprove = (type: Tab, data: any[]) => {
    const ids = getSelectedIds(type, data);
    if (ids.length === 0) return;
    const sent = Object.keys(rowSelection[type]);
    bulkApproveMutation.mutate({ type, ids }, { onSuccess: () => selections[type].drop(sent) });
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handleBulkReject = (type: Tab, data: any[]) => {
    const ids = getSelectedIds(type, data);
    if (ids.length === 0) return;
    setRejectingRecord({ id: 0, type });
    setRejectOpen(true);
  };

  const dismissRejectDialog = () => {
    setRejectOpen(false);
    setRejectingRecord(null);
    setRejectReason("");
  };

  const closeRejectDialog = (open: boolean) => {
    // Esc or the close button must not discard a decision the server has not answered.
    if (open) setRejectOpen(true);
    else if (!rejectMutation.isPending && !bulkRejectMutation.isPending) dismissRejectDialog();
  };

  // fallow-ignore-next-line complexity
  const confirmReject = () => {
    if (!rejectingRecord) return;
    const { id, type } = rejectingRecord;
    // The dialog and the typed reason stay until the server accepts the decision.
    const onSuccess = () => {
      dismissRejectDialog();
      if (id === 0) clearSelection(type);
    };
    const day = type === "standby" ? standbyRows.find((row) => row.id === id) : undefined;
    if (id !== 0 && !(day?.segments && day.segments.length > 1)) {
      rejectMutation.mutate({ type, id, reason: rejectReason }, { onSuccess });
      return;
    }
    const rows = type === "standby" ? standbyRows : queries[type].data;
    const ids = day ? pendingIdsOf(day) : getSelectedIds(type, rows ?? []);
    if (ids.length > 0)
      bulkRejectMutation.mutate({ type, ids, reason: rejectReason }, { onSuccess });
    else dismissRejectDialog();
  };

  /**
   * Called when a pending count card is clicked. Jumps to the next month
   * that has pending items for that type, cycling back to the first month
   * if the current month is at or past the last pending month.
   * Also switches the active tab to the clicked type.
   */
  const handleCardClick = useCallback(
    (type: PendingStatType) => {
      const months = pendingMonths[type];
      const currentMonth = toMonthKey(dateFrom);
      const nextMonth = getNextPendingMonth(months, currentMonth);
      if (!nextMonth) return;
      const { firstDay, lastDay } = getMonthRange(nextMonth);
      setDateFrom(firstDay);
      setDateTo(lastDay);
      setActiveTab(type);
    },
    [pendingMonths, dateFrom]
  );

  /**
   * Jump to a selected month (from the MonthPicker in the page header).
   * Sets both dateFrom (first day) and dateTo (last day) so the existing
   * custom-range filters are overridden. Selecting a custom date range
   * afterwards simply overwrites these values again.
   */
  const handleMonthSelect = useCallback((monthIso: string) => {
    const { firstDay, lastDay } = getMonthRange(monthIso);
    setDateFrom(firstDay);
    setDateTo(lastDay);
  }, []);

  return {
    activeTab,
    setActiveTab,
    dateFrom,
    setDateFrom,
    dateTo,
    setDateTo,
    rowSelection,
    selectedRecord,
    setSelectedRecord,
    rejectOpen,
    rejectingRecord,
    rejectReason,
    setRejectReason,
    queries,
    tabData,
    pendingMonths,
    periodStatus: periodStatus.data,
    periodStatusLoading: periodStatus.isLoading,
    finalizeOpen,
    setFinalizeOpen,
    finalizePeriod: () => finalizeMutation.mutate(),
    finalizePending: finalizeMutation.isPending,
    approveMutation,
    rejectMutation,
    bulkApproveMutation,
    bulkRejectMutation,
    invalidateVacationData,
    getSelectedIds,
    clearSelection,
    handleRowSelectionChange,
    handleApprove,
    handleReject,
    handleBulkApprove,
    handleBulkReject,
    confirmReject,
    closeRejectDialog,
    handleCardClick,
    handleMonthSelect,
  };
};
