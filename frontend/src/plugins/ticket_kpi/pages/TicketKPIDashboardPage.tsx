import React, { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { usePermissions } from "@/context/PermissionContext";
import { formatMonthLabel } from "@/lib/monthOptions";
import { PageShell } from "@/components/layout/PageShell";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState as SharedEmptyState } from "@/components/ui/EmptyState";
import { Ticket, Upload, ArrowLeft } from "lucide-react";
import { KPITrendChart } from "../components/KPITrendChart";
import { BreakdownSection } from "../components/BreakdownSection";
import { TicketKPIHeader } from "../components/TicketKPIHeader";
import { TicketKPIStats } from "../components/TicketKPIStats";
import { TicketKPIRecentUploads } from "../components/TicketKPIRecentUploads";
import { TicketKPIFieldBreakdowns } from "../components/TicketKPIFieldBreakdowns";
import { TicketKPIEvidenceSection } from "../components/evidence/TicketKPIEvidenceSection";
import {
  MemberTicketRecordsTable,
  type TicketRecordsFilterRequest,
} from "../components/MemberTicketRecordsTable";
import { YearPackDialog } from "../components/YearPackDialog";
import { useTicketKPIDashboard } from "./hooks/useTicketKPIDashboard";
import { dropRepeatedBreakdowns } from "../utils/rankBreakdown";

const SHOWN_ABOVE = new Set(["status", "priority", "category"]);
const EXTRA_STANDARD = ["assignee", "requester"];

const pick = <T,>(source: Record<string, T>, keys: string[]): Record<string, T> =>
  Object.fromEntries(keys.map((key) => [key, source[key]]));

const LoadingState: React.FC = () => (
  <div className="space-y-6" aria-busy="true">
    <span className="sr-only">Loading...</span>
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="bg-muted/40 h-28 animate-pulse rounded-lg border" />
      ))}
    </div>
    <div className="bg-muted/40 h-80 animate-pulse rounded-lg border" />
    <div className="grid gap-6 md:grid-cols-2">
      <div className="bg-muted/40 h-64 animate-pulse rounded-lg border" />
      <div className="bg-muted/40 h-64 animate-pulse rounded-lg border" />
    </div>
  </div>
);

type DashboardWorkspaceProps = Pick<
  ReturnType<typeof useTicketKPIDashboard>,
  | "categoryData"
  | "breakdownGroup"
  | "breakdownClient"
  | "setBreakdownGroup"
  | "setBreakdownClient"
  | "selectedMonth"
  | "selectedYear"
  | "viewMode"
  | "setViewMode"
  | "setSelectedYear"
  | "batches"
  | "isFilteredView"
  | "viewUserId"
> & {
  effectiveUserId?: number;
  /** Documents stay with the member, their leaders, HR and admins. */
  showDocuments: boolean;
  extraBreakdowns: Record<string, Record<string, number>>;
};

function DashboardWorkspace({
  categoryData,
  breakdownGroup,
  breakdownClient,
  setBreakdownGroup,
  setBreakdownClient,
  selectedMonth,
  selectedYear,
  viewMode,
  batches,
  isFilteredView,
  viewUserId,
  effectiveUserId,
  showDocuments,
  extraBreakdowns,
}: DashboardWorkspaceProps) {
  const [activeTab, setActiveTab] = useState("records");
  const [requestedFilter, setRequestedFilter] = useState<TicketRecordsFilterRequest>();
  const recordsPanel = useRef<HTMLDivElement>(null);
  const canDrill =
    viewMode === "month" &&
    breakdownGroup === null &&
    breakdownClient === null &&
    effectiveUserId !== undefined;

  useEffect(() => {
    const panel = recordsPanel.current;
    if (requestedFilter && activeTab === "records" && panel) {
      panel.focus({ preventScroll: true });
      panel.scrollIntoView({ block: "start" });
    }
  }, [activeTab, requestedFilter]);

  return (
    <>
      <BreakdownSection
        data={categoryData}
        group={breakdownGroup}
        clientId={breakdownClient}
        onGroupChange={setBreakdownGroup}
        onClientChange={setBreakdownClient}
        onRecordFilter={
          canDrill
            ? (field, value) => {
                setActiveTab("records");
                setRequestedFilter({ field, value, month: selectedMonth, userId: effectiveUserId });
              }
            : undefined
        }
      />
      <TicketKPIFieldBreakdowns breakdowns={extraBreakdowns} />
      {!isFilteredView && <TicketKPIRecentUploads batches={batches} />}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList aria-label="Member performance details">
          <TabsTrigger value="records" density="compact">
            Ticket Records
          </TabsTrigger>
          {showDocuments && (
            <TabsTrigger value="documents" density="compact">
              Documents
            </TabsTrigger>
          )}
        </TabsList>
        <TabsContent
          ref={recordsPanel}
          value="records"
          forceMount
          className="scroll-mt-20 space-y-4 data-[state=inactive]:hidden"
        >
          <h2 className="sr-only">Ticket Records</h2>
          <MemberTicketRecordsTable
            month={viewMode === "month" ? selectedMonth : undefined}
            year={viewMode === "year" ? selectedYear : undefined}
            userId={effectiveUserId}
            showHeading={false}
            requestedFilter={requestedFilter}
            onFilterRequestConsumed={() => {
              setRequestedFilter((pending) => (pending === requestedFilter ? undefined : pending));
            }}
          />
        </TabsContent>
        {showDocuments && (
          <TabsContent value="documents" forceMount className="data-[state=inactive]:hidden">
            <TicketKPIEvidenceSection
              month={selectedMonth}
              userId={isFilteredView ? viewUserId : undefined}
            />
          </TabsContent>
        )}
      </Tabs>
    </>
  );
}

