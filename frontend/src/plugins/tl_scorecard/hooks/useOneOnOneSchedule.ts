import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { errorMessage } from "../components/records/errorMessage";
import { tlScorecardService } from "../services/tlScorecardService";
import { refreshScorecard } from "./refreshScorecard";

/** Saving and removing recurring 1-on-1s, for the Team and the Meetings tab. */
export function useOneOnOneSchedule() {
  const client = useQueryClient();
  const done = (message: string) => () => {
    toast.success(message);
    refreshScorecard(client, "team-members", "scorecard");
  };
  const shared = {
    onError: (error: unknown) => toast.error(errorMessage(error)),
    meta: { silentError: true },
  };
  const save = useMutation({
    mutationFn: tlScorecardService.setOneOnOnePlans,
    onSuccess: done("Recurring 1-on-1 saved"),
    ...shared,
  });
  const remove = useMutation({
    mutationFn: (employee: number) => tlScorecardService.clearOneOnOnePlans([employee]),
    onSuccess: done("Recurring 1-on-1 removed"),
    ...shared,
  });
  return { save, remove };
}
