import { csvCell } from "@/lib/csvSafe";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import { downloadBlobResponse, downloadCsv } from "@/lib/download";

/**
 * Utility to export data to CSV or JSON format.
 */
export const exportData = <T extends object>(
  data: T[],
  filename: string,
  format: "csv" | "json",
  csvConfig?: {
    headers: string[];
    rowMapper: (item: T) => string[];
  }
) => {
  const name = `${filename}-${currentBusinessDateISO()}.${format}`;
  if (format === "json") {
    downloadBlobResponse(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      name
    );
  } else if (csvConfig) {
    const { headers, rowMapper } = csvConfig;
    const csvContent = [headers, ...data.map(rowMapper)]
      .map((r) => r.map(csvCell).join(","))
      .join("\n");
    downloadCsv(name, csvContent);
  }
};
