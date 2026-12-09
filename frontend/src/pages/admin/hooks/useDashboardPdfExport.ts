import { useState } from "react";
import { toast } from "sonner";
import { downloadBlobResponse } from "@/lib/download";
import { exportService } from "@/services/exportService";

/**
 * The admin dashboard's PDF, printed by the server from the same aggregates the widgets read,
 * so it holds the whole overview whatever widgets are on screen.
 */
export function useDashboardPdfExport() {
  const [exporting, setExporting] = useState(false);

  const exportPdf = async () => {
    setExporting(true);
    try {
      const { blob, filename } = await exportService.renderPdf("admin_dashboard", {});
      downloadBlobResponse(blob, filename);
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : "Could not create the PDF. Please try again."
      );
    } finally {
      setExporting(false);
    }
  };

  return { exporting, exportPdf };
}
