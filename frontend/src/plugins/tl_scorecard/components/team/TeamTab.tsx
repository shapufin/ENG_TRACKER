import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Eye, EyeOff, NotebookPen, Repeat, ShieldAlert, Target, Users } from "lucide-react";
import { UserCell } from "@/components/admin/UserCell";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import type { DataTableCardSpec } from "@/components/ui/DataTableCards";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { GlassCard } from "@/components/ui/GlassCard";
import { Badge } from "@/components/ui/badge";
import { toneSurfaceClass } from "@/components/ui/tone";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import {
  MetricTile,
  ProgressRing,
  SCORECARD_CARD_CLASS,
  SectionBand,
} from "../scorecard/primitives";
import { toDays } from "@/pages/admin/hooks/leaveBalanceFilters";
import { cn } from "@/lib/utils";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { TeamMemberSummary } from "../../types/tlScorecard";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { LogMeetingDialog } from "../LogMeetingDialog";
import { meetingPlanLogDate } from "./meetingPlanMeta";
import { errorMessage } from "../records/errorMessage";
import { OneOnOnePlanDialog } from "./OneOnOnePlanDialog";
import { RecurringMeetings } from "./RecurringMeetings";
import { SkipOneOnOneDialog } from "./SkipOneOnOneDialog";
import { TeamMemberDetailPanel } from "./TeamMemberDetailPanel";
import { ONE_ON_ONE_STATUS_LABEL, ONE_ON_ONE_STATUS_TONE } from "./oneOnOneMeta";
import {
  EPR_STEPS,
  SENIORITY_LABELS,
  eprStageDone,
  formatWage,
  wageUnavailableReason,
} from "./teamMeta";

/** Governance chips for one member; empty when nothing is open. */
const GovernanceBadges: React.FC<{ member: TeamMemberSummary }> = ({ member }) => {
  const { governance } = member;
  const chips: { key: string; label: string; tone: "danger" | "warning" | "accent" }[] = [];
  if (governance.open_pip) chips.push({ key: "pip", label: "PIP", tone: "danger" });
  if (governance.open_idle_flags > 0)
    chips.push({ key: "idle", label: `Idle x ${governance.open_idle_flags}`, tone: "warning" });
  if (governance.open_absences > 0)
    chips.push({ key: "absence", label: `Absence x ${governance.open_absences}`, tone: "warning" });
  if (governance.pending_promotion)
    chips.push({ key: "promotion", label: "Promotion", tone: "accent" });
  if (chips.length === 0) return <span className="text-muted-foreground text-xs">None</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {chips.map((chip) => (
        <Badge
          key={chip.key}
          variant="outline"
          className={cn("text-xs font-normal", toneSurfaceClass[chip.tone])}
        >
          {chip.label}
        </Badge>
      ))}
    </div>
  );
};

/** The next recurring 1-on-1 date and whether it is due; "Not set" without a schedule. */
const NextOneOnOne: React.FC<{ member: TeamMemberSummary }> = ({ member }) => {
  const plan = member.meetings.plan;
  if (!plan) return <span className="text-muted-foreground text-xs">Not set</span>;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="tabular-nums">{formatDateDDMMYYYY(plan.next_due_on)}</span>
      <Badge
        variant="outline"
        className={cn("text-xs font-normal", toneSurfaceClass[ONE_ON_ONE_STATUS_TONE[plan.status]])}
      >
        {ONE_ON_ONE_STATUS_LABEL[plan.status]}
      </Badge>
    </div>
  );
};

/** Three dots, one per EPR stage; the text is what screen readers announce. */
const EprStepper: React.FC<{ member: TeamMemberSummary }> = ({ member }) => {
  const doneCount = EPR_STEPS.filter((step) => eprStageDone(member.epr, step.stage)).length;
  return (
    <div className="flex items-center gap-1.5" title={`${member.epr.year} EPR`}>
      {EPR_STEPS.map((step) => (
        <span
          key={step.stage}
          aria-hidden="true"
          className={cn(
            "h-2.5 w-2.5 rounded-full border",
            eprStageDone(member.epr, step.stage)
              ? toneSurfaceClass.success
              : toneSurfaceClass.neutral
          )}
        />
      ))}
      <span className="sr-only">{`${doneCount} of ${EPR_STEPS.length} EPR stages done`}</span>
      <span aria-hidden="true" className="text-muted-foreground text-xs tabular-nums">
        {doneCount}/{EPR_STEPS.length}
      </span>
    </div>
  );
};

