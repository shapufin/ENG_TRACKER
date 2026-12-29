/**
 * The one way a file leaves the app: saving it, naming it, and saying why it failed.
 * No page builds its own object URL and anchor for a download.
 */
import { AxiosError } from "axios";
import { formatRateLimitMessage, isRateLimitError } from "./api";
import { extractApiErrorMessage } from "./apiFormError";

/**
 * Start a download by navigating to a short-lived signed URL.
 *
 * Multi-GB files must not go through a blob (the whole file would sit in browser
 * memory), and a plain link cannot carry the JWT: the API hands out a single-use
 * URL and the browser streams the attachment straight to disk. The response is an
 * attachment, so the current page stays where it is.
 */
export const navigateToDownload = (url: string): void => {
  window.location.assign(url);
};

/**
 * Trigger a browser download from an Axios blob response.
 *
 * Creates a temporary object URL, appends an invisible anchor, clicks it,
 * removes the anchor, and **revokes the object URL** to release memory.
 * Callers that forget to revoke leak memory — this utility makes that
 * impossible.
 *
 * @param data - The `response.data` from an Axios request with
 *   `responseType: "blob"`.
 * @param filename - The download filename (no date suffix is added).
 */
export const downloadBlobResponse = (data: BlobPart, filename: string): void => {
  const blob = data instanceof Blob ? data : new Blob([data]);
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

/** Save CSV text. The leading UTF-8 mark makes Excel read ë and ç correctly. */
export const downloadCsv = (filename: string, csvContent: string): void =>
  downloadBlobResponse(
    new Blob([`\ufeff${csvContent}`], { type: "text/csv;charset=utf-8;" }),
    filename
  );

/** What to tell the user about a failed export; never axios's own wording. */
export const exportErrorMessage = (error: unknown, fallback: string): string => {
  if (isRateLimitError(error)) return formatRateLimitMessage(error);
  if (!(error instanceof AxiosError)) return extractApiErrorMessage(error, fallback);
  if (error.response) return extractApiErrorMessage({ response: error.response }, fallback);
  return error.code === AxiosError.ECONNABORTED
    ? "The file took too long to prepare. Please try again."
    : "Check your connection and try again.";
};

/**
 * Filename from a `Content-Disposition` header (`filename*=UTF-8''…` first, then `filename=`),
 * or `fallback` when the header is missing or has no filename.
 */
export const parseFilenameFromDisposition = (
  disposition: string | undefined,
  fallback: string
): string => {
  const encoded = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded.trim());
    } catch {
      // An invalid extended filename still allows the ordinary one.
    }
  }
  return disposition?.match(/filename="?([^";]+)"?/)?.[1] ?? fallback;
};

/**
 * Paginated fetch loop for DRF paginated list endpoints.
 *
 * Follows `next` links by incrementing `page` until the response has no
 * `next` or the safety valve is hit. Uses a configurable page size to
 * balance request count vs. memory per request.
 *
 * @param getUrl - A function returning the Axios request config (URL + params).
 *   The `page` param is injected on each iteration.
 * @param pageSize - Number of rows per page (default 500).
 * @param maxPages - Safety valve to prevent infinite loops if the API
 *   returns a self-referential `next` link (default 100 = 50k rows at
 *   page_size=500).
 * @returns All accumulated `results` arrays concatenated.
 */
export const paginatedFetchAll = async <T>(
  getUrl: (params: { page: number; page_size: number }) => Promise<{
    data: { results: T[]; next: string | null };
  }>,
  pageSize = 500,
  maxPages = 100
): Promise<T[]> => {
  const results: T[] = [];
  let page = 1;
  while (page <= maxPages) {
    const { data } = await getUrl({ page, page_size: pageSize });
    results.push(...data.results);
    if (!data.next) break;
    page += 1;
  }
  if (page > maxPages) {
    throw new Error(`Pagination exceeded the maximum of ${maxPages} pages`);
  }
  return results;
};
