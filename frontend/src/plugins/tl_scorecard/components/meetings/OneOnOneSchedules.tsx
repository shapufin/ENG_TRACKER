import React, { useState } from "react";
import { Pencil, Repeat, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { touchTarget, touchTargetIcon } from "@/components/ui/controlSurface";
import { cn } from "@/lib/utils";
import { useOneOnOneSchedule } from "../../hooks/useOneOnOneSchedule";
import type { TeamMemberSummary } from "../../types/tlScorecard";
import { SCORECARD_CARD_CLASS, SectionBand } from "../scorecard/primitives";
import { OneOnOnePlanDialog } from "../team/OneOnOnePlanDialog";

/** How often each person's 1-on-1 repeats. Due dates and skipping are in the list above. */
export const OneOnOneSchedules: React.FC<{ members: TeamMemberSummary[] }> = ({ members }) => {
  const [editing, setEditing] = useState<number[] | null>(null);
  const [removing, setRemoving] = useState<TeamMemberSummary | null>(null);
  const { save, remove } = useOneOnOneSchedule();

  return (
    <SectionBand
      title="1-on-1 schedules"
      description="How often you meet each person of your team."
      actions={
        <Button
          type="button"
          variant="outline"
          size="control-xs"
          className={touchTarget}
          onClick={() => setEditing(members.map((member) => member.id))}
        >
          <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
          Set for everyone
        </Button>
      }
    >
      <ul className={cn(SCORECARD_CARD_CLASS, "divide-line-subtle divide-y p-0")}>
        {members.map((member) => (
          <li key={member.id} className="flex items-center gap-2 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{member.full_name}</p>
              <p className="text-muted-foreground text-xs">
                {member.meetings.plan?.cadence_display ?? "No schedule"}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="control-xs"
              className={touchTarget}
              aria-label={`Change the 1-on-1 schedule of ${member.full_name}`}
              onClick={() => setEditing([member.id])}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              {member.meetings.plan ? "Change" : "Set"}
            </Button>
            {member.meetings.plan && (
              <Button
                type="button"
                variant="ghost"
                size="control-icon-xs"
                className={touchTargetIcon}
                aria-label={`Remove the 1-on-1 schedule of ${member.full_name}`}
                onClick={() => setRemoving(member)}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {editing && (
        <OneOnOnePlanDialog
          open
          onOpenChange={(open) => !open && setEditing(null)}
          members={members}
          initialIds={editing}
          onSave={async (data) => {
            await save.mutateAsync(data);
          }}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remove recurring 1-on-1?"
        description={`${removing?.full_name ?? "This person"} will no longer have a recurring 1-on-1. Meetings and skips are kept.`}
        confirmLabel="Remove"
        variant="destructive"
        isConfirming={remove.isPending}
        onConfirm={() =>
          removing && remove.mutate(removing.id, { onSuccess: () => setRemoving(null) })
        }
      />
    </SectionBand>
  );
};
