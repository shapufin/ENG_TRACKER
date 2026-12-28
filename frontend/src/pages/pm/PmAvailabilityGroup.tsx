import { useState } from "react";
import { Link } from "react-router-dom";
import { DrillLink } from "@/components/ui/DrillLink";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { Button } from "@/components/ui/button";
import { formatShortDateRange } from "@/lib/pmLeaveUtils";
import type { PmTeamMember } from "@/services/pmWorkspaceService";
import { PmAbsentPerson, PmLeaveRowPerson } from "./PmAvailabilityPerson";
import { PmTeamLeaveTimeline } from "./PmTeamLeaveTimeline";
import type { AvailabilityGroup } from "./pmAvailability";

export function PmAvailabilityGroupCard({
  group,
  from,
  to,
  today,
  managerIds,
  members,
  holidays,
  lineManagerNames,
  compact,
  rosterLoading,
  onRetryRoster,
}: {
  group: AvailabilityGroup;
  from: string;
  to: string;
  today: string;
  managerIds: ReadonlySet<number>;
  members: PmTeamMember[];
  holidays: ReadonlySet<string>;
  lineManagerNames: ReadonlyMap<number, string>;
  compact: boolean;
  /** A roster this group's total needs is still on its way. */
  rosterLoading: boolean;
  /** Set only when this Line Manager's roster failed to load. */
  onRetryRoster?: () => void;
}) {
  const [showAbsent, setShowAbsent] = useState(false);
  const { lm, peak, total, rows, absent } = group;
  const figures = [
    !lm && `${group.onLeave}${total === null ? "" : ` of ${total}`} on leave`,
    peak &&
      `most out on one day: ${peak.count}${total === null ? "" : ` of ${total}`} (${formatShortDateRange(peak.day, peak.day).slice(0, 5)})`,
    total === null && rosterLoading && "team size loading…",
  ].filter(Boolean);

  return (
    <section
      aria-label={`${group.name}${lm ? " team" : ""} availability`}
      className="border-border bg-card min-w-0 rounded-xl border shadow-xs"
    >
      <div className="border-border/70 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h2 className="text-foreground text-sm font-semibold">
            {lm ? (
              <Link
                to={`/pm/line-managers/${lm.id}`}
                state={{ from: "availability" }}
                className="hover:underline"
              >
                {lm.name}
              </Link>
            ) : (
              group.name
            )}
            {lm?.team_name && (
              <span className="text-muted-foreground font-normal"> · {lm.team_name}</span>
            )}
          </h2>
          <p className="text-muted-foreground text-xs tabular-nums">{figures.join(" · ")}</p>
        </div>
        {lm && (
          <DrillLink to={`/pm/line-managers/${lm.id}`} state={{ from: "availability" }}>
            Open Line Manager
          </DrillLink>
        )}
      </div>
      <div className="space-y-3 px-4 py-3 sm:px-5">
        {onRetryRoster && (
          <ErrorCard
            title={`Could not load roster for ${group.name}`}
            message="Team availability for this manager may be incomplete. Please retry."
            onRetry={onRetryRoster}
          />
        )}
        {rows.length > 0 ? (
          <PmTeamLeaveTimeline
            rows={rows}
            from={from}
            to={to}
            today={today}
            members={members}
            holidays={holidays}
            lineManagerNames={lineManagerNames}
            label={`${group.name} leave timeline`}
            showLegend={false}
            showBalance={false}
            compact={compact}
            renderPerson={(row) => (
              <PmLeaveRowPerson row={row} managerIds={managerIds} today={today} from={from} />
            )}
          />
        ) : (
          <p className="text-muted-foreground text-xs">
            No recorded leave in this range matching the active filters.
          </p>
        )}
        {absent.length > 0 && (
          <div className="space-y-2">
            <Button
              type="button"
              variant="ghost"
              size="control-xs"
              aria-expanded={showAbsent}
              onClick={() => setShowAbsent((open) => !open)}
            >
              + {absent.length} not on leave
            </Button>
            {showAbsent && (
              <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
                {absent.map((person) => (
                  <li key={person.id}>
                    <PmAbsentPerson person={person} today={today} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
