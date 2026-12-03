import React from "react";
import { ChevronDown, Download, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { OvertimeLog, StandbyLog, LeaveRequest } from "@/types";
import type { ClusteredLeaveRequest } from "@/lib/leaveRangeGroups";
import { exportTeamCsv, type TeamTab } from "../teamCsvExport";

type ExportRow = OvertimeLog | StandbyLog | LeaveRequest | ClusteredLeaveRequest;

interface TeamExportMenuProps {
  activeTab: TeamTab;
  /** Rows matching the current filters on the active tab. */
  filteredRows: readonly ExportRow[];
  /** Selected display rows on the active tab (grouped rows flatten on export). */
  selectedRows: readonly ExportRow[];
  /** Opens the server-side Excel report dialog (all records, any range). */
  onOpenReportDialog: () => void;
  disabled?: boolean;
}

export const TeamExportMenu = ({
  activeTab,
  filteredRows,
  selectedRows,
  onOpenReportDialog,
  disabled = false,
}: TeamExportMenuProps) => {
  const selectedCount = selectedRows.length;
  // Dialog-opening actions must wait for the menu to finish closing, or the
  // two focus traps fight (workflow-invariants item 94d — SidebarProfileMenu pattern).
  const pendingAction = React.useRef<(() => void) | null>(null);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="control-sm" className="gap-1.5" disabled={disabled}>
          <Download className="h-3.5 w-3.5" />
          <span>Export</span>
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-52"
        onCloseAutoFocus={(e) => {
          const action = pendingAction.current;
          if (!action) return;
          pendingAction.current = null;
          e.preventDefault();
          action();
        }}
      >
        <DropdownMenuLabel>Export CSV</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => exportTeamCsv(activeTab, filteredRows, "filtered")}>
          <FileSpreadsheet className="h-3.5 w-3.5" />
          <span>Current filtered view</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => exportTeamCsv(activeTab, selectedRows, "selected")}
          disabled={selectedCount === 0}
        >
          <FileSpreadsheet className="h-3.5 w-3.5" />
          <span>Selected rows{selectedCount > 0 ? ` (${selectedCount})` : ""}</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            pendingAction.current = onOpenReportDialog;
          }}
        >
          <Download className="h-3.5 w-3.5" />
          <span>All records (Excel)…</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
