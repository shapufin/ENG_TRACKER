import { isOwnTakenLeave } from "@/lib/leaveRules";
import type { CalendarEvent } from "../types";

interface UseEventActionPermissionsOptions {
  event: CalendarEvent;
  currentUser: { id: number; is_staff?: boolean; is_superuser?: boolean } | null;
  canViewTeamData: boolean;
}

export const useEventActionPermissions = ({
  event,
  currentUser,
  canViewTeamData,
}: UseEventActionPermissionsOptions) => {
  const isOwnRecord = currentUser && event.userId === currentUser.id;
  const isTL = canViewTeamData;
  const isHoliday = event.type === "holiday";
  const isSick = event.type === "sick";
  const isTakenLeave =
    event.type !== "standby" &&
    !isHoliday &&
    isOwnTakenLeave(currentUser, {
      user: event.userId,
      status: event.status,
      start_date: event.start,
    });
  const isPending = event.status === "pending";

  return {
    showEdit: isOwnRecord && !isTakenLeave && !isHoliday && event.type !== "standby",
    showDelete: (isOwnRecord || isTL) && !isTakenLeave && !isHoliday && event.type !== "leave",
    showApprovalActions:
      isTL && !isOwnRecord && !isHoliday && !isSick && event.type !== "leave" && isPending,
    showNoActionsMessage: !isOwnRecord && !isTL && !isHoliday && !isSick,
    isHoliday,
    isSick,
    isPending,
    isOwnRecord,
  };
};
