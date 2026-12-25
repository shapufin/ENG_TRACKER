import type { QueryClient } from "@tanstack/react-query";

type ScorecardList =
  | "epr-cycles"
  | "hbpr-evidence"
  | "hbpr-overview"
  | "meeting-plans"
  | "partnership"
  | "records"
  | "scorecard"
  | "team-members";

/** Reads the named lists again, now or when they are next shown. */
export const refreshScorecard = (client: QueryClient, ...lists: ScorecardList[]): Promise<void[]> =>
  Promise.all(lists.map((list) => client.invalidateQueries({ queryKey: ["tl-scorecard", list] })));

/** A meeting was held, logged or discarded: the due dates of both kinds of schedule move too. */
export const refreshAfterMeeting = (client: QueryClient) =>
  refreshScorecard(client, "records", "scorecard", "team-members", "meeting-plans");
