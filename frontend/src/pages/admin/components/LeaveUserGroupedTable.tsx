import React, { useMemo } from "react";
import { DataTable, type DataTableServerMode } from "@/components/ui/DataTable";
import { UserCell } from "@/components/admin/UserCell";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { toneFillClass, toneTextClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import { AlertTriangle, Calendar, Clock } from "lucide-react";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import type { DataTableCardSpec } from "@/components/ui/DataTableCards";
import type { AdminLeaveUserSummary } from "@/types";
import { SegmentedBar } from "@/components/ui/progress";
import type { SelectedUserTarget } from "./UserLeaveRequestsModal";
import { LEAVE_REQUESTS_PAGE_SIZE } from "../hooks/useLeaveRequestsServerData";

const BASELINE_ALLOWANCE = 20;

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

/**
 * Employee rows are complete server aggregates; request-page rows are never grouped here.
 * Ports the leave request mockup's zero-pill cells, hairline balance bar,
 * bare pending indicator, Review leave CTA, and footer totals.
 */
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

  const totalRequestsSum = useMemo(
    () => userSummaries.reduce((sum, s) => sum + s.totalRequests, 0),
    [userSummaries]
  );
  const totalVacationDaysSum = useMemo(
    () => userSummaries.reduce((sum, s) => sum + s.approvedVacationDays + s.pendingVacationDays, 0),
    [userSummaries]
  );

  const columns = useMemo<AppColumnDef<UserLeaveSummary>[]>(() => {
    const result: AppColumnDef<UserLeaveSummary>[] = [
      {
        id: "userFullName",
        accessorKey: "userFullName",
        header: "Employee",
        size: 200,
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
        size: 110,
        meta: { priority: 3 },
        cell: ({ row }) => (
          <span className="text-foreground font-mono text-xs font-semibold whitespace-nowrap">
            {row.original.teamName || "—"}
          </span>
        ),
      },
      {
        id: "totalRequests",
        accessorKey: "totalRequests",
        header: "Requests",
        size: 120,
        meta: { priority: 2 },
        cell: ({ row }) => (
          <span className="text-foreground font-mono text-xs font-semibold whitespace-nowrap tabular-nums">
            {row.original.totalRequests} {row.original.totalRequests === 1 ? "request" : "requests"}
          </span>
        ),
      },
      {
        id: "vacationDays",
        accessorKey: "approvedVacationDays",
        header: "Vacation days",
        size: 155,
        meta: { priority: 1 },
        cell: ({ row }) => (
          <div className="flex flex-col gap-0.5 font-mono text-xs whitespace-nowrap tabular-nums">
            <span className="text-foreground font-semibold">
              {row.original.approvedVacationDays}d used
            </span>
            <span className="text-muted-foreground">
              {row.original.pendingVacationDays}d reserved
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
        size: 120,
        meta: { priority: 1 },
        cell: ({ row }) =>
          row.original.pendingCount > 0 ? (
            <div
              className={cn(
                "inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap tabular-nums",
                toneTextClass.warning
              )}
            >
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{row.original.pendingCount} pending</span>
            </div>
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
          <span className="text-foreground font-mono text-xs font-semibold tabular-nums">
            {row.original.daysInWindow ?? 0}
          </span>
        ),
      });
    }

    result.push(
      {
        id: "vacationAvailableBalance",
        accessorKey: "vacationAvailableBalance",
        header: "Balance Left",
        size: 135,
        meta: { priority: 1 },
        cell: ({ row }) => {
          const balance = row.original.vacationAvailableBalance;
          const isExhausted = balance <= 0;
          const isLow = balance > 0 && balance <= 5;
          const tone = isExhausted ? "danger" : isLow ? "warning" : "success";
          const exceedsBalance =
            row.original.pendingVacationDays > 0 && row.original.pendingVacationDays > balance;
          const remainingRatio = Math.min(
            1,
            Math.max(0, balance / Math.max(BASELINE_ALLOWANCE, balance))
          );

          return (
            <div className="w-24 whitespace-nowrap">
              <div className="flex items-center justify-between gap-1">
                <span
                  className={cn("font-mono text-xs font-bold tabular-nums", toneTextClass[tone])}
                >
                  {balance}d left
                </span>
                {exceedsBalance && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={(e) => e.stopPropagation()}
                          aria-label="Pending vacation exceeds remaining balance"
                          className={cn(
                            "inline-flex cursor-help items-center rounded focus-visible:ring-2 focus-visible:outline-none",
                            toneTextClass.danger
                          )}
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>
                        Reserved vacation ({row.original.pendingVacationDays}d) exceeds {balance}d
                        available balance
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}
              </div>
              <SegmentedBar
                className="mt-1 h-1"
                segments={[
                  {
                    key: "remaining",
                    value: Math.round(remainingRatio * 100),
                    className: cn("rounded-full", toneFillClass[tone]),
                  },
                ]}
              />
            </div>
          );
        },
      },
      {
        id: "actions",
        meta: { actionsDisplay: "column", priority: 1 },
        header: "Actions",
        size: 155,
        cell: ({ row }) => {
          const hasPending = row.original.pendingCount > 0;
          return (
            <Button
              type="button"
              size="sm"
              variant={hasPending ? "default" : "outline"}
              onClick={(e) => {
                e.stopPropagation();
                onSelectUser(row.original);
              }}
              className="gap-1.5 whitespace-nowrap"
              aria-label={`Review leave for ${row.original.userFullName}`}
            >
              <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Review leave
            </Button>
          );
        },
      }
    );

    return result;
  }, [onSelectUser, showWindowDays]);

  return (
    <div className="border-line-subtle bg-card overflow-hidden rounded-xl border shadow-xs">
      {header}
      <div className="p-4">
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
      </div>
      {userSummaries.length > 0 && (
        <div className="border-line-subtle bg-muted/40 text-muted-foreground flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs tabular-nums sm:px-5">
          <span>
            Showing{" "}
            <strong className="text-foreground font-semibold">{userSummaries.length}</strong>{" "}
            {userSummaries.length === 1 ? "employee" : "employees"}
          </span>
          <div className="flex items-center gap-4 font-mono">
            <span>
              <strong className="text-foreground font-semibold">{totalRequestsSum}</strong> requests
            </span>
            <span>
              <strong className="text-foreground font-semibold">{totalVacationDaysSum}d</strong>{" "}
              vacation
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
