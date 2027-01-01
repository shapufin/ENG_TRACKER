import { useQuery } from "@tanstack/react-query";
import { reportService, type DetailedReport } from "@/services/reportService";
import { leaveService } from "@/services/leaveService";
import { REPORT_QUERY_OPTIONS } from "@/lib/queryOptions";

interface UseHRReportQueriesOptions {
  start: string;
  end: string;
  selectedItalianTL: string;
  selectedAlbanianTL: string;
  selectedTeam: string;
  selectedWorkspace: string;
}

const TREND_MONTHS = 6;

/** First day of the month `TREND_MONTHS - 1` months before `end`'s month (string math, no clock). */
export const trendWindowStart = (end: string): string => {
  const [y, m] = end.split("-").map(Number);
  if (!y || !m) return end;
  const index = y * 12 + (m - 1) - (TREND_MONTHS - 1);
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`;
};

export const useHRReportQueries = ({
  start,
  end,
  selectedItalianTL,
  selectedAlbanianTL,
  selectedTeam,
  selectedWorkspace,
}: UseHRReportQueriesOptions) => {
  const selected = (value: string) => (value === "all" || value === "none" ? undefined : value);
  const filterParams = {
    start_date: start,
    end_date: end,
    italian_tl_id: selected(selectedItalianTL),
    albanian_tl_id: selected(selectedAlbanianTL),
    team_ids: selected(selectedTeam),
    workspace_ids: selected(selectedWorkspace),
  };

  const {
    data: detailedData,
    isLoading: detailedLoading,
    isError: detailedError,
    isStale: detailedStale,
    refetch: refetchDetailed,
  } = useQuery<DetailedReport>({
    queryKey: [
      "reports",
      "detailed",
      start,
      end,
      selectedItalianTL,
      selectedAlbanianTL,
      selectedTeam,
      selectedWorkspace,
    ],
    queryFn: () =>
      reportService.getDetailed({ ...filterParams, report_type: "combined", group_by: "user" }),
    ...REPORT_QUERY_OPTIONS,
    enabled: false,
  });

  const {
    data: trendReport,
    isFetching: trendFetching,
    isError: trendError,
    isStale: trendStale,
    refetch: refetchTrend,
  } = useQuery<DetailedReport>({
    queryKey: [
      "reports",
      "trend",
      trendWindowStart(end),
      end,
      selectedItalianTL,
      selectedAlbanianTL,
      selectedTeam,
      selectedWorkspace,
    ],
    queryFn: () =>
      reportService.getDetailed({
        ...filterParams,
        start_date: trendWindowStart(end),
        report_type: "combined",
        group_by: "month",
      }),
    ...REPORT_QUERY_OPTIONS,
    enabled: false,
  });

  const {
    data: leaveList,
    isFetching: leaveListLoading,
    isError: leaveListError,
    isStale: leaveListStale,
    refetch: refetchLeaveList,
  } = useQuery({
    queryKey: [
      "hr",
      "leave-requests",
      start,
      end,
      selectedItalianTL,
      selectedAlbanianTL,
      selectedTeam,
      selectedWorkspace,
    ],
    queryFn: () => leaveService.getReportRequests(filterParams),
    refetchOnMount: true,
    staleTime: 300000,
    refetchOnWindowFocus: false,
    enabled: false,
  });

  const {
    data: insightsData,
    isFetching: insightsFetching,
    isError: insightsError,
    isStale: insightsStale,
    refetch: refetchInsights,
  } = useQuery({
    queryKey: [
      "reports",
      "insights",
      start,
      end,
      selectedItalianTL,
      selectedAlbanianTL,
      selectedTeam,
      selectedWorkspace,
    ],
    queryFn: () => reportService.getInsights(filterParams),
    ...REPORT_QUERY_OPTIONS,
    enabled: false,
  });

  const {
    data: topTeamLeadersData,
    isFetching: topTeamLeadersFetching,
    isError: topTeamLeadersError,
    isStale: topTeamLeadersStale,
    refetch: refetchTopTeamLeaders,
  } = useQuery({
    queryKey: [
      "reports",
      "top-team-leaders",
      start,
      end,
      selectedItalianTL,
      selectedAlbanianTL,
      selectedTeam,
      selectedWorkspace,
    ],
    queryFn: () => reportService.getTopTeamLeaders(filterParams),
    ...REPORT_QUERY_OPTIONS,
    enabled: false,
  });

  const refetchAll = (options?: { force?: boolean }) => {
    const force = options?.force ?? true;
    const runIfNeeded = (data: unknown, isStale: boolean, refetch: () => Promise<unknown>) =>
      force || data === undefined || isStale ? refetch() : Promise.resolve();

    return Promise.all([
      runIfNeeded(detailedData, detailedStale, refetchDetailed),
      runIfNeeded(trendReport, trendStale, refetchTrend),
      runIfNeeded(leaveList, leaveListStale, refetchLeaveList),
      runIfNeeded(insightsData, insightsStale, refetchInsights),
      runIfNeeded(topTeamLeadersData, topTeamLeadersStale, refetchTopTeamLeaders),
    ]);
  };

  const sections = [
    { name: "Insights", fetching: insightsFetching, failed: insightsError },
    { name: "Trend", fetching: trendFetching, failed: trendError },
    { name: "Rankings", fetching: topTeamLeadersFetching, failed: topTeamLeadersError },
  ];
  return {
    pendingSections: sections.filter((s) => s.fetching).map((s) => s.name),
    failedSections: sections.filter((s) => s.failed && !s.fetching).map((s) => s.name),
    detailedData,
    detailedLoading,
    detailedError,
    trendReport,
    leaveList,
    leaveListError,
    leaveListLoading,
    insightsData,
    topTeamLeadersData,
    refetchAll,
  };
};
