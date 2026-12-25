import React, { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { FieldsProps } from "./MeetingEditor";
import { ChoiceField, ScoreField, SectionEditor } from "./fields";
import { ALLOCATIONS, LOADS } from "./meetingMeta";

const MAX_CALLS = 9999;

/** The public part of a one-on-one. Nothing is chosen until the Line Manager chooses it. */
export const OneOnOneFields: React.FC<FieldsProps> = ({ meeting, value, change, leave, set }) => {
  const id = useId();
  const score = (field: string) => ({
    value: value(`details.${field}`) as number | null,
    onChange: (next: number | null) => set(`details.${field}`, next),
  });
  return (
    <>
      <section aria-label="Quick pulse" className="space-y-5 px-4 py-5 sm:px-6">
        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          <ScoreField label="Workload" hint="5 = too much" {...score("pulse_workload")} />
          <ScoreField label="Autonomy" {...score("pulse_autonomy")} />
          <ScoreField label="Motivation" {...score("pulse_motivation")} />
          <ChoiceField
            label="Allocation"
            hint="Not shown to the employee"
            options={ALLOCATIONS}
            value={value("details.allocation_status") as "active" | "idle_risk" | ""}
            onChange={(next) => set("details.allocation_status", next)}
          />
          <ChoiceField
            label="Standby and overtime load"
            options={LOADS}
            value={value("details.standby_load") as "normal" | "high" | "critical" | ""}
            onChange={(next) => set("details.standby_load", next)}
          />
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-calls`} className="flex items-baseline">
              <span className="text-sm font-medium">Calls this month, about</span>
            </Label>
            <Input
              id={`${id}-calls`}
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_CALLS}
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
          </div>
        </div>
        <div className="flex items-center gap-2 pointer-coarse:min-h-11">
          <Checkbox
            id={`${id}-onboarding`}
            checked={value("onboarding_discussed")}
            onCheckedChange={(checked) => set("onboarding_discussed", checked === true)}
          />
          <Label htmlFor={`${id}-onboarding`} className="cursor-pointer">
            Onboarding meeting
          </Label>
          <span className="text-muted-foreground text-xs">
            Within 14 days of the start date. Not in the minutes.
          </span>
        </div>
      </section>
      <div className="space-y-6 px-4 py-5 sm:px-6">
        {meeting.template.sections.map(({ key, heading, hint }) => (
          <SectionEditor
            key={key}
            heading={heading}
            hint={hint}
            value={value(`sections.${key}`)}
            onChange={(text) => change(`sections.${key}`, text)}
            onLeave={() => leave(`sections.${key}`)}
          />
        ))}
      </div>
    </>
  );
};
