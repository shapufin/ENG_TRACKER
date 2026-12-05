import React, { useMemo } from "react";
import { GlassCard } from "@/components/ui/GlassCard";
import { DataTable } from "@/components/ui/DataTable";
import { UserCell } from "@/components/admin/UserCell";
import { LeaveBalanceBadge } from "@/components/ui/LeaveBalanceBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar, Clock } from "lucide-react";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import type { DataTableServerMode } from "@/components/ui/DataTable";
import type { DataTableCardSpec } from "@/components/ui/DataTableCards";
import type { AdminLeaveUserSummary } from "@/types";
import type { SelectedUserTarget } from "./UserLeaveRequestsModal";
import { LEAVE_REQUESTS_PAGE_SIZE } from "../hooks/useLeaveRequestsServerData";

interface UserLeaveSummary extends SelectedUserTarget {
  userId: number;
  userFullName: string;
  userName: string;
  teamName?: string | null;
  totalRequests: number;
  pendingCount: number;
  approvedVacationDays: number;
  pendingVacationDays: number;
  approvedSickDays: number;
  pendingSickDays: number;
  approvedRecoveryDays: number;
  pendingRecoveryDays: number;
  vacationAvailableBalance: number;
  daysInWindow?: number;
}

const USER_LEAVE_SUMMARY_CARD: DataTableCardSpec = {
  title: "userFullName",
  hero: "totalRequests",
  status: "pendingCount",
  meta: ["teamName", "vacationDays", "daysInWindow", "vacationAvailableBalance"],
  actions: "actions",
};

interface LeaveUserGroupedTableProps {
  summaries: AdminLeaveUserSummary[];
  onSelectUser: (user: SelectedUserTarget) => void;
  header?: React.ReactNode;
  toolbar?: React.ReactNode;
  server: DataTableServerMode;
  showWindowDays?: boolean;
}

