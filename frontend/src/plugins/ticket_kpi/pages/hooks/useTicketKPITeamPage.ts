import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { usePermissions } from "@/context/PermissionContext";
import { ticketKPIService } from "../../services/ticketKPIService";
import { generateMonthOptions } from "@/lib/monthOptions";
import type { TeamSummary } from "../../utils/teamCSVExport";
import { currentBusinessMonthKey, currentBusinessYear } from "@/lib/date-format-utils";

type TeamTab = "monthly" | "yearly" | "documents";

export interface YearlyMemberRow {
  user_id: number;
  username: string;
  name: string;
  total_tickets: number;
  avg_resolution_hours?: number;
  sla_compliance_pct?: number;
  fields_populated?: string[];
  months_with_data?: number;
  closed_tickets?: number;
  sla_breached_count?: number;
}

export interface YearlySummary {
  year: number;
  team_size?: number;
  p50_resolution_hours?: number | null;
  p90_resolution_hours?: number | null;
  users_with_data: number;
  total_tickets: number;
  avg_resolution_hours?: number;
  sla_compliance_pct?: number;
  monthly_breakdown: Array<{
    month: string;
    total_tickets: number;
    avg_resolution_hours?: number;
  }>;
  per_user_summary: YearlyMemberRow[];
}

// fallow-ignore-next-line complexity
export const useTicketKPITeamPage = () => {
  const { user } = useAuth();
  const { isTeamLeader } = usePermissions();
  // A Project Manager reads one paired Line Manager's team; the server checks the pairing.
  const [searchParams] = useSearchParams();
  const lmParam = Number(searchParams.get("line_manager_id"));
  const lineManagerId = Number.isInteger(lmParam) && lmParam > 0 ? lmParam : undefined;
  const canRead = isTeamLeader || lineManagerId !== undefined;
  const [activeTab, setActiveTab] = useState<TeamTab>("monthly");
  const [selectedMonth, setSelectedMonth] = useState(() => `${currentBusinessMonthKey()}-01`);
  const [selectedYear, setSelectedYear] = useState<number>(() => currentBusinessYear());

  const monthOptions = generateMonthOptions();
  const yearOptions = useMemo(() => {
    const currentYear = currentBusinessYear();
    return Array.from({ length: 5 }, (_, i) => currentYear - i);
  }, []);

  const {
    data: teamSummary,
    isLoading: summaryLoading,
    isError: monthlyError,
  } = useQuery({
    queryKey: ["ticket_kpi", "team_summary", selectedMonth, lineManagerId ?? null],
    queryFn: () =>
      ticketKPIService
        .getTeamSummary(selectedMonth, lineManagerId)
        .then((r) => r.data as TeamSummary),
    enabled: canRead && activeTab === "monthly",
  });

  const { data: teamTrend } = useQuery({
    queryKey: ["ticket_kpi", "team_trend", 6, selectedMonth, lineManagerId ?? null],
    queryFn: () => ticketKPIService.getTeamTrend(6, selectedMonth, lineManagerId),
    enabled: canRead && activeTab === "monthly",
  });

  const {
    data: yearlySummary,
    isLoading: yearlyLoading,
    isError: yearlyError,
  } = useQuery({
    queryKey: ["ticket_kpi", "team_yearly_summary", selectedYear, lineManagerId ?? null],
    queryFn: () =>
      ticketKPIService
        .getTeamYearlySummary(selectedYear, lineManagerId)
        .then((r) => r.data as YearlySummary),
    enabled: canRead && activeTab === "yearly",
  });

  const stats = {
    total: teamSummary?.total_tickets ?? 0,
    members: teamSummary?.members_with_data ?? 0,
    avgRes: teamSummary?.avg_resolution_hours ?? null,
    sla: teamSummary?.sla_compliance_pct ?? null,
  };

  const yearlyStats = {
    total: yearlySummary?.total_tickets ?? 0,
    members: yearlySummary?.users_with_data ?? 0,
    avgRes: yearlySummary?.avg_resolution_hours ?? null,
    sla: yearlySummary?.sla_compliance_pct ?? null,
  };

  const trendChartData = useMemo(
    () =>
      teamTrend?.map((d) => ({
        month: d.month,
        tickets: d.total_tickets,
        avgHours: d.avg_resolution_hours ?? null,
      })) ?? [],
    [teamTrend]
  );

  const yearlyTrendChartData = useMemo(
    () =>
      yearlySummary?.monthly_breakdown?.map((d) => ({
        month: d.month,
        tickets: d.total_tickets,
        avgHours: d.avg_resolution_hours ?? null,
      })) ?? [],
    [yearlySummary]
  );

  const members = teamSummary?.members ?? [];
  const yearlyMembers = yearlySummary?.per_user_summary ?? [];

  return {
    user,
    isTeamLeader,
    lineManagerId,
    summaryError: activeTab === "yearly" ? yearlyError : monthlyError,
    activeTab,
    setActiveTab,
    selectedMonth,
    setSelectedMonth,
    selectedYear,
    setSelectedYear,
    monthOptions,
    yearOptions,
    teamSummary,
    summaryLoading,
    yearlySummary,
    yearlyLoading,
    stats,
    yearlyStats,
    trendChartData,
    yearlyTrendChartData,
    members,
    yearlyMembers,
  };
};
