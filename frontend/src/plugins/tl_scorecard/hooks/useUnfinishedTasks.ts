import { useQuery } from "@tanstack/react-query";
import { meetingsService } from "../services/meetingsService";

/**
 * How many unfinished tasks a meeting would list, counted on the server. `on` is the date of a past
 * meeting. Read again each time a dialog opens: the tasks change on other pages. A failure only
 * leaves the hint out.
 */
export const useUnfinishedTasks = (on: string | undefined, enabled: boolean) =>
  useQuery({
    enabled,
    queryKey: ["tl-scorecard", "unfinished-tasks", on ?? null],
    queryFn: () => meetingsService.unfinishedTasks(on),
    gcTime: 0,
    staleTime: 0,
    meta: { silentError: true },
  }).data;
