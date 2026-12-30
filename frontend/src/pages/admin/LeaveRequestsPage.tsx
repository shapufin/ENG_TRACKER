import React, { useMemo, useState } from "react";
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
import { Download } from "lucide-react";
import { invalidateAdminDashboard } from "@/lib/adminDashboardKeys";
import { handleApiError } from "@/lib/error-handler";
import { toast } from "sonner";
import { usePermissions } from "@/context/PermissionContext";
import { useAuth } from "@/hooks/useAuth";
import { LeaveWorkspaceToolbar } from "./components/LeaveFilterBar";
import {
  LeaveKpiStrip,
  type LeaveFilterStatus,
  type LeaveFilterType,
} from "./components/LeaveKpiStrip";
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
import { paginatedFetchAll } from "@/lib/download";
import type { LeaveRequest } from "@/types";
import { exportLeaveRequestsToCSV } from "@/lib/export-leave-requests";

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
  const { isSuperuser } = usePermissions();
  const { user: currentUser } = useAuth();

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
  const [lowBalanceOnly, setLowBalanceOnly] = useState(false);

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
      lowBalanceOnly,
    ])
  );

  // Build vacation-only balance lookup from summaries when available, otherwise from vacation request rows.
  const vacationBalanceByUser = useMemo(() => {
    const map = new Map<number, number>();
    for (const s of summaries) {
      if (s.vacation_available_balance != null) {
        map.set(s.user_id, Number(s.vacation_available_balance));
      }
    }
    for (const r of requests) {
      if (r.request_type === "vacation" && r.user_leave_balance != null && !map.has(r.user)) {
        map.set(r.user, r.user_leave_balance);
      }
    }
    return map;
  }, [summaries, requests]);

  const { exhaustedCount, lowBalanceCount } = useMemo(() => {
    let exhausted = 0;
    let low = 0;
    for (const bal of vacationBalanceByUser.values()) {
      if (bal <= 0) exhausted += 1;
      else if (bal <= 5) low += 1;
    }
    return { exhaustedCount: exhausted, lowBalanceCount: low };
  }, [vacationBalanceByUser]);

  const visibleSummaries = useMemo(() => {
    if (!lowBalanceOnly) return summaries;
    return summaries.filter((s) => Number(s.vacation_available_balance ?? 0) <= 5);
  }, [summaries, lowBalanceOnly]);

  const visibleRequests = useMemo(() => {
    if (!lowBalanceOnly) return requests;
    return requests.filter((r) => {
      const bal = vacationBalanceByUser.get(r.user);
      return bal != null && bal <= 5;
    });
  }, [requests, lowBalanceOnly, vacationBalanceByUser]);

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
  const selectedPendingIds = visibleRequests
    .filter(
      (r) => rowSelection[r.id.toString()] && r.status === "pending" && currentUser?.id !== r.user
    )
    .map((r) => r.id);
  const selectedCount = Object.keys(rowSelection).filter((id) => rowSelection[id]).length;

  const handleExport = async () => {
    try {
      const activeFilters = buildLeaveRequestFilters({
        filterStatus,
        filterUser,
        filterType,
        italianTl,
        albanianTl,
        dateFrom,
        dateTo,
        searchQuery,
      });
      const all = await paginatedFetchAll<LeaveRequest>(
        async (p) => ({ data: await leaveService.getAdminRequests({ ...activeFilters, ...p }) }),
        500
      );
      if (!lowBalanceOnly) {
        exportLeaveRequestsToCSV(all);
        return;
      }
      const vacBalMap = new Map<number, number>();
      for (const r of all) {
        if (
          r.request_type === "vacation" &&
          r.user_leave_balance != null &&
          !vacBalMap.has(r.user)
        ) {
          vacBalMap.set(r.user, r.user_leave_balance);
        }
      }
      exportLeaveRequestsToCSV(
        all.filter((r) => {
          const bal = vacBalMap.get(r.user);
          return bal != null && bal <= 5;
        })
      );
    } catch (err) {
      handleApiError(err);
    }
  };

  const employeeTargets = useMemo<SelectedUserTarget[]>(() => {
    if (viewMode === "by_user" && visibleSummaries.length > 0) {
      return visibleSummaries.map((s) => ({
        userId: s.user_id,
        userName: s.user_name,
        userFullName: s.user_full_name || s.user_name || `User #${s.user_id}`,
        userCode: s.user_code,
        teamName: s.team_name,
        userLeaveBalance: Number(s.vacation_available_balance) || 0,
        totalRequests: s.request_count,
        pendingCount: s.pending_count,
        approvedVacationDays: Number(s.approved_vacation_days) || 0,
        pendingVacationDays: Number(s.pending_vacation_days) || 0,
      }));
    }
    const map = new Map<number, SelectedUserTarget>();
    for (const r of visibleRequests) {
      if (!map.has(r.user)) {
        map.set(r.user, {
          userId: r.user,
          userName: r.user_name || "",
          userFullName: r.user_full_name || r.user_name || `User #${r.user}`,
          userCode: r.user_code,
          teamName: r.team_name,
          userLeaveBalance: vacationBalanceByUser.get(r.user),
        });
      }
    }
    return Array.from(map.values());
  }, [viewMode, visibleSummaries, visibleRequests, vacationBalanceByUser]);

  const currentUserIndex = useMemo(
    () => (selectedUser ? employeeTargets.findIndex((t) => t.userId === selectedUser.userId) : -1),
    [employeeTargets, selectedUser]
  );

  const handleStepEmployee = (delta: -1 | 1) => {
    if (currentUserIndex < 0) return;
    const next = employeeTargets[currentUserIndex + delta];
    if (next) setSelectedUser(next);
  };

  const handleResetFilters = () => {
    setSearchQuery("");
    setFilterStatus("all");
    setFilterType("all");
    setFilterUser("all");
    setItalianTl("all");
    setAlbanianTl("all");
    setDateFrom("");
    setDateTo("");
    setLowBalanceOnly(false);
    setPage(1);
  };

  if (isLoading || (viewMode === "by_user" && summariesLoading)) {
    return <LoadingCard rows={5} className="min-h-[300px]" />;
  }

  const workspaceHeader = (columnsMenu: React.ReactNode) => (
    <LeaveWorkspaceToolbar
      columnsMenu={columnsMenu}
      viewMode={viewMode}
      onViewModeChange={changeViewMode}
      employeeCount={lowBalanceOnly ? visibleSummaries.length : totalEmployees}
      totalRecordCount={total}
      filteredRecordCount={visibleRequests.length}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      filterStatus={filterStatus as LeaveFilterStatus}
      onStatusChange={setFilterStatus}
      filterType={filterType as LeaveFilterType}
      onTypeChange={setFilterType}
      statusCounts={stats}
      typeCounts={{
        vacation: stats.vacation,
        sick: stats.sick,
        recovery_holiday: stats.recovery_holiday,
      }}
      tlFilters={{
        italianTLs: italianTLs ?? [],
        italianTl,
        onItalianTlChange: setItalianTl,
        albanianTLs: albanianTLs ?? [],
        albanianTl,
        onAlbanianTlChange: setAlbanianTl,
      }}
      dateFrom={dateFrom}
      dateTo={dateTo}
      onDateRangeChange={(from, to) => {
        setDateFrom(from);
        setDateTo(to);
      }}
      lowBalanceOnly={lowBalanceOnly}
      hasUserFilter={filterUser !== "all"}
      onClearLowBalance={() => setLowBalanceOnly(false)}
      onResetFilters={handleResetFilters}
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
      <LeaveKpiStrip
        total={stats.total}
        pending={stats.pending}
        approved={stats.approved}
        rejected={stats.rejected}
        vacation={stats.vacation}
        sick={stats.sick}
        recovery={stats.recovery_holiday}
        exhaustedCount={exhaustedCount}
        lowBalanceCount={lowBalanceCount}
        activeStatus={filterStatus as LeaveFilterStatus}
        activeType={filterType as LeaveFilterType}
        lowBalanceOnly={lowBalanceOnly}
        onSelectStatus={(s) => {
          setFilterStatus(s);
          if (s === "all") {
            setFilterType("all");
            setLowBalanceOnly(false);
          }
        }}
        onSelectType={setFilterType}
        onToggleLowBalance={() => setLowBalanceOnly((prev) => !prev)}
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
            header={workspaceHeader}
            summaries={visibleSummaries}
            showWindowDays={Boolean(dateFrom || dateTo)}
            server={{
              search: searchQuery,
              onSearchChange: setSearchQuery,
              page,
              total: lowBalanceOnly ? visibleSummaries.length : totalEmployees,
              onPageChange: setPage,
            }}
            onSelectUser={(u) => setSelectedUser(u)}
          />
        )
      ) : (
        <>
          <LeaveRequestsTable
            header={workspaceHeader}
            requests={visibleRequests}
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
        currentIndex={currentUserIndex}
        totalEmployees={employeeTargets.length}
        onStepEmployee={handleStepEmployee}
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
