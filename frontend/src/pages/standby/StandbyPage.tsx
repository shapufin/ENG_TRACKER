import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useStandbyQueries } from "@/hooks/useStandbyQueries";
import { standbyService } from "@/services/standbyService";
import { Button } from "@/components/ui/button";
import { PageShell } from "@/components/layout/PageShell";
import { LoadingCard } from "@/components/ui/LoadingCard";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { Plus, CalendarDays, Check, X, Trash2 } from "lucide-react";
import type { StandbyLog } from "@/types";
import { RecordDetailModal } from "@/components/team/RecordDetailModal";
import { usePhoneRecordDetail } from "@/components/team/usePhoneRecordDetail";
import { useBulkOperations } from "@/hooks/useBulkOperations";
import { toast } from "sonner";
import { formatDateDDMMYYYY, isPastMonth } from "@/lib/date-format-utils";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useStandbyForm } from "./hooks/useStandbyForm";
import { useStandbyColumns } from "./hooks/useStandbyColumns";
import { StandbyFormDialog } from "./components/StandbyFormDialog";
import { WeeklyGeneratorDialog } from "./components/WeeklyGeneratorDialog";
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

const STANDBY_CARD = {
  title: "date",
  hero: "hours",
  status: "status",
  meta: ["user_full_name", "payroll_period", "description"],
};

