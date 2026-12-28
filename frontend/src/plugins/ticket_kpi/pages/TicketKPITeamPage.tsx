import React, { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { InfoCallout } from "@/components/ui/InfoCallout";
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
import { TicketKPITeamMemberTable, type MemberScope } from "../components/TicketKPITeamMemberTable";
import { ticketKPIService } from "../services/ticketKPIService";
import { downloadBlobResponse, exportErrorMessage } from "@/lib/download";
import { TicketKPITeamYearlyTab } from "../components/TicketKPITeamYearlyTab";
import { formatMonthLabel } from "@/lib/monthOptions";
import { downloadTeamCSV, type TeamMemberRow } from "../utils/teamCSVExport";
import { useTicketKPITeamPage } from "./hooks/useTicketKPITeamPage";
import { usePermissions } from "@/context/PermissionContext";
import { TeamDocumentsPanel } from "../components/evidence/TeamDocumentsPanel";
import { ArrowLeft, Download, Eye, ShieldAlert, Upload } from "lucide-react";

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
    lineManagerId,
    summaryError,
  } = useTicketKPITeamPage();
  const [scope, setScope] = useState<MemberScope>("all");
  const [exporting, setExporting] = useState(false);
  const tableRef = useRef<HTMLDivElement>(null);
  const readOnly = lineManagerId !== undefined;

  if (!isTeamLeader && !readOnly) {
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

  const isYearly = activeTab === "yearly";
  const openMember = (member: { user_id: number }) => {
    const period = isYearly ? `view=year&year=${selectedYear}` : `month=${selectedMonth}`;
    navigate(
      `/ticket-kpi/dashboard?user_id=${member.user_id}&${period}`,
      readOnly ? { state: { returnTo: `/pm/line-managers/${lineManagerId}` } } : undefined
    );
  };
  const importForMember = (member: TeamMemberRow) =>
    navigate(`/ticket-kpi/upload?for=${member.user_id}`);
  const showScope = (next: MemberScope) => {
    setScope(next);
    tableRef.current?.scrollIntoView?.({ block: "nearest" });
  };
  const exportTickets = async () => {
    setExporting(true);
    try {
      const blob = await ticketKPIService.exportTickets(
        isYearly ? { year: selectedYear, team: true } : { month: selectedMonth, team: true }
      );
      const period = isYearly ? selectedYear : selectedMonth.slice(0, 7);
      downloadBlobResponse(blob, `team_tickets_${period}.csv`);
    } catch (error) {
      toast.error(exportErrorMessage(error, "Failed to export tickets."));
    } finally {
      setExporting(false);
    }
  };

  // Undefined when the server sends no such count, so the figure is left out.
  const sumOf = (key: "closed_tickets" | "sla_breached_count") =>
    members.some((member) => member[key] != null)
      ? members.reduce((total, member) => total + (member[key] ?? 0), 0)
      : undefined;
  const [year, month] = selectedMonth.split("-").map(Number);
  const previousMonth =
    month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
  const previousTotal = trendChartData.find((d) => d.month.startsWith(previousMonth))?.tickets;
  const deltaPct = previousTotal ? ((stats.total - previousTotal) / previousTotal) * 100 : null;
  const managerName = members.find((member) => member.user_id === lineManagerId)?.name;
  const periodTotal = isYearly ? yearlyStats.total : stats.total;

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
              {!readOnly && (
                <TabsTrigger value="documents" density="compact">
                  Documents
                </TabsTrigger>
              )}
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
            {!readOnly && activeTab === "monthly" && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => downloadTeamCSV(selectedMonth, teamSummary)}
                disabled={!teamSummary || members.length === 0}
              >
                <Download className="mr-2 h-4 w-4" aria-hidden="true" /> Export CSV
              </Button>
            )}
            {!readOnly && activeTab !== "documents" && (
              <Button
                variant="outline"
                size="sm"
                onClick={exportTickets}
                disabled={exporting || periodTotal === 0}
              >
                <Download className="mr-2 h-4 w-4" aria-hidden="true" /> Export tickets
              </Button>
            )}
            {!readOnly && (
              <Button size="sm" onClick={() => navigate("/ticket-kpi/upload")}>
                <Upload className="mr-2 h-4 w-4" aria-hidden="true" /> Import
              </Button>
            )}
          </div>
        }
      >
        {readOnly && (
          <InfoCallout
            icon={<Eye className="h-4 w-4" />}
            label={`Read-only view of ${managerName ? `${managerName}'s` : "this Line Manager's"} team`}
          >
            <Button variant="outline" size="sm" asChild>
              <Link to={`/pm/line-managers/${lineManagerId}`}>
                <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" /> Back to Line Manager
              </Link>
            </Button>
          </InfoCallout>
        )}
        {summaryError && (
          <p role="alert" className="text-muted-foreground">
            Failed to load team performance.
          </p>
        )}
        <TabsContent value="monthly" className="space-y-5">
          {summaryError ? null : summaryLoading && !teamSummary ? (
            <div
              className="text-muted-foreground flex h-96 items-center justify-center"
              aria-busy="true"
            >
              Loading...
            </div>
          ) : (
            <>
              <TeamPerformanceKpis
                stats={stats}
                period="month"
                closed={sumOf("closed_tickets")}
                memberCount={members.length}
                breached={sumOf("sla_breached_count")}
                deltaPct={deltaPct}
                p50={teamSummary?.p50_resolution_hours}
                p90={teamSummary?.p90_resolution_hours}
                onShowWithData={() => showScope("with-data")}
                onShowLowSla={() => showScope("low-sla")}
              />
              <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <KPITrendChart
                  title="6-Month Team Trend"
                  data={trendChartData}
                  gradientId="teamTicketsGrad"
                  showValues
                />
                <TeamSlaStandings members={members} onMemberClick={openMember} />
              </div>
              <GlassCard ref={tableRef}>
                <CardHeader>
                  <CardTitle>Member Breakdown</CardTitle>
                </CardHeader>
                <CardContent className="px-0 pb-0">
                  <TicketKPITeamMemberTable
                    key={selectedMonth}
                    members={members}
                    membersWithData={stats.members}
                    onMemberClick={openMember}
                    onImportMember={readOnly ? undefined : importForMember}
                    scope={scope}
                    onScopeChange={setScope}
                  />
                </CardContent>
              </GlassCard>
            </>
          )}
        </TabsContent>
        <TabsContent value="yearly" className="space-y-5">
          {!summaryError && (
            <TicketKPITeamYearlyTab
              yearlySummary={yearlySummary}
              yearlyStats={yearlyStats}
              yearlyTrendChartData={yearlyTrendChartData}
              loading={yearlyLoading}
              onMemberClick={openMember}
            />
          )}
        </TabsContent>
        {!readOnly && (
          <TabsContent value="documents" className="space-y-5">
            <TeamDocumentsPanel month={selectedMonth} />
          </TabsContent>
        )}
      </PageShell>
    </Tabs>
  );
};
