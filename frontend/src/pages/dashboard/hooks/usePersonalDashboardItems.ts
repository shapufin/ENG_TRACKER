import { useMemo } from "react";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import type { OvertimeLog, StandbyLog, LeaveRequest } from "@/types";

interface DashboardData {
  overtimeData?: { results?: OvertimeLog[] };
  standbyData?: { results?: StandbyLog[] };
  leaveData?: { results?: LeaveRequest[] };
  leaveUsedDays: number | null;
  leaveAvailableDays: number | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  recentActivity: any[];
}

export const usePersonalDashboardItems = ({
  overtimeData,
  standbyData,
  leaveData,
  leaveUsedDays,
  leaveAvailableDays,
  recentActivity,
}: DashboardData) => {
  const leaveGoalProgress =
    leaveUsedDays == null || leaveAvailableDays == null
      ? null
      : leaveUsedDays + leaveAvailableDays > 0
        ? (leaveUsedDays / (leaveUsedDays + leaveAvailableDays)) * 100
        : 0;

  const personalTimelineItems = useMemo(() => recentActivity.slice(0, 5), [recentActivity]);

  const upcomingLeaves = useMemo(() => {
    const today = currentBusinessDateISO();
    return (leaveData?.results ?? [])
      .filter((r) => (r.status === "approved" || r.status === "pending") && r.end_date >= today)
      .sort((a, b) => a.start_date.localeCompare(b.start_date))
      .slice(0, 3);
  }, [leaveData]);

  const personalPendingItems = useMemo(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items: any[] = [];
    (overtimeData?.results ?? [])
      .filter((r: OvertimeLog) => r.status === "pending")
      .forEach((r: OvertimeLog) =>
        items.push({
          id: `ot-${r.id}`,
          label: "Overtime Request",
          amount: `${r.hours}h`,
          date: r.date,
          status: "pending",
          detailsPath: "/overtime",
        })
      );
    (standbyData?.results ?? [])
      .filter((r: StandbyLog) => r.status === "pending")
      .forEach((r: StandbyLog) =>
        items.push({
          id: `sb-${r.id}`,
          label: "Standby Request",
          amount: `${r.hours}h`,
          date: r.date,
          status: "pending",
          detailsPath: "/standby",
        })
      );
    (leaveData?.results ?? [])
      .filter((r: LeaveRequest) => r.status === "pending")
      .forEach((r: LeaveRequest) =>
        items.push({
          id: `leave-${r.id}`,
          label: "Leave Request",
          amount: `${r.days_requested}d`,
          date: r.start_date,
          status: "pending",
          detailsPath: "/leave-management",
        })
      );
    return items.slice(0, 4);
  }, [overtimeData, standbyData, leaveData]);

  return {
    leaveGoalProgress,
    personalTimelineItems,
    upcomingLeaves,
    personalPendingItems,
  };
};
