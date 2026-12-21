import React, { useCallback, useEffect, useMemo } from "react";
import { useOvertimeQueries } from "@/hooks/useOvertimeQueries";
import { overtimeService } from "@/services/overtimeService";
import { Button } from "@/components/ui/button";
import { PageShell } from "@/components/layout/PageShell";
import { LoadingCard } from "@/components/ui/LoadingCard";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { Plus } from "lucide-react";
import type { OvertimeLog } from "@/types";
import { RecordDetailModal } from "@/components/team/RecordDetailModal";
import { usePhoneRecordDetail } from "@/components/team/usePhoneRecordDetail";
import { useBulkOperations } from "@/hooks/useBulkOperations";
import { useOvertimeForm } from "./hooks/useOvertimeForm";
import { useOvertimeColumns } from "./hooks/useOvertimeColumns";
import { OvertimeFormDialog } from "./components/OvertimeFormDialog";
import { OvertimeSummaryCards } from "./components/OvertimeSummaryCards";
import { useHoursLogPageSetup } from "@/pages/hours_logs/components/useHoursLogPageSetup";
import { useHoursLogPageContext } from "@/pages/hours_logs/components/useHoursLogPageContext";
import { useHoursLogSubmit } from "@/pages/hours_logs/components/useHoursLogSubmit";
import { HoursLogExportButtons } from "@/pages/hours_logs/components/HoursLogExportButtons";
import { HoursLogDataTable } from "@/pages/hours_logs/components/HoursLogDataTable";
import { DateRangeHistoryButton } from "@/pages/hours_logs/components/DateRangeHistoryButton";
import { HoursLogBulkActionBar } from "@/pages/hours_logs/components/HoursLogDialogs";
import { HoursLogConfirmDialogs } from "@/pages/hours_logs/components/HoursLogConfirmDialogs";
import { HoursLogKpiStrip } from "@/pages/hours_logs/components/HoursLogKpiStrip";
import { useHoursLogWorkspace } from "@/pages/hours_logs/components/useHoursLogWorkspace";
import { buildHoursLogDayGroups } from "@/pages/hours_logs/components/hoursLogDayGroups";
import { exportData } from "@/utils/exportUtils";
import { useOvertimeHoursPreview, previewNote } from "./hooks/useOvertimeHoursPreview";

const OVERTIME_CARD = {
  title: "client_name",
  hero: "hours",
  status: "status",
  meta: ["user_full_name", "date", "payroll_period", "ticket_references", "description"],
};

