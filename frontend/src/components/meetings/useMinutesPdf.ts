import { exportService } from "@/services/exportService";
import { useMinutesDownload } from "./useMinutesDownload";

/** Downloads the shared minutes in the version the reader may see; the server decides which. */
export const useMinutesPdf = () =>
  useMinutesDownload("PDF", (meetingId: number) =>
    exportService.renderPdf("tl_scorecard.meeting", { meeting: meetingId })
  );