// fallow-ignore-next-line complexity
export const StandbyPage: React.FC = () => {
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
    weeklyOpen,
    setWeeklyOpen,
    weeklyForm,
    weeklyPreview,
    patchWeeklyForm,
    resetWeeklyForm,
    updatePreviewRow,
    resetPreviewRow,
  } = useStandbyForm();
  const detail = usePhoneRecordDetail<StandbyLog>();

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
        start_time: "",
        end_time: "",
        hours: "",
        description: "",
        client_ids: [],
      }));
      setFormErrors({});
    },
  });

  const {
    logs,
    users,
    clients,
    isLoading,
    createMutation,
    updateMutation,
    deleteMutation,
    fullDayMutation,
    approveMutation,
    rejectMutation,
    createWeeklyMutation,
    refetchStandbyData,
    logsQueryKey,
    dateParams,
  } = useStandbyQueries({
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
      await refetchStandbyData();
    },
    deleteFn: standbyService.bulkDelete,
  });

  const handleSubmit = useHoursLogSubmit<StandbyLog>({
    validateForm,
    buildPayload,
    editing,
    form,
    isAdmin,
    updateMutation,
    createMutation,
    onValidationFail: clearAddAnother,
  });

  const [dayMutationPending, setDayMutationPending] = useState(false);

  // A bundled day is several records: one call covers them all, and a failure is said out loud.
  const runForDay = useCallback(
    (request: Promise<unknown>, verb: string, onDone?: () => void) => {
      setDayMutationPending(true);
      request
        .then((response) => {
          const result = response as {
            approved_count?: number;
            rejected_count?: number;
            deleted_count?: number;
            failed_ids?: number[];
          };
          const count = result.approved_count ?? result.rejected_count ?? result.deleted_count ?? 0;
          const failedCount = result.failed_ids?.length ?? 0;
          if (failedCount > 0) {
            toast.warning(
              `${verb[0].toUpperCase()}${verb.slice(1)} ${count} standby entries; ${failedCount} failed. Refresh to review the remaining entries.`
            );
          } else {
            toast.success(`${verb[0].toUpperCase()}${verb.slice(1)} ${count} standby entries`);
          }
          onDone?.();
          return refetchStandbyData();
        })
        .catch(() => {
          toast.error(`Could not ${verb} this day`, {
            description: "Nothing may have changed. Refresh and try again.",
          });
          return refetchStandbyData();
        })
        .finally(() => setDayMutationPending(false));
    },
    [refetchStandbyData]
  );

  const [dayDeleteIds, setDayDeleteIds] = useState<number[] | null>(null);
  const [dayRejectIds, setDayRejectIds] = useState<number[] | null>(null);

  // Leaf row actions always target the exact segment ID.
  const { mutate: approveMutate } = approveMutation;
  const handleLeafApprove = useCallback((id: number) => approveMutate(id), [approveMutate]);
  const handleLeafReject = useCallback(
    (id: number) => {
      setDayRejectIds(null);
      handleRejectClick(id);
    },
    [handleRejectClick]
  );
  const handleLeafDelete = useCallback(
    (id: number) => {
      setDayDeleteIds(null);
      openDelete(id);
    },
    [openDelete]
  );

  const [fullDayLog, setFullDayLog] = useState<StandbyLog | null>(null);

  const columns = useStandbyColumns(
    canViewTeamData,
    canApprove,
    handleLeafApprove,
    handleLeafReject,
    openEdit,
    handleLeafDelete,
    isAdmin,
    isSuperuser,
    detail.openRecord,
    setFullDayLog
  );

  const clearSelection = useCallback(() => setRowSelection({}), [setRowSelection]);

  const workspace = useHoursLogWorkspace<StandbyLog>({
    logs: logs ?? [],
    getHours: useCallback((r: StandbyLog) => Number(r.hours) || 0, []),
    getDate: useCallback((r: StandbyLog) => r.date, []),
    getStatus: useCallback((r: StandbyLog) => r.status, []),
    getPayrollCode: useCallback(
      (r: StandbyLog) =>
        r.is_carried_over ? "next_month" : r.requested_period_label ? "same_month" : "unassigned",
      []
    ),
    getFacetKey: useCallback((r: StandbyLog) => {
      const day = new Date(r.date + "T00:00:00").getDay();
      return day === 0 || day === 6 ? "weekend" : "weekday";
    }, []),
    getFacetLabel: useCallback((k: string) => (k === "weekend" ? "Weekend" : "Weekday"), []),
    matchesSearch: useCallback(
      (r: StandbyLog, q: string) =>
        [r.description, r.user_full_name, r.user_name]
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

  // Count raw records per user:date so filtered multi-block days never offer whole-day mutations.
  const rawDayCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of logs ?? []) {
      const k = `${String(r.user ?? "me")}:${r.date}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return counts;
  }, [logs]);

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
    exportData(rows, "standby-selected", "csv", {
      headers: ["Date", "Employee", "Start", "End", "Hours", "Status", "Payroll", "Description"],
      rowMapper: (l) => [
        l.date,
        l.user_full_name || l.user_name || "",
        l.start_time || "",
        l.end_time || "",
        String(l.hours ?? ""),
        l.status ? `${l.status[0].toUpperCase()}${l.status.slice(1)}` : "",
        l.is_carried_over
          ? l.requested_period_label
            ? `Next month (${l.requested_period_label})`
            : "Next month"
          : "Same month",
        l.description || "",
      ],
    });
  }, [selectedIds, workspace.filteredLogs]);

  const renderGroupActions = useCallback(
    (items: StandbyLog[]) => {
      const key = `${String(items[0].user ?? "me")}:${items[0].date}`;
      const rawCountForDay = rawDayCounts.get(key) ?? items.length;
      if (items.length < rawCountForDay) return null;

      const pendingIds = items.filter((r) => r.status === "pending").map((r) => r.id);
      const canDeleteAll = items.every(
        (r) => isSuperuser || r.status === "pending" || !isPastMonth(r.date)
      );

      return (
        <div className="flex items-center gap-1">
          {canApprove && pendingIds.length > 0 && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={dayMutationPending}
                onClick={() => runForDay(standbyService.bulkApprove(pendingIds), "approve")}
              >
                <Check className="mr-1 h-3 w-3" />
                Approve day
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={dayMutationPending}
                onClick={() => {
                  setDayRejectIds(pendingIds);
                  setRejectReason("");
                  setRejectOpen(true);
                }}
              >
                <X className="mr-1 h-3 w-3" />
                Reject day
              </Button>
            </>
          )}
          {canDeleteAll && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive h-7 px-2 text-xs"
              disabled={dayMutationPending}
              onClick={() => {
                setDayDeleteIds(items.map((r) => r.id));
                setDeleteOpen(true);
              }}
            >
              <Trash2 className="mr-1 h-3 w-3" />
              Delete day
            </Button>
          )}
        </div>
      );
    },
    [
      rawDayCounts,
      canApprove,
      isSuperuser,
      dayMutationPending,
      runForDay,
      setRejectReason,
      setRejectOpen,
      setDeleteOpen,
    ]
  );

  if (isLoading) return <LoadingCard rows={4} className="min-h-[300px]" />;
  if (!logs)
    return (
      <ErrorCard
        title="Failed to load standby logs"
        onRetry={() => queryClient.invalidateQueries({ queryKey: ["standby"] })}
      />
    );

  const rawCount = logs.length;
  const blockLabel = `${rawCount} loaded ${rawCount === 1 ? "block" : "blocks"}`;
  const weekendCount = logs.filter((l) => {
    const d = new Date(l.date + "T00:00:00").getDay();
    return d === 0 || d === 6;
  }).length;

  return (
    <PageShell
      title="Standby"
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
            filename="standby-logs"
            variant="menu"
            onFetchAll={async () => {
              const all = await standbyService.downloadAllLogs(dateParams);
              return userId ? all.filter((l) => l.user === userId) : all;
            }}
            onExportCsv={async () => {
              const exportParams = userId ? { ...dateParams, user: String(userId) } : dateParams;
              await standbyService.exportCsv(exportParams);
            }}
            pdfParams={{
              source: "standby",
              ...dateParams,
              ...(userId ? { user: String(userId) } : {}),
            }}
          />
          <Button
            variant="outline"
            size="control"
            onClick={() => {
              resetWeeklyForm();
              setWeeklyOpen(true);
            }}
          >
            <CalendarDays className="mr-2 h-4 w-4" /> Generate Weekly
          </Button>
          <Button size="control" onClick={openCreate}>
            <Plus className="mr-2 h-4 w-4" /> Add Entry
          </Button>
        </div>
      }
    >
      <HoursLogKpiStrip
        kpis={workspace.kpis}
        totalLabel="Total standby"
        totalSubtext={`${weekendCount} weekend ${weekendCount === 1 ? "block" : "blocks"}`}
        mixLabel="Weekday / Weekend"
        statusFilter={workspace.status}
        facetKeys={workspace.facetKeys}
        onClearStatus={() => workspace.setStatus(null)}
        onToggleStatus={workspace.toggleStatus}
        onToggleFacet={workspace.toggleFacetKeys}
      />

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
        storageKey="table-visibility-standby-page"
        mobileCard={STANDBY_CARD}
        onRowClick={detail.onRowClick}
        renderGroupActions={renderGroupActions}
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
          searchPlaceholder: "Search notes or employee...",
          status: workspace.status,
          onStatusChange: workspace.setStatus,
          statusCounts: workspace.statusCounts,
          payroll: workspace.payroll,
          onPayrollChange: workspace.setPayroll,
          facetKeys: workspace.facetKeys,
          onFacetKeysChange: workspace.setFacetKeys,
          onClearFacet: () => workspace.setFacetKeys([]),
          activeFacetChipLabel:
            workspace.facetKeys.length > 0
              ? `Day: ${workspace.facetKeys.map((k) => (k === "weekend" ? "Weekend" : "Weekday")).join(", ")}`
              : undefined,
          activeFilterCount: workspace.activeFilterCount,
          onResetFilters: workspace.resetFilters,
        }}
      />

      <RecordDetailModal
        open={detail.record !== null}
        onOpenChange={detail.onOpenChange}
        record={detail.record}
      />

      <StandbyFormDialog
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
        previewHours={previewHours}
        isSubmitting={createMutation.isPending || updateMutation.isPending}
        onSubmit={handleSubmit}
        onSaveAndAddAnother={markAddAnother}
        loadedLogs={logs}
        currentUserId={userId ?? undefined}
        onFormChange={setForm}
        onFormErrorsChange={setFormErrors}
      />

      <WeeklyGeneratorDialog
        open={weeklyOpen}
        onOpenChange={setWeeklyOpen}
        weeklyForm={weeklyForm}
        weeklyPreview={weeklyPreview}
        users={users?.results}
        clients={clients}
        isAdmin={isAdmin}
        isSubmitting={createWeeklyMutation.isPending}
        onSubmit={(e) => {
          e.preventDefault();
          if (weeklyPreview.length === 0) return;
          const entries = weeklyPreview.map((p) => {
            const entry: Record<string, unknown> = {
              date: p.date,
              start_time: p.start,
              end_time: p.end,
              hours: p.hours,
              description: weeklyForm.description,
              client_ids: weeklyForm.client_ids,
            };
            if (weeklyForm.user && isAdmin) entry.user = Number(weeklyForm.user);
            return entry as Parameters<typeof standbyService.createLog>[0];
          });
          createWeeklyMutation.mutate(entries, {
            onSuccess: () => setWeeklyOpen(false),
          });
        }}
        onPatchWeeklyForm={patchWeeklyForm}
        onUpdatePreviewRow={updatePreviewRow}
        onResetPreviewRow={resetPreviewRow}
      />

      <ConfirmDialog
        open={fullDayLog !== null}
        onOpenChange={(open) => {
          if (!open) setFullDayLog(null);
        }}
        title="Make this day 24h?"
        description={
          fullDayLog
            ? `All standby blocks on ${formatDateDDMMYYYY(fullDayLog.date)} become one 00:00–00:00 block (24h). Approved hours go back to pending.`
            : ""
        }
        confirmLabel="Make 24h"
        isConfirming={fullDayMutation.isPending}
        onConfirm={() => {
          if (fullDayLog) {
            fullDayMutation.mutate(fullDayLog.id, { onSettled: () => setFullDayLog(null) });
          }
        }}
      />

      <HoursLogConfirmDialogs
        deleteOpen={deleteOpen}
        setDeleteOpen={(open) => {
          setDeleteOpen(open);
          if (!open) setDayDeleteIds(null);
        }}
        deleteTitle={
          dayDeleteIds && dayDeleteIds.length > 1 ? "Delete Day Entries" : "Delete Entry"
        }
        deleteDescription={
          dayDeleteIds && dayDeleteIds.length > 1
            ? `Delete all ${dayDeleteIds.length} standby entries for this day?`
            : "Delete this standby entry?"
        }
        onDelete={() => {
          if (dayDeleteIds && dayDeleteIds.length > 0) {
            runForDay(standbyService.bulkDelete(dayDeleteIds), "delete", () => {
              setDeleteOpen(false);
              setDayDeleteIds(null);
            });
            return;
          }
          if (deletingId) deleteMutation.mutate(deletingId);
        }}
        deleteIsConfirming={deleteMutation.isPending || dayMutationPending}
        bulkDeleteOpen={bulkDeleteOpen}
        setBulkDeleteOpen={setBulkDeleteOpen}
        selectedCount={selectedIds.length}
        onBulkDelete={() => {
          if (selectedIds.length > 0) bulkDeleteMutation.mutate(selectedIds);
        }}
        bulkDeleteIsConfirming={bulkDeleteMutation.isPending}
        rejectOpen={rejectOpen}
        setRejectOpen={(open) => {
          setRejectOpen(open);
          if (!open) setDayRejectIds(null);
        }}
        rejectReason={rejectReason}
        onRejectReasonChange={setRejectReason}
        onReject={() => {
          if (dayRejectIds && dayRejectIds.length > 0) {
            runForDay(standbyService.bulkReject(dayRejectIds, rejectReason), "reject", () => {
              setRejectOpen(false);
              setDayRejectIds(null);
            });
            return;
          }
          if (rejectingId) rejectMutation.mutate({ id: rejectingId, reason: rejectReason });
        }}
        rejectIsConfirming={rejectMutation.isPending || dayMutationPending}
      />
    </PageShell>
  );
};
