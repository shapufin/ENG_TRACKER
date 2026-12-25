import { useQuery } from "@tanstack/react-query";
import { tlScorecardService } from "../services/tlScorecardService";

/** The recurring squad and Manager meetings of the signed-in Line Manager. */
export const useMeetingPlans = (enabled = true) =>
  useQuery({
    queryKey: ["tl-scorecard", "meeting-plans"],
    queryFn: async () => (await tlScorecardService.listMeetingPlans()).data,
    enabled,
  });
