import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { AVAILABILITY_MAX_WINDOW_DAYS, shiftIsoDate } from "@/lib/pmLeaveUtils";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";

/**
 * Team and peer leave over the pending requests' own dates, as `PmDecisionTable`
 * props. A request outside the capped window reads "Overlaps unavailable".
 */
export function usePmPendingOverlaps(
  requests: ReadonlyArray<{ start_date: string; end_date: string }>,
  enabled = true
) {
  const window = useMemo(() => {
    if (requests.length === 0) return null;
    let from = requests[0].start_date;
    let to = requests[0].end_date;
    for (const request of requests) {
      if (request.start_date < from) from = request.start_date;
      if (request.end_date > to) to = request.end_date;
    }
    const cap = shiftIsoDate(from, AVAILABILITY_MAX_WINDOW_DAYS - 1);
    return { from, to: to > cap ? cap : to };
  }, [requests]);
  const query = useQuery({
    queryKey: ["pm", "workspace", "leave", window],
    queryFn: () => pmWorkspaceService.getLeaveWindow(window!),
    enabled: enabled && window !== null,
  });
  const overlapStatus: "ready" | "loading" | "error" =
    window === null ? "ready" : query.isError ? "error" : query.isPending ? "loading" : "ready";
  return {
    windowRows: query.data?.results ?? [],
    overlapWindow: query.data ?? window ?? undefined,
    overlapStatus,
  };
}
