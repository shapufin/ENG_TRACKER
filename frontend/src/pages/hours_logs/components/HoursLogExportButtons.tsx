import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { ChevronDown, Download, Loader2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { exportData } from "@/utils/exportUtils";
import { downloadBlobResponse, exportErrorMessage } from "@/lib/download";
import { exportService } from "@/services/exportService";

/** The `hours_log.report` params: the page's current range and filters, scoped again by the server. */
type HoursLogPdfParams = {
  source: "overtime" | "standby" | "leave";
  date_from: string;
  date_to: string;
  status?: string;
  workspace_ids?: string;
  user?: string;
};

interface HoursLogExportButtonsProps<T extends object> {
  logs: T[];
  filename: string;
  /** When provided, JSON export fetches the full dataset first (bypassing UI pagination). */
  onFetchAll?: () => Promise<T[]>;
  /** Server-side CSV download: the file's columns and row order are decided by the API. */
  onExportCsv: () => Promise<void>;
  /** The print report of the same range; the server applies the page's own row scope. */
  pdfParams: HoursLogPdfParams;
  /** Heading of the menu: which rows the files hold. */
  scopeLabel?: string;
}

export const HoursLogExportButtons = <T extends object>({
  logs,
  filename,
  onFetchAll,
  onExportCsv,
  pdfParams,
  scopeLabel = "Selected date range (all loaded)",
}: HoursLogExportButtonsProps<T>) => {
  const [isExporting, setIsExporting] = useState(false);

  const handleExportCsv = async () => {
    try {
      setIsExporting(true);
      await onExportCsv();
    } catch (error) {
      toast.error("Export failed", {
        description: exportErrorMessage(
          error,
          "Could not fetch all records for export. Please try again."
        ),
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPdf = async () => {
    try {
      setIsExporting(true);
      const { blob, filename: pdfName } = await exportService.renderPdf(
        "hours_log.report",
        pdfParams
      );
      downloadBlobResponse(blob, pdfName);
    } catch (error) {
      toast.error("PDF export failed", {
        description:
          error instanceof Error && error.message
            ? error.message
            : "Could not create the PDF. Please try again.",
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportJson = async () => {
    try {
      setIsExporting(true);
      const rows = onFetchAll ? await onFetchAll() : logs;
      exportData(rows, filename, "json");
    } catch (error) {
      toast.error("Export failed", {
        description: exportErrorMessage(
          error,
          "Could not fetch all records for export. Please try again."
        ),
      });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="control" disabled={isExporting}>
          {isExporting ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-2 h-4 w-4" />
          )}
          Export
          <ChevronDown className="text-muted-foreground ml-1.5 h-3.5 w-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
          {scopeLabel}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void handleExportCsv()}>Export CSV</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void handleExportJson()}>Export JSON</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void handleExportPdf()}>Export PDF</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
