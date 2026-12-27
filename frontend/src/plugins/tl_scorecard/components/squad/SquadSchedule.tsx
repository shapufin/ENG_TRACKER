import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { touchTarget } from "@/components/ui/controlSurface";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import { refreshScorecard } from "../../hooks/refreshScorecard";
import { useMeetingPlans } from "../../hooks/useMeetingPlans";
import { tlScorecardService } from "../../services/tlScorecardService";
import { LoadingBlock } from "../LoadingBlock";
import { errorMessage } from "../records/errorMessage";
import { SCORECARD_CARD_CLASS } from "../scorecard/primitives";
import { RecurringMeetingPlanDialog } from "../team/RecurringMeetingPlanDialog";

const HEADING = "squad-schedule";

/** The squad schedule of a Line Manager without an HBPR; with one, the HBPR card holds it. */
export const SquadSchedule: React.FC = () => {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const openerRef = useDialogFocus(editing || removing);
  const plans = useMeetingPlans();
  const plan = plans.data?.find((row) => row.meeting_type === "team_meeting") ?? null;
  const save = useMutation({
    mutationFn: tlScorecardService.saveMeetingPlan,
    onSuccess: () => {
      toast.success("Schedule saved");
      refreshScorecard(client, "meeting-plans", "records", "scorecard");
    },
    onError: (error) => toast.error(errorMessage(error)),
    meta: { silentError: true },
  });

  const remove = useMutation({
    mutationFn: tlScorecardService.removeMeetingPlan,
    onSuccess: () => {
      toast.success("Schedule removed");
      setRemoving(false);
      refreshScorecard(client, "meeting-plans", "records", "scorecard");
    },
    onError: (error) => toast.error(errorMessage(error)),
    meta: { silentError: true },
  });

  const renderBody = () => {
    if (plans.isError) {
      return (
        <ErrorCard title="Could not load the squad schedule" onRetry={() => void plans.refetch()} />
      );
    }
    if (!plans.data) return <LoadingBlock label="Loading the squad schedule…" className="h-16" />;
    return (
      <div
        className={cn(
          SCORECARD_CARD_CLASS,
          "flex flex-wrap items-center justify-between gap-3 p-4"
        )}
      >
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium">{plan ? plan.cadence_display : "No schedule yet"}</p>
          <p className="text-muted-foreground text-xs">
            {!plan ? (
              "Set how often you meet your direct reports to see when the next one is due."
            ) : plan.status === "inactive" ? (
              "Paused: you have no direct report"
            ) : (
              <>
                Next meeting{" "}
                <span className="tabular-nums">
                  {plan.next_due_on && formatDateDDMMYYYY(plan.next_due_on)}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="control-sm"
            className={touchTarget}
            onClick={(event) => {
              openerRef.current = event.currentTarget;
              setEditing(true);
            }}
          >
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            {plan ? "Change schedule" : "Set schedule"}
          </Button>
          {plan && (
            <Button
              type="button"
              variant="outline"
              size="control-sm"
              className={touchTarget}
              onClick={(event) => {
                openerRef.current = event.currentTarget;
                setRemoving(true);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Remove schedule
            </Button>
          )}
        </div>
      </div>
    );
  };

  return (
    <section aria-labelledby={HEADING} className="space-y-3">
      <h2 id={HEADING} className="text-base font-semibold tracking-tight">
        Squad schedule
      </h2>
      {renderBody()}
      {editing && (
        <RecurringMeetingPlanDialog
          squad
          open
          onOpenChange={setEditing}
          plan={plan}
          plans={plan ? [plan] : []}
          onSave={async (data) => {
            await save.mutateAsync(data);
          }}
        />
      )}
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title="Remove squad schedule?"
        description="No next squad meeting will be due. Meetings already held and skips are kept."
        confirmLabel="Remove"
        variant="destructive"
        isConfirming={remove.isPending}
        onConfirm={() => plan && remove.mutate(plan.id)}
      />
    </section>
  );
};
