import React, { memo, useCallback, useId, useRef, useState } from "react";
import { CheckCircle2, CornerDownRight, Flag, Plus, RotateCcw, Trash2 } from "lucide-react";
import { actionFacts } from "@/components/meetings/minutesFacts";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/Chip";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { touchTarget, touchTargetIcon } from "@/components/ui/controlSurface";
import { Label } from "@/components/ui/label";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { NEW_ITEM, type ActionItemsState } from "../../hooks/useActionItems";
import { useDialogFocus } from "../../hooks/useDialogFocus";
import type { ActionItem, LiveMeeting } from "../../types/meetings";
import { ErrorText, OptionalDate } from "./fields";
import { TaskReview } from "./TaskReview";
import { unchecked } from "./taskCheck";

interface ActionItemsProps {
  meeting: LiveMeeting;
  state: ActionItemsState;
  /** Who can do it: the author first. */
  owners: { id: number; name: string }[];
  /** Who sees the flag, said once above the list. */
  flagHint: string;
}

const NOBODY = "none";
const STATUSES = [
  { value: "open", label: "To do" },
  { value: "ongoing", label: "In progress" },
] as const;

interface ItemRowProps extends Pick<ActionItemsProps, "owners"> {
  item: ActionItem;
  number: number;
  /** The words in the box, perhaps not saved yet. */
  text: string;
  error?: string;
  /** A review of a carried task that is not saved yet. */
  draft?: ActionItemsState["reviews"][number];
  actions: ActionItemsState["rowActions"];
  meetingId: number;
  readOnly: boolean;
  onDelete: (button: HTMLElement, id: number, text: string) => void;
}

