import React, { useEffect, useRef, useState } from "react";
import { useHRReportManagement } from "@/hooks/useHRReportManagement";
import { reportService } from "@/services/reportService";
import { PageShell } from "@/components/layout/PageShell";
import { Button } from "@/components/ui/button";
import { RefreshCw } from "lucide-react";
import { currentBusinessMonthKey, getMonthEndISO, toLocalISODate } from "@/lib/date-format-utils";

import { handleApiError } from "@/lib/error-handler";
import { HRReportFilters } from "./components/HRReportFilters";
import { HRReportActionBar, type HRExportType } from "./components/HRReportActionBar";
import { downloadBlobResponse } from "@/lib/download";
import { exportService } from "@/services/exportService";
import { HRReportResults } from "./components/HRReportResults";
import { buildTrendData } from "./trendData";

export const HRReportsPage: React.FC = () => {
  // Business month (Europe/Tirane), never the browser's clock.
  const [start, setStart] = useState(() => `${currentBusinessMonthKey()}-01`);
  const [end, setEnd] = useState(() => getMonthEndISO(`${currentBusinessMonthKey()}-01`) ?? "");
  const [selectedItalianTL, setSelectedItalianTL] = useState<string>("all");
  const [selectedAlbanianTL, setSelectedAlbanianTL] = useState<string>("all");
  const [selectedTeam, setSelectedTeam] = useState<string>("all");
  const [selectedWorkspace, setSelectedWorkspace] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportType, setExportType] = useState<HRExportType>("ot-standby");
  const [exportStatus, setExportStatus] = useState<"approved" | "pending">("approved");
  const [exportLoading, setExportLoading] = useState(false);

  const {
    italianTLs,
    albanianTLs,
    teams,
    workspaces,
    summaryLoading,
    detailedData,
    detailedLoading,
    trendReport,
    leaveList,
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

  // fallow-ignore-next-line complexity
  const downloadDetailedExport = async (type: HRExportType, status: "approved" | "pending") => {
    try {
      setExportLoading(true);
      const params = {
        start_date: start,
        end_date: end,
        italian_tl_ids:
          selectedItalianTL === "all" || selectedItalianTL === "none"
            ? undefined
            : selectedItalianTL,
        albanian_tl_ids:
          selectedAlbanianTL === "all" || selectedAlbanianTL === "none"
            ? undefined
            : selectedAlbanianTL,
        workspace_ids: selectedWorkspace === "all" ? undefined : selectedWorkspace,
        team_ids: selectedTeam === "all" ? undefined : selectedTeam,
      };
      if (type === "pdf") {
        const { blob: pdf, filename } = await exportService.renderPdf("hr.report", params);
        downloadBlobResponse(pdf, filename);
        setExportDialogOpen(false);
        return;
      }
      const blob =
        type === "ot-standby"
          ? await reportService.exportOTStandby({ ...params, status })
          : type === "payroll"
            ? await reportService.exportPayrollOTStandby({ ...params, status })
            : await reportService.exportLeave(params);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const date = toLocalISODate(new Date());
      const typeLabel =
        type === "ot-standby"
          ? status === "pending"
            ? "ot_standby_pending"
            : "ot_standby"
          : type === "payroll"
            ? "ot_standby_payroll"
            : "leave";
      a.download = `${typeLabel}_export_${date}.xlsx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      setExportDialogOpen(false);
    } catch (error) {
      handleApiError(error);
    } finally {
      setExportLoading(false);
    }
  };

  const trendData = buildTrendData(trendReport);

  const isLoading = summaryLoading || detailedLoading;

  return (
    <PageShell
      title="HR Intelligence & Reports"
      subtitle="Strategic organizational insights and detailed personnel activity metrics."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <HRReportActionBar
            exportDialogOpen={exportDialogOpen}
            onExportDialogOpenChange={setExportDialogOpen}
            exportType={exportType}
            onExportTypeChange={setExportType}
            exportStatus={exportStatus}
            onExportStatusChange={setExportStatus}
            exportLoading={exportLoading}
            onExport={() => downloadDetailedExport(exportType, exportStatus)}
            start={start}
            end={end}
            selectedItalianTL={selectedItalianTL}
            selectedAlbanianTL={selectedAlbanianTL}
            selectedTeam={selectedTeam}
            selectedWorkspace={selectedWorkspace}
            teams={teams}
            workspaces={workspaces}
            italianTLs={italianTLs}
            albanianTLs={albanianTLs}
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

        <HRReportResults
          isLoading={isLoading}
          insightsData={insightsData}
          topTeamLeadersData={topTeamLeadersData}
          trendData={trendData}
          detailedData={detailedData}
          leaveList={leaveList}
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
