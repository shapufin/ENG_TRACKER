import React, { useId } from "react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/Chip";
import { touchTarget } from "@/components/ui/controlSurface";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";
import type { ActionItemsState, ReviewDraft } from "../../hooks/useActionItems";
import type { ActionItem, ReviewOutcome } from "../../types/meetings";

const OUTCOMES: { value: ReviewOutcome; label: string }[] = [
  { value: "done", label: "Done" },
  { value: "still_open", label: "Still open" },
  { value: "dropped", label: "Dropped" },
];

const labelOf = (outcome: ReviewOutcome) => OUTCOMES.find(({ value }) => value === outcome)!.label;

interface TaskReviewProps {
  item: ActionItem;
  number: number;
  draft?: ReviewDraft;
  actions: ActionItemsState["rowActions"];
  readOnly: boolean;
}

/** The check of a task carried over from an earlier meeting. */
export const TaskReview: React.FC<TaskReviewProps> = ({
  item,
  number,
  draft,
  actions,
  readOnly,
}) => {
  const id = useId();
  const saved = item.review!;
  const chosen = draft?.outcome ?? (saved.outcome === "pending" ? null : saved.outcome);
  const needsReason = chosen !== null && chosen !== "done";
  const reason = draft?.reason ?? saved.reason;

  return (
    <div className="space-y-2" data-task-check={item.id}>
      {!!item.history?.length && (
        <ul className="text-muted-foreground space-y-0.5 text-xs">
          {item.history.map((entry) => (
            <li key={entry.date} className="break-words">
              {formatDateDDMMYYYY(entry.date)}: {labelOf(entry.outcome)}
              {entry.reason && `. ${entry.reason}`}
            </li>
          ))}
        </ul>
      )}
      {readOnly ? (
        chosen && (
          <p className="text-xs break-words">
            {labelOf(chosen)}
            {saved.reason && `. ${saved.reason}`}
          </p>
        )
      ) : (
        <>
          <div
            role="group"
            aria-label={`Check of task ${number}`}
            className="flex flex-wrap items-center gap-2"
          >
            <span className="text-muted-foreground text-xs">
              {saved.outcome === "pending" ? "Check before sharing:" : "Checked:"}
            </span>
            {OUTCOMES.map(({ value, label }) => (
              <Chip
                key={value}
                pressed={chosen === value}
                className={cn("h-[var(--control-h)]", touchTarget)}
                onClick={() => void actions.review(item.id, value, reason)}
              >
                <span>{label}</span>
              </Chip>
            ))}
          </div>
          {needsReason && (
            <div className="space-y-1.5">
              <Label htmlFor={id} className="text-muted-foreground">
                Why is task {number} {chosen === "dropped" ? "dropped" : "not done"}?
              </Label>
              <Textarea
                id={id}
                rows={1}
                maxLength={500}
                value={reason}
                onChange={(event) =>
                  actions.draftReview(item.id, { outcome: chosen, reason: event.target.value })
                }
                className={cn("field-sizing-content min-h-9 resize-none py-1.5", touchTarget)}
              />
              {draft && (
                <Button
                  type="button"
                  variant="outline"
                  size="control-sm"
                  className={touchTarget}
                  disabled={!reason.trim()}
                  onClick={() => void actions.review(item.id, chosen, reason)}
                >
                  Save reason
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
