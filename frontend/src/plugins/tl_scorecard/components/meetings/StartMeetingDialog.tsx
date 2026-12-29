import React, { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { touchTarget } from "@/components/ui/controlSurface";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { FormDialog } from "@/components/ui/FormDialog";
import { InfoCallout } from "@/components/ui/InfoCallout";
import { Input } from "@/components/ui/input";
import { TimeInput } from "@/components/ui/TimeInput";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import { useStartOptions } from "../../hooks/useStartOptions";
import { useUnfinishedTasks } from "../../hooks/useUnfinishedTasks";
import type { LiveMeetingType } from "../../types/meetings";
import { MemberSelectField } from "../MemberSelectField";
import { useTeamMemberOptions } from "../useTeamMemberOptions";
import { ErrorText } from "./fields";
import { tiraneISO } from "./meetingMeta";
import { meetingType } from "./meetingTypes";
import { useStartMeeting } from "./useStartMeeting";

const monthName = (month: string) =>
  new Date(`${month}T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

/** How long a meeting that was not entered can still be entered; the server refuses older. */
const PAST_ENTRY_DAYS = 7;

const daysBefore = (iso: string, days: number) => {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day - days)).toISOString().slice(0, 10);
};

const unfinished = (count: number) => `${count} unfinished ${count === 1 ? "task" : "tasks"}`;

/** Who the meeting is with and, for one already held, when. Mount it only while open. */
export const StartMeetingDialog: React.FC<{
  past?: boolean;
  /** A squad meeting with all direct reports; otherwise a 1-on-1. */
  squad?: boolean;
  /** The person already chosen where the dialog was opened. */
  person?: number;
  onOpenChange: (open: boolean) => void;
}> = ({ past = false, squad = false, person = null, onOpenChange }) => {
  const startOptions = useStartOptions();
  const hasSquad = startOptions.data?.has_squad_members ?? false;
  const start = useStartMeeting();
  const type: LiveMeetingType = squad ? "team_meeting" : "one_on_one";
  const [employee, setEmployee] = useState<number | null>(person);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const { options, loadError } = useTeamMemberOptions(true);

  const tasks = useUnfinishedTasks(past ? date : undefined, !past || date !== "");
  const people = options.map(({ id, label }) => {
    const count = tasks?.people[id];
    return { id, label: count ? `${label} · ${unfinished(count)}` : label };
  });

  const targets: Record<LiveMeetingType, number | null> = {
    one_on_one: employee,
    team_meeting: hasSquad ? 0 : null, // nothing to choose
  };
  const target = targets[type];
  // A past meeting waits for the final months: the warning must come before the meeting exists.
  const ready =
    target !== null && (!past || (date !== "" && time !== "" && startOptions.isSuccess));
  const month = date && `${date.slice(0, 7)}-01`;
  const isFinal = startOptions.data?.final_months.includes(month) ?? false;

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      size="md"
      title={
        squad
          ? past
            ? "Enter a past squad meeting"
            : "Start a squad meeting"
          : past
            ? "Enter a past meeting"
            : "Start a meeting"
      }
      description={
        past
          ? `For a meeting of the last ${PAST_ENTRY_DAYS} days. The minutes are due within 24 working-day hours of the time it started.`
          : "It counts as held from now, and its page opens at once. Nobody is told until you share the minutes."
      }
      submitLabel={past ? "Open meeting" : "Start meeting"}
      isSubmitting={start.isPending}
      submitDisabled={!ready}
      onSubmit={(event) => {
        event.preventDefault();
        if (target === null || !ready) return;
        const when = past ? { started_at: tiraneISO(date, time) } : {};
        start.mutate({ ...meetingType(type).startPayload(target), ...when });
      }}
    >
      <div className="space-y-4">
        {!squad ? (
          <MemberSelectField
            id="start-employee"
            value={employee}
            options={people}
            onChange={setEmployee}
            loadError={loadError}
          />
        ) : startOptions.isPending ? (
          <p aria-busy="true" className="text-muted-foreground text-sm">
            Loading your squad…
          </p>
        ) : startOptions.isError ? null : hasSquad ? (
          <div className="text-muted-foreground space-y-1 text-sm">
            <p>With all your direct reports.</p>
            {!!tasks?.squad && (
              <p>
                {unfinished(tasks.squad)} {tasks.squad === 1 ? "carries" : "carry"} over.
              </p>
            )}
          </div>
        ) : (
          <ErrorText className="text-sm">
            You have no direct report to hold a squad meeting with.
          </ErrorText>
        )}
        {startOptions.isError && (past || squad) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ErrorText className="text-sm">
              Could not load your squad and the months that are final.
            </ErrorText>
            <Button
              type="button"
              variant="outline"
              size="control-sm"
              className={touchTarget}
              onClick={() => void startOptions.refetch()}
            >
              Try again
            </Button>
          </div>
        )}
        {past && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <FieldLabel htmlFor="start-date" required>
                Date
              </FieldLabel>
              <Input
                id="start-date"
                type="date"
                min={daysBefore(currentBusinessDateISO(), PAST_ENTRY_DAYS)}
                max={currentBusinessDateISO()}
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <FieldLabel htmlFor="start-time" required>
                Start time
              </FieldLabel>
              <TimeInput id="start-time" value={time} onChange={setTime} />
            </div>
          </div>
        )}
        {past && (
          <div role="status">
            {isFinal && (
              <InfoCallout
                tone="warning"
                icon={<AlertTriangle className="h-4 w-4" />}
                label={`The scorecard of ${monthName(month)} is final, so this meeting cannot be deleted later. Check the person and the date.`}
              />
            )}
          </div>
        )}
      </div>
    </FormDialog>
  );
};
