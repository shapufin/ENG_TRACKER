import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { Navigate } from "react-router-dom";
import { leaveService } from "@/services/leaveService";
import { userService } from "@/services/userService";
import { useAdminRejectMutation } from "@/hooks/useAdminRejectMutation";
import { Button } from "@/components/ui/button";
import { PageShell } from "@/components/layout/PageShell";
import { LoadingCard } from "@/components/ui/LoadingCard";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { Download, Users, List } from "lucide-react";
import { cn } from "@/lib/utils";
import { invalidateAdminDashboard } from "@/lib/adminDashboardKeys";
import { handleApiError } from "@/lib/error-handler";
import { toast } from "sonner";
import { usePermissions } from "@/context/PermissionContext";
import { useAuth } from "@/hooks/useAuth";
import { LeaveToolbarFilters } from "./components/LeaveFilterBar";
import { StatusChips } from "./components/filterBarParts";
import { KpiStrip } from "@/components/ui/KpiStrip";
import { BulkDecisionBar } from "./components/BulkDecisionBar";
import { LeaveRequestsTable } from "./components/LeaveRequestsTable";
import { LeaveUserGroupedTable } from "./components/LeaveUserGroupedTable";
import {
  UserLeaveRequestsModal,
  type SelectedUserTarget,
} from "./components/UserLeaveRequestsModal";
import { useBulkOperations } from "@/hooks/useBulkOperations";
import { useScopedRowSelection } from "./hooks/useScopedRowSelection";
import { useLeaveRequestFilters } from "./hooks/useLeaveRequestFilters";
import {
  buildLeaveRequestFilters,
  useLeaveUserSummariesServerData,
  useLeaveRequestsServerData,
} from "./hooks/useLeaveRequestsServerData";
import type { LeaveRequest } from "@/types";
import { exportLeaveRequestsToCSV } from "@/lib/export-leave-requests";

const leaveStatusKpis = [
  { id: "pending", label: "Pending", tone: "warning" },
  { id: "approved", label: "Approved", tone: "success" },
  { id: "rejected", label: "Rejected", tone: "danger" },
] as const;

const leaveSummaryQueryKeys = [
  ["admin", "leaves", "user-summaries"],
  ["admin", "leaves", "user-modal-summary"],
];

const adminLeaveQueryKeys = [
  ["admin", "leaves", "requests"],
  ["admin", "leaves", "user-modal-requests"],
  ...leaveSummaryQueryKeys,
];

const invalidateAdminLeaveQueries = (qc: ReturnType<typeof useQueryClient>) => {
  adminLeaveQueryKeys.forEach((queryKey) => void qc.invalidateQueries({ queryKey }));
};

const runBulk =
  <A extends unknown[]>(action: (...args: A) => Promise<unknown>) =>
  async (...args: A) => {
    try {
      await action(...args);
      return true;
    } catch (err) {
      handleApiError(err);
      return false;
    }
  };

