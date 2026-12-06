import React, { useMemo, useState } from "react";
import { leaveDaysLabel } from "@/components/leave/leaveDuration";
import { toneTextClass } from "@/components/ui/tone";
import { LeaveBalanceBadge } from "@/components/ui/LeaveBalanceBadge";
import { DataTable } from "@/components/ui/DataTable";
import type { OnChangeFn, RowSelectionState } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { CalendarDays, Check, Sun, Stethoscope, Trash2, X } from "lucide-react";
import { RowActions, type RowAction } from "@/components/ui/RowActions";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

import { cn } from "@/lib/utils";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { DescriptionColumn } from "@/components/admin/DescriptionColumn";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { UserCell } from "@/components/admin/UserCell";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import type { LeaveRequest } from "@/types";
import type { DataTableServerMode } from "@/components/ui/DataTable";
import type { DataTableCardSpec } from "@/components/ui/DataTableCards";
import { LEAVE_REQUESTS_PAGE_SIZE } from "../hooks/useLeaveRequestsServerData";

/** Phone card: person and status, the period facts, then Approve/Reject. */
const LEAVE_REQUEST_CARD: DataTableCardSpec = {
  title: "user_name",
  status: "status",
  meta: ["type", "dates", "days", "user_leave_balance"],
};

interface LeaveRequestsTableProps {
  requests: LeaveRequest[];
  /** One server-filtered page; the table neither filters nor slices it. */
  server: DataTableServerMode;
  onApprove: (id: number) => void;
  onReject: (id: number, reason: string) => void;
  onDelete?: (id: number) => void;
  canDelete?: boolean;
  isDecisionPending?: boolean;
  viewerId?: number | null;
  /** Header strip rendered above the table inside the same card (two-surface rule). */
  header?: React.ReactNode;
  /** Filters that share the table toolbar row with the Columns menu. */
  toolbar?: React.ReactNode;
  /** Row checkboxes appear only when a selection owner is supplied. */
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: OnChangeFn<RowSelectionState>;
}

const LeaveRequestRowActions = ({
  request,
  status,
  isDecisionPending,
  viewerId,
  onApprove,
  onReject,
  onDelete,
}: {
  request: LeaveRequest;
  status: string;
  isDecisionPending: boolean;
  viewerId?: number | null;
  onApprove: (id: number) => void;
  onReject: (id: number, reason: string) => void;
  onDelete?: (id: number) => void;
}) => {
  const id = request.id;
  const person = request.user_full_name || request.user_name || "this employee";
  const period = `${formatDateDDMMYYYY(request.start_date)}–${formatDateDDMMYYYY(request.end_date)}`;
  const [rejectOpen, setRejectOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [reason, setReason] = useState("");
  // Approval decisions stay always-visible inline buttons (never hover-revealed
  // icon actions): a pending decision is the row's whole point and must be
  // discoverable without hovering. Only the destructive delete keeps the
  // hover-reveal RowActions treatment.
  const openReject = () => {
    setReason("");
    setRejectOpen(true);
  };
  const deleteAction: RowAction[] = onDelete
    ? [
        {
          label: `Delete leave request for ${person}`,
          icon: Trash2,
          tone: "danger",
          onClick: () => setDeleteOpen(true),
        },
      ]
    : [];
  const deleteDialog = onDelete && (
    <ConfirmDialog
      open={deleteOpen}
      onOpenChange={setDeleteOpen}
      title="Delete Leave Request"
      description={
        request.request_type === "vacation"
          ? "Delete this leave request? Its vacation balance will be restored."
          : `Delete this ${request.request_type_display || "leave"} request? It does not use a vacation balance.`
      }
      confirmLabel="Delete"
      variant="destructive"
      onConfirm={() => {
        setDeleteOpen(false);
        onDelete(id);
      }}
    />
  );
  if (status !== "pending" || (viewerId != null && viewerId === request.user)) {
    if (deleteAction.length === 0) return <span className="text-muted-foreground">-</span>;
    return (
      <>
        <RowActions actions={deleteAction} />
        {deleteDialog}
      </>
    );
  }
  return (
    <>
      <div className="flex items-center justify-end gap-2">
        <Button
          type="button"
          size="sm"
          disabled={isDecisionPending}
          aria-label={`Approve leave for ${person} (${period})`}
          onClick={() => onApprove(id)}
        >
          <Check className="h-4 w-4" aria-hidden="true" />
          Approve
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isDecisionPending}
          aria-label={`Reject leave for ${person} (${period})`}
          onClick={openReject}
        >
          <X className="h-4 w-4" aria-hidden="true" />
          Reject
        </Button>
        {deleteAction.length > 0 && <RowActions actions={deleteAction} />}
      </div>
      <ConfirmDialog
        open={rejectOpen}
        onOpenChange={setRejectOpen}
        title="Reject Request"
        description="Provide a reason for rejection:"
        icon={<X className="h-4 w-4" />}
        onConfirm={() => {
          setRejectOpen(false);
          onReject(id, reason.trim());
        }}
        confirmLabel="Reject"
        variant="destructive"
        confirmDisabled={!reason.trim()}
        isConfirming={isDecisionPending}
      >
        <div className="pt-2">
          <Input
            placeholder="Rejection reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </ConfirmDialog>
      {deleteDialog}
    </>
  );
};

