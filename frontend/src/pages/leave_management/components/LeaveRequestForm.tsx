import React from "react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DatePicker } from "@/components/ui/DatePicker";
import { LeaveDurationPicker } from "@/components/leave/LeaveDurationPicker";
import { durationFields, durationOf, type LeaveDuration } from "@/components/leave/leaveDuration";

interface LeaveFormData {
  request_type: "vacation" | "sick" | "recovery_holiday";
  start_date: string;
  end_date: string;
  reason: string;
  is_half_day?: boolean;
  half_day_period?: "morning" | "afternoon" | null;
}

interface FormErrors {
  request_type?: string;
  start_date?: string;
  end_date?: string;
}

interface LeaveRequestFormProps {
  formData: LeaveFormData;
  formErrors: FormErrors;
  onChange: (data: LeaveFormData) => void;
  /** Real remaining vacation days for the allowance banner; omit to hide it. */
  remainingDays?: number;
}

const REQUEST_TYPE_OPTIONS = [
  { value: "vacation" as const, label: "Vacation", dotClass: "bg-tone-success-text" },
  { value: "sick" as const, label: "Sick Leave", dotClass: "bg-tone-danger-text" },
  {
    value: "recovery_holiday" as const,
    label: "Recovery Holiday",
    dotClass: "bg-tone-accent-text",
  },
];

// fallow-ignore-next-line complexity
export const LeaveRequestForm: React.FC<LeaveRequestFormProps> = ({
  formData,
  formErrors,
  onChange,
  remainingDays,
}) => {
  const updateField = <K extends keyof LeaveFormData>(key: K, value: LeaveFormData[K]) => {
    onChange({ ...formData, [key]: value });
  };
  const isHalfDay = formData.request_type === "vacation" && formData.is_half_day;
  // A half day is one date: the end date follows the start date.
  const changeStart = (start: string) =>
    onChange({ ...formData, start_date: start, end_date: isHalfDay ? start : formData.end_date });
  const changeDuration = (duration: LeaveDuration) =>
    onChange({
      ...formData,
      ...durationFields(duration),
      end_date: duration === "full" ? formData.end_date : formData.start_date,
    });

  return (
    <div className="space-y-3">
      {formData.request_type === "vacation" && typeof remainingDays === "number" && (
        <div
          role="status"
          aria-label={`Full-year allowance remaining ${remainingDays} days`}
          className="border-primary/20 bg-primary/10 flex items-center justify-between rounded-xl border p-3 text-xs"
        >
          <span className="text-muted-foreground">Full-year allowance remaining</span>
          <span className="text-foreground font-mono font-bold">{remainingDays} days</span>
        </div>
      )}
      <p className="text-muted-foreground text-xs">
        {formData.request_type === "sick"
          ? "Sick leave request"
          : formData.request_type === "recovery_holiday"
            ? "Recovery Holiday request"
            : "Vacation request"}
      </p>
      <div>
        <span id="leave-request-type-label" className="text-xs font-medium">
          Request type
        </span>
        <div
          role="group"
          aria-labelledby="leave-request-type-label"
          aria-invalid={!!formErrors.request_type}
          className={`mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2 ${
            formErrors.request_type ? "ring-destructive/40 rounded-xl ring-2" : ""
          }`}
        >
          {REQUEST_TYPE_OPTIONS.map((option) => {
            const selected = formData.request_type === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  onChange({
                    ...formData,
                    request_type: option.value,
                    ...(option.value !== "vacation" && formData.is_half_day
                      ? durationFields("full")
                      : {}),
                  })
                }
                className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border p-3 text-xs font-bold transition-all ${
                  selected
                    ? "border-primary/60 bg-primary/10 text-foreground ring-primary/20 shadow-sm ring-2"
                    : "border-border bg-surface-sunken text-muted-foreground hover:text-foreground"
                }`}
              >
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${option.dotClass}`} />
                {option.label}
              </button>
            );
          })}
        </div>
        {formErrors.request_type && (
          <p className="text-destructive mt-1 text-xs">{formErrors.request_type}</p>
        )}
      </div>
      {formData.request_type === "vacation" && (
        <LeaveDurationPicker
          value={durationOf(formData.is_half_day, formData.half_day_period)}
          onChange={changeDuration}
        />
      )}
      {isHalfDay && (
        <p className="text-muted-foreground text-xs">Deducts 0.5 days from your balance.</p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="leave-start-date" className="text-xs font-medium">
            Start date
          </Label>
          <div className="mt-1">
            <DatePicker
              id="leave-start-date"
              value={formData.start_date}
              onChange={changeStart}
              placeholder="DD/MM/YYYY"
            />
            {formErrors.start_date && (
              <p className="text-destructive mt-1 text-xs">{formErrors.start_date}</p>
            )}
          </div>
        </div>
        {!isHalfDay && (
          <div>
            <Label htmlFor="leave-end-date" className="text-xs font-medium">
              End date
            </Label>
            <div className="mt-1">
              <DatePicker
                id="leave-end-date"
                value={formData.end_date}
                onChange={(v) => updateField("end_date", v)}
                placeholder="DD/MM/YYYY"
              />
              {formErrors.end_date && (
                <p className="text-destructive mt-1 text-xs">{formErrors.end_date}</p>
              )}
            </div>
          </div>
        )}
      </div>
      <div>
        <Label htmlFor="leave-reason" className="text-xs font-medium">
          Reason
        </Label>
        <Textarea
          id="leave-reason"
          className="mt-1"
          rows={3}
          value={formData.reason}
          onChange={(e) => updateField("reason", e.target.value)}
          placeholder="Optional reason..."
        />
      </div>
    </div>
  );
};
