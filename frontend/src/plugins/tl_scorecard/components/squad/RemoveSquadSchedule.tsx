import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { touchTarget } from "@/components/ui/controlSurface";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { refreshScorecard } from "../../hooks/refreshScorecard";
import { useMeetingPlans } from "../../hooks/useMeetingPlans";
import { tlScorecardService } from "../../services/tlScorecardService";
import { errorMessage } from "../records/errorMessage";

/** Removes the Line Manager's own squad schedule, with or without an HBPR. Nothing without one. */
export const RemoveSquadSchedule: React.FC<{ size?: "control-xs" | "control-sm" }> = ({
  size = "control-sm",
}) => {
  const client = useQueryClient();
  const [removing, setRemoving] = useState(false);
  const openerRef = useDialogFocus(removing);
  const plan = useMeetingPlans().data?.find((row) => row.meeting_type === "team_meeting");
  const remove = useMutation({
    mutationFn: tlScorecardService.removeMeetingPlan,
    onSuccess: () => {
      toast.success("Schedule removed");
      setRemoving(false);
      refreshScorecard(client, "meeting-plans", "records", "scorecard", "partnership");
    },
    onError: (error) => toast.error(errorMessage(error)),
    meta: { silentError: true },
  });

  if (!plan) return null;
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={size}
        className={touchTarget}
        onClick={(event) => {
          openerRef.current = event.currentTarget;
          setRemoving(true);
        }}
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        Remove schedule
      </Button>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title="Remove squad schedule?"
        description="No next squad meeting will be due. Meetings already held and skips are kept."
        confirmLabel="Remove"
        variant="destructive"
        isConfirming={remove.isPending}
        onConfirm={() => remove.mutate(plan.id)}
      />
    </>
  );
};
