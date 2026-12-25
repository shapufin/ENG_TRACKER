import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";

const PM_LINE_MANAGERS_QUERY_KEY = ["pm", "workspace", "line-managers"] as const;

export function usePmSidebarBadges(isProjectManager: boolean): {
  pendingDecisionsCount: number;
  awayTodayCount: number;
} {
  const { data } = useQuery({
    queryKey: PM_LINE_MANAGERS_QUERY_KEY,
    queryFn: () => pmWorkspaceService.getLineManagers(),
    enabled: isProjectManager,
    staleTime: 30_000,
  });
  const today = data?.business_today;
  const { data: todayLeave } = useQuery({
    queryKey: ["pm", "workspace", "leave", { from: today, to: today }],
    queryFn: () => pmWorkspaceService.getLeaveWindow({ from: today!, to: today! }),
    enabled: isProjectManager && Boolean(today),
    staleTime: 30_000,
  });

  return useMemo(() => {
    if (!isProjectManager || !data?.results?.length) {
      return { pendingDecisionsCount: 0, awayTodayCount: 0 };
    }
    let pendingDecisionsCount = 0;
    const awayTodayCount = new Set(
      (todayLeave?.results ?? [])
        .filter((row) => row.status === "approved" && !row.is_line_manager)
        .map((row) => row.user_id)
    ).size;
    for (const lm of data.results) {
      pendingDecisionsCount += lm.pending_leave_count;
    }
    return { pendingDecisionsCount, awayTodayCount };
  }, [data, isProjectManager, todayLeave]);
}