export const TicketKPIDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const dashboard = useTicketKPIDashboard();
  const {
    selectedMonth,
    setSelectedMonth,
    viewMode,
    setViewMode,
    selectedYear,
    setSelectedYear,
    isFilteredView,
    viewUserId,
    viewUserDisplayName,
    squadMembers,
    kpiLoading,
    kpiError,
    hasData,
    stats,
    trendChartData,
    fieldBreakdowns,
  } = dashboard;

  // Status, priority and category already have their own section above. A column
  // that repeats one of those, or an earlier chart, is not charted again. The
  // order is explicit (standard fields first, then A-Z) because a JSON column
  // does not keep key order on every database.
  const extraBreakdowns = React.useMemo(() => {
    const all = fieldBreakdowns ?? {};
    const keys = Object.keys(all);
    const shown = keys.filter((key) => SHOWN_ABOVE.has(key));
    const standard = keys.filter((key) => EXTRA_STANDARD.includes(key));
    const rest = keys
      .filter((key) => !SHOWN_ABOVE.has(key.toLowerCase()) && !EXTRA_STANDARD.includes(key))
      .sort((a, b) => a.localeCompare(b));
    return dropRepeatedBreakdowns(pick(all, [...shown, ...standard, ...rest]), shown);
  }, [fieldBreakdowns]);
  const { isTeamLeader, isHR, isProjectManager } = usePermissions();
  const isLeaderOrAdmin = Boolean(isTeamLeader || user?.is_staff || user?.is_superuser);
  // A Project Manager reads a team member's tickets only: no documents, year pack or team page.
  // Someone who is also a leader keeps the leader view for their own team only.
  const isOwnTeamMember = Boolean(squadMembers?.some((member) => member.id === viewUserId));
  const isPmView =
    isFilteredView &&
    isProjectManager &&
    !(user?.is_staff || user?.is_superuser || isHR || (isTeamLeader && isOwnTeamMember));
  const rawReturnTo = (location.state as { returnTo?: string } | null)?.returnTo;
  const pmReturnTo =
    rawReturnTo && rawReturnTo.startsWith("/pm/") && !rawReturnTo.startsWith("//")
      ? rawReturnTo
      : "/pm/line-managers";
  const pmBackLabel = pmReturnTo.startsWith("/pm/line-managers/")
    ? "Back to Line Manager"
    : pmReturnTo.startsWith("/pm/scorecard")
      ? "Back to Scorecard"
      : "Back to Line Managers";
  const goBack = () => navigate(isPmView ? pmReturnTo : "/ticket-kpi/team");

  const members =
    isFilteredView && isTeamLeader && squadMembers?.some((member) => member.id === viewUserId)
      ? squadMembers
      : undefined;
  const effectiveUserId = isFilteredView ? viewUserId : user?.id;
  const openMember = (id: number) => {
    if (id !== viewUserId && members?.some((member) => member.id === id)) {
      navigate(`/ticket-kpi/dashboard?user_id=${id}&month=${selectedMonth}`);
    }
  };
  const pageTitle = isFilteredView
    ? viewUserDisplayName
      ? `${viewUserDisplayName} — Performance`
      : "Member Performance"
    : "My Performance";

  const handleUpload = () =>
    navigate(isFilteredView ? `/ticket-kpi/upload?for=${viewUserId}` : "/ticket-kpi/upload");

  const subject = isFilteredView ? dashboard.periodKPI?.subject : undefined;
  const controls = (
    <>
      <TicketKPIHeader
        isFilteredView={isFilteredView}
        selectedMonth={selectedMonth}
        onMonthChange={setSelectedMonth}
        viewMode={viewMode}
        selectedYear={selectedYear}
        onViewModeChange={setViewMode}
        onYearChange={setSelectedYear}
        onBack={goBack}
        backLabel={isPmView ? pmBackLabel : "Back to Team"}
        memberName={viewUserDisplayName}
        memberId={viewUserId}
        members={members}
        onMemberChange={openMember}
      />
      {!isPmView && (
        <YearPackDialog
          memberId={isFilteredView ? viewUserId : undefined}
          viewerId={user?.id}
          memberName={isFilteredView ? viewUserDisplayName : undefined}
        />
      )}
      {(!isFilteredView || (isLeaderOrAdmin && !isPmView)) && (
        <Button variant="outline" size="sm" onClick={handleUpload}>
          <Upload className="mr-2 h-4 w-4" aria-hidden="true" />
          {isFilteredView ? "Import for member" : "Import Tickets"}
        </Button>
      )}
    </>
  );

  return (
    <PageShell
      title={pageTitle}
      subtitle={[subject?.team_name, subject?.seniority].filter(Boolean).join(" · ") || undefined}
      actions={isFilteredView ? undefined : controls}
    >
      {/* A member's name makes the title long, so their controls take their own row. */}
      {isFilteredView && <div className="flex flex-wrap items-center gap-2">{controls}</div>}
      {kpiLoading ? (
        <LoadingState />
      ) : kpiError ? (
        <p role="alert" className="text-muted-foreground">
          Failed to load ticket performance.
        </p>
      ) : !hasData ? (
        <>
          <SharedEmptyState
            icon={Ticket}
            title={
              isFilteredView ? "No ticket data for this member" : "No ticket data imported yet"
            }
            description={
              isFilteredView
                ? "This member has no ticket data for the selected period. Choose another month or year."
                : "Choose another month or year, or import tickets for this period."
            }
            action={
              isFilteredView ? (
                <Button variant="outline" onClick={goBack}>
                  <ArrowLeft className="mr-2 h-4 w-4" /> {isPmView ? pmBackLabel : "Back to Team"}
                </Button>
              ) : (
                <Button onClick={() => navigate("/ticket-kpi/upload")}>
                  <Upload className="mr-2 h-4 w-4" />
                  Import Tickets
                </Button>
              )
            }
          />
          {!isPmView && (
            <TicketKPIEvidenceSection
              key={effectiveUserId}
              month={selectedMonth}
              userId={isFilteredView ? viewUserId : undefined}
            />
          )}
        </>
      ) : (
        <>
          <TicketKPIStats
            {...stats}
            open={dashboard.periodKPI?.open_tickets}
            breached={dashboard.periodKPI?.sla_breached_count}
            periodLabel={
              viewMode === "year" ? String(selectedYear) : formatMonthLabel(selectedMonth)
            }
          />
          <KPITrendChart
            title={viewMode === "year" ? `${selectedYear} Ticket Trend` : "12-Month Trend"}
            data={trendChartData.map((point) => ({
              ...point,
              slaPct: dashboard.trendData?.find((row) => row.month === point.month)
                ?.sla_compliance_pct,
            }))}
            onSelectMonth={
              viewMode === "month" ? (month) => setSelectedMonth(`${month}-01`) : undefined
            }
            gradientId="ticketsGrad"
            showValues
          />
          <DashboardWorkspace
            key={effectiveUserId}
            {...dashboard}
            effectiveUserId={effectiveUserId}
            showDocuments={!isPmView}
            extraBreakdowns={extraBreakdowns}
          />
        </>
      )}
    </PageShell>
  );
};
