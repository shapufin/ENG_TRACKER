import api from "@/lib/api";

type ExportErrorResponse = {
  status?: number;
  data?: unknown;
};

export type PersonalYearExportResult = {
  hasRecords: boolean;
  hasAvailableSections: boolean;
  hasUnavailableSections: boolean;
};

function readResponse(error: unknown): ExportErrorResponse | undefined {
  if (typeof error !== "object" || error === null || !("response" in error)) return undefined;
  const response = (error as { response?: unknown }).response;
  return typeof response === "object" && response !== null
    ? (response as ExportErrorResponse)
    : undefined;
}

/** Return a useful message for bounded export and authentication failures. */
export async function personalYearExportErrorMessage(error: unknown): Promise<string> {
  const response = readResponse(error);
  if (response?.status === 429) return "You have started too many downloads. Try again later.";
  if (response?.status === 401)
    return "Your session has expired. Sign in again to download your records.";
  if (response?.status === 400) {
    let body = response.data;
    if (body instanceof Blob) {
      try {
        body = JSON.parse(await body.text()) as unknown;
      } catch {
        body = undefined;
      }
    }
    if (typeof body === "object" && body !== null && "detail" in body) {
      const detail = (body as { detail?: unknown }).detail;
      if (typeof detail === "string") return detail;
    }
    if (typeof body === "object" && body !== null) {
      for (const value of Object.values(body)) {
        if (typeof value === "string") return value;
        if (Array.isArray(value)) {
          const firstMessage = value.find((entry): entry is string => typeof entry === "string");
          if (firstMessage) return firstMessage;
        }
      }
    }
    return "This report cannot be prepared with the selected year or available records.";
  }
  return "We couldn't prepare your download. Check your connection and try again.";
}

export type PersonalYearExportFile = "pdf" | "xlsx" | "zip";

/** Fetch and download the authenticated account's annual records as a PDF, XLSX or ZIP. */
export async function downloadPersonalYearExport(
  year: number,
  file: PersonalYearExportFile
): Promise<PersonalYearExportResult> {
  const response = await api.get<Blob>("/dashboard/personal-year-export/", {
    params: { year, file },
    responseType: "blob",
  });
  const blob = response.data instanceof Blob ? response.data : new Blob([response.data]);
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `employee-year-${year}.${file}`;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  return {
    hasRecords: response.headers["x-export-has-records"] === "true",
    hasAvailableSections: response.headers["x-export-has-available-sections"] === "true",
    hasUnavailableSections: response.headers["x-export-has-unavailable-sections"] === "true",
  };
}
