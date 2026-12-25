import React, { useEffect, useState } from "react";
import { CadenceScheduleFields } from "@/components/hbpr/CadenceScheduleFields";
import type { CadenceScheduleValue } from "@/components/hbpr/CadenceScheduleFields";
import { FieldLabel } from "@/components/ui/FieldLabel";
import { FormDialog } from "@/components/ui/FormDialog";
import { InfoCallout } from "@/components/ui/InfoCallout";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/hooks/useAuth";
import { userService } from "@/services/userService";
import { useStartOptions } from "../../hooks/useStartOptions";
import type { MeetingPlan, MeetingPlanPayload, MeetingPlanType } from "../../types/tlScorecard";
import { OptionSelect, type SelectOption } from "../MemberSelectField";

interface RecurringMeetingPlanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The plan being edited; null when adding. */
  plan: MeetingPlan | null;
  /** The leader's plans, to warn that saving replaces an existing schedule. */
  plans: MeetingPlan[];
  onSave: (data: MeetingPlanPayload) => Promise<void>;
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
 * Adds or edits the recurring squad or Manager meeting schedule. It only schedules:
 * every due slot is still logged or skipped with a reason by the leader.
 * Mount it only while open so the fields start from the chosen plan.
 */
export const RecurringMeetingPlanDialog: React.FC<RecurringMeetingPlanDialogProps> = ({
  open,
  onOpenChange,
  plan,
  plans,
  onSave,
}) => {
  const { user } = useAuth();
  const startOptions = useStartOptions();
  const teams = startOptions.data?.teams ?? [];
  const [meetingType, setMeetingType] = useState<MeetingPlanType>(
    plan?.meeting_type ?? "team_meeting"
  );
  const [chosenTeam, setTeamId] = useState<number | null>(plan?.team ?? null);
  const teamId = chosenTeam ?? (teams.length === 1 ? teams[0].id : null);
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
    if (!open || isEdit || meetingType !== "tl_sync") return;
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
  }, [open, isEdit, meetingType, user?.id]);

  const setField = <K extends keyof CadenceScheduleValue>(key: K, value: CadenceScheduleValue[K]) =>
    setSchedule((prev) => ({ ...prev, [key]: value }));

  const targetId = meetingType === "team_meeting" ? teamId : counterpartyId;
  const existing = plans.find(
    (row) =>
      !isEdit &&
      (meetingType === "team_meeting"
        ? row.meeting_type === "team_meeting" && row.team === teamId
        : row.meeting_type === "tl_sync" && row.counterparty === counterpartyId)
  );
  const canSubmit = Boolean(schedule.cadence) && targetId !== null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !schedule.cadence) return;
    setIsSubmitting(true);
    setFieldErrors({});
    try {
      await onSave({
        meeting_type: meetingType,
        team: meetingType === "team_meeting" ? teamId : null,
        counterparty: meetingType === "tl_sync" ? counterpartyId : null,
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
      title={isEdit ? "Edit recurring meeting" : "Add recurring meeting"}
      description="Pick the squad or the Manager and how often you meet. Nothing is logged for you: when a meeting is due you log it or skip it with a reason."
      onSubmit={handleSubmit}
      isSubmitting={isSubmitting}
      submitLabel="Save recurring meeting"
      submitDisabled={!canSubmit}
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <FieldLabel htmlFor="plan-meeting-type" required>
            Meeting
          </FieldLabel>
          <Select
            value={meetingType}
            onValueChange={(value) => {
              setMeetingType(value as MeetingPlanType);
              setFieldErrors({});
            }}
            disabled={isEdit}
          >
            <SelectTrigger id="plan-meeting-type" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="team_meeting">Squad meeting</SelectItem>
              <SelectItem value="tl_sync">Manager meeting</SelectItem>
            </SelectContent>
          </Select>
          <FieldError message={fieldErrors.meeting_type} />
        </div>

        {plan ? (
          <InfoCallout
            tone="neutral"
            label={
              <span className="text-muted-foreground">
                With: <span className="text-foreground font-medium">{plan.with_name}</span>
              </span>
            }
          />
        ) : meetingType === "team_meeting" ? (
          <div className="space-y-2">
            <FieldLabel htmlFor="plan-team" required>
              Squad
            </FieldLabel>
            <OptionSelect
              id="plan-team"
              value={teamId}
              options={teams.map((team) => ({ id: team.id, label: team.name }))}
              placeholder="Select a squad..."
              onChange={setTeamId}
            />
            <FieldError
              message={
                startOptions.isError
                  ? "Could not load your squads. Close this dialog and try again."
                  : fieldErrors.team
              }
            />
          </div>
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
            <FieldError message={fieldErrors.counterparty} />
          </div>
        )}

        {existing && <InfoCallout tone="neutral" label="This replaces the current schedule." />}

        <CadenceScheduleFields idPrefix="plan" value={schedule} onFieldChange={setField} />
        <FieldError
          message={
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
