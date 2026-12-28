import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { RemoveSquadSchedule } from "./RemoveSquadSchedule";

const HEADING = "squad-schedule";

/** The squad schedule of a Line Manager without an HBPR; with one, the HBPR card holds it. */
export const SquadSchedule: React.FC = () => {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const openerRef = useDialogFocus(editing);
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
          <RemoveSquadSchedule />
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
    </section>
  );
};
