import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Users } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { GlassCard } from "@/components/ui/GlassCard";
import { refreshAfterMeeting, refreshScorecard } from "../../hooks/refreshScorecard";
import { useOneOnOneSchedule } from "../../hooks/useOneOnOneSchedule";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { TeamMemberSummary } from "../../types/tlScorecard";
import { LogMeetingDialog } from "../LogMeetingDialog";
import { StartMeetingDialog } from "../meetings/StartMeetingDialog";
import { meetingPlanLogDate } from "./meetingPlanMeta";
import { errorMessage, isStale } from "../records/errorMessage";
import { OneOnOnePlanDialog } from "./OneOnOnePlanDialog";
import { SkipOneOnOneDialog } from "./SkipOneOnOneDialog";
import { TeamMemberDetailPanel } from "./TeamMemberDetailPanel";
import { TeamRoster } from "./TeamRoster";
import { TeamSnapshot } from "./TeamSnapshot";

/**
 * The TL's team: one row per scoreable member, with a read-only detail panel.
 * The roster is one request; opening a member reads the row already loaded.
 */
interface TeamTabProps {
  /** A Line Manager holds a 1-on-1 on its own page. Other leaders log it with the form. */
  canHold: boolean;
}

export const TeamTab: React.FC<TeamTabProps> = ({ canHold }) => {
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
  const selected = teamQuery.data?.find((m) => m.id === selectedId) ?? null;

  const notifyError = (error: unknown) => toast.error(errorMessage(error));
  const { save: scheduleMutation, remove: clearMutation } = useOneOnOneSchedule();
  const skipMutation = useMutation({
    mutationFn: (data: Parameters<typeof tlScorecardService.skipOneOnOne>[0]) =>
      tlScorecardService.skipOneOnOne(data),
    onSuccess: (response) => {
      const skipped = (response?.data as { skipped?: number } | undefined)?.skipped ?? 1;
      toast.success(skipped > 1 ? `${skipped} 1-on-1s skipped` : "1-on-1 skipped");
      refreshScorecard(queryClient, "team-members", "scorecard");
    },
    onError: (error) => {
      notifyError(error);
      if (!isStale(error)) return;
      setSkipFor(null);
      refreshScorecard(queryClient, "team-members");
    },
  });
  const logMutation = useMutation({
    mutationFn: tlScorecardService.createMeeting,
    onSuccess: () => {
      toast.success("1-on-1 logged");
      refreshAfterMeeting(queryClient);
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

  return (
    <div className="space-y-6">
      <TeamSnapshot members={members} />

      <TeamRoster
        members={members}
        canHold={canHold}
        onOpenMember={(member) => setSelectedId(member.id)}
        onLogMeeting={setLogFor}
        onSchedule={() => setScheduleIds(members.map((m) => m.id))}
      />

      <TeamMemberDetailPanel
        member={selected}
        onOpenChange={(open) => !open && setSelectedId(null)}
        onSchedule={(m) => setScheduleIds([m.id])}
        onLogOneOnOne={setLogFor}
        logLabel={canHold ? "Start 1-on-1" : "Log 1-on-1"}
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
      {logFor && canHold && (
        <StartMeetingDialog person={logFor.id} onOpenChange={(open) => !open && setLogFor(null)} />
      )}
      {logFor && !canHold && (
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
              due_on: skipFor.meetings.plan!.next_due_on,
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
        onConfirm={() =>
          clearFor && clearMutation.mutate(clearFor.id, { onSuccess: () => setClearFor(null) })
        }
      />
    </div>
  );
};
