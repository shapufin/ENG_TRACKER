import React from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LAYOUT_ID } from "@/lib/motion";
import { TLApprovalTabPanel } from "./TLApprovalTabPanel";
import type { Tab } from "../hooks/useTLApprovalDashboard";
import type { RowSelectionState } from "@tanstack/react-table";

interface TLApprovalTabsProps {
  activeTab: Tab;
  onActiveTabChange: (tab: Tab) => void;
  queries: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    overtime: { data?: any[]; isLoading: boolean; error: any; refetch: () => void };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    standby: { data?: any[]; isLoading: boolean; error: any; refetch: () => void };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    leave: { data?: any[]; isLoading: boolean; error: any; refetch: () => void };
  };
  /** Rows the tables show when they differ from the query data (bundled standby days). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tableData?: Partial<Record<Tab, any[]>>;
  columns: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    overtime: any[];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    standby: any[];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    leave: any[];
  };
  rowSelection: Record<Tab, RowSelectionState>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onRowSelectionChange: (type: Tab) => (updater: any) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onBulkApprove: (type: Tab, data: any[]) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onBulkReject: (type: Tab, data: any[]) => void;
  onClearSelection: (type: Tab) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getSelectedIds: (type: Tab, data: any[]) => number[];
  isBulkPending: boolean;
  header?: React.ReactNode;
}

const TABS = [
  { key: "overtime" as Tab, label: "Overtime" },
  { key: "standby" as Tab, label: "Standby" },
  { key: "leave" as Tab, label: "Leave" },
];

export const TLApprovalTabs: React.FC<TLApprovalTabsProps> = ({
  activeTab,
  onActiveTabChange,
  queries,
  tableData,
  columns,
  rowSelection,
  onRowSelectionChange,
  onBulkApprove,
  onBulkReject,
  onClearSelection,
  getSelectedIds,
  isBulkPending,
  header,
}) => {
  const rowsOf = (key: Tab) => tableData?.[key] ?? queries[key].data ?? [];
  return (
    <Tabs
      value={activeTab}
      variant="underline"
      layoutId={LAYOUT_ID.tlApprovalTabs}
      onValueChange={(v) => onActiveTabChange(v as Tab)}
    >
      <TabsList className="w-full">
        {TABS.map(({ key, label }) => (
          <TabsTrigger key={key} value={key} density="compact">
            {label} ({queries[key].data?.length || 0})
          </TabsTrigger>
        ))}
      </TabsList>

      {TABS.map(({ key, label }) => (
        <TabsContent value={key} key={key}>
          <TLApprovalTabPanel
            header={header}
            type={key}
            label={label.toLowerCase()}
            storageKey={`table-visibility-tl-approvals-${key}`}
            data={rowsOf(key)}
            isLoading={queries[key].isLoading}
            error={queries[key].error}
            onRefetch={queries[key].refetch}
            columns={columns[key]}
            rowSelection={rowSelection[key]}
            onRowSelectionChange={onRowSelectionChange(key)}
            selectedCount={getSelectedIds(key, rowsOf(key)).length}
            onClearSelection={() => onClearSelection(key)}
            onBulkApprove={() => onBulkApprove(key, rowsOf(key))}
            onBulkReject={() => onBulkReject(key, rowsOf(key))}
            isBulkPending={isBulkPending}
          />
        </TabsContent>
      ))}
    </Tabs>
  );
};
