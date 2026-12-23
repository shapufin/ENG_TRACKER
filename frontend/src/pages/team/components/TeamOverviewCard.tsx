import React from "react";
import { KpiStrip, type KpiStripItem } from "@/components/ui/KpiStrip";
import { LAYOUT_ID } from "@/lib/motion";

interface TeamOverviewCardProps {
  memberCount: number;
  teamCount: number;
  vacationDaysLeft: number;
  overtimeHours: number;
  standbyHours: number;
  pendingOvertimeHours?: number;
  pendingStandbyHours?: number;
  activeTab?: "overtime" | "standby" | "leave";
  onSelectLeave?: () => void;
  onSelectOvertime?: () => void;
  onSelectStandby?: () => void;
}

export const TeamOverviewCard: React.FC<TeamOverviewCardProps> = ({
  memberCount,
  teamCount,
  vacationDaysLeft,
  overtimeHours,
  standbyHours,
  pendingOvertimeHours = 0,
  pendingStandbyHours = 0,
  activeTab,
  onSelectLeave,
  onSelectOvertime,
  onSelectStandby,
}) => {
  const avgVacation =
    memberCount > 0 ? `${(vacationDaysLeft / memberCount).toFixed(1)} avg / member` : undefined;

  const items: KpiStripItem[] = [
    {
      id: "members",
      label: "Team members",
      value: String(memberCount),
      subtext: `Across ${teamCount} ${teamCount === 1 ? "team" : "teams"}`,
      tone: "default",
    },
    {
      id: "leave",
      label: "Vacation Left",
      value: vacationDaysLeft.toFixed(1),
      unit: "d",
      subtext: avgVacation,
      tone: "success",
      active: activeTab === "leave",
      activeTag: "Leave",
      idleTag: "View leave",
      slidingIndicator: true,
      onClick: onSelectLeave,
    },
    {
      id: "overtime",
      label: "Overtime (Mo)",
      value: overtimeHours.toFixed(2),
      unit: "h",
      subtext:
        pendingOvertimeHours > 0
          ? `+${pendingOvertimeHours.toFixed(1)}h awaiting approval`
          : "All monthly overtime approved",
      tone: "warning",
      active: activeTab === "overtime",
      activeTag: "Overtime",
      idleTag: "View overtime",
      slidingIndicator: true,
      onClick: onSelectOvertime,
    },
    {
      id: "standby",
      label: "Standby (Mo)",
      value: standbyHours.toFixed(2),
      unit: "h",
      subtext:
        pendingStandbyHours > 0
          ? `+${pendingStandbyHours.toFixed(1)}h awaiting approval`
          : "All standby shifts approved",
      tone: "danger",
      active: activeTab === "standby",
      activeTag: "Standby",
      idleTag: "View standby",
      slidingIndicator: true,
      onClick: onSelectStandby,
    },
  ];

  return (
    <KpiStrip ariaLabel="Team summary" layoutId={LAYOUT_ID.teamOverviewKpiBar} items={items} />
  );
};
