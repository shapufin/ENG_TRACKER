import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import api from "@/lib/api";
import { downloadBlobResponse, parseFilenameFromDisposition } from "@/lib/download";

/** The Word file of the shared minutes. `withPrivate` is for the author of a 1-on-1 only. */
export const useMinutesWord = () =>
  useMutation({
    mutationFn: async ({
      meetingId,
      withPrivate = false,
    }: {
      meetingId: number;
      withPrivate?: boolean;
    }) => {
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
    },
    onSuccess: ({ blob, filename }) => downloadBlobResponse(blob, filename),
    onError: () =>
      toast.error("Word export failed", {
        description: "Could not create the Word file. Please try again.",
      }),
    meta: { silentError: true },
  });
