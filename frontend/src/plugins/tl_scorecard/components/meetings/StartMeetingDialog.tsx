import React, { useState } from "react";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { FormDialog } from "@/components/ui/FormDialog";
import { Input } from "@/components/ui/input";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import { TimeInput } from "@/components/ui/TimeInput";
import { useAuth } from "@/hooks/useAuth";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import type { LiveMeetingType } from "../../types/meetings";
import { MemberSelectField, OptionSelect } from "../MemberSelectField";
import { useTeamMemberOptions } from "../useTeamMemberOptions";
import { tiraneISO } from "./meetingMeta";
import { useStartMeeting } from "./useStartMeeting";

const TYPES = [
  { value: "one_on_one", label: "1:1" },
  { value: "team_meeting", label: "Squad" },
] as const;

/** Who the meeting is with and, for one already held, when. Mount it only while open. */
export const StartMeetingDialog: React.FC<{
  past: boolean;
  onOpenChange: (open: boolean) => void;
}> = ({ past, onOpenChange }) => {
  const teams = useAuth().user?.teams ?? [];
  const start = useStartMeeting();
  const [type, setType] = useState<LiveMeetingType>("one_on_one");
  const [employee, setEmployee] = useState<number | null>(null);
  const [team, setTeam] = useState<number | null>(teams[0]?.id ?? null);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const { options, loadError } = useTeamMemberOptions(true);

  const target = type === "one_on_one" ? employee : team;
  const ready = target !== null && (!past || (date !== "" && time !== ""));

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
        ) : teams.length === 0 ? (
          <p role="alert" className="text-tone-danger-text text-sm">
            You are not assigned to a squad.
          </p>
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
      </div>
    </FormDialog>
  );
};
