import type { Tone } from "@/components/ui/tone";
import { currentBusinessDateISO, formatDateDDMMYYYY } from "@/lib/date-format-utils";
import type { MeetingPlan, MeetingPlanStatus } from "../../types/tlScorecard";
import { ONE_ON_ONE_STATUS_LABEL, ONE_ON_ONE_STATUS_TONE } from "./oneOnOneMeta";

/** A plan that can still be held; `inactive` has no slot at all. */
export type ActiveMeetingPlanStatus = Exclude<MeetingPlanStatus, "inactive">;

/** The same wording and tone as the 1-on-1 slots, so a due meeting reads the same everywhere. */
export const MEETING_PLAN_STATUS_LABEL: Record<ActiveMeetingPlanStatus, string> = {
  overdue: ONE_ON_ONE_STATUS_LABEL.overdue,
  due: ONE_ON_ONE_STATUS_LABEL.due,
  upcoming: ONE_ON_ONE_STATUS_LABEL.upcoming,
};

export const MEETING_PLAN_STATUS_TONE: Record<ActiveMeetingPlanStatus, Tone> = {
  overdue: ONE_ON_ONE_STATUS_TONE.overdue,
  due: ONE_ON_ONE_STATUS_TONE.due,
  upcoming: ONE_ON_ONE_STATUS_TONE.upcoming,
};

export const meetingPlanKindLabel = (plan: MeetingPlan): string =>
  plan.meeting_type === "team_meeting" ? "Squad meeting" : "Manager meeting";

/** "Moved from 18/11/2026 (public holiday)"; null when the slot did not move. */
export const meetingPlanMovedNote = (plan: MeetingPlan): string | null => {
  if (!plan.moved_from || !plan.moved_reason) return null;
  const why = plan.moved_reason === "holiday" ? "public holiday" : "your leave";
  return `Moved from ${formatDateDDMMYYYY(plan.moved_from)} (${why})`;
};

/** Only a slot that is due or overdue can be skipped. */
export const canSkipMeetingPlan = (plan: MeetingPlan): boolean =>
  plan.status === "due" || plan.status === "overdue";

/**
 * The date to log: the due date when it is today or earlier (an overdue meeting is
 * logged on its slot), otherwise today for an upcoming one.
 */
export const meetingPlanLogDate = (plan: Pick<MeetingPlan, "next_due_on">): string => {
  const today = currentBusinessDateISO();
  return plan.next_due_on && plan.next_due_on <= today ? plan.next_due_on : today;
};