const LeaveRequestsContent: React.FC = () => {
  const qc = useQueryClient();
  const { isSuperuser, isAdmin } = usePermissions();
  const { user: currentUser } = useAuth();

  // HR cannot list every account (admins included); they pick from plain employees.
  const { data: users } = useQuery({
    queryKey: ["admin", "users", isAdmin ? "all" : "employees"],
    queryFn: async () =>
      isAdmin
        ? (await userService.getUsers({ page_size: 500 })).results
        : (
            await userService.getProfiles({ role: "assignable_employee", page_size: 500 })
          ).results.map((p) => p.user),
    refetchOnMount: true,
    staleTime: 300000,
    refetchOnWindowFocus: false,
  });

  const { data: italianTLs } = useQuery({
    queryKey: ["admin", "team-leaders", "italian"],
    queryFn: () => userService.getItalianTeamLeaders(),
    staleTime: 300000,
    refetchOnWindowFocus: false,
  });
  const { data: albanianTLs } = useQuery({
    queryKey: ["admin", "team-leaders", "albanian"],
    queryFn: () => userService.getAlbanianTeamLeaders(),
    staleTime: 300000,
    refetchOnWindowFocus: false,
  });

  const [viewMode, setViewMode] = useState<"by_user" | "all">("by_user");
  const [selectedUser, setSelectedUser] = useState<SelectedUserTarget | null>(null);

  const filters = useLeaveRequestFilters();
  const {
    filterStatus,
    setFilterStatus,
    filterUser,
    setFilterUser,
    filterType,
    setFilterType,
    italianTl,
    setItalianTl,
    albanianTl,
    setAlbanianTl,
    dateFrom,
    setDateFrom,
    dateTo,
    setDateTo,
    searchQuery,
    setSearchQuery,
    page,
    setPage,
  } = filters;
  const { requests, total, stats, isLoading, onRowRemoved } = useLeaveRequestsServerData({
    fetchPage: leaveService.getAdminRequests,
    ...filters,
  });
  const {
    summaries,
    totalEmployees,
    isLoading: summariesLoading,
    isError: summariesError,
    refetch: refetchSummaries,
  } = useLeaveUserSummariesServerData({
    fetchPage: leaveService.getAdminUserSummaries,
    enabled: viewMode === "by_user",
    ...filters,
  });

  const changeViewMode = (nextView: typeof viewMode) => {
    if (nextView === viewMode) return;
    setViewMode(nextView);
    setPage(1);
  };

  const stepBackFromLastRequest = () => {
    if (viewMode === "all") onRowRemoved();
  };

  const refreshStaleLeaveQueries = (err: unknown) => {
    if (isAxiosError(err) && err.response?.status === 409) {
      invalidateAdminLeaveQueries(qc);
    }
  };

  const approveMutation = useMutation({
    mutationFn: (id: number) => leaveService.approve(id, "pending"),
    onSuccess: () => {
      invalidateAdminLeaveQueries(qc);
      qc.invalidateQueries({ queryKey: ["vacations", "calendar"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      stepBackFromLastRequest();
      toast.success("Approved");
    },
    onError: (err: unknown) => {
      refreshStaleLeaveQueries(err);
      handleApiError(err);
    },
  });

  const rejectMutation = useAdminRejectMutation(
    (id, reason) =>
      leaveService.reject(id, reason, "pending").catch((err: unknown) => {
        refreshStaleLeaveQueries(err);
        throw err;
      }),
    {
      invalidateKeys: [...adminLeaveQueryKeys, ["vacations", "calendar"]],
      onSuccess: stepBackFromLastRequest,
    }
  );
  const isDecisionPending = approveMutation.isPending || rejectMutation.isPending;

  const deleteMutation = useMutation({
    mutationFn: (id: number) => leaveService.deleteRequest(id),
    onSuccess: () => {
      invalidateAdminLeaveQueries(qc);
      qc.invalidateQueries({ queryKey: ["vacations", "calendar"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      stepBackFromLastRequest();
      toast.success("Leave request deleted");
    },
    onError: (err: unknown) => handleApiError(err),
  });

  const {
    rowSelection,
    setRowSelection,
    clear: clearSelection,
  } = useScopedRowSelection(
    JSON.stringify([
      page,
      filterStatus,
      filterUser,
      filterType,
      italianTl,
      albanianTl,
      dateFrom,
      dateTo,
      searchQuery,
    ])
  );

  const { bulkApproveMutation, bulkRejectMutation } = useBulkOperations({
    queryKey: ["admin", "leaves", "requests"],
    entityName: "requests",
    approveFn: leaveService.bulkApprove,
    rejectFn: leaveService.bulkReject,
    onSuccess: () => {
      leaveSummaryQueryKeys.forEach((queryKey) => void qc.invalidateQueries({ queryKey }));
      qc.invalidateQueries({ queryKey: ["vacations", "calendar"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      void invalidateAdminDashboard(qc);
    },
  });
  const bulk = {
    approve: runBulk((ids: number[]) => bulkApproveMutation.mutateAsync(ids)),
    reject: runBulk((ids: number[], reason: string) =>
      bulkRejectMutation.mutateAsync({ ids, reason })
    ),
    isPending: bulkApproveMutation.isPending || bulkRejectMutation.isPending,
  };
  const selectedPendingIds = requests
    .filter((r) => rowSelection[r.id.toString()] && r.status === "pending")
    .map((r) => r.id);
  const selectedCount = Object.keys(rowSelection).filter((id) => rowSelection[id]).length;

  const handleExport = async () => {
    try {
      const filters = buildLeaveRequestFilters({
        filterStatus,
        filterUser,
        filterType,
        italianTl,
        albanianTl,
        dateFrom,
        dateTo,
        searchQuery,
      });
      const all: LeaveRequest[] = [];
      let page = 1;
      let expectedCount: number | null = null;
      let hasNext = true;
      while (page <= 100 && hasNext) {
        const result = await leaveService.getAdminRequests({ ...filters, page, page_size: 500 });
        expectedCount ??= result.count;
        all.push(...result.results);
        hasNext = Boolean(result.next);
        page += 1;
      }
      if (hasNext || expectedCount !== all.length) {
        toast.error("Export incomplete", {
          description: "Not all filtered leave requests could be downloaded. Try again.",
        });
        return;
      }
      exportLeaveRequestsToCSV(all);
    } catch (err) {
      handleApiError(err);
    }
  };

  if (isLoading || (viewMode === "by_user" && summariesLoading)) {
    return <LoadingCard rows={5} className="min-h-[300px]" />;
  }

  const tableHeader = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <StatusChips filterStatus={filterStatus} onStatusChange={setFilterStatus} counts={stats} />
      <div className="bg-surface-sunken border-line-subtle inline-flex items-center rounded-lg border p-0.5 text-xs">
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors",
            viewMode === "by_user"
              ? "bg-popover text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
          onClick={() => changeViewMode("by_user")}
          aria-pressed={viewMode === "by_user"}
        >
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          By Employee
        </button>
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors",
            viewMode === "all"
              ? "bg-popover text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
          onClick={() => changeViewMode("all")}
          aria-pressed={viewMode === "all"}
        >
          <List className="h-3.5 w-3.5" aria-hidden="true" />
          All Requests ({total})
        </button>
      </div>
    </div>
  );

  const tableToolbar = (
    <LeaveToolbarFilters
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      filterType={filterType}
      onTypeChange={setFilterType}
      filterUser={filterUser}
      onUserChange={setFilterUser}
      users={users}
      tlFilters={{
        italianTLs: italianTLs ?? [],
        italianTl,
        onItalianTlChange: setItalianTl,
        albanianTLs: albanianTLs ?? [],
        albanianTl,
        onAlbanianTlChange: setAlbanianTl,
      }}
      dateFrom={dateFrom}
      onDateFromChange={setDateFrom}
      dateTo={dateTo}
      onDateToChange={setDateTo}
    />
  );

  return (
    <PageShell
      title="Leave Requests"
      subtitle="Manage and review employee leave submissions."
      actions={
        <Button variant="outline" size="sm" onClick={() => void handleExport()} className="gap-2">
          <Download className="h-4 w-4" />
          Export CSV
        </Button>
      }
    >
      <KpiStrip
        ariaLabel="Leave request totals"
        items={[
          {
            id: "total",
            label: "Total requests",
            value: String(stats.total),
            subtext: `By type: Vacation ${stats.vacation} · Sick Leave ${stats.sick} · Recovery Holiday ${stats.recovery_holiday}`,
            active: filterStatus === "all",
            onClick: () => setFilterStatus("all"),
          },
          ...leaveStatusKpis.map((item) => ({
            ...item,
            value: String(stats[item.id]),
            active: filterStatus === item.id,
            onClick: () => setFilterStatus(item.id),
          })),
        ]}
      />

      {viewMode === "by_user" ? (
        summariesError ? (
          <ErrorCard
            title="Failed to load employee summaries"
            message="The complete employee totals are unavailable. Retry to load them again."
            onRetry={() => void refetchSummaries()}
          />
        ) : (
          <LeaveUserGroupedTable
            header={tableHeader}
            toolbar={tableToolbar}
            summaries={summaries}
            server={{
              search: searchQuery,
              onSearchChange: setSearchQuery,
              page,
              total: totalEmployees,
              onPageChange: setPage,
            }}
            showWindowDays={Boolean(dateFrom || dateTo)}
            onSelectUser={(u) => setSelectedUser(u)}
          />
        )
      ) : (
        <>
          <LeaveRequestsTable
            header={tableHeader}
            toolbar={tableToolbar}
            requests={requests}
            server={{
              search: searchQuery,
              onSearchChange: setSearchQuery,
              page,
              total,
              onPageChange: setPage,
            }}
            onApprove={(id) => approveMutation.mutate(id)}
            onReject={(id, reason) => rejectMutation.mutate({ id, reason })}
            onDelete={(id) => deleteMutation.mutate(id)}
            canDelete={isSuperuser}
            isDecisionPending={isDecisionPending}
            viewerId={currentUser?.id}
            rowSelection={rowSelection}
            onRowSelectionChange={setRowSelection}
          />
          <BulkDecisionBar
            selectedCount={selectedCount}
            pendingIds={selectedPendingIds}
            bulk={bulk}
            entityName="requests"
            onClear={clearSelection}
          />
        </>
      )}

      {/* User Leave Records Modal */}
      <UserLeaveRequestsModal
        user={selectedUser}
        open={Boolean(selectedUser)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setSelectedUser(null);
        }}
        onApprove={(id) => approveMutation.mutate(id)}
        onReject={(id, reason) => rejectMutation.mutate({ id, reason })}
        onDelete={(id) => deleteMutation.mutate(id)}
        canDelete={isSuperuser}
        isDecisionPending={isDecisionPending}
      />
    </PageShell>
  );
};

export const LeaveRequestsPage: React.FC = () => {
  const { isAdmin, isHR } = usePermissions();
  if (!isAdmin && !isHR) {
    return <Navigate to="/leave-management" replace />;
  }
  return <LeaveRequestsContent />;
};

export default LeaveRequestsPage;
