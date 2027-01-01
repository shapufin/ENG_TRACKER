import React, { useEffect, useRef, useState } from "react";
import { useHRReportManagement, type TeamLeaderOption } from "@/hooks/useHRReportManagement";
import { PageShell } from "@/components/layout/PageShell";
import { Button } from "@/components/ui/button";
import { RefreshCw } from "lucide-react";
import { currentBusinessMonthKey, getMonthEndISO } from "@/lib/date-format-utils";

import { HRReportFilters } from "./components/HRReportFilters";
import { ReportExportMenu } from "@/components/reports/ReportExportMenu";
import { HRReportResults } from "./components/HRReportResults";
import { buildTrendData } from "./trendData";

const idFilter = (value: string) => (value === "all" || value === "none" ? undefined : value);

const leaderName = (id: string, leaders?: TeamLeaderOption[]) => {
  if (id === "all") return "All";
  if (id === "none") return "None (No Filter)";
  return leaders?.find((leader) => String(leader.id) === id)?.full_name ?? id;
};

const optionName = (id: string, options?: { id: number; name: string }[]) =>
  id === "all" ? "All" : (options?.find((option) => String(option.id) === id)?.name ?? id);

export const HRReportsPage: React.FC = () => {
  // Business month (Europe/Tirane), never the browser's clock.
  const [start, setStart] = useState(() => `${currentBusinessMonthKey()}-01`);
  const [end, setEnd] = useState(() => getMonthEndISO(`${currentBusinessMonthKey()}-01`) ?? "");
  const [selectedItalianTL, setSelectedItalianTL] = useState<string>("all");
  const [selectedAlbanianTL, setSelectedAlbanianTL] = useState<string>("all");
  const [selectedTeam, setSelectedTeam] = useState<string>("all");
  const [selectedWorkspace, setSelectedWorkspace] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const {
    italianTLs,
    albanianTLs,
    teams,
    workspaces,
    pendingSections,
    failedSections,
    detailedData,
    detailedLoading,
    detailedError,
    trendReport,
    leaveList,
    leaveListError,
    leaveListLoading,
    insightsData,
    topTeamLeadersData,
    handleGenerate,
  } = useHRReportManagement({
    start,
    end,
    selectedItalianTL,
    selectedAlbanianTL,
    selectedTeam,
    selectedWorkspace,
  });

  // The rankings list Managers (italian_tl). Clicking one sets the Manager filter and re-runs
  // the report once that state is committed: the hook's refetch is bound to the filters of
  // the last render, so calling it in the click handler would fetch the old selection.
  const rerunAfterLeaderPick = useRef(false);
  const selectLeader = (leaderId: number) => {
    rerunAfterLeaderPick.current = true;
    setSelectedItalianTL(String(leaderId));
  };
  useEffect(() => {
    if (!rerunAfterLeaderPick.current) return;
    rerunAfterLeaderPick.current = false;
    handleGenerate({ force: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedItalianTL]);

  // First visit shows the current month straight away; revisiting within staleTime serves cache.
  useEffect(() => {
    handleGenerate({ force: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trendData = buildTrendData(trendReport);

  const isLoading = detailedLoading;
  const emptySections = [
    trendReport && !trendData.length && "Trend",
    topTeamLeadersData?.length === 0 && "Rankings",
  ].filter(
    (name): name is string =>
      !!name && !pendingSections.includes(name) && !failedSections.includes(name)
  );

  return (
    <PageShell
      title="HR Intelligence & Reports"
      subtitle="Strategic organizational insights and detailed personnel activity metrics."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <ReportExportMenu
            start={start}
            end={end}
            filters={{
              italian_tl_ids: idFilter(selectedItalianTL),
              albanian_tl_ids: idFilter(selectedAlbanianTL),
              workspace_ids: idFilter(selectedWorkspace),
              team_ids: idFilter(selectedTeam),
            }}
            summary={
              <>
                <li>Manager: {leaderName(selectedItalianTL, italianTLs)}</li>
                <li>Line Manager: {leaderName(selectedAlbanianTL, albanianTLs)}</li>
                <li>Team: {optionName(selectedTeam, teams)}</li>
                <li>Workspace: {optionName(selectedWorkspace, workspaces)}</li>
              </>
            }
          />
          <Button
            size="control"
            onClick={() => void handleGenerate()}
            disabled={isLoading}
            className="gap-2 whitespace-nowrap"
          >
            <RefreshCw
              className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Generate
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        <HRReportFilters
          start={start}
          onStartChange={setStart}
          end={end}
          onEndChange={setEnd}
          selectedItalianTL={selectedItalianTL}
          onItalianTLChange={setSelectedItalianTL}
          selectedAlbanianTL={selectedAlbanianTL}
          onAlbanianTLChange={setSelectedAlbanianTL}
          selectedTeam={selectedTeam}
          onTeamChange={setSelectedTeam}
          selectedWorkspace={selectedWorkspace}
          onWorkspaceChange={setSelectedWorkspace}
          italianTLs={italianTLs}
          albanianTLs={albanianTLs}
          teams={teams}
          workspaces={workspaces}
          onResetFilters={() => {
            setSelectedItalianTL("all");
            setSelectedAlbanianTL("all");
            setSelectedTeam("all");
            setSelectedWorkspace("all");
          }}
        />

        {pendingSections.length > 0 && <p role="status">Loading {pendingSections.join(", ")}…</p>}
        {failedSections.length > 0 && (
          <p role="alert">Could not load {failedSections.join(", ")}. Select Generate to retry.</p>
        )}
        {emptySections.length > 0 && (
          <p>No data for {emptySections.join(", ")} with these filters.</p>
        )}
        <HRReportResults
          isLoading={isLoading}
          detailedError={detailedError}
          insightsData={insightsData}
          topTeamLeadersData={topTeamLeadersData}
          trendData={trendData}
          detailedData={detailedData}
          leaveList={leaveList}
          leaveListLoading={leaveListLoading}
          leaveListError={leaveListError}
          selectedLeaderId={
            selectedItalianTL === "all" || selectedItalianTL === "none"
              ? null
              : Number(selectedItalianTL)
          }
          onSelectLeader={selectLeader}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
        />
      </div>
    </PageShell>
  );
};