/** Drawn again only when its own action changes: every key in the minutes draws the page. */
const ItemRow = memo(function ItemRow({
  item,
  number,
  text,
  error,
  draft,
  owners,
  actions,
  meetingId,
  readOnly,
  onDelete,
}: ItemRowProps) {
  const id = useId();
  const closed = item.status === "closed";
  const fixed = closed || readOnly;
  const carried = item.opened_in !== meetingId && item.opened_on;
  // Somebody who has left the squad is still the owner on record.
  const listed =
    item.owner === null || owners.some((owner) => owner.id === item.owner)
      ? owners
      : [...owners, { id: item.owner, name: item.owner_name ?? "Former member" }];

  return (
    <li className="flex gap-3 py-4 first:pt-0">
      <span
        aria-hidden="true"
        className="text-muted-foreground w-5 shrink-0 pt-2 text-right font-mono text-xs tabular-nums"
      >
        {number}
      </span>
      <div className="min-w-0 flex-1 space-y-2.5">
        {fixed ? (
          <p
            className={cn(
              "pt-1.5 text-sm break-words whitespace-pre-wrap",
              closed && "text-muted-foreground"
            )}
          >
            {item.text}
          </p>
        ) : (
          <Textarea
            aria-label={`Task ${number}`}
            rows={1}
            value={text}
            onChange={(event) => actions.setText(item.id, event.target.value)}
            onBlur={() => void actions.saveText(item.id)}
            className={cn("field-sizing-content min-h-9 resize-none py-1.5", touchTarget)}
          />
        )}
        {carried && (
          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" />
            Carried over from {formatDateDDMMYYYY(item.opened_on)}
          </p>
        )}
        {item.review && (
          <TaskReview
            item={item}
            number={number}
            draft={draft}
            actions={actions}
            readOnly={readOnly}
          />
        )}
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2.5">
          {!fixed && (
            <>
              <div className="w-full min-w-0 space-y-1.5 sm:w-52">
                <Label htmlFor={`${id}-owner`} className="text-muted-foreground">
                  Who will do it?
                </Label>
                <Select
                  value={item.owner === null ? NOBODY : String(item.owner)}
                  onValueChange={(value) =>
                    void actions.update(item.id, { owner: value === NOBODY ? null : Number(value) })
                  }
                >
                  <SelectTrigger id={`${id}-owner`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NOBODY}>Unassigned</SelectItem>
                    {listed.map((owner) => (
                      <SelectItem key={owner.id} value={String(owner.id)}>
                        {owner.id === owners[0].id ? `You (${owner.name})` : owner.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="w-full min-w-0 sm:w-44">
                <OptionalDate
                  id={`${id}-due`}
                  label="Due date"
                  labelClassName="text-muted-foreground text-xs"
                  value={item.due_date}
                  onChange={(due_date) => void actions.update(item.id, { due_date })}
                />
              </div>
              {/* Until a carried task is checked, the check is the only question about it. */}
              {(!unchecked(item) || draft?.outcome === "still_open") && (
                <SegmentedSwitch
                  ariaLabel={`Status of task ${number}`}
                  options={STATUSES}
                  value={item.status as "open" | "ongoing"}
                  onChange={(status) => void actions.update(item.id, { status })}
                />
              )}
              <Chip
                pressed={item.escalate}
                className={cn("h-[var(--control-h)]", touchTarget)}
                onClick={() => void actions.update(item.id, { escalate: !item.escalate })}
              >
                <Flag
                  className={cn("h-3.5 w-3.5", item.escalate && "fill-current")}
                  aria-hidden="true"
                />
                <span>Flag for PM</span>
              </Chip>
            </>
          )}
          {!closed && readOnly && (
            <p className="text-muted-foreground text-xs">
              {actionFacts({
                owner: item.owner_name,
                due_date: item.due_date,
                status: STATUSES.find(({ value }) => value === item.status)!.label,
              }).join(" · ")}
              {item.escalate && " · Flagged for PM"}
            </p>
          )}
          {closed && item.review?.outcome !== "dropped" && (
            <span className="text-tone-success-text inline-flex items-center gap-1.5 text-xs font-medium">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Done{item.closed_on ? ` ${formatDateDDMMYYYY(item.closed_on)}` : ""}
              {item.owner_name ? ` · ${item.owner_name}` : ""}
            </span>
          )}
          {!readOnly && (
            <div className="ml-auto flex items-center gap-1">
              {/* One button with two meanings, so the keyboard stays on it. */}
              {/* A carried task is finished by its check above. */}
              {!item.review && (
                <Button
                  type="button"
                  variant={closed ? "ghost" : "outline"}
                  size="control-sm"
                  className={touchTarget}
                  aria-label={closed ? `Reopen task ${number}` : `Mark done: task ${number}`}
                  onClick={async () => {
                    if (closed) await actions.reopen(item.id);
                    else if (await actions.saveText(item.id)) await actions.close(item.id);
                  }}
                >
                  {closed ? (
                    <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {closed ? "Reopen" : "Mark done"}
                </Button>
              )}
              {!closed && (
                <Button
                  type="button"
                  variant="ghost"
                  size="control-icon-sm"
                  className={touchTargetIcon}
                  aria-label={`Delete task ${number}`}
                  onClick={(event) => onDelete(event.currentTarget, item.id, text)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          )}
        </div>
        <ErrorText>{error}</ErrorText>
      </div>
    </li>
  );
});

/** What somebody agreed to do. It comes back in the next meeting until it is done. */
export const ActionItems: React.FC<ActionItemsProps> = (props) => {
  const { meeting, state, owners, flagHint } = props;
  const id = useId();
  const readOnly = meeting.read_only !== null;
  const newTask = useRef<HTMLTextAreaElement>(null);
  const [removing, setRemoving] = useState<{ id: number; text: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const focusAfterRef = useDialogFocus(removing !== null);
  const askDelete = useCallback(
    (button: HTMLElement, id: number, text: string) => {
      focusAfterRef.current = button;
      setRemoving({ id, text });
    },
    [focusAfterRef]
  );
  const remove = async (item: number) => {
    setIsDeleting(true);
    // The button that opened the dialog goes with the task.
    if (await state.remove(item)) focusAfterRef.current = newTask.current;
    setIsDeleting(false);
    setRemoving(null);
  };
  const open = meeting.action_items.filter((item) => item.status !== "closed").length;
  return (
    <section aria-labelledby={`${id}-title`} className="space-y-4 px-4 py-5 sm:px-6">
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h2 id={`${id}-title`} className="text-base font-semibold">
            Tasks
          </h2>
          {meeting.action_items.length > 0 && (
            <span className="text-muted-foreground text-xs tabular-nums">{open} unfinished</span>
          )}
        </div>
        <p className="text-muted-foreground mt-0.5 text-xs">
          Add what someone agreed to do. Unfinished tasks come back at the next meeting.
        </p>
        {meeting.action_items.length > 0 && (
          <p className="text-muted-foreground mt-0.5 text-xs">{flagHint}</p>
        )}
      </div>
      {meeting.action_items.length > 0 && (
        <ul className="divide-line-subtle divide-y">
          {meeting.action_items.map((item, index) => (
            <ItemRow
              key={item.id}
              item={item}
              number={index + 1}
              text={state.textOf(item)}
              error={state.errors[item.id]}
              draft={state.reviews[item.id]}
              owners={owners}
              actions={state.rowActions}
              meetingId={meeting.id}
              readOnly={readOnly}
              onDelete={askDelete}
            />
          ))}
        </ul>
      )}
      {!readOnly && (
        <div className="space-y-2">
          <div className="flex items-start gap-3">
            <Plus className="text-muted-foreground mt-2.5 h-4 w-5 shrink-0" aria-hidden="true" />
            <Textarea
              ref={newTask}
              aria-label="New task"
              rows={1}
              value={state.newText}
              placeholder="Add a task and press Enter"
              onChange={(event) => state.setNewText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing)
                  return;
                event.preventDefault();
                void state.add();
              }}
              onBlur={() => void state.add()}
              className={cn("field-sizing-content min-h-9 resize-none py-1.5", touchTarget)}
            />
          </div>
          <ErrorText>{state.errors[NEW_ITEM]}</ErrorText>
        </div>
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(next) => !next && !isDeleting && setRemoving(null)}
        title="Delete this task?"
        description="It is removed for good. To keep it on record, mark it done instead."
        confirmLabel="Delete task"
        variant="destructive"
        isConfirming={isDeleting}
        onConfirm={() => removing && void remove(removing.id)}
      >
        <p className="text-sm break-words whitespace-pre-wrap">{removing?.text}</p>
      </ConfirmDialog>
    </section>
  );
};
