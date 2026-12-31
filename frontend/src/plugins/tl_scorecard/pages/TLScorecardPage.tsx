import React, { Suspense, lazy, useState } from "react";
import { Navigate, useLocation, useSearchParams } from "react-router-dom";

const LazyVisualizationPage = lazy(() =>
  import("./TLScorecardVisualizationPage").then((m) => ({
    default: m.TLScorecardVisualizationPage,
  }))
);
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import { currentBusinessMonthKey, currentBusinessYear } from "@/lib/date-format-utils";
import { DURATION, EASE, useMotionTransition } from "@/lib/motion";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { usePermissions } from "@/context/PermissionContext";
import { useAuth } from "@/hooks/useAuth";
import { EvidenceExportSection } from "../components/scorecard/EvidenceExportSection";
import { HbprCadenceDialog } from "../components/scorecard/HbprCadenceDialog";
import { HbprCadenceMissingBanner } from "../components/scorecard/HbprCadenceMissingBanner";
import { SquadMeetingTab } from "../components/squad/SquadMeetingTab";
import { ScorecardOverview } from "../components/scorecard/ScorecardOverview";
import { TeamGovernanceSection } from "../components/scorecard/TeamGovernanceSection";
import { TLScorecardHeader, type TLScorecardTab } from "../components/scorecard/TLScorecardHeader";
import { MeetingsTab } from "../components/meetings/MeetingsTab";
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
import { refreshAfterMeeting, refreshScorecard } from "../hooks/refreshScorecard";
import { useStartOptions } from "../hooks/useStartOptions";
import { tlScorecardService } from "../services/tlScorecardService";
import type {
  CompleteEprStagePayload,
  EPRStage,
  HbprCadencePayload,
  HbprEvidencePayload,
  Scorecard,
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
const TLScorecardAuthoring: React.FC<TLScorecardPageProps> = ({
  renderProgression,
  renderSkillsReadiness,
}) => {
  const queryClient = useQueryClient();
  const { isAdmin, isSuperuser, isTeamLeader, isAlbanianTL, isItalianTL, isProjectManager } =
    usePermissions();
  const { user } = useAuth();
  // The API gates PIP approve/reject, promotion decide and evidence authoring on
  // `is_staff or is_superuser`; `isAdmin` is `is_staff` only.
  const isStaff = isAdmin || isSuperuser;
  // Only a Line Manager plans squad and Manager meetings (the API refuses anyone else).
  const isLineManager = isAlbanianTL || (isTeamLeader && !isItalianTL);
  // The API refuses a Project Manager who is not a Line Manager; they keep the old form.
  const isPlainManager = isItalianTL && !isLineManager && !isProjectManager;
  const reportsQuery = useQuery({
    queryKey: ["tl-scorecard", "team-members", "self"],
    queryFn: async () => (await tlScorecardService.getTeamMembers()).data,
    enabled: isPlainManager,
  });
  // The team list leaves out Line Managers, who are part of a Manager's squad all the same.
  const squadOptions = useStartOptions(isPlainManager);
  const holdsSquad = Boolean(squadOptions.data?.has_squad_members);
  // A Manager with direct reports holds 1-on-1s and squad meetings on the same page.
  const canHold =
    isLineManager || (isPlainManager && (Boolean(reportsQuery.data?.length) || holdsSquad));
  // The squad-meetings API refuses a Project Manager and a Manager who leads nobody.
  const showSquad = isPlainManager ? canHold : !(isProjectManager && !isLineManager);
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab");
  const tab: TLScorecardTab =
    rawTab === "records" ||
    rawTab === "team" ||
    rawTab === "meetings" ||
    (rawTab === "evidence" &&
      (showSquad || (isPlainManager && (reportsQuery.isLoading || squadOptions.isLoading))))
      ? rawTab
      : "overview";
  const currentYear = currentBusinessYear();
  // Match the API's bounds (2000-2100); a hand-edited `?year=` falls back to the business year.
  const yearParam = Number(params.get("year"));
  const year =
    Number.isInteger(yearParam) && yearParam >= 2000 && yearParam <= 2100 ? yearParam : currentYear;

  const currentMonthKey = currentBusinessMonthKey();
  const defaultMonth = year === currentYear ? `${currentMonthKey}-01` : `${year}-01-01`;
  const rawMonth = params.get("month");
  const isValidMonth = (val: string | null): val is string => {
    if (!val) return false;
    const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(val);
    if (!match) return false;
    const y = Number(match[1]);
    const m = Number(match[2]);
    return y === year && m >= 1 && m <= 12;
  };
  const month = isValidMonth(rawMonth)
    ? rawMonth.length === 7
      ? `${rawMonth}-01`
      : rawMonth.slice(0, 7) + "-01"
    : defaultMonth;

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
  const invalidateScorecard = () => refreshScorecard(queryClient, "scorecard", "records");
  const invalidateEprCycles = () => refreshScorecard(queryClient, "epr-cycles");
  const invalidatePartnership = () =>
    refreshScorecard(queryClient, "partnership", "hbpr-evidence", "hbpr-overview", "records");

  const createMeetingMutation = useMutation({
    mutationFn: tlScorecardService.createMeeting,
    onSuccess: () => refreshAfterMeeting(queryClient),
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
  // Scoped to the selected month: without `month` the engagement summary always
  // answers for the latest month, so picking a future year kept showing the
  // current score instead of an em dash.
  const engagementQuery = useQuery({
    queryKey: ["tl-scorecard", "engagement-summary", month],
    queryFn: async () => (await tlScorecardService.getApprovalEngagementScore(month)).data,
    enabled: onOverview,
  });
  const engagementTrendQuery = useQuery({
    queryKey: ["tl-scorecard", "engagement-trend", month],
    queryFn: async () => (await tlScorecardService.getApprovalEngagementTrend(month)).data,
    enabled: onOverview,
  });
  const surveyQuery = useQuery({
    queryKey: ["tl-scorecard", "engagement-survey-average", month],
    queryFn: async () =>
      (await tlScorecardService.getEngagementSurveyTeamAverage(month.slice(0, 7))).data,
    enabled: onOverview,
  });
  const surveyYearQuery = useQuery({
    queryKey: ["tl-scorecard", "engagement-survey-year-average", year],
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
    enabled: onEvidence && !isPlainManager, // a Manager has no HBPR
  });
  // Fetched without the API `year` filter: an earlier squad meeting entry has no
  // reporting year, so a server-side year filter would silently drop it.
  const evidenceQuery = useQuery({
    queryKey: ["tl-scorecard", "hbpr-evidence"],
    queryFn: () => tlScorecardService.listHbprEvidence(),
    enabled: onEvidence && !isPlainManager,
  });

  // Who may hold a meeting starts, enters or logs it on the Meetings tab.
  const logMeeting = () => {
    if (canHold) setParams({ tab: "meetings" });
    else setMeetingDialogOpen(true);
  };
  const openCreateDialog = (kind: RecordKind) =>
    (
      ({
        meetings: logMeeting,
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
        // It chooses its type once, and a Manager's reports are known only after a request.
        key={String(canHold)}
        open={meetingDialogOpen}
        managerOnly={canHold}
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

  const tabTransition = useMotionTransition({
    duration: DURATION.fast,
    ease: EASE.out,
  });

  const scorecard = scorecardQuery.data as Scorecard | undefined;
  const monthLabel = scorecard
    ? new Date(`${scorecard.month}T00:00:00`).toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
      })
    : undefined;

  const subtitleByTab: Record<TLScorecardTab, string | undefined> = {
    overview:
      scorecard && monthLabel ? `${monthLabel} · ${scorecard.team_size} team member(s)` : undefined,
    team: "Your team's leave, EPR, governance and pay at a glance.",
    meetings: "What is due, and every 1-on-1 and Manager meeting you held.",
    records:
      "Historical activity log, compliance benchmarks, and employee touchpoints recorded by team leaders.",
    evidence: "Your squad meetings: start one, see the history and log EPR participation.",
  };

  const renderTabBody = () => {
    if (tab === "team") return <TeamTab canHold={canHold} />;

    if (tab === "meetings") {
      return (
        <>
          <MeetingsTab
            canHold={canHold}
            canPlan={isLineManager}
            onLog={() => setMeetingDialogOpen(true)}
          />
          {createDialogs}
        </>
      );
    }

    if (tab === "records") {
      return (
        <>
          <RecordsTab
            onCreateRecord={openCreateDialog}
            reviewsRetired={scorecard?.targets?.reviews_per_year === 0}
          />
          {createDialogs}
        </>
      );
    }

    if (tab === "evidence") {
      return (
        <div className="space-y-6">
          <SquadMeetingTab
            leaderId={user?.id ?? 0}
            canStart={canHold}
            canPlan={isLineManager}
            canAuthor={isTeamLeader || isStaff}
            year={year}
            partnership={partnershipQuery.data}
            isLoading={partnershipQuery.isLoading}
            isError={partnershipQuery.isError}
            onRetry={() => void partnershipQuery.refetch()}
            evidence={evidenceQuery.data ?? []}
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
          {!isPlainManager && <EvidenceExportSection />}
        </div>
      );
    }

    if (scorecardQuery.isLoading) {
      return <Skeleton />;
    }

    if (scorecardQuery.isError || !scorecard) {
      return (
        <ErrorCard
          title="Couldn't load your scorecard"
          message="Check your connection and try again."
          onRetry={() => scorecardQuery.refetch()}
        />
      );
    }

    return (
      <div className="space-y-6">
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
          engagement={engagementQuery.data}
          engagementTrend={engagementTrendQuery.data}
          survey={surveyQuery.data}
          surveyYear={surveyYearQuery.data}
          surveyYearLoading={surveyYearQuery.isLoading}
          surveyYearError={surveyYearQuery.isError}
          onOpenTeam={() => setTab("team")}
        />

        {user && isTeamLeader && renderProgression
          ? renderProgression({ tlId: user.id, year })
          : null}

        {renderSkillsReadiness?.({ selectedMonth: month, currentBusinessMonth: currentMonthKey })}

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
          onLogMeeting={logMeeting}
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
      </div>
    );
  };

  return (
    <TLScorecardHeader
      subtitle={subtitleByTab[tab]}
      tab={tab}
      onTabChange={setTab}
      month={tab === "overview" ? month : undefined}
      year={tab === "overview" || tab === "evidence" ? year : undefined}
      onMonthChange={setMonth}
      onYearChange={setYear}
      frozen={scorecard?.frozen}
      teamSize={scorecard?.team_size}
      showSquad={showSquad}
      targets={scorecard?.targets}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={tabTransition}
        >
          {renderTabBody()}
        </motion.div>
      </AnimatePresence>
    </TLScorecardHeader>
  );
};

/**
 * An HBPR-only user gets their own read-only `/hbpr` workspace. The check lives
 * here, not inside the authoring component, so none of its queries fire for a
 * viewer the API would refuse anyway.
 */
interface TLScorecardPageProps {
  /** Skill progression for the overview. Supplied by the plugin route wrapper. */
  renderProgression?: (args: { tlId: number; year: number }) => React.ReactNode;
  /** Live Skills readiness for the overview, from the same wrapper. */
  renderSkillsReadiness?: (args: {
    selectedMonth: string;
    currentBusinessMonth: string;
  }) => React.ReactNode;
}

export const TLScorecardPage: React.FC<TLScorecardPageProps> = ({
  renderProgression,
  renderSkillsReadiness,
}) => {
  const { isHBPROnly } = usePermissions();
  const { pathname, state } = useLocation();
  if (isHBPROnly) return <Navigate to="/hbpr" replace />;
  if (pathname === "/tl-scorecard/visualize" && state?.backgroundPathname !== "/tl-scorecard") {
    return (
      <Suspense fallback={<Skeleton />}>
        <LazyVisualizationPage />
      </Suspense>
    );
  }
  return (
    <TLScorecardAuthoring
      renderProgression={renderProgression}
      renderSkillsReadiness={renderSkillsReadiness}
    />
  );
};
