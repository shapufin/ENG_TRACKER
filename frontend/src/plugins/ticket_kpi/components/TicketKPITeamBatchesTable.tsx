import React, { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { DataTable } from "@/components/ui/DataTable";
import { GlassCard } from "@/components/ui/GlassCard";
import { RowActions, type RowAction } from "@/components/ui/RowActions";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Eye, Trash2, CheckCircle2, Undo2 } from "lucide-react";
import { formatMonthLabel } from "@/lib/monthOptions";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import type { OnChangeFn, RowSelectionState } from "@tanstack/react-table";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import type { BatchRow } from "../pages/hooks/useTicketKPITeamManagement";

interface TicketKPITeamBatchesTableProps {
  rows: BatchRow[];
  isLoading: boolean;
  onDelete: (batch: BatchRow) => void;
  onReview: (batch: BatchRow) => void;
  onUnreview: (batch: BatchRow) => void;
  /** Whether the viewer may take this batch's review back (server enforces it too). */
  canUnreview: (batch: BatchRow) => boolean;
  rowSelection: RowSelectionState;
  rowSelectionDisabled?: boolean;
  onRowSelectionChange: OnChangeFn<RowSelectionState>;
  toolbarActions?: React.ReactNode;
}

export const TicketKPITeamBatchesTable: React.FC<TicketKPITeamBatchesTableProps> = ({
  rows,
  isLoading,
  onDelete,
  onReview,
  onUnreview,
  canUnreview,
  rowSelection,
  rowSelectionDisabled,
  onRowSelectionChange,
  toolbarActions,
}) => {
  const navigate = useNavigate();

  // No manual "select" column here: DataTable renders its own select-all
  // header checkbox and per-row checkbox whenever enableRowSelection is
  // true (see DataTable.tsx); a second column defining the same thing
  // rendered two checkboxes per row. See ControlRoomAccessPage.tsx for the
  // same enableRowSelection-only pattern.
  const columns = useMemo<AppColumnDef<BatchRow>[]>(
    () => [
      {
        id: "user_name",
        accessorKey: "user_name",
        header: "User",
        size: 84,
        meta: { priority: 1 },
        cell: ({ row }) => (
          <span className="font-medium wrap-anywhere">{row.original.user_name}</span>
        ),
      },
      {
        id: "month",
        accessorKey: "month",
        header: "Month",
        size: 108,
        meta: { priority: 1 },
        cell: ({ row }) => formatMonthLabel(row.original.month),
      },
      {
        id: "profile_name",
        accessorKey: "profile_name",
        header: "Profile",
        size: 144,
        meta: { priority: 2, truncate: true },
        cell: ({ row }) => {
          const { profile, profile_name } = row.original;
          return profile_name || (profile == null ? "No profile" : `Profile ${profile}`);
        },
      },
      {
        id: "record_count",
        accessorKey: "record_count",
        header: "Records",
        size: 84,
        meta: { priority: 2 },
        cell: ({ row }) => (
          <span className="font-mono tabular-nums">{row.original.record_count}</span>
        ),
      },
      {
        id: "created_at",
        accessorKey: "created_at",
        header: "Imported",
        size: 136,
        meta: { priority: 3, truncate: true },
        cell: ({ row }) => (
          <span className="block">
            <span className="font-mono tabular-nums">
              {row.original.created_at
                ? formatDateDDMMYYYY(row.original.created_at.slice(0, 10))
                : "N/A"}
            </span>
            {row.original.uploaded_by_username ? (
              <span className="text-muted-foreground block truncate text-xs">
                by {row.original.uploaded_by_username}
              </span>
            ) : null}
          </span>
        ),
      },
      {
        id: "reviewed",
        header: "Reviewed",
        size: 112,
        meta: { priority: 1 },
        cell: ({ row }) =>
          row.original.is_reviewed ? (
            <StatusBadge
              variant="approved"
              label={row.original.reviewed_by_username || "Reviewed"}
              className="max-w-full"
              isCompact
            />
          ) : (
            <StatusBadge variant="cancelled" label="Not reviewed" isCompact isShowIcon={false} />
          ),
      },
      {
        id: "actions",
        header: "Actions",
        size: 108,
        meta: { priority: 1, actionsDisplay: "column" },
        cell: ({ row }) => {
          const batch = row.original;
          const who = batch.user_name || `user ${batch.user}`;
          const reviewAction: RowAction | null = batch.is_reviewed
            ? canUnreview(batch)
              ? {
                  label: `Undo review for ${who}`,
                  shortLabel: "Undo review",
                  icon: Undo2,
                  tone: "warning",
                  alwaysVisible: true,
                  onClick: () => onUnreview(batch),
                }
              : null
            : {
                label: `Review upload for ${who}`,
                shortLabel: "Review",
                icon: CheckCircle2,
                tone: "success",
                alwaysVisible: true,
                onClick: () => onReview(batch),
              };
          const actions: RowAction[] = [
            {
              label: `View member dashboard for ${who}`,
              icon: Eye,
              onClick: () =>
                navigate(`/ticket-kpi/dashboard?user_id=${batch.user}&month=${batch.month}`),
            },
            ...(reviewAction ? [reviewAction] : []),
            {
              label: `Delete upload for ${who}`,
              icon: Trash2,
              tone: "danger",
              onClick: () => onDelete(batch),
            },
          ];
          return <RowActions actions={actions} appearance="boxed" />;
        },
      },
    ],
    [navigate, onDelete, onReview, onUnreview, canUnreview]
  );

  return (
    <GlassCard className="min-w-0 p-0" animateOnMount={false}>
      <DataTable
        embedded
        columns={columns}
        data={rows}
        toolbarActions={toolbarActions}
        pageSize={10}
        emptyMessage={isLoading ? "Loading..." : "No team imports found."}
        getRowId={(row) => String(row.id)}
        enableRowSelection
        rowSelectionDisabled={rowSelectionDisabled}
        rowSelection={rowSelection}
        onRowSelectionChange={onRowSelectionChange}
        mobileCard={{
          title: "user_name",
          hero: "record_count",
          meta: ["month", "profile_name", "created_at", "reviewed"],
        }}
      />
    </GlassCard>
  );
};
