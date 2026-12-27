import { useQuery } from "@tanstack/react-query";
import { meetingsService } from "../services/meetingsService";

/**
 * The squads this Line Manager may hold a meeting with, and the months whose scorecard is final.
 * Not `user.teams`: that lists memberships, and a squad can be led without being its member.
 */
export const useStartOptions = (enabled = true) =>
  useQuery({
    enabled,
    queryKey: ["tl-scorecard", "start-options"],
    queryFn: () => meetingsService.startOptions(),
    meta: { silentError: true }, // said in the dialog
  });
