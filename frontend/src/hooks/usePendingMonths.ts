import { replaceForbiddenData } from "@/lib/replaceForbiddenData";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { overtimeService } from "@/services/overtimeService";
import { standbyService } from "@/services/standbyService";
import { leaveService } from "@/services/leaveService";
import type { PendingMonthEntry } from "@/types";

interface UsePendingMonthsProps {
  canManageTeam: boolean;
}

function countIssue(query: UseQueryResult<PendingMonthEntry[] | null>) {
  if (query.data === null) return { label: "No access" };
  if (!query.isError) return undefined;
  return { label: query.data ? "Outdated" : "Unavailable", retry: () => void query.refetch() };
}

/**
 * Fetches months that contain pending items for each type (overtime, standby,
 * leave). Used by the approval dashboard to let users click a pending count
 * card and jump to the next month that has pending items.
 *
 * The endpoints return `[{ month: "2026-01-01", count: 5 }, ...]` sorted
 * ascending. No date filtering — these are ALL pending months for the TL's
 * team.
 */
export const usePendingMonths = ({ canManageTeam }: UsePendingMonthsProps) => {
  const overtime = useQuery({
    queryKey: ["team", "overtime", "pending-months"],
    queryFn: () => overtimeService.getTeamPendingMonths().catch(replaceForbiddenData),
    meta: { silentForbidden: true },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    enabled: canManageTeam,
  });

  const standby = useQuery({
    queryKey: ["team", "standby", "pending-months"],
    queryFn: () => standbyService.getTeamPendingMonths().catch(replaceForbiddenData),
    meta: { silentForbidden: true },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    enabled: canManageTeam,
  });

  const leave = useQuery({
    queryKey: ["team", "leave", "pending-months"],
    queryFn: () => leaveService.getTeamPendingMonths().catch(replaceForbiddenData),
    meta: { silentForbidden: true },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    enabled: canManageTeam,
  });

  return {
    overtime: overtime.data ?? [],
    standby: standby.data ?? [],
    leave: leave.data ?? [],
    failed: [overtime, standby, leave].some((query) => query.isError || query.data === null),
    issues: {
      overtime: countIssue(overtime),
      standby: countIssue(standby),
      leave: countIssue(leave),
    },
    isLoading: {
      overtime: overtime.isPending,
      standby: standby.isPending,
      leave: leave.isPending,
    },
  };
};
