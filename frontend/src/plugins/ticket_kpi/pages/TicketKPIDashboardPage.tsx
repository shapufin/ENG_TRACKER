import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { usePermissions } from "@/context/PermissionContext";
import { PageShell } from "@/components/layout/PageShell";
import { Button } from "@/components/ui/button";
import { FilterToolbar } from "@/components/ui/FilterToolbar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState as SharedEmptyState } from "@/components/ui/EmptyState";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { useTicketKPIDashboard } from "./hooks/useTicketKPIDashboard";
import { dropRepeatedBreakdowns } from "../utils/rankBreakdown";
import { currentBusinessYear } from "@/lib/date-format-utils";

const SHOWN_ABOVE = new Set(["status", "priority", "category"]);
const EXTRA_STANDARD = ["assignee", "requester"];

const pick = <T,>(source: Record<string, T>, keys: string[]): Record<string, T> =>
  Object.fromEntries(keys.map((key) => [key, source[key]]));

const generateYearOptions = (): number[] => {
  const currentYear = currentBusinessYear();
  const years: number[] = [];
  for (let y = currentYear; y >= currentYear - 5; y--) {
    years.push(y);
  }
  return years;
};

const LoadingState = () => (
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
  setViewMode,
  setSelectedYear,
  batches,
  isFilteredView,
  viewUserId,
  effectiveUserId,
  extraBreakdowns,
}: DashboardWorkspaceProps) {
  const [activeTab, setActiveTab] = useState("records");
  const [requestedFilter, setRequestedFilter] = useState<TicketRecordsFilterRequest>();
  const recordsPanel = useRef<HTMLDivElement>(null);
  const yearOptions = React.useMemo(() => generateYearOptions(), []);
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
          <TabsTrigger value="documents" density="compact">
            Documents
          </TabsTrigger>
        </TabsList>
        <TabsContent
          ref={recordsPanel}
          value="records"
          forceMount
          className="scroll-mt-20 space-y-4 data-[state=inactive]:hidden"
        >
          <h2 className="sr-only">Ticket Records</h2>
          <FilterToolbar role="group" aria-label="Ticket records period">
            <Button
              variant={viewMode === "month" ? "default" : "outline"}
              size="sm"
              aria-pressed={viewMode === "month"}
              onClick={() => setViewMode("month")}
            >
              Monthly records
            </Button>
            <Button
              variant={viewMode === "year" ? "default" : "outline"}
              size="sm"
              aria-pressed={viewMode === "year"}
              onClick={() => setViewMode("year")}
            >
              Yearly records
            </Button>
            {viewMode === "year" && (
              <Select
                value={String(selectedYear)}
                onValueChange={(value) => setSelectedYear(Number(value))}
              >
                <SelectTrigger aria-label="Records year" className="w-32">
                  <SelectValue>{String(selectedYear)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {yearOptions.map((year) => (
                    <SelectItem key={year} value={String(year)}>
                      {year}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FilterToolbar>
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
        <TabsContent value="documents" forceMount className="data-[state=inactive]:hidden">
          <TicketKPIEvidenceSection
            month={selectedMonth}
            userId={isFilteredView ? viewUserId : undefined}
          />
        </TabsContent>
      </Tabs>
    </>
  );
}

export const TicketKPIDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const dashboard = useTicketKPIDashboard();
  const {
    selectedMonth,
    setSelectedMonth,
    isFilteredView,
    viewUserId,
    viewUserDisplayName,
    squadMembers,
    kpiLoading,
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
  const { isTeamLeader } = usePermissions();
  const isLeaderOrAdmin = Boolean(isTeamLeader || user?.is_staff || user?.is_superuser);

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

  return (
    <PageShell
      title={pageTitle}
      actions={
        <TicketKPIHeader
          isFilteredView={isFilteredView}
          selectedMonth={selectedMonth}
          onMonthChange={setSelectedMonth}
          onUpload={() =>
            navigate(isFilteredView ? `/ticket-kpi/upload?for=${viewUserId}` : "/ticket-kpi/upload")
          }
          canImportForMember={isLeaderOrAdmin}
          onBack={() => navigate("/ticket-kpi/team")}
          memberName={viewUserDisplayName}
          memberId={viewUserId}
          viewerId={user?.id}
          members={members}
          onMemberChange={openMember}
        />
      }
    >
      {kpiLoading && !hasData ? (
        <LoadingState />
      ) : !hasData ? (
        <>
          <SharedEmptyState
            icon={Ticket}
            title={
              isFilteredView ? "No ticket data for this member" : "No ticket data imported yet"
            }
            description={
              isFilteredView
                ? "This member has no ticket data for the selected month. Try a different month or check back after they import."
                : "Import your ticket data to see KPIs, trends, and analytics on this dashboard."
            }
            action={
              isFilteredView ? (
                <Button variant="outline" onClick={() => navigate("/ticket-kpi/team")}>
                  <ArrowLeft className="mr-2 h-4 w-4" /> Back to Team
                </Button>
              ) : (
                <Button onClick={() => navigate("/ticket-kpi/upload")}>
                  <Upload className="mr-2 h-4 w-4" />
                  Import Tickets
                </Button>
              )
            }
          />
          <TicketKPIEvidenceSection
            key={effectiveUserId}
            month={selectedMonth}
            userId={isFilteredView ? viewUserId : undefined}
          />
        </>
      ) : (
        <>
          <TicketKPIStats {...stats} />
          <KPITrendChart
            title="12-Month Trend"
            data={trendChartData}
            gradientId="ticketsGrad"
            showValues
          />
          <DashboardWorkspace
            key={effectiveUserId}
            {...dashboard}
            effectiveUserId={effectiveUserId}
            extraBreakdowns={extraBreakdowns}
          />
        </>
      )}
    </PageShell>
  );
};
