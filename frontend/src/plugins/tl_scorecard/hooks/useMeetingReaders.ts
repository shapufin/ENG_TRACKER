import { useQuery } from "@tanstack/react-query";
import { tlScorecardService } from "../services/tlScorecardService";

export const meetingReadersKey = (id: number) => ["tl-scorecard", "meeting-readers", id] as const;

/** Who is the Project Manager of today and whether they can read this meeting. Its organizer only. */
export const useMeetingReaders = (id: number, enabled = true) =>
  useQuery({
    queryKey: meetingReadersKey(id),
    queryFn: async () => (await tlScorecardService.getMeetingReaders(id)).data,
    enabled,
    // The page shows the failure and a retry itself.
    meta: { silentError: true },
    retry: false,
  });
