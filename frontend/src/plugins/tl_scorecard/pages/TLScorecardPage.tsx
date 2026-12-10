import React, { Suspense, lazy, useState } from "react";
import { Navigate, useLocation, useSearchParams } from "react-router-dom";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  getScorecardPeriod,
  trailingScorecardMonths,
  SCORECARD_PATH,
  VISUALIZE_PATH,
} from "../lib/reportingPeriod";

const LazyVisualizationPage = lazy(() =>
  import("./TLScorecardVisualizationPage").then((m) => ({
    default: m.TLScorecardVisualizationPage,
  }))
);
import { ErrorCard } from "@/components/ui/ErrorCard";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/context/PermissionContext";
import { EvidenceExportSection } from "../components/scorecard/EvidenceExportSection";
import { HbprCadenceDialog } from "../components/scorecard/HbprCadenceDialog";
import { HbprCadenceMissingBanner } from "../components/scorecard/HbprCadenceMissingBanner";
import { ReportingYearSelect } from "../components/scorecard/ReportingYearSelect";
import { HbprPartnershipSection } from "../components/scorecard/HbprPartnershipSection";
import { SkillProgressionSection } from "../components/scorecard/SkillProgressionSection";
import { ScorecardOverview } from "../components/scorecard/ScorecardOverview";
import { TeamGovernanceSection } from "../components/scorecard/TeamGovernanceSection";
import { TLScorecardHeader, type TLScorecardTab } from "../components/scorecard/TLScorecardHeader";
import { TeamTab } from "../components/team/TeamTab";
import { FlagAbsenceDialog } from "../components/FlagAbsenceDialog";
import { FlagIdleDialog } from "../components/FlagIdleDialog";
import { LogMeetingDialog } from "../components/LogMeetingDialog";
import { LogReviewDeliveryDialog } from "../components/LogReviewDeliveryDialog";
import { NominatePromotionDialog } from "../components/NominatePromotionDialog";
import { OpenPIPDialog } from "../components/OpenPIPDialog";
import { errorMessage } from "../components/records/errorMessage";
import type { RecordKind } from "../components/records/recordKinds";
import { RecordsTab } from "../components/records/RecordsTab";
import { StartEPRCycleDialog } from "../components/StartEPRCycleDialog";
import { tlScorecardService } from "../services/tlScorecardService";
import type {
  CompleteEprStagePayload,
  EPRStage,
  HbprCadencePayload,
  HbprEvidencePayload,
} from "../types/tlScorecard";

const Skeleton: React.FC = () => (
  <div aria-busy="true" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
    <span className="sr-only">Loading your scorecard…</span>
    {Array.from({ length: 4 }).map((_, i) => (
      <div key={i} className="bg-muted/40 h-24 animate-pulse rounded-lg border" />
    ))}
  </div>
);

const notifyError = (error: unknown) => toast.error(errorMessage(error));

/**
 * The Line Manager's authoring workspace. Owns URL state and queries only — the
 * sections are `components/scorecard/*`.
 */
