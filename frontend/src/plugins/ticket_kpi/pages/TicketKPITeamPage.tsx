import React from "react";
import { useNavigate } from "react-router-dom";
import { PageShell } from "@/components/layout/PageShell";
import { GlassCard } from "@/components/ui/GlassCard";
import { CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { LAYOUT_ID } from "@/lib/motion";
import { TeamPerformanceKpis, TeamSlaStandings } from "../components/TeamPerformanceSummary";
import { KPITrendChart } from "../components/KPITrendChart";
import { TicketKPITeamMemberTable } from "../components/TicketKPITeamMemberTable";
import { TicketKPITeamYearlyTab } from "../components/TicketKPITeamYearlyTab";
import { AutoMatchReview } from "../components/links/AutoMatchReview";
import { formatMonthLabel } from "@/lib/monthOptions";
import { downloadTeamCSV, type TeamMemberRow } from "../utils/teamCSVExport";
import { useTicketKPITeamPage } from "./hooks/useTicketKPITeamPage";
import { usePermissions } from "@/context/PermissionContext";
import { TeamDocumentsPanel } from "../components/evidence/TeamDocumentsPanel";
import { Download, ShieldAlert } from "lucide-react";

export const TicketKPITeamPage: React.FC = () => {
  const navigate = useNavigate();
  const { isAdmin, isHR } = usePermissions();
  const {
    isTeamLeader,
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
  } = useTicketKPITeamPage();

  if (!isTeamLeader) {
    return (
      <PageShell title="Team Performance">
        <EmptyState
          icon={ShieldAlert}
          title="You do not have team leader permissions."
          description="This module is reserved for assigned Team Leaders. Aggregate metrics are available in HR Reports."
          action={
            isAdmin || isHR ? (
              <Button variant="outline" size="sm" asChild>
                <a href="/hr/reports">Go to HR Reports</a>
              </Button>
            ) : undefined
          }
        />
      </PageShell>
    );
  }

  const openMember = (member: TeamMemberRow) =>
    navigate(`/ticket-kpi/dashboard?user_id=${member.user_id}&month=${selectedMonth}`);
  const isYearly = activeTab === "yearly";

  return (
    <Tabs
      value={activeTab}
      layoutId={LAYOUT_ID.ticketKpiTeamTabs}
      onValueChange={(value) => setActiveTab(value as typeof activeTab)}
    >
      <PageShell
        title="Team Performance"
        actions={
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 lg:w-auto">
            <TabsList aria-label="Team performance view">
              <TabsTrigger value="monthly" density="compact">
                Monthly
              </TabsTrigger>
              <TabsTrigger value="yearly" density="compact">
                Yearly
              </TabsTrigger>
              <TabsTrigger value="documents" density="compact">
                Documents
              </TabsTrigger>
            </TabsList>
            <Select
              value={isYearly ? String(selectedYear) : selectedMonth}
              onValueChange={
                isYearly ? (value) => setSelectedYear(Number(value)) : setSelectedMonth
              }
            >
              <SelectTrigger
                aria-label={isYearly ? "Reporting year" : "Reporting month"}
                className="w-full sm:w-44"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {isYearly
                  ? yearOptions.map((year) => (
                      <SelectItem key={year} value={String(year)}>
                        {year}
                      </SelectItem>
                    ))
                  : monthOptions.map((month) => (
                      <SelectItem key={month} value={month}>
                        {formatMonthLabel(month)}
                      </SelectItem>
                    ))}
              </SelectContent>
            </Select>
            {activeTab === "monthly" && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => downloadTeamCSV(selectedMonth, teamSummary)}
                disabled={!teamSummary || members.length === 0}
              >
                <Download className="mr-2 h-4 w-4" aria-hidden="true" /> Export CSV
              </Button>
            )}
          </div>
        }
      >
        <AutoMatchReview />
        <TabsContent value="monthly" className="space-y-5">
          {summaryLoading && !teamSummary ? (
            <div
              className="text-muted-foreground flex h-96 items-center justify-center"
              aria-busy="true"
            >
              Loading...
            </div>
          ) : (
            <>
              <TeamPerformanceKpis stats={stats} period="month" />
              <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <KPITrendChart
                  title="6-Month Team Trend"
                  data={trendChartData}
                  gradientId="teamTicketsGrad"
                  showValues
                />
                <TeamSlaStandings members={members} onMemberClick={openMember} />
              </div>
              <GlassCard>
                <CardHeader>
                  <CardTitle>Member Breakdown</CardTitle>
                </CardHeader>
                <CardContent className="px-0 pb-0">
                  <TicketKPITeamMemberTable
                    key={selectedMonth}
                    members={members}
                    membersWithData={stats.members}
                    onMemberClick={openMember}
                  />
                </CardContent>
              </GlassCard>
            </>
          )}
        </TabsContent>
        <TabsContent value="yearly" className="space-y-5">
          <TicketKPITeamYearlyTab
            yearlySummary={yearlySummary}
            yearlyStats={yearlyStats}
            yearlyTrendChartData={yearlyTrendChartData}
            loading={yearlyLoading}
          />
        </TabsContent>
        <TabsContent value="documents" className="space-y-5">
          <TeamDocumentsPanel month={selectedMonth} />
        </TabsContent>
      </PageShell>
    </Tabs>
  );
};
