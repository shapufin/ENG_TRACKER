import React from "react";
import { CalendarClock, ShieldAlert, Target, Users } from "lucide-react";
import type { TeamMemberSummary } from "../../types/tlScorecard";
import { MetricTile, ProgressRing } from "../scorecard/primitives";
import { isOneOnOneDue } from "./teamMeta";

/** The four team figures, all counted from the roster already loaded. */
export const TeamSnapshot: React.FC<{ members: TeamMemberSummary[] }> = ({ members }) => {
  const total = members.length;
  const due = members.filter(isOneOnOneDue);
  const overdue = due.filter((m) => m.meetings.plan?.status === "overdue").length;
  const scheduled = members.some((m) => m.meetings.plan !== null);
  const goals = members.filter((m) => m.epr.goal_setting_done).length;
  const finals = members.filter((m) => m.epr.final_review_done).length;
  const finalPct = Math.round((finals / Math.max(1, total)) * 100);
  const openPips = members.filter((m) => m.governance.open_pip).length;
  const openAbsences = members.reduce((sum, m) => sum + m.governance.open_absences, 0);
  const openGovernance = openPips + openAbsences;

  const dueSubtext = () => {
    if (!scheduled) return "No schedules set";
    if (due.length === 0) return "All on schedule";
    return overdue > 0 ? `${overdue} overdue` : "Due today";
  };

  return (
    <div role="group" aria-label="Team snapshot" className="border-b">
      <p className="text-muted-foreground border-b px-4 py-2 text-xs">
        All reports. Search and filters do not change these figures.
      </p>
      <div className="bg-border grid grid-cols-1 gap-px sm:grid-cols-2 lg:grid-cols-4">
        <MetricTile
          flat
          label="Direct reports"
          value={total}
          tone="info"
          icon={<Users className="h-3.5 w-3.5" aria-hidden="true" />}
          subtext="Active scoreable team"
        />
        <MetricTile
          flat
          label="1-on-1s due"
          value={due.length}
          tone={due.length === 0 ? "success" : "warning"}
          icon={<CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />}
          subtext={dueSubtext()}
        />
        <MetricTile
          flat
          label="EPR final reviews"
          value={`${finals}/${total}`}
          tone="success"
          icon={<Target className="h-3.5 w-3.5" aria-hidden="true" />}
          subtext={`Goals set ${goals}/${total}`}
          trailing={
            <ProgressRing
              percent={finalPct}
              tone="success"
              label={`${finalPct}%`}
              ariaLabel="EPR final review progress"
            />
          }
        />
        <MetricTile
          flat
          label="Open governance"
          value={openGovernance}
          tone={openGovernance === 0 ? "success" : "warning"}
          icon={<ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />}
          subtext={`${openPips} PIPs · ${openAbsences} absences`}
        />
      </div>
    </div>
  );
};
