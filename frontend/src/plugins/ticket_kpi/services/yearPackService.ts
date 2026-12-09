import api from "@/lib/api";
import { downloadBlobResponse, parseFilenameFromDisposition } from "@/lib/download";

type ExportErrorResponse = {
  status?: number;
  data?: unknown;
};

export type YearPackFile = "pdf" | "xlsx" | "zip";

export type YearPackResult = {
  hasRecords: boolean;
  hasAvailableSections: boolean;
  hasUnavailableSections: boolean;
};

/** A ZIP carries a year of documents, far beyond the client's default request timeout. */
const YEAR_PACK_TIMEOUT_MS = 300_000;
/** A PDF is one render, bounded by the server's 45 s renderer timeout. */
const YEAR_PACK_PDF_TIMEOUT_MS = 60_000;

function readResponse(error: unknown): ExportErrorResponse | undefined {
  if (typeof error !== "object" || error === null || !("response" in error)) return undefined;
  const response = (error as { response?: unknown }).response;
  return typeof response === "object" && response !== null
    ? (response as ExportErrorResponse)
    : undefined;
}

/** Return a useful message for refused, bounded and unauthenticated downloads. */
export async function yearPackErrorMessage(error: unknown): Promise<string> {
  const response = readResponse(error);
  if (response?.status === 502 || response?.status === 503 || response?.status === 504)
    return "PDF service is busy or unavailable, try again in a minute";
  if (response?.status === 429) return "You have started too many downloads. Try again later.";
  if (response?.status === 401) return "Your session has expired. Sign in again to download.";
  if (response?.status === 403)
    return "You can export your own year pack or one of your team members.";
  if (response?.status === 400) {
    let body = response.data;
    if (body instanceof Blob) {
      try {
        body = JSON.parse(await body.text()) as unknown;
      } catch {
        body = undefined;
      }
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

/** Download one year as PDF, XLSX or ZIP: the caller's own, or a team member's. */
export async function downloadYearPack(
  year: number,
  file: YearPackFile,
  userId?: number
): Promise<YearPackResult> {
  const response = await api.get<Blob>("/plugins/ticket_kpi/reports/year-pack/", {
    params: { year, file, ...(userId ? { user_id: userId } : {}) },
    responseType: "blob",
    timeout: file === "pdf" ? YEAR_PACK_PDF_TIMEOUT_MS : YEAR_PACK_TIMEOUT_MS,
  });
  downloadBlobResponse(
    response.data,
    parseFilenameFromDisposition(
      response.headers["content-disposition"],
      `year-pack-${year}.${file}`
    )
  );
  return {
    hasRecords: response.headers["x-export-has-records"] === "true",
    hasAvailableSections: response.headers["x-export-has-available-sections"] === "true",
    hasUnavailableSections: response.headers["x-export-has-unavailable-sections"] === "true",
  };
}