/** Employee rows are complete server aggregates; request-page rows are never grouped here. */
export const LeaveUserGroupedTable: React.FC<LeaveUserGroupedTableProps> = ({
  summaries,
  onSelectUser,
  header,
  toolbar,
  server,
  showWindowDays = false,
}) => {
  const userSummaries = useMemo<UserLeaveSummary[]>(
    () =>
      summaries.map((summary) => ({
        userId: summary.user_id,
        userName: summary.user_name,
        userFullName: summary.user_full_name || summary.user_name || `User #${summary.user_id}`,
        userCode: summary.user_code,
        teamName: summary.team_name,
        totalRequests: summary.request_count,
        pendingCount: summary.pending_count,
        approvedVacationDays: Number(summary.approved_vacation_days) || 0,
        pendingVacationDays: Number(summary.pending_vacation_days) || 0,
        approvedSickDays: Number(summary.approved_sick_days) || 0,
        pendingSickDays: Number(summary.pending_sick_days) || 0,
        approvedRecoveryDays: Number(summary.approved_recovery_holiday_days) || 0,
        pendingRecoveryDays: Number(summary.pending_recovery_holiday_days) || 0,
        vacationAvailableBalance: Number(summary.vacation_available_balance) || 0,
        userLeaveBalance: Number(summary.vacation_available_balance) || 0,
        daysInWindow: summary.days_in_window,
      })),
    [summaries]
  );

  const columns = useMemo<AppColumnDef<UserLeaveSummary>[]>(() => {
    const result: AppColumnDef<UserLeaveSummary>[] = [
      {
        id: "userFullName",
        accessorKey: "userFullName",
        header: "Employee",
        size: 180,
        meta: { priority: 1 },
        cell: ({ row }) => (
          <UserCell
            name={row.original.userFullName}
            subtitle={row.original.userName ? `@${row.original.userName}` : null}
          />
        ),
      },
      {
        id: "teamName",
        accessorKey: "teamName",
        header: "Team",
        size: 130,
        meta: { priority: 3 },
        cell: ({ row }) => (
          <span className="text-muted-foreground text-sm font-medium">
            {row.original.teamName || "—"}
          </span>
        ),
      },
      {
        id: "totalRequests",
        accessorKey: "totalRequests",
        header: "Requests",
        size: 125,
        meta: { priority: 2 },
        cell: ({ row }) => (
          <span className="text-foreground font-mono text-sm font-medium tabular-nums">
            {row.original.totalRequests} {row.original.totalRequests === 1 ? "request" : "requests"}
          </span>
        ),
      },
      {
        id: "vacationDays",
        accessorKey: "approvedVacationDays",
        header: "Vacation days",
        size: 160,
        meta: { priority: 2 },
        cell: ({ row }) => (
          <div className="flex flex-col gap-0.5 font-mono text-xs tabular-nums">
            <span className="text-foreground">{row.original.approvedVacationDays} days used</span>
            <span className="text-muted-foreground">
              {row.original.pendingVacationDays} days reserved
            </span>
          </div>
        ),
      },
      {
        id: "otherLeaveDays",
        accessorFn: (row) =>
          `Sick Leave: ${row.approvedSickDays} used, ${row.pendingSickDays} reserved; Recovery Holiday: ${row.approvedRecoveryDays} used, ${row.pendingRecoveryDays} reserved`,
        header: "Other leave days",
        size: 235,
        meta: { priority: 3, truncate: true },
        cell: ({ row }) => (
          <div
            role="group"
            aria-label={`Sick Leave: ${row.original.approvedSickDays} used, ${row.original.pendingSickDays} reserved. Recovery Holiday: ${row.original.approvedRecoveryDays} used, ${row.original.pendingRecoveryDays} reserved.`}
            className="flex flex-col gap-0.5 text-xs tabular-nums"
          >
            <span className="text-foreground">
              Sick Leave: {row.original.approvedSickDays} used · {row.original.pendingSickDays}{" "}
              reserved
            </span>
            <span className="text-muted-foreground">
              Recovery Holiday: {row.original.approvedRecoveryDays} used ·{" "}
              {row.original.pendingRecoveryDays} reserved
            </span>
          </div>
        ),
      },
      {
        id: "pendingCount",
        accessorKey: "pendingCount",
        header: "Pending",
        size: 105,
        meta: { priority: 1 },
        cell: ({ row }) =>
          row.original.pendingCount > 0 ? (
            <Badge
              variant="outline"
              className="border-tone-warning-border bg-tone-warning-surface text-tone-warning-text text-xs font-medium"
            >
              <Clock className="mr-1 h-3 w-3" aria-hidden="true" />
              {row.original.pendingCount} pending
            </Badge>
          ) : (
            <span className="text-muted-foreground font-mono text-xs">—</span>
          ),
      },
    ];

    if (showWindowDays) {
      result.push({
        id: "daysInWindow",
        accessorKey: "daysInWindow",
        header: "Days in range (approved/pending)",
        size: 255,
        meta: { priority: 2 },
        cell: ({ row }) => (
          <span className="text-foreground font-mono text-sm tabular-nums">
            {row.original.daysInWindow ?? 0}
          </span>
        ),
      });
    }

    result.push(
      {
        id: "vacationAvailableBalance",
        accessorKey: "vacationAvailableBalance",
        header: "Vacation balance",
        size: 140,
        meta: { priority: 1 },
        cell: ({ row }) => <LeaveBalanceBadge balance={row.original.vacationAvailableBalance} />,
      },
      {
        id: "actions",
        meta: { priority: 1, actionsDisplay: "column" },
        header: "Actions",
        size: 160,
        cell: ({ row }) => (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onSelectUser(row.original)}
            className="gap-1.5"
            aria-label={`View Vacations for ${row.original.userFullName}`}
          >
            <Calendar className="text-muted-foreground h-3.5 w-3.5" aria-hidden="true" />
            View Vacations
            {row.original.pendingCount > 0 && (
              <span
                className="bg-tone-warning-text ml-0.5 inline-flex h-2 w-2 rounded-full"
                aria-hidden="true"
              />
            )}
          </Button>
        ),
      }
    );

    return result;
  }, [onSelectUser, showWindowDays]);

  return (
    <GlassCard className="p-4">
      {header && <div className="border-line-subtle mb-4 border-b pb-4">{header}</div>}
      <p className="text-muted-foreground mb-3 text-sm">
        Used and reserved totals include all counted days of requests that match the filters.{" "}
        {showWindowDays &&
          "The range total counts only approved and pending leave days within the selected dates. "}
        Vacation balance shows the days currently available.
      </p>
      <DataTable
        data={userSummaries}
        server={server}
        pageSize={LEAVE_REQUESTS_PAGE_SIZE}
        columns={columns}
        toolbarActions={toolbar}
        storageKey="table-visibility-leave-users"
        getRowId={(row) => row.userId.toString()}
        mobileCard={USER_LEAVE_SUMMARY_CARD}
        onRowClick={(row) => onSelectUser(row)}
      />
    </GlassCard>
  );
};
