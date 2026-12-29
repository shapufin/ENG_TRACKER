import api from "./api";
import { toast } from "sonner";
import { buildAnalyticsParams } from "./analytics-params";
import { currentBusinessDateISO } from "./date-format-utils";
import { downloadBlobResponse, exportErrorMessage } from "./download";
import type { Period } from "@/pages/analytics/hooks/useAnalyticsPage";

export const exportAnalytics = async (
  selectedPeriod: Period,
  dateRange: { from: string; to: string },
  selectedTeams: string[],
  selectedUsers: string[],
  selectedStatuses: string[],
  selectedCategories: string[],
  exportFormat: "excel" | "csv"
) => {
  try {
    const params = buildAnalyticsParams(
      selectedPeriod,
      dateRange,
      selectedTeams,
      selectedUsers,
      selectedStatuses,
      selectedCategories
    );
    params.append("export_format", exportFormat);

    const response = await api.get(`plugins/analytics/metrics/export/?${params.toString()}`, {
      responseType: "blob",
    });

    const extension = exportFormat === "excel" ? "xlsx" : "csv";
    downloadBlobResponse(
      response.data,
      `analytics_export_${selectedPeriod}_${currentBusinessDateISO()}.${extension}`
    );
  } catch (error) {
    toast.error(exportErrorMessage(error, "Export failed"));
  }
};
