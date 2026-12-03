import { StandbyDateCell, StandbyHoursCell } from "@/components/standby/StandbyDayCells";
import { useMemo } from "react";
import { leaveDaysLabel } from "@/components/leave/leaveDuration";
import { Badge } from "@/components/ui/badge";
import { toneSurfaceClass } from "@/components/ui/tone";
import { LeaveBalanceBadge } from "@/components/ui/LeaveBalanceBadge";
import { UserCell } from "@/components/admin/UserCell";
import { DescriptionColumn } from "@/components/admin/DescriptionColumn";
import { TicketIdBadges } from "@/components/ui/TicketIdBadges";
import { RowActions, type RowAction } from "@/components/ui/RowActions";
import { TeamStatusLabel } from "@/pages/team/components/TeamStatusLabel";
import { TeamOvertimeHoursCell } from "@/pages/team/components/TeamOvertimeHoursCell";
import { formatDateDDMMYYYY, parseLocalDate } from "@/lib/date-format-utils";
import { hasOverlappingBlocks, type DayGroupedOvertimeLog } from "@/lib/overtimeDayGroups";
import type { StandbyRotationLog } from "@/lib/standbyDayGroups";
import type { OvertimeLog, StandbyLog, LeaveRequest } from "@/types";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import { AlertTriangle, Check, Eye, X } from "lucide-react";

type UserMeta = { teamNames: string[]; italianTlName?: string | null };

/** "team · manager" subtitle for the employee cell; falls back to the employee code. */
const employeeSubtitle = (
  row: { user: number; team_name?: string | null; user_code?: string | null },
  userMetaMap?: Map<number, UserMeta>
) => {
  const meta = userMetaMap?.get(row.user);
  const parts = [row.team_name?.trim() || meta?.teamNames?.[0], meta?.italianTlName?.trim()].filter(
    (p): p is string => Boolean(p)
  );
  return parts.length > 0 ? parts.join(" · ") : (row.user_code ?? null);
};

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Mockup "25 Nov" day label for the overtime Date column. */
const formatOvertimeDayShort = (iso: string) => {
  const d = parseLocalDate(iso);
  if (isNaN(d.getTime())) return "";
  return `${String(d.getDate()).padStart(2, "0")} ${MONTH_SHORT[d.getMonth()]}`;
};

function renderGroupStatus<
  T extends {
    status: string;
    blocks?: readonly { status: string }[];
    segments?: readonly { status: string }[];
  },
>(row: T) {
  const children = row.blocks ?? row.segments;
  if (children && children.length > 1) {
    const pendingCount = children.filter((c) => c.status === "pending").length;
    if (pendingCount > 0 && pendingCount < children.length) {
      return (
        <TeamStatusLabel
          status="pending"
          pendingCount={pendingCount}
          totalCount={children.length}
        />
      );
    }
  }
  return <TeamStatusLabel status={row.status} />;
}

interface TeamActionsConfig<T extends { id: number; status: string }> {
  onView: (row: T) => void;
  approveMutate: (id: number) => void;
  approvePending: boolean;
  onReject: (id: number) => void;
  rejectPending: boolean;
}

/** Boxed h-7 w-7 approve/reject (pending rows) + always-visible view, per the mockup. */
const createTeamActionsColumn = <T extends { id: number; status: string }>(
  config: TeamActionsConfig<T>
): AppColumnDef<T> => ({
  id: "actions",
  header: "Actions",
  meta: { actionsDisplay: "column" },
  cell: ({ row }) => {
    const { id, status } = row.original;
    const actions: RowAction[] = [
      ...(status === "pending"
        ? [
            {
              label: `Approve ${id}`,
              tooltip: "Approve",
              icon: Check,
              tone: "success" as const,
              disabled: config.approvePending,
              onClick: () => config.approveMutate(id),
            },
            {
              label: `Reject ${id}`,
              tooltip: "Reject",
              icon: X,
              tone: "danger" as const,
              disabled: config.rejectPending,
              onClick: () => config.onReject(id),
            },
          ]
        : []),
      {
        label: `View ${id}`,
        tooltip: "View",
        icon: Eye,
        onClick: () => config.onView(row.original),
      },
    ];
    return <RowActions reveal="always" appearance="boxed" actions={actions} />;
  },
});

