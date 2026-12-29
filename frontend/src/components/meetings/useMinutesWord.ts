import api from "@/lib/api";
import { parseFilenameFromDisposition } from "@/lib/download";
import { useMinutesDownload } from "./useMinutesDownload";

/** The Word file of the shared minutes. `withPrivate` is for the author of a 1-on-1 only. */
export const useMinutesWord = () =>
  useMinutesDownload(
    "Word",
    async ({ meetingId, withPrivate = false }: { meetingId: number; withPrivate?: boolean }) => {
      const { data, headers } = await api.get<Blob>(
        `/plugins/tl_scorecard/meeting-word/${meetingId}/`,
        { params: withPrivate ? { private: 1 } : {}, responseType: "blob" }
      );
      return {
        blob: data,
        filename: parseFilenameFromDisposition(
          headers["content-disposition"] as string | undefined,
          "meeting-minutes.docx"
        ),
      };
    }
  );
