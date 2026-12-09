import api, { getErrorStatus } from "@/lib/api";
import { parseFilenameFromDisposition } from "@/lib/download";

type ExportOptions = { signal?: AbortSignal };

async function render(
  format: "pdf" | "png",
  kind: string,
  params: Record<string, unknown>,
  options?: ExportOptions
): Promise<{ blob: Blob; filename: string }> {
  try {
    const { data, headers } = await api.post<Blob>(
      `/exports/${format}/`,
      { kind, params },
      {
        timeout: 60_000,
        responseType: "blob",
        ...options,
      }
    );
    const disposition = headers["content-disposition"];
    const encoded = /(?:^|;)\s*filename\*=UTF-8''([^;]+)/i.exec(disposition ?? "")?.[1];
    let filename = parseFilenameFromDisposition(disposition, `report.${format}`);
    if (encoded) {
      try {
        filename = decodeURIComponent(encoded.trim());
      } catch {
        // An invalid extended filename still allows the ordinary filename.
      }
    }
    return { blob: data, filename };
  } catch (error) {
    const status = getErrorStatus(error);
    if (status === 502 || status === 503 || status === 504) {
      throw new Error("PDF service is busy or unavailable, try again in a minute", {
        cause: error,
      });
    }
    const data = (error as { response?: { data?: unknown } } | null)?.response?.data;
    if (data instanceof Blob) {
      const payload: unknown = await data
        .text()
        .then(JSON.parse)
        .catch(() => null);
      if (
        payload &&
        typeof payload === "object" &&
        "detail" in payload &&
        typeof payload.detail === "string" &&
        payload.detail.trim()
      ) {
        throw new Error(payload.detail, { cause: error });
      }
    }
    throw error;
  }
}

export const exportService = {
  renderPdf(kind: string, params: Record<string, unknown>, options?: ExportOptions) {
    return render("pdf", kind, params, options);
  },
  renderPng(kind: string, params: Record<string, unknown>, options?: ExportOptions) {
    return render("png", kind, params, options);
  },
};
