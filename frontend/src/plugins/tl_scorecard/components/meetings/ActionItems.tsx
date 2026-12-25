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

interface ActionItemsProps {
  meeting: LiveMeeting;
  state: ActionItemsState;
  owners: { id: number; name: string }[];
}

const NOBODY = "none";
const STATUSES = [
  { value: "open", label: "Open" },
  { value: "ongoing", label: "Ongoing" },
] as const;

interface ItemRowProps extends Pick<ActionItemsProps, "owners"> {
  item: ActionItem;
  number: number;
  /** The words in the box, perhaps not saved yet. */
  text: string;
  error?: string;
  actions: ActionItemsState["rowActions"];
  meetingId: number;
  isSquad: boolean;
  readOnly: boolean;
  onDelete: (button: HTMLElement, id: number, text: string) => void;
}

/** Drawn again only when its own action changes: every key in the minutes draws the page. */
const ItemRow = memo(function ItemRow({
  item,
  number,
  text,
  error,
  owners,
  actions,
  meetingId,
  isSquad,
  readOnly,
  onDelete,
}: ItemRowProps) {
  const id = useId();
  const closed = item.status === "closed";
  const fixed = closed || readOnly;
  // The HBPR reads the squad's version, which never says what is escalated.
  const escalateLabel = isSquad ? "Escalate to PM" : "Escalate to PM/HBPR";
  const carried = item.opened_in !== meetingId && item.opened_on;
  // Somebody who has left the squad is still the owner on record.
  const listed =
    item.owner === null || owners.some((owner) => owner.id === item.owner)
      ? owners
      : [...owners, { id: item.owner, name: item.owner_name ?? "Former member" }];

  return (
    // One line per action when the list is wide enough for it (`@4xl`), whatever the sidebar takes.
    <li className="flex gap-3 py-4 first:pt-0 @4xl:py-3">
      <span
        aria-hidden="true"
        className="text-muted-foreground w-5 shrink-0 pt-2 text-right font-mono text-xs tabular-nums"
      >
        {number}
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-2 gap-y-2.5">
        {fixed ? (
          <p
            className={cn(
              "min-w-0 flex-1 basis-full pt-1.5 text-sm break-words whitespace-pre-wrap @4xl:basis-0",
              closed && "text-muted-foreground"
            )}
          >
            {item.text}
          </p>
        ) : (
          <Textarea
            aria-label={`Action ${number}`}
            rows={1}
            value={text}
            onChange={(event) => actions.setText(item.id, event.target.value)}
            onBlur={() => void actions.saveText(item.id)}
            className={cn(
              "field-sizing-content min-h-9 flex-1 basis-full resize-none py-1.5 @4xl:w-auto @4xl:basis-0",
              touchTarget
            )}
          />
        )}
        {carried && (
          <p className="text-muted-foreground flex basis-full items-center gap-1.5 text-xs @4xl:order-1">
            <CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" />
            Carried over from {formatDateDDMMYYYY(item.opened_on)}
          </p>
        )}
        <div className="flex min-w-0 basis-full flex-wrap items-end gap-x-3 gap-y-2.5 sm:flex-1 sm:basis-0 @4xl:flex-none @4xl:basis-auto @4xl:flex-nowrap @4xl:items-center @4xl:gap-x-2">
          {!fixed && (
            <>
              <div className="w-full min-w-0 space-y-1.5 sm:w-44 @4xl:w-28">
                <Label
                  htmlFor={`${id}-owner`}
                  className="text-muted-foreground text-xs @4xl:sr-only"
                >
                  Owner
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
                    <SelectItem value={NOBODY}>No owner</SelectItem>
                    {listed.map((owner) => (
                      <SelectItem key={owner.id} value={String(owner.id)}>
                        {owner.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="w-full min-w-0 sm:w-44 @4xl:w-36 @4xl:[&_input]:pr-7 @4xl:[&_input]:pl-2 @4xl:[&_input]:text-xs">
                <OptionalDate
                  id={`${id}-due`}
                  label="Due date"
                  labelClassName="text-muted-foreground text-xs @4xl:sr-only"
                  value={item.due_date}
                  onChange={(due_date) => void actions.update(item.id, { due_date })}
                />
              </div>
              <SegmentedSwitch
                ariaLabel={`Status of action ${number}`}
                className="@4xl:[&>button]:px-1.5"
                options={STATUSES}
                value={item.status as "open" | "ongoing"}
                onChange={(status) => void actions.update(item.id, { status })}
              />
              <Chip
                pressed={item.escalate}
                title={escalateLabel}
                className={cn(
                  "h-[var(--control-h)] justify-center pointer-coarse:min-w-11",
                  touchTarget
                )}
                onClick={() => void actions.update(item.id, { escalate: !item.escalate })}
              >
                <Flag
                  className={cn("h-3.5 w-3.5", item.escalate && "fill-current")}
                  aria-hidden="true"
                />
                <span className="@4xl:sr-only">{escalateLabel}</span>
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
              {item.escalate && " · Escalated"}
            </p>
          )}
          {closed && (
            <span className="text-tone-success-text inline-flex items-center gap-1.5 text-xs font-medium">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Closed{item.closed_on ? ` ${formatDateDDMMYYYY(item.closed_on)}` : ""}
              {item.owner_name ? ` · ${item.owner_name}` : ""}
            </span>
          )}
        </div>
        <ErrorText className="basis-full sm:order-1">{error}</ErrorText>
        {!readOnly && (
          <div className="ml-auto flex items-center gap-1 self-end @4xl:self-start">
            {/* One button with two meanings, so the keyboard stays on it. */}
            <Button
              type="button"
              variant={closed ? "ghost" : "outline"}
              size="control-sm"
              className={touchTarget}
              aria-label={`${closed ? "Reopen" : "Close"} action ${number}`}
              onClick={async () => {
                if (closed) await actions.reopen(item.id);
                else if (await actions.saveText(item.id)) await actions.close(item.id);
              }}
            >
              {closed ? (
                <RotateCcw className="mr-1.5 h-3.5 w-3.5 @4xl:hidden" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mr-1.5 h-3.5 w-3.5 @4xl:hidden" aria-hidden="true" />
              )}
              {closed ? "Reopen" : "Close"}
            </Button>
            {!closed && (
              <Button
                type="button"
                variant="ghost"
                size="control-icon-sm"
                className={touchTargetIcon}
                aria-label={`Delete action ${number}`}
                onClick={(event) => onDelete(event.currentTarget, item.id, text)}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        )}
      </div>
    </li>
  );
});

/** What somebody agreed to do. An open item comes back in the next meeting until it is closed. */
export const ActionItems: React.FC<ActionItemsProps> = (props) => {
  const { meeting, state, owners } = props;
  const id = useId();
  const readOnly = meeting.read_only !== null;
  const newAction = useRef<HTMLTextAreaElement>(null);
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
    // The button that opened the dialog goes with the action.
    if (await state.remove(item)) focusAfterRef.current = newAction.current;
    setIsDeleting(false);
    setRemoving(null);
  };
  const open = meeting.action_items.filter((item) => item.status !== "closed").length;
  return (
    <section aria-labelledby={`${id}-title`} className="space-y-4 px-4 py-5 sm:px-6">
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h2 id={`${id}-title`} className="text-base font-semibold">
            Action items
          </h2>
          {meeting.action_items.length > 0 && (
            <span className="text-muted-foreground text-xs tabular-nums">{open} open</span>
          )}
        </div>
        <p className="text-muted-foreground mt-0.5 text-xs">
          Open actions come back in the next meeting. The escalation is only in the version for your{" "}
          {meeting.meeting_type === "team_meeting"
            ? "Project Manager."
            : "Project Manager and HBPR."}
        </p>
      </div>
      {meeting.action_items.length > 0 && (
        <ul className="divide-line-subtle @container divide-y">
          {meeting.action_items.map((item, index) => (
            <ItemRow
              key={item.id}
              item={item}
              number={index + 1}
              text={state.textOf(item)}
              error={state.errors[item.id]}
              owners={owners}
              actions={state.rowActions}
              meetingId={meeting.id}
              isSquad={meeting.meeting_type === "team_meeting"}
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
              ref={newAction}
              aria-label="New action"
              rows={1}
              value={state.newText}
              placeholder="Add an action and press Enter"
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
        title="Delete this action?"
        description="It is removed for good. To keep it on record as done, close it instead."
        confirmLabel="Delete action"
        variant="destructive"
        isConfirming={isDeleting}
        onConfirm={() => removing && void remove(removing.id)}
      >
        <p className="text-sm break-words whitespace-pre-wrap">{removing?.text}</p>
      </ConfirmDialog>
    </section>
  );
};
