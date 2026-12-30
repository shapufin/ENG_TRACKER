import { currentBusinessDateISO } from "./date-format-utils";
import type { LeaveRequest } from "@/types";

type Viewer = { id: number; is_staff?: boolean; is_superuser?: boolean } | null | undefined;

const isAdministrator = (viewer: Viewer) => Boolean(viewer?.is_staff || viewer?.is_superuser);

/**
 * Approved leave that has started is a record: its owner can no longer edit or delete it.
 * Mirrors `LeaveRequestViewSet._is_own_taken_leave`; the server decides.
 */
export const isOwnTakenLeave = (
  viewer: Viewer,
  leave: { user?: number; status: string; start_date: string }
): boolean =>
  !!viewer &&
  leave.user === viewer.id &&
  !isAdministrator(viewer) &&
  leave.status === "approved" &&
  leave.start_date.slice(0, 10) <= currentBusinessDateISO();

/**
 * Why a new request cannot start on `startDate`, or undefined when it can. A year is closed
 * once the rollover of the next one ran; only administrators may add to it, and only sick leave.
 */
export const closedYearLeaveError = (
  viewer: Viewer,
  requestType: LeaveRequest["request_type"],
  startDate: string,
  rolloverYear: number | null | undefined
): string | undefined => {
  const year = Number(startDate.slice(0, 4));
  if (!rolloverYear || year >= rolloverYear) return undefined;
  if (requestType === "sick" && isAdministrator(viewer)) return undefined;
  return `Year ${year} is closed. Only an administrator can record leave for it, and only sick leave.`;
};
