import React, { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { touchTarget } from "@/components/ui/controlSurface";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { FormDialog } from "@/components/ui/FormDialog";
import { InfoCallout } from "@/components/ui/InfoCallout";
import { Input } from "@/components/ui/input";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import { TimeInput } from "@/components/ui/TimeInput";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import { useStartOptions } from "../../hooks/useStartOptions";
import type { LiveMeetingType } from "../../types/meetings";
import { MemberSelectField, OptionSelect } from "../MemberSelectField";
import { useTeamMemberOptions } from "../useTeamMemberOptions";
import { ErrorText } from "./fields";
import { MEETING_SHORT, tiraneISO } from "./meetingMeta";
import { useStartMeeting } from "./useStartMeeting";

const TYPES = [
  { value: "one_on_one", label: MEETING_SHORT.one_on_one },
  { value: "team_meeting", label: MEETING_SHORT.team_meeting },
] as const;

const monthName = (month: string) =>
  new Date(`${month}T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

/** Who the meeting is with and, for one already held, when. Mount it only while open. */
export const StartMeetingDialog: React.FC<{
  past?: boolean;
  /** The person already chosen where the dialog was opened. */
  person?: number;
  onOpenChange: (open: boolean) => void;
}> = ({ past = false, person = null, onOpenChange }) => {
  const startOptions = useStartOptions();
  const teams = startOptions.data?.teams ?? [];
  const start = useStartMeeting();
  const [type, setType] = useState<LiveMeetingType>("one_on_one");
  const [employee, setEmployee] = useState<number | null>(person);
  const [chosenTeam, setTeam] = useState<number | null>(null);
  const team = chosenTeam ?? teams[0]?.id ?? null;
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const { options, loadError } = useTeamMemberOptions(true);

  const target = type === "one_on_one" ? employee : team;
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
      title={past ? "Enter a past meeting" : "Start a meeting"}
      description={
        past
          ? "The minutes are due within 24 working-day hours of the time it started."
          : "It counts as held from now, and its page opens at once. Nobody is told until you share the minutes."
      }
      submitLabel={past ? "Open meeting" : "Start meeting"}
      isSubmitting={start.isPending}
      submitDisabled={!ready}
      onSubmit={(event) => {
        event.preventDefault();
        if (target === null || !ready) return;
        const when = past ? { started_at: tiraneISO(date, time) } : {};
        start.mutate(
          type === "one_on_one"
            ? { meeting_type: type, counterparty: target, ...when }
            : { meeting_type: type, team: target, ...when }
        );
      }}
    >
      <div className="space-y-4">
        <SegmentedSwitch ariaLabel="Meeting type" options={TYPES} value={type} onChange={setType} />
        {type === "one_on_one" ? (
          <MemberSelectField
            id="start-employee"
            value={employee}
            options={options}
            onChange={setEmployee}
            loadError={loadError}
          />
        ) : startOptions.isPending ? (
          <p aria-busy="true" className="text-muted-foreground text-sm">
            Loading your squads…
          </p>
        ) : startOptions.isError ? null : teams.length === 0 ? (
          <ErrorText className="text-sm">You have no squad to hold a meeting with.</ErrorText>
        ) : (
          <div className="space-y-2">
            <FieldLabel htmlFor="start-team" required>
              Squad
            </FieldLabel>
            <OptionSelect
              id="start-team"
              value={team}
              options={teams.map(({ id, name }) => ({ id, label: name }))}
              placeholder="Select a squad..."
              onChange={setTeam}
            />
          </div>
        )}
        {startOptions.isError && (past || type === "team_meeting") && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ErrorText className="text-sm">
              Could not load your squads and the months that are final.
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