const TEAM_CARD: DataTableCardSpec = {
  title: "full_name",
  meta: ["leave_available", "epr", "next_one_on_one", "governance", "wage"],
  actions: "actions",
};

const buildColumns = (
  onLogMeeting: (member: TeamMemberSummary) => void,
  showWages: boolean
): AppColumnDef<TeamMemberSummary>[] => [
  {
    id: "full_name",
    size: 200,
    accessorKey: "full_name",
    header: "Employee",
    cell: ({ row }) => (
      <UserCell
        name={row.original.full_name}
        subtitle={[
          row.original.code,
          row.original.seniority_level
            ? (SENIORITY_LABELS[row.original.seniority_level] ?? row.original.email)
            : row.original.email,
        ]
          .filter(Boolean)
          .join(" · ")}
      />
    ),
  },
  {
    id: "seniority_level",
    size: 100,
    header: "Seniority",
    meta: { priority: 2 },
    cell: ({ row }) => {
      const level = row.original.seniority_level;
      return level ? (
        <Badge variant="outline" className={cn("text-xs font-normal", toneSurfaceClass.info)}>
          {SENIORITY_LABELS[level] ?? level}
        </Badge>
      ) : (
        <span className="text-muted-foreground text-xs">Unset</span>
      );
    },
  },
  {
    id: "leave_available",
    size: 90,
    header: "Leave",
    cell: ({ row }) => {
      const days = toDays(row.original.leave.available_days);
      return <span className="tabular-nums">{days === null ? "—" : `${days} d`}</span>;
    },
  },
  {
    id: "epr",
    size: 110,
    header: "EPR",
    cell: ({ row }) => <EprStepper member={row.original} />,
  },
  {
    id: "next_one_on_one",
    size: 160,
    header: "Next 1:1",
    cell: ({ row }) => <NextOneOnOne member={row.original} />,
  },
  {
    id: "governance",
    size: 120,
    header: "Governance",
    cell: ({ row }) => <GovernanceBadges member={row.original} />,
  },
  {
    id: "wage",
    size: 100,
    header: "Wage",
    cell: ({ row }) => {
      const text = formatWage(row.original.wage.gross_monthly);
      const reason = wageUnavailableReason(row.original.wage.status);
      if (text) {
        return (
          <span className="tabular-nums">
            {showWages ? (
              text
            ) : (
              <>
                <span aria-hidden="true">••••••</span>
                <span className="sr-only">Hidden</span>
              </>
            )}
          </span>
        );
      }
      return (
        <span className="text-muted-foreground tabular-nums" title={reason ?? undefined}>
          —{reason && <span className="sr-only"> {reason}</span>}
        </span>
      );
    },
  },
  {
    // Always visible (not the hover pill): logging a 1-on-1 is the leader's most common action here.
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    meta: { actionsDisplay: "column" },
    cell: ({ row }) => (
      <Button
        type="button"
        variant="outline"
        size="control-xs"
        className="whitespace-nowrap"
        aria-label={`Log meeting with ${row.original.full_name}`}
        onClick={(event) => {
          event.stopPropagation();
          onLogMeeting(row.original);
        }}
      >
        <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
        Log meeting
      </Button>
    ),
  },
];

/**
 * The TL's team: one row per scoreable member, with a read-only detail panel.
 * The roster is one request; opening a member reads the row already loaded.
 */
interface TeamTabProps {
  /** The owner's authoring surface only; an HBPR viewing someone else never gets it. */
  canManageRecurringMeetings?: boolean;
}

