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

interface HoursLogExportButtonsProps<T extends object> {
  logs: T[];
  filename: string;
  /** When provided, JSON export fetches the full dataset first (bypassing UI pagination). */
  onFetchAll?: () => Promise<T[]>;
  /** Server-side CSV download: the file's columns and row order are decided by the API. */
  onExportCsv: () => Promise<void>;
  /** `"responsive"` (default, used by LeavePage) collapses on mobile; `"menu"` always shows a single Export dropdown. */
  variant?: "responsive" | "menu";
}

export const HoursLogExportButtons = <T extends object>({
  logs,
  filename,
  onFetchAll,
  onExportCsv,
  variant = "responsive",
}: HoursLogExportButtonsProps<T>) => {
  const [isExporting, setIsExporting] = useState(false);

  const handleExportCsv = async () => {
    try {
      setIsExporting(true);
      await onExportCsv();
    } catch {
      toast.error("Export failed", {
        description: "Could not fetch all records for export. Please try again.",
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
    } catch {
      toast.error("Export failed", {
        description: "Could not fetch all records for export. Please try again.",
      });
    } finally {
      setIsExporting(false);
    }
  };

  if (variant === "menu") {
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
            Selected date range (all loaded)
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void handleExportCsv()}>Export CSV</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void handleExportJson()}>Export JSON</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="control" className="md:hidden" disabled={isExporting}>
            {isExporting ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-2 h-4 w-4" />
            )}
            Export
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          <DropdownMenuItem onSelect={() => void handleExportCsv()}>CSV</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void handleExportJson()}>JSON</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="hidden flex-wrap items-center justify-end gap-2 md:flex">
        <Button variant="outline" size="control" onClick={handleExportCsv} disabled={isExporting}>
          {isExporting ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-2 h-4 w-4" />
          )}
          Export CSV
        </Button>
        <Button variant="outline" size="control" onClick={handleExportJson} disabled={isExporting}>
          {isExporting ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-2 h-4 w-4" />
          )}
          Export JSON
        </Button>
      </div>
    </div>
  );
};
