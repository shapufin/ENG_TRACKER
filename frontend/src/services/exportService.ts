import { AxiosError } from "axios";
import api, { getErrorStatus } from "@/lib/api";
import { exportErrorMessage, parseFilenameFromDisposition } from "@/lib/download";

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
    return {
      blob: data,
      filename: parseFilenameFromDisposition(headers["content-disposition"], `report.${format}`),
    };
  } catch (error) {
    const status = getErrorStatus(error);
    if (status === 502 || status === 503 || status === 504) {
      throw new Error("PDF service is busy or unavailable, try again in a minute", {
        cause: error,
      });
    }
    if (error instanceof AxiosError) {
      throw new Error(exportErrorMessage(error, "Could not create the file. Please try again."), {
        cause: error,
      });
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
