import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { History, Play, SkipForward } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { refreshScorecard } from "../../hooks/refreshScorecard";
import { useMeetingPlans } from "../../hooks/useMeetingPlans";
import { tlScorecardService } from "../../services/tlScorecardService";
import { StartMeetingDialog } from "../meetings/StartMeetingDialog";
import { errorMessage, isStale } from "../records/errorMessage";
import { SkipOneOnOneDialog } from "../team/SkipOneOnOneDialog";

/** Start a squad meeting, enter a past one, or skip the slot that is due. */
export const SquadMeetingActions: React.FC<{ canPlan: boolean }> = ({ canPlan }) => {
  const client = useQueryClient();
  const [starting, setStarting] = useState<"now" | "past" | null>(null);
  const [skipping, setSkipping] = useState(false);
  const openerRef = useDialogFocus(starting !== null || skipping);
  const plans = useMeetingPlans(canPlan);
  const plan = plans.data?.find((row) => row.meeting_type === "team_meeting");
  const due = plan?.status === "due" || plan?.status === "overdue" ? plan : null;
  const skip = useMutation({
    mutationFn: (data: { id: number; reason: string; allDue: boolean; dueOn: string }) =>
      tlScorecardService.skipMeetingPlan(data.id, data.reason, data.allDue, data.dueOn),
    onSuccess: () => {
      toast.success("Skipped");
      refreshScorecard(client, "records", "meeting-plans", "partnership", "scorecard");
    },
    onError: (error) => {
      toast.error(errorMessage(error));
      if (!isStale(error)) return;
      setSkipping(false);
      refreshScorecard(client, "records", "meeting-plans", "partnership", "scorecard");
    },
    meta: { silentError: true },
  });
  const open = (event: React.MouseEvent<HTMLButtonElement>, action: () => void) => {
    openerRef.current = event.currentTarget;
    action();
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        size="control"
        className="max-sm:w-full"
        onClick={(event) => open(event, () => setStarting("now"))}
      >
        <Play className="mr-1.5 h-4 w-4" aria-hidden="true" />
        Start squad meeting
      </Button>
      <Button
        type="button"
        variant="outline"
        size="control"
        className="max-sm:flex-1"
        onClick={(event) => open(event, () => setStarting("past"))}
      >
        <History className="mr-1.5 h-4 w-4" aria-hidden="true" />
        Enter a past meeting
      </Button>
      {due && (
        <Button
          type="button"
          variant="ghost"
          size="control"
          onClick={(event) => open(event, () => setSkipping(true))}
        >
          <SkipForward className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Skip with a reason
        </Button>
      )}
      {starting && (
        <StartMeetingDialog
          squad
          past={starting === "past"}
          onOpenChange={(next) => !next && setStarting(null)}
        />
      )}
      {skipping && due?.next_due_on && (
        <SkipOneOnOneDialog
          open
          onOpenChange={setSkipping}
          employeeName="All direct reports"
          dueOn={due.next_due_on}
          overdue={due.status === "overdue"}
          title="Skip this squad meeting"
          description={`Due ${formatDateDDMMYYYY(due.next_due_on)}. A skipped meeting moves the schedule on but does not count as held.`}
          submitLabel="Skip meeting"
          reasonPlaceholder="Why this meeting will not happen..."
          allDueLabel="Skip every overdue one"
          onSkip={async (reason, allDue) => {
            await skip.mutateAsync({ id: due.id, reason, allDue, dueOn: due.next_due_on! });
          }}
        />
      )}
    </div>
  );
};
