import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, NotebookPen, Pencil, Plus, SkipForward, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { GlassCard } from "@/components/ui/GlassCard";
import { toneSurfaceClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { MeetingPlan } from "../../types/tlScorecard";
import { SectionBand, SCORECARD_CARD_CLASS } from "../scorecard/primitives";
import { LogMeetingDialog } from "../LogMeetingDialog";
import { errorMessage } from "../records/errorMessage";
import { SkipOneOnOneDialog } from "./SkipOneOnOneDialog";
import { RecurringMeetingPlanDialog } from "./RecurringMeetingPlanDialog";
import {
  MEETING_PLAN_STATUS_LABEL,
  MEETING_PLAN_STATUS_TONE,
  canSkipMeetingPlan,
  meetingPlanKindLabel,
  meetingPlanLogDate,
  meetingPlanMovedNote,
} from "./meetingPlanMeta";

interface RecurringMeetingsProps {
  /** The owner's authoring surface only; an HBPR viewing someone else never gets it. */
  canManage?: boolean;
  /** Beside a list of what is due, which already has its own log and skip. */
  scheduleOnly?: boolean;
}

/**
 * The Line Manager's recurring squad and Manager meetings: next slot, log, skip,
 * edit the schedule or remove it. A plan only schedules; nothing is logged for them.
 */
export const RecurringMeetings: React.FC<RecurringMeetingsProps> = ({
  canManage = true,
  scheduleOnly = false,
}) => {
  const queryClient = useQueryClient();
  const [planDialog, setPlanDialog] = useState<{ plan: MeetingPlan | null } | null>(null);
  const [skipFor, setSkipFor] = useState<MeetingPlan | null>(null);
  const [removeFor, setRemoveFor] = useState<MeetingPlan | null>(null);
  const [logFor, setLogFor] = useState<MeetingPlan | null>(null);

  const plansQuery = useQuery({
    queryKey: ["tl-scorecard", "meeting-plans"],
    queryFn: async () => (await tlScorecardService.listMeetingPlans()).data,
    enabled: canManage,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["tl-scorecard", "meeting-plans"] });
    void queryClient.invalidateQueries({ queryKey: ["tl-scorecard", "records"] });
    void queryClient.invalidateQueries({ queryKey: ["tl-scorecard", "scorecard"] });
  };
  const notifyError = (error: unknown) => toast.error(errorMessage(error));

  const saveMutation = useMutation({
    mutationFn: tlScorecardService.saveMeetingPlan,
    onSuccess: () => {
      toast.success("Recurring meeting saved");
      refresh();
    },
    onError: notifyError,
  });
  const removeMutation = useMutation({
    mutationFn: tlScorecardService.removeMeetingPlan,
    onSuccess: () => {
      toast.success("Recurring meeting removed");
      setRemoveFor(null);
      refresh();
    },
    onError: notifyError,
  });
  const skipMutation = useMutation({
    mutationFn: ({ id, reason, allDue }: { id: number; reason: string; allDue: boolean }) =>
      allDue
        ? tlScorecardService.skipMeetingPlan(id, reason, true)
        : tlScorecardService.skipMeetingPlan(id, reason),
    onSuccess: () => {
      toast.success("Meeting skipped");
      refresh();
    },
    onError: notifyError,
  });
  const logMutation = useMutation({
    mutationFn: tlScorecardService.createMeeting,
    onSuccess: () => {
      toast.success("Meeting logged");
      refresh();
    },
    onError: notifyError,
  });

  if (!canManage) return null;

  const plans = plansQuery.data ?? [];

  const addButton = (
    <Button
      type="button"
      variant="outline"
      size="control-xs"
      onClick={() => setPlanDialog({ plan: null })}
    >
      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
      Add meeting
    </Button>
  );

  const renderBody = () => {
    if (plansQuery.isLoading) {
      return (
        <div aria-busy="true" className="space-y-2">
          <span className="sr-only">Loading recurring meetings…</span>
          {Array.from({ length: 2 }).map((_, index) => (
            <div key={index} className="bg-muted/40 h-14 animate-pulse rounded-lg border" />
          ))}
        </div>
      );
    }
    if (plansQuery.isError) {
      return (
        <ErrorCard
          title="Couldn't load recurring meetings"
          message="Check your connection and try again."
          onRetry={() => void plansQuery.refetch()}
        />
      );
    }
    if (plans.length === 0) {
      return (
        <GlassCard animateOnMount={false} className="p-0">
          <EmptyState
            icon={CalendarClock}
            title="No recurring meetings yet"
            description="Add a squad or Manager meeting and how often it should happen."
            action={addButton}
            className="py-8"
          />
        </GlassCard>
      );
    }
    return (
      <div className={cn(SCORECARD_CARD_CLASS, "divide-y p-0")}>
        {plans.map((plan) => {
          const inactive = plan.status === "inactive";
          const moved = meetingPlanMovedNote(plan);
          return (
            <div
              key={plan.id}
              data-testid={`meeting-plan-${plan.id}`}
              className="flex flex-wrap items-start justify-between gap-2 p-3 sm:items-center"
            >
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-medium">
                  {meetingPlanKindLabel(plan)}
                  <span className="text-muted-foreground font-normal"> · {plan.with_name}</span>
                </p>
                <p className="text-muted-foreground text-xs">{plan.cadence_display}</p>
                {plan.status === "inactive" ? (
                  <p className="text-muted-foreground text-xs">
                    Paused: the team is archived or the Manager is no longer active
                  </p>
                ) : (
                  plan.next_due_on && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs tabular-nums">
                        {formatDateDDMMYYYY(plan.next_due_on)}
                      </span>
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-xs font-normal",
                          toneSurfaceClass[MEETING_PLAN_STATUS_TONE[plan.status]]
                        )}
                      >
                        {MEETING_PLAN_STATUS_LABEL[plan.status]}
                      </Badge>
                    </div>
                  )
                )}
                {moved && <p className="text-muted-foreground text-xs">{moved}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {!inactive && !scheduleOnly && (
                  <>
                    <Button
                      type="button"
                      variant={
                        plan.status === "due" || plan.status === "overdue" ? "default" : "outline"
                      }
                      size="control-xs"
                      aria-label={`Log ${meetingPlanKindLabel(plan).toLowerCase()} with ${plan.with_name}`}
                      onClick={() => setLogFor(plan)}
                    >
                      <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
                      Log
                    </Button>
                    {canSkipMeetingPlan(plan) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="control-xs"
                        aria-label={`Skip ${meetingPlanKindLabel(plan).toLowerCase()} with ${plan.with_name}`}
                        onClick={() => setSkipFor(plan)}
                      >
                        <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                        Skip
                      </Button>
                    )}
                  </>
                )}
                {!inactive && (
                  <Button
                    type="button"
                    variant="outline"
                    size="control-xs"
                    aria-label={`Edit ${meetingPlanKindLabel(plan).toLowerCase()} with ${plan.with_name}`}
                    onClick={() => setPlanDialog({ plan })}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="control-xs"
                  aria-label={`Remove ${meetingPlanKindLabel(plan).toLowerCase()} with ${plan.with_name}`}
                  onClick={() => setRemoveFor(plan)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Remove
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <SectionBand
      title="Recurring meetings"
      description="Squad and Manager meetings you hold on a schedule."
      actions={plans.length > 0 ? addButton : undefined}
    >
      {renderBody()}

      {planDialog && (
        <RecurringMeetingPlanDialog
          key={planDialog.plan?.id ?? "create"}
          open
          onOpenChange={(open) => !open && setPlanDialog(null)}
          plan={planDialog.plan}
          plans={plans}
          onSave={async (data) => {
            await saveMutation.mutateAsync(data);
          }}
        />
      )}
      {skipFor && (
        <SkipOneOnOneDialog
          open
          onOpenChange={(open) => !open && setSkipFor(null)}
          employeeName={skipFor.with_name}
          dueOn={skipFor.next_due_on ?? ""}
          overdue={skipFor.status === "overdue"}
          allDueLabel="Skip every overdue one"
          title="Skip this meeting"
          description={`${skipFor.with_name}, due ${formatDateDDMMYYYY(skipFor.next_due_on)}. A skipped meeting moves the schedule on but does not count as held.`}
          submitLabel="Skip meeting"
          reasonPlaceholder="Why this meeting will not happen..."
          onSkip={async (reason, allDue) => {
            await skipMutation.mutateAsync({ id: skipFor.id, reason, allDue });
          }}
        />
      )}
      {logFor && (
        <LogMeetingDialog
          open
          onOpenChange={(open) => !open && setLogFor(null)}
          prefill={{
            meetingType: logFor.meeting_type,
            counterparty:
              logFor.meeting_type === "tl_sync" ? (logFor.counterparty ?? undefined) : undefined,
            team: logFor.meeting_type === "team_meeting" ? (logFor.team ?? undefined) : undefined,
            occurredOn: meetingPlanLogDate(logFor),
          }}
          onCreate={async (data) => {
            await logMutation.mutateAsync(data);
          }}
        />
      )}
      <ConfirmDialog
        open={removeFor !== null}
        onOpenChange={(open) => !open && setRemoveFor(null)}
        title="Remove recurring meeting?"
        description={`${removeFor?.with_name ?? "This meeting"} will no longer repeat. Logged meetings and skips are kept.`}
        confirmLabel="Remove"
        variant="destructive"
        isConfirming={removeMutation.isPending}
        onConfirm={() => removeFor && removeMutation.mutate(removeFor.id)}
      />
    </SectionBand>
  );
};
