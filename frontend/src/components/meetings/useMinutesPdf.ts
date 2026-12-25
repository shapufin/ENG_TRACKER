import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { downloadBlobResponse } from "@/lib/download";
import { exportService } from "@/services/exportService";

/** Downloads the shared minutes in the version the reader may see; the server decides which. */
export const useMinutesPdf = () =>
  useMutation({
    mutationFn: (meetingId: number) =>
      exportService.renderPdf("tl_scorecard.meeting", { meeting: meetingId }),
    onSuccess: ({ blob, filename }) => downloadBlobResponse(blob, filename),
    onError: (error) =>
      toast.error("PDF export failed", {
        description: error.message || "Could not create the PDF. Please try again.",
      }),
    meta: { silentError: true },
  });