// fallow-ignore-next-line complexity
export const OvertimePage: React.FC = () => {
  const { userId, canApprove, isAdmin, isSuperuser, canViewTeamData, queryClient } =
    useHoursLogPageContext();

  const {
    formOpen,
    setFormOpen,
    editing,
    form,
    formErrors,
    resetForm,
    openCreate,
    openEdit,
    validateForm,
    previewHours,
    buildPayload,
    setForm,
    setFormErrors,
  } = useOvertimeForm();
  const detail = usePhoneRecordDetail<OvertimeLog>();
  const sharedPreview = useOvertimeHoursPreview({
    date: formOpen ? form.date : "",
    startTime: form.start_time,
    endTime: form.end_time,
    editingId: editing?.id ?? null,
    user: isAdmin && form.user ? form.user : undefined,
  }).data;

  const {
    deleteOpen,
    setDeleteOpen,
    deletingId,
    rejectOpen,
    setRejectOpen,
    rejectingId,
    rejectReason,
    setRejectReason,
    rowSelection,
    setRowSelection,
    bulkDeleteOpen,
    setBulkDeleteOpen,
    customDateRange,
    setCustomDateRange,
    openDelete,
    handleRejectClick,
    markAddAnother,
    clearAddAnother,
    queryCallbacks,
  } = useHoursLogPageSetup({
    setFormOpen,
    resetForm,
    onAddAnotherReset: () => {
      setForm((prev) => ({
        ...prev,
        client: "",
        start_time: "",
        end_time: "",
        hours: "",
        description: "",
        evidence: "",
        ticket_references: [],
      }));
      setFormErrors({});
    },
  });

  const {
    logs,
    summary,
    clients,
    users,
    isLoading,
    createMutation,
    updateMutation,
    deleteMutation,
    approveMutation,
    rejectMutation,
    logsQueryKey,
    summaryQueryKey,
    dateParams,
  } = useOvertimeQueries({
    userId,
    customDateRange,
    isAdmin,
    ...queryCallbacks,
  });

  const { bulkDeleteMutation } = useBulkOperations({
    queryKey: logsQueryKey,
    onSuccess: async () => {
      setRowSelection({});
      setBulkDeleteOpen(false);
      await queryClient.refetchQueries({ queryKey: summaryQueryKey });
    },
    deleteFn: overtimeService.bulkDelete,
  });

  const handleSubmit = useHoursLogSubmit<OvertimeLog>({
    validateForm,
    buildPayload,
    editing,
    form,
    isAdmin,
    updateMutation,
    createMutation,
    onValidationFail: clearAddAnother,
  });

  const { mutate: approveMutate } = approveMutation;
  const handleApprove = useCallback((id: number) => approveMutate(id), [approveMutate]);

  const columns = useOvertimeColumns(
    canViewTeamData,
    canApprove,
    handleApprove,
    handleRejectClick,
    openEdit,
    openDelete,
    isAdmin,
    isSuperuser,
    detail.openRecord
  );

  const clearSelection = useCallback(() => setRowSelection({}), [setRowSelection]);
  const clientNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of clients ?? []) map.set(String(c.id), c.name);
    for (const l of logs ?? []) {
      const k = String(l.client ?? "unknown");
      if (!map.has(k)) map.set(k, l.client_name || "Unknown");
    }
    return map;
  }, [clients, logs]);

  const workspace = useHoursLogWorkspace<OvertimeLog>({
    logs: logs ?? [],
    getHours: useCallback((r: OvertimeLog) => Number(r.hours) || 0, []),
    getDate: useCallback((r: OvertimeLog) => r.date, []),
    getStatus: useCallback((r: OvertimeLog) => r.status, []),
    getPayrollCode: useCallback(
      (r: OvertimeLog) =>
        r.is_carried_over ? "next_month" : r.requested_period_label ? "same_month" : "unassigned",
      []
    ),
    getFacetKey: useCallback((r: OvertimeLog) => String(r.client ?? "unknown"), []),
    getFacetLabel: useCallback(
      (k: string, r?: OvertimeLog) => r?.client_name || clientNameMap.get(k) || "Unknown",
      [clientNameMap]
    ),
    matchesSearch: useCallback(
      (r: OvertimeLog, q: string) =>
        [
          r.client_name,
          ...(r.ticket_references ?? []),
          r.description,
          r.user_full_name,
          r.user_name,
        ]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(q)),
      []
    ),
    onScopeReset: clearSelection,
  });

  // Prune selection to IDs still present in filteredLogs after refetch.
  useEffect(() => {
    if (typeof setRowSelection !== "function") return;
    const validIds = new Set(workspace.filteredLogs.map((l) => String(l.id)));
    setRowSelection((prev) => {
      const keys = Object.keys(prev ?? {});
      if (keys.every((k) => validIds.has(k))) return prev;
      const next: Record<string, true> = {};
      for (const k of keys) if (validIds.has(k) && prev[k]) next[k] = true;
      return next;
    });
  }, [workspace.filteredLogs, setRowSelection]);

  const groupedCount = useMemo(
    () =>
      buildHoursLogDayGroups(workspace.filteredLogs, {
        getId: (r) => r.id,
        getDate: (r) => r.date,
        getUserId: (r) => r.user ?? "me",
        getHours: (r) => Number(r.hours) || 0,
        getStatus: (r) => r.status,
      }).length,
    [workspace.filteredLogs]
  );

  const clientFacetOptions = useMemo(
    () =>
      Array.from(clientNameMap.entries())
        .map(([value, label]) => ({ value, label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [clientNameMap]
  );

  const selectedIds = useMemo(() => {
    const valid = new Set(workspace.filteredLogs.map((l) => l.id));
    return Object.keys(rowSelection)
      .filter((k) => rowSelection[k])
      .map(Number)
      .filter((id) => valid.has(id));
  }, [rowSelection, workspace.filteredLogs]);

  const handleExportSelected = useCallback(() => {
    const idSet = new Set(selectedIds);
    const rows = workspace.filteredLogs.filter((l) => idSet.has(l.id));
    if (rows.length === 0) return;
    exportData(rows, "overtime-selected", "csv", {
      headers: [
        "Date",
        "Employee",
        "Client",
        "Start",
        "End",
        "Hours",
        "Status",
        "Payroll",
        "Tickets",
        "Description",
      ],
      rowMapper: (l) => [
        l.date,
        l.user_full_name || l.user_name || "",
        l.client_name || "",
        l.start_time || "",
        l.end_time || "",
        String(l.hours ?? ""),
        l.status ? `${l.status[0].toUpperCase()}${l.status.slice(1)}` : "",
        l.is_carried_over
          ? l.requested_period_label
            ? `Next month (${l.requested_period_label})`
            : "Next month"
          : "Same month",
        (l.ticket_references ?? []).join(", "),
        l.description || "",
      ],
    });
  }, [selectedIds, workspace.filteredLogs]);

  if (isLoading) return <LoadingCard rows={4} className="min-h-[300px]" />;
  if (!logs)
    return (
      <ErrorCard
        title="Failed to load overtime logs"
        onRetry={() => queryClient.invalidateQueries({ queryKey: ["overtime"] })}
      />
    );

  const blockLabel = `${logs.length} loaded ${logs.length === 1 ? "block" : "blocks"}`;
  const nightWeekendCount = logs.filter((l) => {
    const d = new Date(l.date + "T00:00:00").getDay();
    return (
      d === 0 || d === 6 || (l.start_time && (l.start_time >= "22:00" || l.start_time < "06:00"))
    );
  }).length;

  return (
    <PageShell
      title="Overtime"
      subtitle={
        customDateRange ? (
          <>
            Showing{" "}
            <span className="font-mono tabular-nums">
              {customDateRange.from} to {customDateRange.to}
            </span>{" "}
            · <span className="font-mono tabular-nums">{blockLabel}</span>
          </>
        ) : (
          <>
            Showing current month · <span className="font-mono tabular-nums">{blockLabel}</span>
          </>
        )
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <DateRangeHistoryButton customDateRange={customDateRange} onApply={setCustomDateRange} />
          <HoursLogExportButtons
            logs={logs}
            filename="overtime-logs"
            variant="menu"
            onFetchAll={async () => {
              const all = await overtimeService.downloadAllLogs(dateParams);
              return userId ? all.filter((l) => l.user === userId) : all;
            }}
            onExportCsv={async () => {
              const exportParams = userId ? { ...dateParams, user: String(userId) } : dateParams;
              await overtimeService.exportCsv(exportParams);
            }}
            pdfParams={{
              source: "overtime",
              ...dateParams,
              ...(userId ? { user: String(userId) } : {}),
            }}
          />
          <Button size="control" onClick={openCreate}>
            <Plus className="mr-2 h-4 w-4" /> Add Entry
          </Button>
        </div>
      }
    >
      <HoursLogKpiStrip
        kpis={workspace.kpis}
        totalLabel="Total overtime"
        totalSubtext={`${nightWeekendCount} night / weekend ${nightWeekendCount === 1 ? "block" : "blocks"}`}
        mixLabel="Client mix"
        statusFilter={workspace.status}
        facetKeys={workspace.facetKeys}
        onClearStatus={() => workspace.setStatus(null)}
        onToggleStatus={workspace.toggleStatus}
        onToggleFacet={workspace.toggleFacetKeys}
      />

      <OvertimeSummaryCards summary={summary} isTeamLeader={canApprove} />

      <HoursLogBulkActionBar
        selectedCount={selectedIds.length}
        onClear={clearSelection}
        onExportSelected={handleExportSelected}
        onDelete={() => setBulkDeleteOpen(true)}
        isPending={bulkDeleteMutation.isPending}
      />

      <HoursLogDataTable
        columns={columns}
        data={workspace.filteredLogs}
        rowSelection={rowSelection}
        onRowSelectionChange={setRowSelection}
        storageKey="table-visibility-overtime-page"
        mobileCard={OVERTIME_CARD}
        onRowClick={detail.onRowClick}
        workspaceToolbar={{
          viewMode: workspace.viewMode,
          onViewModeChange: workspace.setViewMode,
          groupedCount,
          allCount: workspace.filteredLogs.length,
          filteredHours: workspace.filteredStats.hours,
          filteredBlocks: workspace.filteredStats.blocks,
          filteredDays: workspace.filteredStats.days,
          search: workspace.search,
          onSearchChange: workspace.setSearch,
          searchPlaceholder: "Search client, ticket ID, or notes...",
          status: workspace.status,
          onStatusChange: workspace.setStatus,
          statusCounts: workspace.statusCounts,
          payroll: workspace.payroll,
          onPayrollChange: workspace.setPayroll,
          facetLabel: "Client",
          facetOptions: clientFacetOptions,
          facetKeys: workspace.facetKeys,
          onFacetKeysChange: workspace.setFacetKeys,
          onClearFacet: () => workspace.setFacetKeys([]),
          activeFilterCount: workspace.activeFilterCount,
          onResetFilters: workspace.resetFilters,
        }}
      />

      <RecordDetailModal
        open={detail.record !== null}
        onOpenChange={detail.onOpenChange}
        record={detail.record}
      />

      <OvertimeFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          if (!open) clearAddAnother?.();
          setFormOpen(open);
        }}
        editing={!!editing}
        editingLog={editing}
        isAdmin={isAdmin}
        form={form}
        formErrors={formErrors}
        users={users?.results}
        clients={clients}
        previewHours={sharedPreview?.hours ?? previewHours}
        previewNote={previewNote(sharedPreview)}
        isSubmitting={createMutation.isPending || updateMutation.isPending}
        onSubmit={handleSubmit}
        onSaveAndAddAnother={markAddAnother}
        loadedLogs={logs}
        currentUserId={userId ?? undefined}
        onFormChange={setForm}
        onFormErrorsChange={setFormErrors}
      />

      <HoursLogConfirmDialogs
        deleteOpen={deleteOpen}
        setDeleteOpen={setDeleteOpen}
        deleteTitle="Delete Entry"
        deleteDescription="Are you sure you want to delete this overtime entry?"
        onDelete={() => deletingId && deleteMutation.mutate(deletingId)}
        deleteIsConfirming={deleteMutation.isPending}
        bulkDeleteOpen={bulkDeleteOpen}
        setBulkDeleteOpen={setBulkDeleteOpen}
        selectedCount={selectedIds.length}
        onBulkDelete={() => bulkDeleteMutation.mutate(selectedIds)}
        bulkDeleteIsConfirming={bulkDeleteMutation.isPending}
        rejectOpen={rejectOpen}
        setRejectOpen={setRejectOpen}
        rejectReason={rejectReason}
        onRejectReasonChange={setRejectReason}
        onReject={() =>
          rejectingId && rejectMutation.mutate({ id: rejectingId, reason: rejectReason })
        }
        rejectIsConfirming={rejectMutation.isPending}
      />
    </PageShell>
  );
};