export const TeamTab: React.FC<TeamTabProps> = ({ canManageRecurringMeetings = true }) => {
  const queryClient = useQueryClient();
  // Only the id is kept: the panel reads the member from the latest roster, so a skip, a log or a
  // schedule change made from the panel shows at once instead of the row as it was when opened.
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [scheduleIds, setScheduleIds] = useState<number[] | null>(null);
  const [logFor, setLogFor] = useState<TeamMemberSummary | null>(null);
  const [skipFor, setSkipFor] = useState<TeamMemberSummary | null>(null);
  const [clearFor, setClearFor] = useState<TeamMemberSummary | null>(null);
  const [showWages, setShowWages] = useState(false);
  const teamQuery = useQuery({
    queryKey: ["tl-scorecard", "team-members", "self"],
    queryFn: async () => (await tlScorecardService.getTeamMembers()).data,
  });
  const columns = useMemo(() => buildColumns(setLogFor, showWages), [showWages]);
  const selected = teamQuery.data?.find((m) => m.id === selectedId) ?? null;

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["tl-scorecard", "team-members"] });
    void queryClient.invalidateQueries({ queryKey: ["tl-scorecard", "scorecard"] });
  };
  const notifyError = (error: unknown) => toast.error(errorMessage(error));
  const scheduleMutation = useMutation({
    mutationFn: tlScorecardService.setOneOnOnePlans,
    onSuccess: () => {
      toast.success("Recurring 1-on-1 saved");
      refresh();
    },
    onError: notifyError,
  });
  const clearMutation = useMutation({
    mutationFn: (id: number) => tlScorecardService.clearOneOnOnePlans([id]),
    onSuccess: () => {
      toast.success("Recurring 1-on-1 removed");
      setClearFor(null);
      refresh();
    },
    onError: notifyError,
  });
  const skipMutation = useMutation({
    mutationFn: (data: { employee: number; reason: string; all_due?: boolean }) =>
      tlScorecardService.skipOneOnOne(data),
    onSuccess: (response) => {
      const skipped = (response?.data as { skipped?: number } | undefined)?.skipped ?? 1;
      toast.success(skipped > 1 ? `${skipped} 1-on-1s skipped` : "1-on-1 skipped");
      refresh();
    },
    onError: notifyError,
  });
  const logMutation = useMutation({
    mutationFn: tlScorecardService.createMeeting,
    onSuccess: () => {
      toast.success("1-on-1 logged");
      refresh();
    },
    onError: notifyError,
  });

  if (teamQuery.isError) {
    return (
      <ErrorCard
        title="Couldn't load your team"
        message="Check your connection and try again."
        onRetry={() => void teamQuery.refetch()}
      />
    );
  }

  if (teamQuery.isLoading || !teamQuery.data) {
    return (
      <div aria-busy="true" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <span className="sr-only">Loading your team…</span>
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="bg-muted/40 h-24 animate-pulse rounded-lg border" />
        ))}
      </div>
    );
  }

  const members = teamQuery.data;
  if (members.length === 0) {
    return (
      <div className="space-y-6">
        <RecurringMeetings canManage={canManageRecurringMeetings} />
        <GlassCard animateOnMount={false} className="p-0">
          <EmptyState
            icon={Users}
            title="No team members yet"
            description="Team members appear here once they are assigned to your team."
            className="py-10"
          />
        </GlassCard>
      </div>
    );
  }

  const openPips = members.filter((m) => m.governance.open_pip).length;
  const openAbsences = members.reduce((sum, m) => sum + m.governance.open_absences, 0);
  const eprDone = members.filter((m) => m.epr.goal_setting_done).length;
  const finalDone = members.filter((m) => m.epr.final_review_done).length;
  const eprPct = Math.round((finalDone / Math.max(1, members.length)) * 100);
  const openGovernance = openPips + openAbsences;

  return (
    <div className="space-y-6">
      <SectionBand
        title="Team Snapshot"
        description="Direct reports, EPR cycle progress, and active governance items"
        actions={
          <Button
            type="button"
            variant="outline"
            size="control-xs"
            onClick={() => setScheduleIds(members.map((m) => m.id))}
          >
            <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
            Set recurring 1-on-1
          </Button>
        }
      >
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <MetricTile
            label="Direct reports"
            value={members.length}
            tone="info"
            icon={<Users className="h-3.5 w-3.5" aria-hidden="true" />}
            subtext="Active scoreable team"
          />
          <MetricTile
            label="EPR goal setting done"
            value={`${eprDone}/${members.length}`}
            tone="success"
            icon={<Target className="h-3.5 w-3.5" aria-hidden="true" />}
            subtext={`${finalDone}/${members.length} final reviews done`}
            trailing={
              <ProgressRing
                percent={eprPct}
                tone="success"
                label={`${eprPct}%`}
                ariaLabel="EPR final review progress"
              />
            }
          />
          <MetricTile
            label="Open governance"
            value={openGovernance}
            tone={openGovernance === 0 ? "success" : "warning"}
            icon={<ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />}
            subtext={`${openPips} PIPs · ${openAbsences} absences`}
          />
        </div>
      </SectionBand>

      <RecurringMeetings canManage={canManageRecurringMeetings} />

      <SectionBand
        divider
        title="Direct Reports Roster"
        description="Click a row to inspect leave, EPR, 1-on-1 cadence, and compensation"
        actions={
          <Button
            type="button"
            variant="outline"
            size="control-xs"
            aria-pressed={showWages}
            onClick={() => setShowWages((prev) => !prev)}
          >
            {showWages ? (
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Show wages
          </Button>
        }
      >
        <div className={cn(SCORECARD_CARD_CLASS, "overflow-hidden p-0")}>
          <DataTable
            columns={columns}
            data={members}
            searchColumn="full_name"
            searchPlaceholder="Search team members"
            getRowId={(row) => String(row.id)}
            onRowClick={(member) => setSelectedId(member.id)}
            mobileCard={TEAM_CARD}
            emptyMessage="No team members match your search."
          />
        </div>
      </SectionBand>

      <TeamMemberDetailPanel
        member={selected}
        onOpenChange={(open) => !open && setSelectedId(null)}
        onSchedule={(m) => setScheduleIds([m.id])}
        onLogOneOnOne={setLogFor}
        onSkipOneOnOne={setSkipFor}
        onClearSchedule={setClearFor}
      />

      {scheduleIds && (
        <OneOnOnePlanDialog
          open
          onOpenChange={(open) => !open && setScheduleIds(null)}
          members={members}
          initialIds={scheduleIds}
          onSave={async (data) => {
            await scheduleMutation.mutateAsync(data);
          }}
        />
      )}
      {logFor && (
        <LogMeetingDialog
          open
          onOpenChange={(open) => !open && setLogFor(null)}
          prefill={{
            counterparty: logFor.id,
            occurredOn: logFor.meetings.plan ? meetingPlanLogDate(logFor.meetings.plan) : undefined,
          }}
          onCreate={async (data) => {
            await logMutation.mutateAsync(data);
          }}
        />
      )}
      {skipFor && skipFor.meetings.plan && (
        <SkipOneOnOneDialog
          open
          onOpenChange={(open) => !open && setSkipFor(null)}
          employeeName={skipFor.full_name}
          dueOn={skipFor.meetings.plan.next_due_on}
          overdue={skipFor.meetings.plan.status === "overdue"}
          onSkip={async (reason, allDue) => {
            await skipMutation.mutateAsync({
              employee: skipFor.id,
              reason,
              ...(allDue ? { all_due: true } : {}),
            });
          }}
        />
      )}
      <ConfirmDialog
        open={clearFor !== null}
        onOpenChange={(open) => !open && setClearFor(null)}
        title="Remove recurring 1-on-1?"
        description={`${clearFor?.full_name ?? "This person"} will no longer have a recurring 1-on-1. Skips and logged 1-on-1s are kept.`}
        confirmLabel="Remove"
        variant="destructive"
        isConfirming={clearMutation.isPending}
        onConfirm={() => clearFor && clearMutation.mutate(clearFor.id)}
      />
    </div>
  );
};
