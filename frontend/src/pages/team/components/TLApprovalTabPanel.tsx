import React from "react";
import { GlassCard } from "@/components/ui/GlassCard";
import { LoadingCard } from "@/components/ui/LoadingCard";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { DataTable } from "@/components/ui/DataTable";
import type { DataTableCardSpec } from "@/components/ui/DataTableCards";
import { TLBulkActions } from "@/components/team/TLBulkActions";
import type { RowSelectionState } from "@tanstack/react-table";

type Tab = "overtime" | "standby" | "leave";

/** Phone card layout per tab: the employee leads because a leader approves people, not rows. */
const MOBILE_CARD: Record<Tab, DataTableCardSpec> = {
  overtime: {
    title: "user_name",
    hero: "hours",
    status: "status",
    meta: ["client_name", "date", "ticket_references", "description"],
  },
  standby: { title: "user_name", hero: "hours", status: "status", meta: ["date", "description"] },
  leave: {
    title: "user_name",
    hero: "days_requested",
    status: "status",
    meta: ["request_type", "start_date", "end_date", "reason"],
  },
};

interface TLApprovalTabPanelProps {
  type: Tab;
  label: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any[];
  isLoading: boolean;
  error: Error | null;
  onRefetch: () => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: any[];
  rowSelection: RowSelectionState;
  onRowSelectionChange: (
    updater: RowSelectionState | ((old: RowSelectionState) => RowSelectionState)
  ) => void;
  selectedCount: number;
  onClearSelection: () => void;
  onBulkApprove: () => void;
  onBulkReject: () => void;
  isBulkPending: boolean;
  /** Header strip rendered above the table inside the same GlassCard (two-surface rule). */
  header?: React.ReactNode;
  /** Persisted column-visibility key for this tab's table. */
  storageKey: string;
  /** Columns hidden on first load (still one click away in the Columns menu). */
  defaultColumnVisibility?: Record<string, boolean>;
}

export const TLApprovalTabPanel: React.FC<TLApprovalTabPanelProps> = ({
  type,
  label,
  data,
  isLoading,
  error,
  onRefetch,
  columns,
  rowSelection,
  onRowSelectionChange,
  selectedCount,
  onClearSelection,
  onBulkApprove,
  onBulkReject,
  isBulkPending,
  header,
  storageKey,
  defaultColumnVisibility,
}) => {
  return (
    <GlassCard delay={0.2} className="overflow-hidden">
      <div>
        {header && <div className="border-line-subtle border-b p-4">{header}</div>}
        <div className="px-4 pt-3 empty:hidden">
          <TLBulkActions
            type={type}
            entityLabel={label}
            selectedCount={selectedCount}
            onClear={onClearSelection}
            onApprove={onBulkApprove}
            onReject={onBulkReject}
            isPending={isBulkPending}
          />
        </div>
        {error ? (
          <div className="p-4">
            <ErrorCard message={error.message || `Failed to load ${label}`} onRetry={onRefetch} />
          </div>
        ) : isLoading ? (
          <div className="p-4">
            <LoadingCard />
          </div>
        ) : (
          <DataTable
            embedded
            data={data}
            columns={columns}
            getRowId={(row) => String(row.id)}
            enableRowSelection
            rowSelection={rowSelection}
            onRowSelectionChange={onRowSelectionChange}
            enableColumnVisibility
            storageKey={storageKey}
            defaultColumnVisibility={defaultColumnVisibility}
            mobileCard={MOBILE_CARD[type]}
          />
        )}
      </div>
    </GlassCard>
  );
};
