import React, { useId } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { touchTargetIcon } from "@/components/ui/controlSurface";
import { DatePicker } from "@/components/ui/DatePicker";
import { Label } from "@/components/ui/label";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { bulletError, textToBullets } from "../../hooks/meetingBullets";
import type { MeetingTemplate } from "../../types/meetings";
import type { FieldsProps } from "./MeetingEditor";
import { refusedText } from "./meetingMeta";

/** What went wrong, said at once by a screen reader. Nothing without text. */
export const ErrorText: React.FC<{
  id?: string;
  className?: string;
  children?: React.ReactNode;
}> = ({ id, className, children }) =>
  children ? (
    <p id={id} role="alert" className={cn("text-tone-danger-text text-xs", className)}>
      {children}
    </p>
  ) : null;

/**
 * Choices of a meeting, which a read-only one shows but does not change. Text boxes stay outside
 * and are `readOnly`: a disabled box dims its text below a readable contrast.
 */
export const Choices: React.FC<{
  readOnly: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ readOnly, className, children }) => (
  <fieldset role="none" disabled={readOnly} className={cn("min-w-0", className)}>
    {children}
  </fieldset>
);

interface ChoiceFieldProps<T extends string> {
  label: string;
  options: { value: T; label: string }[];
  value: T | "" | null;
  /** Empty when the chosen value was clicked again. */
  onChange: (value: T | "") => void;
  /** What the ends of a scale mean. */
  hint?: string;
  /** What to do, in a sentence below. */
  description?: string;
  className?: string;
}

/** A choice that starts empty and can be emptied again. */
export function ChoiceField<T extends string>({
  label,
  options,
  value,
  onChange,
  hint,
  description,
  className,
}: ChoiceFieldProps<T>) {
  const id = useId();
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="text-sm font-medium">{label}</span>
        {hint && <span className="text-muted-foreground text-xs">{hint}</span>}
      </div>
      <SegmentedSwitch
        ariaLabel={hint ? `${label}, ${hint}` : label}
        ariaDescribedBy={description && id}
        options={options}
        value={value || null}
        onChange={(next) => onChange(next === value ? "" : next)}
        className="flex w-full [&>button]:flex-1"
      />
      {description && (
        <p id={id} className="text-muted-foreground text-xs text-pretty">
          {description}
        </p>
      )}
    </div>
  );
}

const SCORES = ["1", "2", "3", "4", "5"].map((score) => ({ value: score, label: score }));

export const ScoreField: React.FC<{
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  hint?: string;
  description?: string;
  className?: string;
}> = ({ value, onChange, ...rest }) => (
  <ChoiceField
    {...rest}
    options={SCORES}
    value={value === null ? null : String(value)}
    onChange={(next) => onChange(next === "" ? null : Number(next))}
  />
);

interface SectionEditorProps {
  heading: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
  onLeave: () => void;
  readOnly: boolean;
  /** What the server said when it did not take the text. */
  refused: string | null;
}

/** One section of the minutes: every line is a point. */
const SectionEditor: React.FC<SectionEditorProps> = ({
  heading,
  hint,
  value,
  onChange,
  onLeave,
  readOnly,
  refused,
}) => {
  const id = useId();
  const tooLong = bulletError(value);
  const error = tooLong ? `${tooLong} This section is not saved until it fits.` : refused;
  const count = textToBullets(value).length;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {/* Takes the free height, so two boxes side by side start on one line. */}
      <div className="flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <Label htmlFor={id} className="text-base font-semibold">
            {heading}
          </Label>
          {count >= 9 && (
            <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
              {count} of 12 points
            </span>
          )}
        </div>
        <p id={`${id}-hint`} className="text-muted-foreground mt-0.5 text-xs text-pretty">
          {hint}
        </p>
      </div>
      <Textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onLeave}
        readOnly={readOnly}
        placeholder={readOnly ? "Nothing written" : "One point per line"}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error ${id}-hint` : `${id}-hint`}
        // Grows with its text where the browser can; elsewhere it scrolls and can be dragged.
        className="field-sizing-content shrink-0"
      />
      <ErrorText id={`${id}-error`}>{error}</ErrorText>
    </div>
  );
};

/** A section of the template, tied to its autosave field. */
export const TemplateSectionField: React.FC<
  FieldsProps & { section: MeetingTemplate["sections"][number] }
> = ({ section: { key, heading, hint }, value, change, leave, refused, readOnly }) => {
  const field = `sections.${key}` as const;
  return (
    <SectionEditor
      heading={heading}
      hint={hint}
      value={value(field)}
      onChange={(text) => change(field, text)}
      onLeave={() => leave(field)}
      readOnly={readOnly}
      refused={refusedText(refused, field)}
    />
  );
};

/** A date that may stay empty. */
export const OptionalDate: React.FC<{
  id: string;
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  labelClassName?: string;
}> = ({ id, label, value, onChange, labelClassName }) => (
  <div className="min-w-0 space-y-1.5">
    <Label htmlFor={id} className={labelClassName}>
      {label}
    </Label>
    <div className="flex items-center gap-1">
      <DatePicker id={id} value={value ?? ""} onChange={(next) => onChange(next || null)} />
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="control-icon-xs"
          className={cn("shrink-0", touchTargetIcon)}
          aria-label={`Clear ${label.toLowerCase()}`}
          onClick={() => {
            onChange(null);
            // This button goes with the date, so the keyboard moves to the empty field.
            document.getElementById(id)?.focus();
          }}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      )}
    </div>
  </div>
);
