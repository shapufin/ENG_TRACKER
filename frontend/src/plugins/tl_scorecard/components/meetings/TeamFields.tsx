import React, { useId } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { TopicType } from "../../types/meetings";
import { AttendanceField } from "./AttendanceField";
import type { FieldsProps } from "./MeetingEditor";
import { ChoiceField, ScoreField, SectionEditor } from "./fields";
import { FREQUENCIES, TOPICS } from "./meetingMeta";

const TextField: React.FC<{
  label: string;
  field: `details.${string}`;
  placeholder?: string;
  props: FieldsProps;
}> = ({ label, field, placeholder, props: { value, change, leave } }) => {
  const id = useId();
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        maxLength={255}
        placeholder={placeholder}
        value={(value(field) as string | null) ?? ""}
        onChange={(event) => change(field, event.target.value)}
        onBlur={() => leave(field)}
      />
    </div>
  );
};

/** The minutes of a squad meeting. Both topics keep their own text when the type is switched. */
export const TeamFields: React.FC<FieldsProps> = (props) => {
  const { meeting, value, change, leave, set } = props;
  const topic = value("details.topic_type") as TopicType | "";
  const shown = meeting.template.sections.filter(({ key }) => !key.startsWith("topic_"));
  const topicSection = meeting.template.sections.find(({ key }) => key === `topic_${topic}`);
  const editor = ({ key, heading, hint }: (typeof shown)[number]) => (
    <SectionEditor
      key={key}
      heading={heading}
      hint={hint}
      value={value(`sections.${key}`)}
      onChange={(text) => change(`sections.${key}`, text)}
      onLeave={() => leave(`sections.${key}`)}
    />
  );
  return (
    <>
      <section aria-label="Meeting details" className="space-y-5 px-4 py-5 sm:px-6">
        <ChoiceField
          label="Frequency"
          options={FREQUENCIES}
          value={value("frequency")}
          onChange={(next) => set("frequency", next)}
          className="sm:max-w-sm"
        />
        <AttendanceField {...props} />
      </section>
      <div className="grid gap-6 px-4 py-5 sm:px-6 lg:grid-cols-2">{shown.map(editor)}</div>
      <section aria-label="Topic of this meeting" className="space-y-4 px-4 py-5 sm:px-6">
        <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
          <ChoiceField
            label="Topic"
            options={TOPICS}
            value={topic}
            onChange={(next) => set("details.topic_type", next)}
          />
          <TextField label="Topic and presenter" field="details.topic_title" props={props} />
        </div>
        {topicSection ? (
          editor(topicSection)
        ) : (
          <p className="text-muted-foreground text-sm">Choose a topic to write its summary.</p>
        )}
        <ScoreField
          label="Team pulse"
          value={value("details.team_pulse") as number | null}
          onChange={(next) => set("details.team_pulse", next)}
          className="sm:max-w-sm"
        />
      </section>
      <section aria-labelledby="next-rotation" className="space-y-4 px-4 py-5 sm:px-6">
        <div>
          <h2 id="next-rotation" className="text-base font-semibold">
            Next meeting
          </h2>
          <p className="text-muted-foreground mt-0.5 text-xs">
            The next squad meeting starts with this topic.
          </p>
        </div>
        <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
          <ChoiceField
            label="Next topic type"
            options={TOPICS}
            value={value("details.next_topic_type") as TopicType | ""}
            onChange={(next) => set("details.next_topic_type", next)}
            className="lg:col-span-2 lg:max-w-md"
          />
          <TextField label="Next presenter" field="details.next_presenter" props={props} />
          <TextField label="Next topic" field="details.next_topic" props={props} />
        </div>
      </section>
    </>
  );
};

/** Goes to the Project Manager when it is sent, never while it is being written. */
export const PmNote: React.FC<{
  name: string;
  /** What the server has, so what they can read. */
  stored: string;
  draft: string;
  onDraft: (text: string) => void;
  onSend: () => void;
}> = ({ name, stored, draft, onDraft, onSend }) => {
  const id = useId();
  const changed = draft.trim() !== stored.trim();
  return (
    <section aria-label="Project Manager" className="space-y-2 px-4 py-5 sm:px-6">
      <Label htmlFor={id} className="text-base font-semibold">
        Note for your Project Manager
      </Label>
      <p id={`${id}-hint`} className="text-muted-foreground text-xs">
        Not part of the minutes. {name} reads it only after you send it; the squad never does.
      </p>
      <Textarea
        id={id}
        value={draft}
        onChange={(event) => onDraft(event.target.value)}
        aria-describedby={`${id}-hint`}
        className="field-sizing-content min-h-16"
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="control-sm"
          className="pointer-coarse:min-h-11"
          disabled={!changed}
          onClick={onSend}
        >
          <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          {stored && !draft.trim() ? "Remove note" : "Send note"}
        </Button>
        <span className="text-muted-foreground text-xs">
          {changed
            ? stored
              ? `${name} still reads the earlier note.`
              : "Not sent yet."
            : stored
              ? `${name} can read this note.`
              : ""}
        </span>
      </div>
    </section>
  );
};
