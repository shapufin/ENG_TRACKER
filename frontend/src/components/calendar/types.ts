export type CalendarEventType =
  | "standby"
  | "vacation"
  | "sick"
  | "recovery_holiday"
  | "leave"
  | "holiday";
export type CalendarEventStatus = "pending" | "approved" | "rejected";
export type CalendarViewMode = "month" | "week" | "timeline" | "list";
export type CalendarDensity = "normal" | "compact";

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  type: CalendarEventType;
  status: CalendarEventStatus;
  userId?: number;
  userName?: string;
  /** Tech + held level labels, e.g. ["Infrastructure L3"]. */
  userTechLevels?: string[];
  hours?: number;
  /** A bundled standby day lists every record id so actions reach all its shifts. */
  segmentIds?: number[];
  /** The ids still awaiting a decision, for approve and reject. */
  pendingSegmentIds?: number[];
  days?: number;
  isHalfDay?: boolean;
  halfDayPeriod?: "morning" | "afternoon";
  description?: string;
  clientNames?: string[];
  compactLabel: string;
  leaveBalance?: {
    total_days: number;
    used_days: number;
    pending_days: number;
    available_days: number;
    effective_available_days?: number;
    is_carry_over?: boolean;
    expires_at?: string | null;
  };
}
