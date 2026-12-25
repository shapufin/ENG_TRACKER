import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { meetingsService } from "../../services/meetingsService";
import type { StartMeetingPayload } from "../../types/meetings";
import { errorMessage } from "../records/errorMessage";
import { meetingKey, meetingPath } from "./meetingMeta";

/** Starts a meeting, or opens the one already started that day, and goes to its page. */
export function useStartMeeting() {
  const client = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (payload: StartMeetingPayload) => meetingsService.start(payload),
    onSuccess: (meeting) => {
      client.setQueryData(meetingKey(meeting.id), meeting);
      // It counts as held at once, so the schedules move on.
      for (const key of ["records", "scorecard", "team-members", "meeting-plans"])
        void client.invalidateQueries({ queryKey: ["tl-scorecard", key] });
      void navigate(meetingPath(meeting.id));
    },
    onError: (error) => toast.error(errorMessage(error)),
    meta: { silentError: true },
  });
}
