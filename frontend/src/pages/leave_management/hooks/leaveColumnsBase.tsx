import { Plane } from "lucide-react";
import { StatusBadge, type StatusVariant } from "@/components/ui/StatusBadge";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { leaveDaysLabel } from "@/components/leave/leaveDuration";
import type { LeaveRequest } from "@/types";
import type { AppColumnDef } from "@/components/ui/tableTypes";

/**
 * Explicit column widths. `DataTable` falls back to TanStack's 150px default for
 * an unsized column, which is wider than these fields need and pushed the table
 * past its 1076px viewport at 1440px (horizontal scroll). Each value is the
 * measured header/content width plus slack; the free-text `reason` column is the
 * one flexible column and truncates.
 */
export const leaveRequestBaseColumns = <T extends LeaveRequest>(
  includePlaneIcon = false
): AppColumnDef<T>[] => [
  { accessorKey: "user_name", header: "User", size: 140, meta: { priority: 1 } },
  includePlaneIcon
    ? {
        accessorKey: "request_type",
        header: "Type",
        size: 130,
        meta: { priority: 1 },
        cell: (info) => (
          <span className="inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap capitalize">
            <Plane className="text-icon-vacation h-3 w-3 shrink-0" />
            {info.row.original.request_type_display ||
              (
                {
                  vacation: "Vacation",
                  sick: "Sick Leave",
                  recovery_holiday: "Recovery Holiday",
                } as const
              )[info.row.original.request_type]}
          </span>
        ),
      }
    : {
        accessorKey: "request_type",
        header: "Type",
        size: 130,
        meta: { priority: 1 },
        cell: (info) => {
          const request = info.row.original;
          return (
            request.request_type_display ||
            (
              {
                vacation: "Vacation",
                sick: "Sick Leave",
                recovery_holiday: "Recovery Holiday",
              } as const
            )[request.request_type]
          );
        },
      },
  {
    accessorKey: "start_date",
    header: "Start",
    size: 108,
    meta: { priority: 1 },
    cell: (info) => formatDateDDMMYYYY(info.getValue() as string),
  },
  {
    accessorKey: "end_date",
    header: "End",
    size: 108,
    meta: { priority: 2 },
    cell: (info) => formatDateDDMMYYYY(info.getValue() as string),
  },
  {
    accessorKey: "days_requested",
    header: "Days",
    size: 84,
    meta: { priority: 1 },
    cell: ({ row }) => leaveDaysLabel(row.original),
  },
  {
    accessorKey: "status",
    header: "Status",
    size: 130,
    meta: { priority: 1 },
    cell: (info) => <StatusBadge variant={info.getValue() as StatusVariant} appearance="plain" />,
  },
];
