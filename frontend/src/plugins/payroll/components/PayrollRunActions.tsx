/**
 * PayrollRunActions — action buttons + finalize confirmation dialog.
 */
import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import type { ClosureStatus } from "../types";
import { PayrollCalculationInfoDialog } from "./PayrollCalculationInfoDialog";

interface PayrollRunActionsProps {
  onBack: () => void;
  isDraft: boolean;
  lineCount: number;
  canManage: boolean;
  canExport: boolean;
  onGenerate: () => void;
  onFinalize: () => void;
  onDelete: () => void;
  onExport: () => void;
  onExportPdf: () => void;
  generateLoading: boolean;
  deleteLoading: boolean;
  exportLoading: boolean;
  exportPdfLoading: boolean;
  closureStatus?: ClosureStatus;
  ruleSetId?: number;
}

export const PayrollRunActions: React.FC<PayrollRunActionsProps> = ({
  onBack,
  isDraft,
  lineCount,
  canManage,
  canExport,
  onGenerate,
  onFinalize,
  onDelete,
  onExport,
  onExportPdf,
  generateLoading,
  deleteLoading,
  exportLoading,
  exportPdfLoading,
  closureStatus,
  ruleSetId,
}) => {
  const [confirmFinalize, setConfirmFinalize] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // From the month cutoff the server closes whoever is left, so only an early finalize is blocked.
  const closureBlocksFinalize =
    closureStatus?.requires_tl_closed_before_finalize === true &&
    !closureStatus.all_closed &&
    !closureStatus.cutoff_passed;
  const closureWarning =
    closureStatus && !closureStatus.all_closed
      ? `TL closure is incomplete for ${closureStatus.unclosed_users.length} user${closureStatus.unclosed_users.length === 1 ? "" : "s"}.`
      : null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={onBack}>
          Back
        </Button>
        <PayrollCalculationInfoDialog ruleSetId={ruleSetId} />
        {isDraft && canManage && (
          <Button
            variant="outline"
            onClick={onGenerate}
            disabled={generateLoading}
            title="Recalculate all employees"
          >
            {generateLoading ? "Regenerating..." : "Regenerate"}
          </Button>
        )}
        {isDraft && canManage && (
          <Button
            variant="destructive"
            onClick={() => setConfirmDelete(true)}
            disabled={deleteLoading}
            title="Delete this draft payroll run and remove its draft source entries"
          >
            {deleteLoading ? "Deleting..." : "Delete draft"}
          </Button>
        )}
        {isDraft && canManage && (
          <Button
            onClick={() => setConfirmFinalize(true)}
            disabled={lineCount === 0 || closureBlocksFinalize}
            title={
              closureBlocksFinalize
                ? "Finalize is blocked until all team-leader scopes are closed"
                : undefined
            }
          >
            Finalize
          </Button>
        )}
        {isDraft && !canManage && (
          <Badge variant="outline" className="text-muted-foreground">
            Draft in progress: automated lifecycle active
          </Badge>
        )}
        {canExport && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                disabled={lineCount === 0 || exportLoading || exportPdfLoading}
              >
                {exportLoading || exportPdfLoading ? "Exporting..." : "Export"}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onExport}>Export Excel</DropdownMenuItem>
              <DropdownMenuItem onSelect={onExportPdf}>Export PDF</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {closureBlocksFinalize && (
        <p className="text-tone-warning-text mt-2 text-right text-xs">
          Finalize is disabled until all team-leader scopes are closed.
        </p>
      )}

      {canManage && (
        <>
          <ConfirmDialog
            open={confirmFinalize}
            onOpenChange={() => setConfirmFinalize(false)}
            title="Finalize Payroll Run"
            description={`Finalizing makes this run immutable. Corrections will require a new run. ${closureWarning && !closureStatus?.requires_tl_closed_before_finalize ? `${closureWarning} The current rule allows finalization, but source entries may remain unclosed. ` : ""}Continue?`}
            onConfirm={() => {
              onFinalize();
              setConfirmFinalize(false);
            }}
          />
          <ConfirmDialog
            open={confirmDelete}
            onOpenChange={() => setConfirmDelete(false)}
            title="Delete Draft Payroll Run"
            description="This removes the draft payroll run, its draft payroll lines, and its draft source entries. It does not delete the original overtime or standby records. Continue?"
            onConfirm={() => {
              onDelete();
              setConfirmDelete(false);
            }}
            variant="destructive"
          />
        </>
      )}
    </>
  );
};
