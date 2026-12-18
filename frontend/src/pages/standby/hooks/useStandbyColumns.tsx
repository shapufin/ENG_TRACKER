import { useMemo } from "react";
import { CalendarClock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { StatusBadge, type StatusVariant } from "@/components/ui/StatusBadge";
import { DescriptionColumn } from "@/components/admin/DescriptionColumn";
import { UserCell } from "@/components/admin/UserCell";
import { createCrudActionsColumn } from "@/components/ui/tableColumnHelpers";
import { StandbyDateCell, StandbyHoursCell } from "@/components/standby/StandbyDayCells";
import { isPastMonth } from "@/lib/date-format-utils";
import type { StandbyLog } from "@/types";
import type { AppColumnDef } from "@/components/ui/tableTypes";

/** A 00:00-00:00 block is already a full day; rejected and locked rows cannot change. */
const canFillDay = (log: StandbyLog, isAdmin: boolean) =>
  log.status !== "rejected" &&
  !(log.start_time?.startsWith("00:00") && log.end_time?.startsWith("00:00")) &&
  (isAdmin || !isPastMonth(log.date));

export const useStandbyColumns = (
  canViewTeamData: boolean,
  canApprove: boolean,
  onApprove: (id: number) => void,
  onReject: (id: number) => void,
  onEdit: (log: StandbyLog) => void,
  onDelete: (id: number) => void,
  isAdmin = false,
  isSuperuser = false,
  onView?: (log: StandbyLog) => void,
  onFullDay?: (log: StandbyLog) => void
): AppColumnDef<StandbyLog>[] =>
  useMemo(
    () => [
      {
        id: "date",
        accessorKey: "date",
        meta: { priority: 1 },
        header: "Date",
        size: 110,
        cell: StandbyDateCell,
      },
      ...(canViewTeamData
        ? [
            {
              id: "user_full_name",
              accessorKey: "user_full_name",
              meta: { priority: 1 },
              header: "Employee",
              size: 160,
              cell: ({ row }) => (
                <UserCell name={row.original.user_full_name || row.original.user_name} />
              ),
            } satisfies AppColumnDef<StandbyLog>,
          ]
        : []),
      {
        id: "hours",
        accessorKey: "hours",
        meta: { priority: 1 },
        header: "Hours",
        size: 150,
        cell: StandbyHoursCell,
      },
      {
        id: "payroll_period",
        meta: { priority: 3 },
        header: "Payroll",
        size: 105,
        cell: ({ row }) =>
          row.original.is_carried_over ? (
            <Badge
              variant="outline"
              className="whitespace-nowrap"
              title={`Carried to ${row.original.requested_period_label ?? "next period"}`}
            >
              Next month
            </Badge>
          ) : (
            <span className="text-muted-foreground whitespace-nowrap">Same month</span>
          ),
      },
      {
        id: "description",
        meta: { priority: 3, truncate: true },
        accessorKey: "description",
        header: "Description",
        size: 160,
        cell: ({ row }) => <DescriptionColumn value={row.original.description} />,
      },
      {
        id: "status",
        accessorKey: "status",
        meta: { priority: 1 },
        header: "Status",
        size: 105,
        cell: ({ row }) => (
          <StatusBadge variant={row.original.status as StatusVariant} appearance="plain" />
        ),
      },
      {
        ...createCrudActionsColumn<StandbyLog>({
          canApprove,
          onApprove,
          onReject,
          onEdit,
          onDelete,
          onView,
          canEdit: (row) => isAdmin || !isPastMonth(row.date),
          canDelete: (row) => isSuperuser || row.status === "pending" || !isPastMonth(row.date),
          extraActions: (row) =>
            onFullDay && canFillDay(row, isAdmin)
              ? [
                  {
                    label: `Make 24h ${row.id}`,
                    tooltip: "Make this day 24h",
                    icon: CalendarClock,
                    alwaysVisible: true,
                    onClick: () => onFullDay(row),
                  },
                ]
              : [],
        }),
        size: 140,
        meta: { actionsDisplay: "column", priority: 1 },
      },
    ],
    [
      canViewTeamData,
      canApprove,
      onApprove,
      onReject,
      onEdit,
      onDelete,
      isAdmin,
      isSuperuser,
      onView,
      onFullDay,
    ]
  );
