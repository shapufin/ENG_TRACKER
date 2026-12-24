import { useMemo } from "react";
import { useCalendarEventQueries } from "./useCalendarEventQueries";
import { useCalendarEventFilters } from "./useCalendarEventFilters";
import { buildCalendarEvents } from "@/lib/calendarEvents";
import type { User } from "@/types";

interface UseCalendarEventsOptions {
  workspaceScope: string;
  hasWorkspaceSelection: boolean;
  canViewTeamData: boolean;
  canFetchCalendarData: boolean;
  allUsers: User[];
  visibleUsers: Set<number>;
  showFilters: boolean;
}

interface UseCalendarEventsReturn {
  events: import("@/components/calendar/types").CalendarEvent[];
  isLoading: boolean;
  hasError: boolean;
  eventsTruncated: boolean;
  /** Unfiltered leave requests, for staffing coverage that must not depend on the visibility filters. */
  leaveRequests: import("@/types").LeaveRequest[];
  showStandby: boolean;
  showVacation: boolean;
  showSick: boolean;
  showRecovery: boolean;
  /** Undefined when no leave has its type withheld, so no "Leave" toggle is offered. */
  showLeave: boolean | undefined;
  setShowStandby: (value: boolean) => void;
  setShowVacation: (value: boolean) => void;
  setShowSick: (value: boolean) => void;
  toggleEventType: (type: "standby" | "vacation" | "sick" | "recovery_holiday" | "leave") => void;
  resetFilters: () => void;
  hiddenFilterCount: number;
  refetch: () => void;
  holidayData: import("@/types").PublicHoliday[] | undefined;
}

export const useCalendarEvents = ({
  workspaceScope,
  hasWorkspaceSelection,
  canFetchCalendarData,
  allUsers,
  visibleUsers,
  showFilters,
}: UseCalendarEventsOptions): UseCalendarEventsReturn => {
  const {
    showStandby,
    setShowStandby,
    showVacation,
    setShowVacation,
    showSick,
    setShowSick,
    showRecovery,
    showLeave,
    toggleEventType,
    resetFilters,
    hiddenFilterCount,
  } = useCalendarEventFilters();

  const {
    standbyData,
    leaveRequestsData,
    holidayData,
    isLoading,
    hasError,
    eventsTruncated,
    refetch,
  } = useCalendarEventQueries({
    workspaceScope,
    hasWorkspaceSelection,
    canFetchCalendarData,
    showStandby,
  });

  const events = useMemo(
    () =>
      buildCalendarEvents(
        standbyData?.results,
        leaveRequestsData?.results,
        holidayData,
        allUsers,
        {
          showStandby,
          showVacation,
          showSick,
          showRecovery,
          showLeave,
          showFilters,
          visibleUsers,
        },
        hasWorkspaceSelection
      ),
    [
      standbyData,
      leaveRequestsData,
      holidayData,
      allUsers,
      showStandby,
      showVacation,
      showSick,
      showRecovery,
      showLeave,
      showFilters,
      visibleUsers,
      hasWorkspaceSelection,
    ]
  );

  return {
    events,
    isLoading,
    hasError,
    eventsTruncated,
    leaveRequests: leaveRequestsData?.results ?? [],
    showStandby,
    showVacation,
    showSick,
    showRecovery,
    showLeave: leaveRequestsData?.results?.some((r) => (r.request_type as string) === "leave")
      ? showLeave
      : undefined,
    setShowStandby,
    setShowVacation,
    setShowSick,
    toggleEventType,
    resetFilters,
    hiddenFilterCount,
    refetch,
    holidayData,
  };
};