export const LeaveRequestsTable: React.FC<LeaveRequestsTableProps> = ({
  requests,
  server,
  onApprove,
  onReject,
  onDelete,
  canDelete = false,
  isDecisionPending = false,
  viewerId,
  header,
  toolbar,
  rowSelection,
  onRowSelectionChange,
}) => {
  const columns = useMemo<AppColumnDef<LeaveRequest>[]>(
    () => [
      {
        id: "user_name",
        meta: { priority: 1 },
        accessorKey: "user_name",
        header: "User",
        size: 150,
        cell: ({ row }) => (
          <UserCell
            name={row.original.user_full_name || row.original.user_name}
            subtitle={row.original.user_name ? `@${row.original.user_name}` : null}
          />
        ),
      },
      {
        id: "type",
        meta: { priority: 2 },
        accessorKey: "type",
        header: "Type",
        size: 132,
        cell: ({ row }) => {
          const t = row.original.request_type;
          const toneClass =
            t === "vacation"
              ? toneTextClass.info
              : t === "recovery_holiday"
                ? toneTextClass.success
                : toneTextClass.warning;
          return (
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap",
                toneClass
              )}
            >
              {t === "vacation" ? (
                <Sun className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : t === "recovery_holiday" ? (
                <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Stethoscope className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {row.original.request_type_display ||
                  (
                    {
                      vacation: "Vacation",
                      sick: "Sick Leave",
                      recovery_holiday: "Recovery Holiday",
                    } as const
                  )[t]}
              </span>
            </span>
          );
        },
      },
      {
        id: "dates",
        meta: { priority: 1 },
        accessorKey: "dates",
        header: "Period",
        size: 210,
        cell: ({ row }) => {
          const start = formatDateDDMMYYYY(row.original.start_date);
          const end = formatDateDDMMYYYY(row.original.end_date);
          return (
            <span className="text-sm whitespace-nowrap max-md:whitespace-normal">
              {start} → {end}
            </span>
          );
        },
      },
      {
        id: "days",
        meta: { priority: 1 },
        accessorKey: "days",
        header: "Days",
        size: 130,
        cell: ({ row }) => {
          const requestedDays = Number(row.original.days_requested);
          const rangeDays = row.original.days_in_window;
          return rangeDays == null ? (
            <span>
              {leaveDaysLabel(row.original)} {requestedDays === 1 ? "day" : "days"}
            </span>
          ) : (
            <div className="flex flex-col gap-0.5 text-xs tabular-nums">
              <span>
                {leaveDaysLabel(row.original)} {requestedDays === 1 ? "day" : "days"} requested
              </span>
              <span className="text-muted-foreground">
                {rangeDays} {rangeDays === 1 ? "day" : "days"} in selected range
              </span>
            </div>
          );
        },
      },
      {
        id: "user_leave_balance",
        meta: { priority: 2 },
        accessorKey: "user_leave_balance",
        header: "Balance Left",
        size: 128,
        cell: ({ row }) => <LeaveBalanceBadge balance={row.original.user_leave_balance} />,
      },
      {
        id: "reason",
        meta: { priority: 3, truncate: true },
        accessorKey: "reason",
        header: "Reason",
        // Free-text column: the one flexible width, truncated with a tooltip.
        // Priority 3: the first column to auto-hide when the table is too narrow.
        size: 130,
        cell: ({ row }) => <DescriptionColumn value={row.original.reason} />,
      },
      {
        id: "status",
        meta: { priority: 1 },
        accessorKey: "status",
        header: "Status",
        size: 127,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        cell: ({ row }) => <StatusBadge variant={row.original.status as any} appearance="plain" />,
      },
      {
        id: "actions",
        meta: { priority: 1, actionsDisplay: "column" },
        header: "Actions",
        // Sized to the widest row (Approve + Reject + delete icon).
        size: 210,
        cell: ({ row }) => (
          <LeaveRequestRowActions
            request={row.original}
            status={row.original.status}
            isDecisionPending={isDecisionPending}
            viewerId={viewerId}
            onApprove={onApprove}
            onReject={onReject}
            onDelete={canDelete ? onDelete : undefined}
          />
        ),
      },
    ],
    [onApprove, onReject, onDelete, canDelete, isDecisionPending, viewerId]
  );

  return (
    <div className="border-line-subtle bg-card overflow-hidden rounded-2xl border shadow-xs">
      {header}
      <div className="p-4">
        <DataTable
          data={requests}
          server={server}
          pageSize={LEAVE_REQUESTS_PAGE_SIZE}
          columns={columns}
          enableRowSelection={Boolean(onRowSelectionChange)}
          rowSelection={rowSelection}
          onRowSelectionChange={onRowSelectionChange}
          toolbarActions={toolbar}
          storageKey="table-visibility-leave-requests"
          getRowId={(row) => row.id.toString()}
          mobileCard={LEAVE_REQUEST_CARD}
        />
      </div>
    </div>
  );
};
