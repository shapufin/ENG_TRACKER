import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { touchTarget } from "@/components/ui/controlSurface";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { GlassCard } from "@/components/ui/GlassCard";
import { toneSurfaceClass } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { refreshScorecard } from "../../hooks/refreshScorecard";
import { useMeetingPlans } from "../../hooks/useMeetingPlans";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { MeetingPlan } from "../../types/tlScorecard";
import { SectionBand, SCORECARD_CARD_CLASS } from "../scorecard/primitives";
import { errorMessage } from "../records/errorMessage";
import { RecurringMeetingPlanDialog } from "./RecurringMeetingPlanDialog";
import {
  MEETING_PLAN_STATUS_LABEL,
  MEETING_PLAN_STATUS_TONE,
  meetingPlanKindLabel,
  meetingPlanMovedNote,
} from "./meetingPlanMeta";

/**
 * The Line Manager's recurring Manager meetings: change or remove the schedule. Logging and
 * skipping are in the list of what is due (`DueMeetings`). The squad's is on the Squad Meeting tab.
 */
export const RecurringMeetings: React.FC = () => {
  const queryClient = useQueryClient();
  const [planDialog, setPlanDialog] = useState<{ plan: MeetingPlan | null } | null>(null);
  const [removeFor, setRemoveFor] = useState<MeetingPlan | null>(null);

  const plansQuery = useMeetingPlans();

  const refresh = () => refreshScorecard(queryClient, "meeting-plans", "records", "scorecard");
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
  const plans = (plansQuery.data ?? []).filter((plan) => plan.meeting_type === "tl_sync");

  const addButton = (
    <Button
      type="button"
      variant="outline"
      size="control-xs"
      className={touchTarget}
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
            description="Add a Manager meeting and how often it should happen."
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
                    Paused: the Manager is no longer active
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
                {!inactive && (
                  <Button
                    type="button"
                    variant="outline"
                    size="control-xs"
                    className={touchTarget}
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
                  className={touchTarget}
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
      description="Manager meetings you hold on a schedule."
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
