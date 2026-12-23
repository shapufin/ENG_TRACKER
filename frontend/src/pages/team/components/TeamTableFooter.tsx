import type { ClusteredLeaveRequest } from "@/lib/leaveRangeGroups";
import { buildMonthlyLeaveSections } from "@/lib/leaveRangeGroups";
import type { DayGroupedOvertimeLog } from "@/lib/overtimeDayGroups";
import { buildMonthlyOvertimeSections } from "@/lib/overtimeDayGroups";
import type { StandbyRotationLog } from "@/lib/standbyDayGroups";
import { buildMonthlyStandbySections } from "@/lib/standbyDayGroups";
import type { TeamTab } from "../hooks/useTeamWorkspaceState";

interface TeamTableFooterProps {
  activeTab: TeamTab;
  displayOvertime: DayGroupedOvertimeLog[];
  displayStandby: StandbyRotationLog[];
  displayLeaves: ClusteredLeaveRequest[];
  isRangeMode: boolean;
}

const pluralize = (count: number, singular: string, plural?: string) =>
  `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;

/** Summary for the currently visible Team Overview rows and their grouping mode. */
export const TeamTableFooter = ({
  activeTab,
  displayOvertime,
  displayStandby,
  displayLeaves,
  isRangeMode,
}: TeamTableFooterProps) => {
  if (activeTab === "overtime") {
    const sections = buildMonthlyOvertimeSections(displayOvertime);
    const hours = sections.reduce((sum, section) => sum + section.totalHours, 0);

    if (!isRangeMode) {
      return (
        <>
          <span>
            Showing {pluralize(displayOvertime.length, "entry", "entries")} across{" "}
            {pluralize(sections.length, "month")}
          </span>
          <span aria-hidden="true">·</span>
          <span>{hours.toFixed(1)}h total</span>
        </>
      );
    }

    const blocks = displayOvertime.reduce((sum, row) => sum + (row.blocks?.length ?? 1), 0);
    return (
      <>
        <span>
          Showing {pluralize(displayOvertime.length, "day")} ({pluralize(blocks, "block")}) across{" "}
          {pluralize(sections.length, "month")}
        </span>
        <span aria-hidden="true">·</span>
        <span>{hours.toFixed(1)}h total</span>
        <span className="text-muted-foreground ml-auto text-xs">
          Multiple overtime blocks on the same day are grouped automatically — click to expand
          individual blocks
        </span>
      </>
    );
  }

  if (activeTab === "standby") {
    const sections = buildMonthlyStandbySections(displayStandby);
    const days = displayStandby.reduce((sum, row) => sum + (row.day_count ?? 1), 0);
    const shifts = displayStandby.reduce((sum, row) => sum + (row.segments?.length ?? 1), 0);
    const hours = sections.reduce((sum, section) => sum + section.totalHours, 0);
    return (
      <>
        <span>
          Showing {pluralize(days, "day")} ({pluralize(shifts, "shift")}) across{" "}
          {pluralize(sections.length, "month")}
        </span>
        <span aria-hidden="true">·</span>
        <span>{hours.toFixed(0)}h total</span>
      </>
    );
  }

  const sections = buildMonthlyLeaveSections(displayLeaves);
  const totalDays = sections.reduce((sum, section) => sum + section.totalDays, 0);
  // Request count includes rejected rows; the day total intentionally excludes their days.
  return (
    <>
      <span>
        Showing {pluralize(displayLeaves.length, "request")} across{" "}
        {pluralize(sections.length, "month")}
      </span>
      <span aria-hidden="true">·</span>
      <span>{totalDays}d total</span>
    </>
  );
};
