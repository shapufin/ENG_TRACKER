import React, { useId, useState } from "react";
import { Plus, Send } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { touchTarget } from "@/components/ui/controlSurface";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useMeetingPlans } from "../../hooks/useMeetingPlans";
import type { TopicType } from "../../types/meetings";
import { AttendanceField } from "./AttendanceField";
import type { FieldsProps } from "./MeetingEditor";
import { Choices, ChoiceField, ErrorText, ScoreField, TemplateSectionField } from "./fields";
import { refusedText, TOPICS } from "./meetingMeta";
import { meetingType } from "./meetingTypes";

const TextField: React.FC<{
  label: string;
  field: `details.${string}`;
  placeholder?: string;
  autoFocus?: boolean;
  props: FieldsProps;
}> = ({
  label,
  field,
  placeholder,
  autoFocus,
  props: { value, change, leave, refused, readOnly },
}) => {
  const id = useId();
  const error = refusedText(refused, field);
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        autoFocus={autoFocus}
        maxLength={255}
        readOnly={readOnly}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        placeholder={placeholder}
        value={(value(field) as string | null) ?? ""}
        onChange={(event) => change(field, event.target.value)}
        onBlur={() => leave(field)}
      />
      <ErrorText id={`${id}-error`}>{error}</ErrorText>
    </div>
  );
};

/** The two labels need more than a phone at 400% zoom has in one line. */
const WRAP = "[&_button]:whitespace-normal";

