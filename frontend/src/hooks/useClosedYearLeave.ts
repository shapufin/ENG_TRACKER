import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/context/AuthContext";
import { closedYearLeaveError } from "@/lib/leaveRules";
import { leaveService } from "@/services/leaveService";
import type { LeaveRequest } from "@/types";

/** Returns the check a create-leave form runs before sending; the server repeats it. */
export const useClosedYearLeave = () => {
  const { user } = useAuth();
  const { data: settings } = useQuery({
    queryKey: ["admin", "global-settings"],
    queryFn: () => leaveService.getSettings(),
  });
  return (requestType: LeaveRequest["request_type"], startDate: string) =>
    closedYearLeaveError(user, requestType, startDate, settings?.carry_over_applied_year);
};