const TLScorecardAuthoring: React.FC = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { isAdmin, isSuperuser, isTeamLeader } = usePermissions();
  // The API gates PIP approve/reject, promotion decide and evidence authoring on
  // `is_staff or is_superuser`; `isAdmin` is `is_staff` only.
  const isStaff = isAdmin || isSuperuser;
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab");
  const tab: TLScorecardTab =
    rawTab === "records" || rawTab === "evidence" || rawTab === "team" ? rawTab : "overview";
  const { currentYear, currentMonthKey, year, month } = getScorecardPeriod(params);

  const setMonth = (nextMonth: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        const norm = nextMonth.length === 7 ? `${nextMonth}-01` : nextMonth;
        next.set("month", norm);
        next.set("year", norm.slice(0, 4));
        return next;
      },
      { replace: true }
    );

  const setYear = (nextYear: number) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("year", String(nextYear));
        const nextMonth = nextYear === currentYear ? `${currentMonthKey}-01` : `${nextYear}-01-01`;
        next.set("month", nextMonth);
        return next;
      },
      { replace: true }
    );

  const setTab = (next: TLScorecardTab) =>
    setParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next === "overview") params.delete("tab");
        else params.set("tab", next);
        return params;
      },
      { replace: true }
    );

  const [meetingDialogOpen, setMeetingDialogOpen] = useState(false);
  const [idleDialogOpen, setIdleDialogOpen] = useState(false);
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false);
  const [absenceDialogOpen, setAbsenceDialogOpen] = useState(false);
  const [promotionDialogOpen, setPromotionDialogOpen] = useState(false);
  const [pipDialogOpen, setPipDialogOpen] = useState(false);
  const [eprDialogOpen, setEprDialogOpen] = useState(false);
  const [cadenceDialogOpen, setCadenceDialogOpen] = useState(false);

  // A new record changes the metrics AND the Records tab (list + category counts);
  // refreshing only the scorecard left the tab stale until a reload.
  const invalidateScorecard = () => {
    queryClient.invalidateQueries({ queryKey: ["tl-scorecard", "scorecard"] });
    queryClient.invalidateQueries({ queryKey: ["tl-scorecard", "records"] });
  };
  const invalidateEprCycles = () =>
    queryClient.invalidateQueries({ queryKey: ["tl-scorecard", "epr-cycles"] });
  const invalidatePartnership = () => {
    queryClient.invalidateQueries({ queryKey: ["tl-scorecard", "partnership"] });
    queryClient.invalidateQueries({ queryKey: ["tl-scorecard", "hbpr-evidence"] });
    queryClient.invalidateQueries({ queryKey: ["tl-scorecard", "hbpr-overview"] });
  };

  const createMeetingMutation = useMutation({
    mutationFn: tlScorecardService.createMeeting,
    onSuccess: invalidateScorecard,
    onError: notifyError,
  });
  const createIdleFlagMutation = useMutation({
    mutationFn: tlScorecardService.createIdleFlag,
    onSuccess: invalidateScorecard,
    onError: notifyError,
  });
  const createReviewDeliveryMutation = useMutation({
    mutationFn: tlScorecardService.createReviewDelivery,
    onSuccess: invalidateScorecard,
    onError: notifyError,
  });
  const createAbsenceMutation = useMutation({
    mutationFn: tlScorecardService.createAbsence,
    onSuccess: invalidateScorecard,
    onError: notifyError,
  });
  const createPromotionFlagMutation = useMutation({
    mutationFn: tlScorecardService.createPromotionFlag,
    onSuccess: invalidateScorecard,
    onError: notifyError,
  });
  const createPIPMutation = useMutation({
    mutationFn: tlScorecardService.createPIPRecord,
    onSuccess: () => {
      invalidateScorecard();
    },
    onError: notifyError,
  });
  const approvePIPMutation = useMutation({
    mutationFn: tlScorecardService.approvePIPRecord,
    onSuccess: () => {
      invalidateScorecard();
    },
    onError: notifyError,
  });
  const createEPRCycleMutation = useMutation({
    mutationFn: tlScorecardService.createEPRCycle,
    onSuccess: invalidateEprCycles,
    onError: notifyError,
  });
  const parseEPRGoalPdfMutation = useMutation({
    mutationFn: ({ cycleId, stage, file }: { cycleId: number; stage: EPRStage; file: File }) =>
      tlScorecardService.parseEPRGoalPdf(cycleId, stage, file),
    onError: notifyError,
  });
  const completeEPRStageMutation = useMutation({
    mutationFn: ({ cycleId, data }: { cycleId: number; data: CompleteEprStagePayload }) =>
      tlScorecardService.completeEPRStage(cycleId, data),
    onSuccess: invalidateEprCycles,
    onError: notifyError,
  });

  const createEvidenceMutation = useMutation({
    mutationFn: tlScorecardService.createHbprEvidence,
    onSuccess: invalidatePartnership,
    onError: notifyError,
  });
  const updateCadenceMutation = useMutation({
    mutationFn: (data: HbprCadencePayload) =>
      tlScorecardService.updatePartnershipCadence(data, year),
    onSuccess: (response) => {
      queryClient.setQueryData(["tl-scorecard", "partnership", year], response.data);
      invalidatePartnership();
      invalidateScorecard();
      // The staff assignments list shows the same schedule.
      queryClient.invalidateQueries({ queryKey: ["admin", "hbpr-assignments"] });
    },
    onError: notifyError,
  });
  const updateEvidenceMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: HbprEvidencePayload }) =>
      tlScorecardService.updateHbprEvidence(id, data),
    onSuccess: invalidatePartnership,
    onError: notifyError,
  });

  // Each tab's queries are gated on that tab so the Records table doesn't pay
  // for scorecard/EPR/partnership fetches it never renders.
  const onOverview = tab === "overview";
  const onEvidence = tab === "evidence";
  const scorecardQuery = useQuery({
    queryKey: ["tl-scorecard", "scorecard", "self", month],
    queryFn: async () => (await tlScorecardService.getScorecard(month)).data,
    enabled: onOverview,
  });
  const engagementMonths = trailingScorecardMonths(month);
  const engagementQueries = useQueries({
    queries: engagementMonths.map((period) => ({
      queryKey: ["tl-scorecard", "engagement-summary", period],
      queryFn: async () => (await tlScorecardService.getApprovalEngagementScore(period)).data,
      enabled: onOverview,
    })),
  });
  const surveyQuery = useQuery({
    queryKey: ["tl-scorecard", "engagement-survey-average", user?.id, month],
    queryFn: async () =>
      (await tlScorecardService.getEngagementSurveyTeamAverage(month.slice(0, 7))).data,
    enabled: onOverview,
  });
  const surveyYearQuery = useQuery({
    queryKey: ["tl-scorecard", "engagement-survey-year-average", user?.id, year],
    queryFn: async () => (await tlScorecardService.getEngagementSurveyTeamYearAverage(year)).data,
    enabled: onOverview && year < currentYear,
  });
  const escalationsQuery = useQuery({
    queryKey: ["tl-scorecard", "escalations", "self"],
    queryFn: async () => (await tlScorecardService.getEscalations()).data,
    enabled: onOverview,
  });
  const pipRecordsQuery = useQuery({
    queryKey: ["tl-scorecard", "records", "pips"],
    queryFn: () => tlScorecardService.listPIPRecords(),
    enabled: onOverview,
  });
  const eprCyclesQuery = useQuery({
    queryKey: ["tl-scorecard", "epr-cycles"],
    queryFn: () => tlScorecardService.listEPRCycles(),
    enabled: onOverview,
  });
  const eprProgressQuery = useQuery({
    queryKey: ["tl-scorecard", "epr-progress", year],
    queryFn: async () => (await tlScorecardService.getEprProgress(year)).data,
    enabled: onOverview,
  });
  const partnershipQuery = useQuery({
    queryKey: ["tl-scorecard", "partnership", year],
    queryFn: async () => (await tlScorecardService.getPartnership(undefined, year)).data,
    enabled: onEvidence,
  });
  const evidenceQuery = useQuery({
    queryKey: ["tl-scorecard", "hbpr-evidence", user?.id, year],
    queryFn: () => tlScorecardService.listHbprEvidence({ period_year: year }),
    enabled: onEvidence,
  });

  const openCreateDialog = (kind: RecordKind) =>
    (
      ({
        meetings: setMeetingDialogOpen,
        idle: setIdleDialogOpen,
        absences: setAbsenceDialogOpen,
        reviews: setReviewDialogOpen,
        promotions: setPromotionDialogOpen,
        pips: setPipDialogOpen,
      }) as const
    )[kind](true);

  // Mounted on both tabs so a record can be created from the table as well
  // as from the overview sections; each dialog only fetches once opened.
  const createDialogs = (
    <>
      <LogMeetingDialog
        open={meetingDialogOpen}
        onOpenChange={setMeetingDialogOpen}
        onCreate={async (data) => {
          await createMeetingMutation.mutateAsync(data);
        }}
      />
      <FlagIdleDialog
        open={idleDialogOpen}
        onOpenChange={setIdleDialogOpen}
        onCreate={async (data) => {
          await createIdleFlagMutation.mutateAsync(data);
        }}
      />
      <LogReviewDeliveryDialog
        open={reviewDialogOpen}
        onOpenChange={setReviewDialogOpen}
        onCreate={async (data) => {
          await createReviewDeliveryMutation.mutateAsync(data);
        }}
      />
      <FlagAbsenceDialog
        open={absenceDialogOpen}
        onOpenChange={setAbsenceDialogOpen}
        onCreate={async (data) => {
          await createAbsenceMutation.mutateAsync(data);
        }}
      />
      <NominatePromotionDialog
        open={promotionDialogOpen}
        onOpenChange={setPromotionDialogOpen}
        onCreate={async (data) => {
          await createPromotionFlagMutation.mutateAsync(data);
        }}
      />
      <OpenPIPDialog
        open={pipDialogOpen}
        onOpenChange={setPipDialogOpen}
        onCreate={async (data) => {
          await createPIPMutation.mutateAsync(data);
        }}
      />
    </>
  );

  const headerProps = {
    tab,
    onTabChange: setTab,
    month,
    year,
    targets: scorecardQuery.data?.targets,
  };

  // The Team tab fetches its own roster (mounted only on this tab).
  if (tab === "team") {
    return (
      <TLScorecardHeader
        subtitle="Your team's leave, EPR, governance and pay at a glance."
        {...headerProps}
      >
        <TeamTab />
      </TLScorecardHeader>
    );
  }

  if (tab === "records") {
    return (
      <TLScorecardHeader
        subtitle="Historical activity log, compliance benchmarks, and employee touchpoints recorded by team leaders."
        {...headerProps}
      >
        <RecordsTab onCreateRecord={openCreateDialog} />
        {createDialogs}
      </TLScorecardHeader>
    );
  }

  // The Evidence tab owns the HBPR partnership surface — the cadence state,
  // evidence timeline and the workbook the TL hands to their manager. Its
  // queries only fire here (gated above), and it doesn't wait on scorecard.
  if (tab === "evidence") {
    return (
      <TLScorecardHeader
        subtitle="Cadence meetings, EPR participation and the year-end summary for your HBPR partnership."
        {...headerProps}
      >
        <ReportingYearSelect year={year} onYearChange={setYear} />
        <HbprPartnershipSection
          partnership={partnershipQuery.data}
          evidence={evidenceQuery.data ?? []}
          evidenceLoading={evidenceQuery.isLoading}
          evidenceError={evidenceQuery.isError}
          onRetryEvidence={() => void evidenceQuery.refetch()}
          year={year}
          isLoading={partnershipQuery.isLoading}
          isError={partnershipQuery.isError}
          onRetry={() => void partnershipQuery.refetch()}
          canAuthor={Boolean(isTeamLeader)}
          onCreate={async (data) => {
            await createEvidenceMutation.mutateAsync(data);
          }}
          onUpdate={async (id, data) => {
            await updateEvidenceMutation.mutateAsync({ id, data });
          }}
          onUpdateCadence={async (data) => {
            await updateCadenceMutation.mutateAsync(data);
          }}
          loadEvidencePack={async (assignmentId, packYear) =>
            (await tlScorecardService.getEvidencePack(assignmentId, packYear)).data
          }
        />
        <EvidenceExportSection year={year} />
      </TLScorecardHeader>
    );
  }

  if (scorecardQuery.isLoading) {
    return (
      <TLScorecardHeader {...headerProps}>
        <Skeleton />
      </TLScorecardHeader>
    );
  }

  if (scorecardQuery.isError || !scorecardQuery.data) {
    return (
      <TLScorecardHeader {...headerProps}>
        <ErrorCard
          title="Couldn't load your scorecard"
          message="Check your connection and try again."
          onRetry={() => scorecardQuery.refetch()}
        />
      </TLScorecardHeader>
    );
  }

  const scorecard = scorecardQuery.data;
  const monthLabel = new Date(`${scorecard.month}T00:00:00`).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  return (
    <TLScorecardHeader
      subtitle={`${monthLabel} · ${scorecard.team_size} team member(s)${scorecard.frozen ? " · Frozen" : ""}`}
      {...headerProps}
      onMonthChange={setMonth}
      onYearChange={setYear}
    >
      <HbprCadenceMissingBanner
        assignment={scorecard.hbpr_cadence}
        onSetUp={() => setCadenceDialogOpen(true)}
      />
      {scorecard.hbpr_cadence?.can_edit_cadence && cadenceDialogOpen && (
        <HbprCadenceDialog
          open
          onOpenChange={setCadenceDialogOpen}
          assignment={{ cadence: null, cadence_day_of_week: null, cadence_nth_week: null }}
          onSave={async (data) => {
            await updateCadenceMutation.mutateAsync(data);
          }}
        />
      )}
      <ScorecardOverview
        scorecard={scorecard}
        engagement={engagementQueries.at(-1)?.data}
        engagementTrend={engagementMonths.map((period, index) => ({
          month: period,
          value: engagementQueries[index].data?.engagement_score ?? null,
        }))}
        survey={surveyQuery.data}
        surveyPending={surveyQuery.isLoading}
        surveyFailed={surveyQuery.isError}
        surveyPeriod={new Date(`${month}T00:00:00`).toLocaleDateString(undefined, {
          month: "long",
          year: "numeric",
        })}
        annualSurvey={
          year < currentYear
            ? { year, result: surveyYearQuery.data, failed: surveyYearQuery.isError }
            : undefined
        }
      />

      <SkillProgressionSection month={month} />

      <TeamGovernanceSection
        scorecard={scorecard}
        escalations={escalationsQuery.data}
        pipRecords={pipRecordsQuery.data}
        eprCycles={eprCyclesQuery.data}
        eprProgress={eprProgressQuery.data}
        eprYear={year}
        canApprovePip={isStaff}
        isApprovingPip={approvePIPMutation.isPending}
        onApprovePip={(id) => approvePIPMutation.mutate(id)}
        onParseGoals={async (cycleId, stage, file) => {
          const response = await parseEPRGoalPdfMutation.mutateAsync({ cycleId, stage, file });
          return response.data.goal_titles;
        }}
        onCompleteStage={async (cycleId, data) => {
          await completeEPRStageMutation.mutateAsync({ cycleId, data });
        }}
        onLogMeeting={() => setMeetingDialogOpen(true)}
        onLogReview={() => setReviewDialogOpen(true)}
        onFlagIdle={() => setIdleDialogOpen(true)}
        onFlagAbsence={() => setAbsenceDialogOpen(true)}
        onNominatePromotion={() => setPromotionDialogOpen(true)}
        onOpenPip={() => setPipDialogOpen(true)}
        onStartEprCycle={() => setEprDialogOpen(true)}
      />

      {createDialogs}
      <StartEPRCycleDialog
        open={eprDialogOpen}
        onOpenChange={setEprDialogOpen}
        onCreate={async (data) => {
          await createEPRCycleMutation.mutateAsync(data);
        }}
      />
    </TLScorecardHeader>
  );
};

/**
 * An HBPR-only user gets their own read-only `/hbpr` workspace. The check lives
 * here, not inside the authoring component, so none of its queries fire for a
 * viewer the API would refuse anyway.
 */
export const TLScorecardPage: React.FC = () => {
  const { isHBPROnly } = usePermissions();
  const { pathname, state } = useLocation();
  if (isHBPROnly) return <Navigate to="/hbpr" replace />;
  if (pathname === VISUALIZE_PATH && state?.backgroundPathname !== SCORECARD_PATH) {
    return (
      <Suspense fallback={<Skeleton />}>
        <LazyVisualizationPage />
      </Suspense>
    );
  }
  return <TLScorecardAuthoring />;
};
