import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { pmMetricsService } from "@/services/pmMetricsService";

/** Engagement deadlines per Line Manager: the PM's single source for SLA status. */
export function usePmSla() {
  const query = useQuery({
    queryKey: ["pm", "sla"],
    queryFn: () => pmMetricsService.getSla(),
    // The screen itself says when this optional source is unavailable.
    meta: { silentError: true },
  });
  const slaById = useMemo(
    () => new Map((query.data?.line_managers ?? []).map((row) => [row.id, row])),
    [query.data]
  );
  return { slaById, isLoading: query.isLoading };
}