export const useTeamColumns = (
  onView: (record: OvertimeLog | StandbyLog | LeaveRequest) => void,
  onReject: (id: number, type: "overtime" | "standby" | "leave") => void,
  otApprove: { mutate: (id: number) => void; isPending: boolean },
  otReject: { mutate: (payload: { id: number; reason: string }) => void; isPending: boolean },
  sbApprove: { mutate: (id: number) => void; isPending: boolean },
  sbReject: { mutate: (payload: { id: number; reason: string }) => void; isPending: boolean },
  leaveApprove: { mutate: (id: number) => void; isPending: boolean },
  leaveReject: { mutate: (payload: { id: number; reason: string }) => void; isPending: boolean },
  isRangeMode: boolean = false,
  userMetaMap?: Map<number, UserMeta>
) => {
  // `useMutation` returns a fresh object on every render, so depending on the
  // mutation objects rebuilt all three column arrays on every page render and
  // invalidated the table's row model (Team Overview freeze, 2026-12-03).
  // Depend on the stable `mutate` function and the primitive `isPending` flag.
  const otApproveMutate = otApprove.mutate;
  const otApprovePending = otApprove.isPending;
  const otRejectPending = otReject.isPending;
  const sbApproveMutate = sbApprove.mutate;
  const sbApprovePending = sbApprove.isPending;
  const sbRejectPending = sbReject.isPending;
  const leaveApproveMutate = leaveApprove.mutate;
  const leaveApprovePending = leaveApprove.isPending;
  const leaveRejectPending = leaveReject.isPending;

  const getOvertimeColumns = useMemo<AppColumnDef<OvertimeLog>[]>(
    () => [
      {
        id: "user_name",
        accessorKey: "user_name",
        header: "Employee",
        size: 240,
        meta: { priority: 1, flex: true },
        cell: ({ row }) => (
          <UserCell
            name={row.original.user_full_name || row.original.user_name}
            subtitle={employeeSubtitle(row.original, userMetaMap)}
          />
        ),
      },
      {
        id: "date",
        accessorKey: "date",
        header: "Date",
        size: 110,
        meta: { priority: 1, flex: true },
        cell: ({ row }) => (
          <span className="font-mono font-medium whitespace-nowrap tabular-nums">
            {formatOvertimeDayShort(row.original.date)}
          </span>
        ),
      },
      {
        id: "hours",
        accessorKey: "hours",
        header: "Hours & blocks",
        size: 150,
        meta: { priority: 1, flex: true },
        cell: ({ row }) => <TeamOvertimeHoursCell log={row.original} />,
      },
      ...(isRangeMode
        ? [
            {
              id: "blocks",
              header: "Blocks",
              size: 165,
              meta: { priority: 3, flex: true },
              cell: ({ row }: { row: { original: DayGroupedOvertimeLog } }) => {
                const blocks = row.original.blocks;
                if (!blocks || blocks.length <= 1) {
                  return <span className="text-muted-foreground text-xs">1 block</span>;
                }
                const overlap = hasOverlappingBlocks(blocks);
                return (
                  <div className="flex flex-wrap items-center gap-1">
                    {overlap && (
                      <span
                        role="img"
                        aria-label="Overlapping block times"
                        className="text-tone-warning-text inline-flex shrink-0"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                      </span>
                    )}
                    {blocks.map((b) => (
                      <Badge
                        key={b.id}
                        variant="outline"
                        className="font-mono text-xs tabular-nums"
                      >
                        {Number(b.hours)}h
                      </Badge>
                    ))}
                  </div>
                );
              },
            } satisfies AppColumnDef<OvertimeLog>,
          ]
        : []),
      {
        id: "payroll_ticket",
        header: "Payroll & ticket",
        size: 170,
        meta: { priority: 3, flex: true },
        accessorFn: (row) =>
          `${row.is_carried_over ? "next month" : "same month"} ${(row.ticket_references ?? []).join(" ")}`,
        cell: ({ row }) => (
          <div className="flex flex-col gap-1">
            {row.original.is_carried_over ? (
              <Badge
                variant="outline"
                className="w-fit whitespace-nowrap"
                title={`Submitted: ${row.original.submitted_at ?? "server timestamp"}`}
              >
                Next month
              </Badge>
            ) : (
              <span className="text-muted-foreground whitespace-nowrap">Same month</span>
            )}
            <TicketIdBadges references={row.original.ticket_references} />
          </div>
        ),
      },
      {
        id: "client_name",
        accessorKey: "client_name",
        header: "Client",
        size: 120,
        meta: { priority: 2, flex: true },
        cell: ({ row }) => row.original.client_name || "-",
      },
      {
        id: "status",
        accessorKey: "status",
        header: "Status",
        size: 140,
        meta: { priority: 1, flex: true },
        cell: ({ row }) => renderGroupStatus(row.original as DayGroupedOvertimeLog),
      },
      {
        ...createTeamActionsColumn<OvertimeLog>({
          onView,
          approveMutate: otApproveMutate,
          approvePending: otApprovePending,
          onReject: (id) => onReject(id, "overtime"),
          rejectPending: otRejectPending,
        }),
        // Widest row: view + approve + reject icons.
        size: 150,
        meta: { actionsDisplay: "column", priority: 1 },
      },
    ],
    [onView, onReject, otApproveMutate, otApprovePending, otRejectPending, isRangeMode, userMetaMap]
  );

  const getStandbyColumns = useMemo<AppColumnDef<StandbyLog>[]>(
    () => [
      {
        id: "user_name",
        accessorKey: "user_name",
        header: "Employee",
        size: 240,
        meta: { priority: 1, flex: true },
        cell: ({ row }) => (
          <UserCell
            name={row.original.user_full_name || row.original.user_name}
            subtitle={employeeSubtitle(row.original, userMetaMap)}
          />
        ),
      },
      {
        id: "date",
        accessorKey: "date",
        header: "Date",
        size: 110,
        meta: { priority: 1, flex: true },
        cell: StandbyDateCell,
      },
      {
        id: "hours",
        accessorKey: "hours",
        header: "Hours",
        size: 165,
        meta: { priority: 1, flex: true },
        cell: StandbyHoursCell,
      },
      ...(isRangeMode
        ? [
            {
              id: "breakdown",
              header: "Rotation",
              size: 185,
              meta: { priority: 2, flex: true },
              cell: ({ row }: { row: { original: StandbyRotationLog } }) => {
                const { day_count, date_end, breakdown } = row.original;
                if (!day_count || day_count <= 1) {
                  return <span className="text-muted-foreground text-xs">1 day</span>;
                }
                return (
                  <div className="space-y-0.5 text-xs">
                    <div className="font-medium tabular-nums">
                      {day_count}d · {formatDateDDMMYYYY(row.original.date)}–
                      {date_end ? formatDateDDMMYYYY(date_end) : ""}
                    </div>
                    {breakdown && (
                      <div className="text-muted-foreground font-mono tabular-nums">
                        {breakdown}
                      </div>
                    )}
                  </div>
                );
              },
            } satisfies AppColumnDef<StandbyLog>,
          ]
        : []),
      {
        id: "payroll_period",
        header: "Payroll",
        size: 130,
        meta: { priority: 3, flex: true },
        cell: ({ row }) =>
          row.original.is_carried_over ? (
            <Badge
              variant="outline"
              title={`Submitted: ${row.original.submitted_at ?? "server timestamp"}`}
            >
              Carried to {row.original.requested_period_label ?? "next"}
            </Badge>
          ) : (
            <span className="text-muted-foreground">Same month</span>
          ),
      },
      {
        id: "status",
        accessorKey: "status",
        header: "Status",
        size: 140,
        meta: { priority: 1, flex: true },
        cell: ({ row }) => renderGroupStatus(row.original as StandbyRotationLog),
      },
      {
        ...createTeamActionsColumn<StandbyLog>({
          onView,
          approveMutate: sbApproveMutate,
          approvePending: sbApprovePending,
          onReject: (id) => onReject(id, "standby"),
          rejectPending: sbRejectPending,
        }),
        size: 150,
        meta: { actionsDisplay: "column", priority: 1 },
      },
    ],
    [onView, onReject, sbApproveMutate, sbApprovePending, sbRejectPending, isRangeMode, userMetaMap]
  );

  const getLeaveColumns = useMemo<AppColumnDef<LeaveRequest>[]>(
    () => [
      {
        id: "user_name",
        accessorKey: "user_name",
        header: "Employee",
        size: 240,
        meta: { priority: 1, flex: true },
        cell: ({ row }) => (
          <UserCell
            name={row.original.user_full_name || row.original.user_name}
            subtitle={employeeSubtitle(row.original, userMetaMap)}
          />
        ),
      },
      {
        id: "start_date",
        accessorKey: "start_date",
        header: "Start Date",
        size: 110,
        meta: { priority: 1, flex: true },
        cell: ({ row }) => formatDateDDMMYYYY(row.original.start_date),
      },
      {
        id: "end_date",
        accessorKey: "end_date",
        header: "End Date",
        size: 110,
        meta: { priority: 1, flex: true },
        cell: ({ row }) => formatDateDDMMYYYY(row.original.end_date),
      },
      {
        id: "days_requested",
        accessorKey: "days_requested",
        header: "Days",
        size: 85,
        meta: { priority: 1, flex: true },
        cell: ({ row }) => leaveDaysLabel(row.original),
      },
      {
        id: "user_leave_balance",
        accessorKey: "user_leave_balance",
        header: "Balance Left",
        size: 130,
        meta: { priority: 2, flex: true },
        cell: ({ row }) => <LeaveBalanceBadge balance={row.original.user_leave_balance} />,
      },
      {
        id: "request_type",
        accessorKey: "request_type",
        header: "Type",
        size: 104,
        meta: { priority: 2, flex: true },
        cell: ({ row }) => (
          <Badge
            variant={row.original.request_type === "vacation" ? "default" : "secondary"}
            className={
              row.original.request_type === "recovery_holiday" ? toneSurfaceClass.accent : undefined
            }
          >
            {row.original.request_type_display ||
              (
                {
                  vacation: "Vacation",
                  sick: "Sick Leave",
                  recovery_holiday: "Recovery Holiday",
                } as const
              )[row.original.request_type]}
          </Badge>
        ),
      },
      {
        id: "reason",
        accessorKey: "reason",
        header: "Reason",
        size: 160,
        meta: { priority: 3, flex: true, truncate: true },
        cell: ({ row }) => <DescriptionColumn value={row.original.reason} />,
      },
      {
        id: "status",
        accessorKey: "status",
        header: "Status",
        size: 140,
        meta: { priority: 1, flex: true },
        cell: ({ row }) => <TeamStatusLabel status={row.original.status} />,
      },
      {
        ...createTeamActionsColumn<LeaveRequest>({
          onView,
          approveMutate: leaveApproveMutate,
          approvePending: leaveApprovePending,
          onReject: (id) => onReject(id, "leave"),
          rejectPending: leaveRejectPending,
        }),
        size: 150,
        meta: { actionsDisplay: "column", priority: 1 },
      },
    ],
    [onView, onReject, leaveApproveMutate, leaveApprovePending, leaveRejectPending, userMetaMap]
  );

  return { getOvertimeColumns, getStandbyColumns, getLeaveColumns };
};
