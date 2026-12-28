import React, { useEffect, useState } from "react";
import { CadenceScheduleFields } from "@/components/hbpr/CadenceScheduleFields";
import type { CadenceScheduleValue } from "@/components/hbpr/CadenceScheduleFields";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { FormDialog } from "@/components/ui/FormDialog";
import { InfoCallout } from "@/components/ui/InfoCallout";
import { useAuth } from "@/hooks/useAuth";
import { userService } from "@/services/userService";
import type { MeetingPlan, MeetingPlanPayload } from "../../types/tlScorecard";
import { OptionSelect, type SelectOption } from "../MemberSelectField";

interface RecurringMeetingPlanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The plan being edited; null when adding. */
  plan: MeetingPlan | null;
  /** The leader's plans, to warn that saving replaces an existing schedule. */
  plans: MeetingPlan[];
  onSave: (data: MeetingPlanPayload) => Promise<void>;
  /** The squad meeting schedule: no Manager to pick. */
  squad?: boolean;
}

/** Field errors DRF sends as `{field: ["message"]}` (or a plain string). */
const fieldErrorsFrom = (error: unknown): Record<string, string> => {
  const data = (error as { response?: { data?: unknown } } | null)?.response?.data;
  if (!data || typeof data !== "object" || data instanceof Blob) return {};
  const rows: Record<string, string> = {};
  for (const [field, value] of Object.entries(data as Record<string, unknown>)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === "string" && first.trim()) rows[field] = first;
  }
  return rows;
};

const FieldError: React.FC<{ message?: string }> = ({ message }) =>
  message ? (
    <p role="alert" className="text-tone-danger-text text-xs">
      {message}
    </p>
  ) : null;

/**
 * Adds or edits a recurring Manager or squad meeting schedule. It only schedules:
 * every due slot is still logged or skipped with a reason by the leader.
 * Mount it only while open so the fields start from the chosen plan.
 */
export const RecurringMeetingPlanDialog: React.FC<RecurringMeetingPlanDialogProps> = ({
  open,
  onOpenChange,
  plan,
  plans,
  onSave,
  squad = false,
}) => {
  const { user } = useAuth();
  const [counterpartyId, setCounterpartyId] = useState<number | null>(plan?.counterparty ?? null);
  const [schedule, setSchedule] = useState<CadenceScheduleValue>({
    cadence: plan?.cadence ?? null,
    cadence_day_of_week: plan?.cadence_day_of_week ?? null,
    cadence_nth_week: plan?.cadence_nth_week ?? null,
  });
  const [managers, setManagers] = useState<SelectOption[]>([]);
  const [managersError, setManagersError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isEdit = plan !== null;

  useEffect(() => {
    if (!open || isEdit || squad) return;
    let cancelled = false;
    userService
      .getItalianTeamLeaders()
      .then((leaders) => {
        if (cancelled) return;
        setManagers(
          leaders
            .filter((leader) => leader.id !== user?.id)
            .map((leader) => ({ id: leader.id, label: leader.full_name || leader.username }))
        );
        setManagersError(null);
      })
      .catch(() => {
        if (!cancelled)
          setManagersError("Could not load the Managers. Close this dialog and try again.");
      });
    return () => {
      cancelled = true;
    };
  }, [open, isEdit, squad, user?.id]);

  const setField = <K extends keyof CadenceScheduleValue>(key: K, value: CadenceScheduleValue[K]) =>
    setSchedule((prev) => ({ ...prev, [key]: value }));

  const existing = !isEdit && !squad && plans.some((row) => row.counterparty === counterpartyId);
  const canSubmit = Boolean(schedule.cadence) && (squad || counterpartyId !== null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !schedule.cadence) return;
    setIsSubmitting(true);
    setFieldErrors({});
    try {
      await onSave({
        meeting_type: squad ? "team_meeting" : "tl_sync",
        team: null,
        counterparty: squad ? null : counterpartyId,
        cadence: schedule.cadence,
        cadence_day_of_week:
          schedule.cadence === "monthly" && schedule.cadence_nth_week === null
            ? null
            : schedule.cadence_day_of_week,
        cadence_nth_week: schedule.cadence_nth_week,
      });
      onOpenChange(false);
    } catch (error) {
      setFieldErrors(fieldErrorsFrom(error));
      // Keep the dialog open for a retry; the caller reports the toast.
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      title={
        squad
          ? `${isEdit ? "Change" : "Set"} squad schedule`
          : `${isEdit ? "Edit" : "Add"} recurring meeting`
      }
      description={
        squad
          ? "How often you meet all your direct reports. Nothing is logged for you: when a meeting is due you hold it or skip it with a reason."
          : "Pick a Manager and how often you meet. Nothing is logged for you: when a meeting is due you log it or skip it with a reason."
      }
      onSubmit={handleSubmit}
      isSubmitting={isSubmitting}
      submitLabel={squad ? "Save schedule" : "Save recurring meeting"}
      submitDisabled={!canSubmit}
    >
      <div className="space-y-4">
        {squad ? null : plan ? (
          <InfoCallout
            tone="neutral"
            label={
              <span className="text-muted-foreground">
                With: <span className="text-foreground font-medium">{plan.with_name}</span>
              </span>
            }
          />
        ) : (
          <div className="space-y-2">
            <FieldLabel htmlFor="plan-manager" required>
              Manager
            </FieldLabel>
            <OptionSelect
              id="plan-manager"
              value={counterpartyId}
              options={managers}
              placeholder="Select a Manager..."
              onChange={setCounterpartyId}
            />
            {managersError && (
              <p role="alert" className="text-tone-danger-text text-xs">
                {managersError}
              </p>
            )}
            <FieldError message={fieldErrors.counterparty ?? fieldErrors.meeting_type} />
          </div>
        )}

        {existing && <InfoCallout tone="neutral" label="This replaces the current schedule." />}

        <CadenceScheduleFields idPrefix="plan" value={schedule} onFieldChange={setField} />
        <FieldError
          message={
            (squad ? fieldErrors.meeting_type : undefined) ??
            fieldErrors.cadence ??
            fieldErrors.cadence_day_of_week ??
            fieldErrors.cadence_nth_week ??
            fieldErrors.non_field_errors ??
            fieldErrors.detail
          }
        />
      </div>
    </FormDialog>
  );
};
