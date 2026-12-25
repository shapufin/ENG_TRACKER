import React, { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { touchTarget } from "@/components/ui/controlSurface";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { FieldsProps } from "./MeetingEditor";
import { Choices, ChoiceField, ErrorText, ScoreField, TemplateSectionField } from "./fields";
import { refusedText, ALLOCATIONS, LOADS } from "./meetingMeta";

const MAX_CALLS = 9999;
/** Label and control on the rows of the grid around it, so a label of two lines moves its neighbours too. */
const CELL = "row-span-2 grid grid-rows-subgrid gap-y-1.5 space-y-0";

/** The public part of a one-on-one. Nothing is chosen until the Line Manager chooses it. */
export const OneOnOneFields: React.FC<FieldsProps> = (props) => {
  const { meeting, value, change, leave, set, refused, readOnly } = props;
  const id = useId();
  const callsRefused = refusedText(refused, "details.call_count");
  const score = (field: string) => ({
    value: value(`details.${field}`) as number | null,
    onChange: (next: number | null) => set(`details.${field}`, next),
  });
  return (
    <>
      <section aria-label="Quick pulse" className="space-y-5 px-4 py-5 sm:px-6">
        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          <Choices readOnly={readOnly} className="contents">
            <ScoreField label="Workload" hint="5 = too much" {...score("pulse_workload")} />
            <ScoreField label="Autonomy" {...score("pulse_autonomy")} />
            <ScoreField label="Motivation" {...score("pulse_motivation")} />
            <ChoiceField
              className={CELL}
              label="Allocation"
              hint="Not shown to the employee"
              options={ALLOCATIONS}
              value={value("details.allocation_status") as "active" | "idle_risk" | ""}
              onChange={(next) => set("details.allocation_status", next)}
            />
            <ChoiceField
              className={CELL}
              label="Standby and overtime load"
              options={LOADS}
              value={value("details.standby_load") as "normal" | "high" | "critical" | ""}
              onChange={(next) => set("details.standby_load", next)}
            />
          </Choices>
          <div className={CELL}>
            <Label htmlFor={`${id}-calls`} className="flex items-baseline">
              <span className="text-sm font-medium">Calls this month, about</span>
            </Label>
            <div className="space-y-1.5">
              <Input
                id={`${id}-calls`}
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_CALLS}
                readOnly={readOnly}
                aria-invalid={callsRefused ? true : undefined}
                aria-describedby={callsRefused ? `${id}-calls-error` : undefined}
                className="font-mono tabular-nums"
                value={value("details.call_count") ?? ""}
                onChange={(event) => {
                  const typed = event.target.valueAsNumber;
                  change(
                    "details.call_count",
                    Number.isNaN(typed) ? null : Math.min(MAX_CALLS, Math.max(0, Math.trunc(typed)))
                  );
                }}
                onBlur={() => leave("details.call_count")}
              />
              <ErrorText id={`${id}-calls-error`}>{callsRefused}</ErrorText>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-2">
          <Checkbox
            id={`${id}-onboarding`}
            disabled={readOnly}
            checked={value("onboarding_discussed")}
            onCheckedChange={(checked) => set("onboarding_discussed", checked === true)}
          />
          <Label
            htmlFor={`${id}-onboarding`}
            className={cn("flex cursor-pointer items-center", touchTarget)}
          >
            Onboarding meeting
          </Label>
          <span className="text-muted-foreground text-xs">
            Within 14 days of the start date. Not in the minutes.
          </span>
        </div>
      </section>
      <div className="space-y-6 px-4 py-5 sm:px-6">
        {meeting.template.sections.map((section) => (
          <TemplateSectionField key={section.key} {...props} section={section} />
        ))}
      </div>
    </>
  );
};
