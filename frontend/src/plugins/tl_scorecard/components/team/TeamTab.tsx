import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { NotebookPen, Repeat, ShieldAlert, Target, UserMinus, Users } from "lucide-react";
import { UserCell } from "@/components/admin/UserCell";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import type { DataTableCardSpec } from "@/components/ui/DataTableCards";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { GlassCard } from "@/components/ui/GlassCard";
import { Badge } from "@/components/ui/badge";
import { StatCard } from "@/components/ui/StatCard";
import { toneSurfaceClass } from "@/components/ui/tone";
import type { AppColumnDef } from "@/components/ui/tableTypes";
import { toDays } from "@/pages/admin/hooks/leaveBalanceFilters";
import { cn } from "@/lib/utils";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { TeamMemberSummary } from "../../types/tlScorecard";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { LogMeetingDialog } from "../LogMeetingDialog";
import { errorMessage } from "../records/errorMessage";
import { OneOnOnePlanDialog } from "./OneOnOnePlanDialog";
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
  onLogMeeting: (member: TeamMemberSummary) => void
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
      if (text) return <span className="font-mono tabular-nums">{text}</span>;
      return (
        <span className="text-muted-foreground font-mono" title={reason ?? undefined}>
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
        size="control-sm"
        className="whitespace-nowrap"
        aria-label={`Log meeting with ${row.original.full_name}`}
        onClick={(event) => {
          event.stopPropagation();
          onLogMeeting(row.original);
        }}
      >
        <NotebookPen className="mr-1.5 h-4 w-4" aria-hidden="true" />
        Log meeting
      </Button>
    ),
  },
];

/**
 * The TL's team: one row per scoreable member, with a read-only detail panel.
 * The roster is one request; opening a member reads the row already loaded.
 */
export const TeamTab: React.FC = () => {
  const queryClient = useQueryClient();
  // Only the id is kept: the panel reads the member from the latest roster, so a skip, a log or a
  // schedule change made from the panel shows at once instead of the row as it was when opened.
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [scheduleIds, setScheduleIds] = useState<number[] | null>(null);
  const [logFor, setLogFor] = useState<TeamMemberSummary | null>(null);
  const [skipFor, setSkipFor] = useState<TeamMemberSummary | null>(null);
  const [clearFor, setClearFor] = useState<TeamMemberSummary | null>(null);
  const teamQuery = useQuery({
    queryKey: ["tl-scorecard", "team-members", "self"],
    queryFn: async () => (await tlScorecardService.getTeamMembers()).data,
  });
  const columns = useMemo(() => buildColumns(setLogFor), []);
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
      <GlassCard animateOnMount={false} className="p-0">
        <EmptyState
          icon={Users}
          title="No team members yet"
          description="Team members appear here once they are assigned to your team."
          className="py-10"
        />
      </GlassCard>
    );
  }

  const openPips = members.filter((m) => m.governance.open_pip).length;
  const openAbsences = members.reduce((sum, m) => sum + m.governance.open_absences, 0);
  const eprDone = members.filter((m) => m.epr.goal_setting_done).length;

  return (
    <div className="space-y-6">
      <section aria-labelledby="scorecard-team-snapshot" className="space-y-3">
        <h2 id="scorecard-team-snapshot" className="text-base font-semibold">
          Team Snapshot
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Members" value={members.length} icon={Users} iconTone="info" />
          <StatCard label="Open PIPs" value={openPips} icon={ShieldAlert} iconTone="danger" />
          <StatCard
            label="Open absences"
            value={openAbsences}
            icon={UserMinus}
            iconTone="warning"
          />
          <StatCard
            label="EPR goal setting done"
            value={`${eprDone}/${members.length}`}
            icon={Target}
            iconTone="success"
          />
        </div>
      </section>

      <GlassCard animateOnMount={false} className="min-w-0 overflow-hidden p-0">
        <h2 className="border-border border-b px-4 py-3 text-sm font-semibold">
          Direct Reports Roster
        </h2>
        <DataTable
          embedded
          toolbarActions={
            <Button
              type="button"
              size="control"
              onClick={() => setScheduleIds(members.map((m) => m.id))}
            >
              <Repeat className="mr-2 h-4 w-4" aria-hidden="true" />
              Set recurring 1-on-1
            </Button>
          }
          columns={columns}
          data={members}
          searchColumn="full_name"
          searchPlaceholder="Search team members"
          getRowId={(row) => String(row.id)}
          onRowClick={(member) => setSelectedId(member.id)}
          mobileCard={TEAM_CARD}
          emptyMessage="No team members match your search."
        />
      </GlassCard>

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
            occurredOn: logFor.meetings.plan?.next_due_on,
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