/** How often the squad meets, from its schedule. Changing it here would move no due date. */
const Frequency: React.FC<{ readOnly: boolean }> = ({ readOnly }) => {
  const plans = useMeetingPlans();
  const plan = plans.data?.find((row) => row.meeting_type === "team_meeting");
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">Frequency</p>
      <div className="flex flex-wrap items-center gap-x-3 text-sm">
        <span aria-busy={plans.isPending}>
          {plan?.cadence_display ??
            (plans.isPending
              ? "Checking the schedule…"
              : plans.isError
                ? "Could not load the schedule"
                : "No schedule")}
        </span>
        {!readOnly && (
          <Button asChild variant="link" size="xs" className={cn("h-auto px-0", touchTarget)}>
            <Link to={meetingType("team_meeting").listPath}>
              {plan ? "Change the schedule" : "See the schedules"}
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
};

/** As `_planned_topic()` on the server joins them; it counts characters, not UTF-16 units. */
const tooLongTogether = (presenter: string, topic: string) =>
  [...[presenter, topic].filter(Boolean).join(": ")].length > 255;

/** A plan for the next squad meeting. Most have no presenter yet, so that box waits for a click. */
const NextMeeting: React.FC<{ props: FieldsProps }> = ({ props }) => {
  const { meeting, value, set, refused, readOnly } = props;
  const id = useId();
  const presenter = (value("details.next_presenter") as string | null) ?? "";
  const topic = (value("details.next_topic") as string | null) ?? "";
  const stored = (meeting.details as { next_presenter: string }).next_presenter;
  const [added, setAdded] = useState(false);
  // Once it was there it stays, also while it is cleared.
  const [shown, setShown] = useState(false);
  if (!shown && (added || presenter || stored || "details.next_presenter" in refused))
    setShown(true);
  return (
    <section aria-labelledby={id} className="space-y-4 px-4 py-5 sm:px-6">
      <div>
        <h2 id={id} className="text-base font-semibold">
          Next squad meeting (optional)
        </h2>
        <p className="text-muted-foreground mt-0.5 text-xs">
          We’ll fill this in when you start the next squad meeting.
        </p>
      </div>
      <div className="grid items-start gap-x-6 gap-y-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-3">
          <TextField
            label="Topic"
            field="details.next_topic"
            placeholder={readOnly ? undefined : "Example: How to restore a backup"}
            props={props}
          />
          {shown ? (
            <TextField
              label="Presenter (optional)"
              field="details.next_presenter"
              autoFocus={added}
              props={props}
            />
          ) : (
            !readOnly && (
              <Button
                type="button"
                variant="link"
                size="xs"
                className={cn("h-auto px-0", touchTarget)}
                onClick={() => setAdded(true)}
              >
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                Add presenter
              </Button>
            )
          )}
          {tooLongTogether(presenter.trim(), topic.trim()) && (
            <p role="status" className="text-tone-warning-text text-xs">
              Only the first 255 characters will carry over.
            </p>
          )}
        </div>
        <Choices readOnly={readOnly}>
          <ChoiceField
            label="Format"
            options={TOPICS}
            value={value("details.next_topic_type") as TopicType | ""}
            onChange={(next) => set("details.next_topic_type", next)}
            className={WRAP}
          />
        </Choices>
      </div>
    </section>
  );
};

/** The minutes of a squad meeting. Both topics keep their own text when the type is switched. */
export const TeamFields: React.FC<FieldsProps> = (props) => {
  const { meeting, value, set, readOnly } = props;
  const topic = value("details.topic_type") as TopicType | "";
  const shown = meeting.template.sections.filter(({ key }) => !key.startsWith("topic_"));
  const topicSection = meeting.template.sections.find(({ key }) => key === `topic_${topic}`);
  const editor = (section: (typeof shown)[number]) => (
    <TemplateSectionField key={section.key} {...props} section={section} />
  );
  return (
    <>
      <section aria-label="Meeting details" className="space-y-5 px-4 py-5 sm:px-6">
        {/* Only a Line Manager has squad schedules; a Manager's meeting names no Line Manager. */}
        <Frequency readOnly={readOnly || !meeting.header.line_manager} />
        <Choices readOnly={readOnly}>
          <AttendanceField {...props} />
        </Choices>
      </section>
      <div className="grid gap-6 px-4 py-5 sm:px-6 lg:grid-cols-2">{shown.map(editor)}</div>
      <section aria-label="Topic of this meeting" className="space-y-4 px-4 py-5 sm:px-6">
        <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
          <Choices readOnly={readOnly} className="contents">
            <ChoiceField
              label="Format"
              options={TOPICS}
              value={topic}
              onChange={(next) => set("details.topic_type", next)}
              className={WRAP}
            />
          </Choices>
          <TextField label="Topic and presenter" field="details.topic_title" props={props} />
        </div>
        {topicSection ? (
          editor(topicSection)
        ) : (
          <p className="text-muted-foreground text-sm">
            {readOnly ? "No format was chosen." : "Choose a format to write the summary."}
          </p>
        )}
        <Choices readOnly={readOnly}>
          <ScoreField
            label="How is the team feeling today? (optional)"
            hint="1 = very low · 5 = very good"
            description="Ask the team in chat. Record one score together. It will appear in the minutes."
            value={value("details.team_pulse") as number | null}
            onChange={(next) => set("details.team_pulse", next)}
            className="sm:max-w-md"
          />
        </Choices>
      </section>
      <NextMeeting props={props} />
    </>
  );
};

/** Goes to the Project Manager when it is sent, never while it is being written. */
export const PmNote: React.FC<{
  /** The Project Manager of today; null when nobody is paired. */
  name: string | null;
  /** Why they cannot read a note of this meeting, although they are paired; null when they can. */
  unreadable: string | null;
  /** What the server has, so what they can read. */
  stored: string;
  draft: string;
  onDraft: (text: string) => void;
  onSend: () => void;
  readOnly: boolean;
  /** What the server said when it did not take the note. */
  refused: string | null;
}> = ({ name, unreadable, stored, draft, onDraft, onSend, readOnly, refused }) => {
  const id = useId();
  const changed = draft.trim() !== stored.trim();
  return (
    <section aria-label="Project Manager" className="space-y-2 px-4 py-5 sm:px-6">
      <Label htmlFor={id} className="text-base font-semibold">
        Note for your Project Manager
      </Label>
      <p id={`${id}-hint`} className="text-muted-foreground text-xs">
        Send this separately. It stays out of the squad minutes.
        {unreadable
          ? ` ${unreadable}`
          : name
            ? ` ${name} reads it once you send it.`
            : " No Project Manager is paired right now."}
      </p>
      <Textarea
        id={id}
        value={draft}
        onChange={(event) => onDraft(event.target.value)}
        readOnly={readOnly}
        aria-invalid={refused ? true : undefined}
        aria-describedby={refused ? `${id}-error ${id}-hint` : `${id}-hint`}
        className="field-sizing-content min-h-16"
      />
      <ErrorText id={`${id}-error`}>{refused}</ErrorText>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="control-sm"
          className={touchTarget}
          disabled={readOnly || !changed || (unreadable !== null && draft.trim() !== "")}
          onClick={onSend}
        >
          <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          {stored && !draft.trim() ? "Remove note" : "Send note"}
        </Button>
        <span className="text-muted-foreground text-xs">
          {unreadable
            ? stored && "You can remove the note."
            : changed
              ? stored
                ? `${name ?? "Your Project Manager"} still reads the earlier note.`
                : "Not sent yet."
              : stored
                ? name
                  ? `${name} can read this note.`
                  : "Sent."
                : ""}
        </span>
      </div>
    </section>
  );
};
