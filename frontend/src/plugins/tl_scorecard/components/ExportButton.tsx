import React, { useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { MonthYearExportMenu } from "@/components/reports/MonthYearExportMenu";
import { Button } from "@/components/ui/button";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import {
  downloadBlobResponse,
  exportErrorMessage,
  parseFilenameFromDisposition,
} from "@/lib/download";
import { exportService } from "@/services/exportService";
import {
  tlScorecardService,
  type SummaryFileFormat,
  type SummaryScope,
} from "../services/tlScorecardService";

interface ExportButtonProps {
  leaderId?: number;
  /** ISO date inside the month to export; defaults to the current month. */
  month?: string;
  /** Reporting year for full-year exports, independent of monthly exports. */
  year?: number;
  /** Icon-only toolbar rendering (same menu, same errors). */
  iconOnly?: boolean;
  /** Button label; defaults to "Export Summary". */
  label?: string;
}

export const ExportButton: React.FC<ExportButtonProps> = ({
  leaderId,
  month,
  year,
  iconOnly,
  label = "Export Summary",
}) => {
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleExport = async (fileFormat: SummaryFileFormat, scope: SummaryScope) => {
    setIsExporting(true);
    setError(null);
    try {
      const exportMonth = scope === "year" && year !== undefined ? `${year}-01-01` : month;
      if (fileFormat === "pdf") {
        const { blob, filename } = await exportService.renderPdf("tl_scorecard.report", {
          month: exportMonth,
          leader_id: leaderId,
          scope,
        });
        downloadBlobResponse(blob, filename);
        return;
      }
      const response = await tlScorecardService.exportSummary(
        exportMonth,
        leaderId,
        fileFormat,
        scope
      );
      const period = (exportMonth ?? currentBusinessDateISO()).slice(0, 7);
      // A year export names the calendar year, not the month it was opened on.
      const fallback =
        scope === "year"
          ? `tl-scorecard-year-${period.slice(0, 4)}.${fileFormat}`
          : `tl-scorecard-${period}.${fileFormat}`;
      downloadBlobResponse(
        response.data,
        parseFilenameFromDisposition(response.headers?.["content-disposition"], fallback)
      );
    } catch (e) {
      const message = exportErrorMessage(e, "The report could not be exported. Try again.");
      setError(message);
      toast.error(message);
    } finally {
      setIsExporting(false);
    }
  };

  const trigger = iconOnly ? (
    <Button
      variant="outline"
      size="icon"
      disabled={isExporting}
      aria-label="Export summary"
      title="Export summary"
    >
      <Download className="h-4 w-4" aria-hidden="true" />
    </Button>
  ) : (
    <Button variant="outline" size="control-sm" disabled={isExporting}>
      <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
      {isExporting ? "Exporting…" : label}
    </Button>
  );

  return (
    <div className="flex flex-col items-start gap-1">
      <MonthYearExportMenu trigger={trigger} onExport={handleExport} />
      {error && (
        <p role="alert" className="text-tone-danger-text text-xs">
          {error}
        </p>
      )}
    </div>
  );
};
