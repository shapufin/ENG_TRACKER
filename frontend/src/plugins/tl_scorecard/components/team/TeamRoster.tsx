import React, { useMemo, useState } from "react";
import { Eye, EyeOff, Repeat } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/Chip";
import { DataTable } from "@/components/ui/DataTable";
import { FilterToolbar } from "@/components/ui/FilterToolbar";
import { SearchField } from "@/components/ui/SearchField";
import { cn } from "@/lib/utils";
import type { TeamMemberSummary } from "../../types/tlScorecard";
import { SCORECARD_CARD_CLASS, SectionBand } from "../scorecard/primitives";
import { TEAM_CARD, buildRosterColumns } from "./rosterColumns";
import { inRosterScope, type RosterScope } from "./teamMeta";

const SCOPES: { id: RosterScope; label: string }[] = [
  { id: "all", label: "All" },
  { id: "due", label: "Due or overdue" },
  { id: "epr", label: "EPR pending" },
];

const rowTint = (member: TeamMemberSummary): string => {
  const status = member.meetings.plan?.status;
  if (status === "overdue") return "bg-tone-danger-surface hover:bg-tone-danger-border/40";
  if (status === "due") return "bg-tone-info-surface hover:bg-tone-info-border/40";
  return "hover:bg-table-hover";
};

interface TeamRosterProps {
  members: TeamMemberSummary[];
  canHold: boolean;
  onOpenMember: (member: TeamMemberSummary) => void;
  onLogMeeting: (member: TeamMemberSummary) => void;
  onSchedule: () => void;
}

/** The direct reports table with its search, scope chips and pay mask. */
export const TeamRoster: React.FC<TeamRosterProps> = ({
  members,
  canHold,
  onOpenMember,
  onLogMeeting,
  onSchedule,
}) => {
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<RosterScope>("all");
  const [showWages, setShowWages] = useState(false);
  const columns = useMemo(
    () => buildRosterColumns(onLogMeeting, showWages, canHold),
    [onLogMeeting, showWages, canHold]
  );
  const needle = search.trim().toLowerCase();
  const rows = useMemo(
    () =>
      members.filter(
        (member) =>
          inRosterScope(member, scope) &&
          (!needle ||
            [member.full_name, member.code, member.email].some((text) =>
              text?.toLowerCase().includes(needle)
            ))
      ),
    [members, scope, needle]
  );

  return (
    <SectionBand
      divider
      title="Direct Reports Roster"
      description="Click a row to inspect leave, EPR, 1-on-1 cadence, and compensation"
      actions={
        <>
          <Button
            type="button"
            variant="outline"
            size="control-xs"
            onClick={() => setShowWages((prev) => !prev)}
          >
            {showWages ? (
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {showWages ? "Hide pay" : "Show pay"}
          </Button>
          <Button type="button" size="control-xs" onClick={onSchedule}>
            <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
            Set recurring 1-on-1
          </Button>
        </>
      }
    >
      <div className={cn(SCORECARD_CARD_CLASS, "overflow-hidden p-0")}>
        <DataTable
          embedded
          columns={columns}
          data={rows}
          getRowId={(row) => String(row.id)}
          onRowClick={onOpenMember}
          getRowClassName={rowTint}
          mobileCard={TEAM_CARD}
          enableColumnVisibility
          columnsMenuProps={{ size: "control-sm" }}
          storageKey="tl-scorecard-team-roster"
          emptyMessage="No team members match these filters."
          renderToolbar={(columnsMenu) => (
            <FilterToolbar className="border-line-subtle gap-2 border-b px-4 py-3">
              <FilterToolbar.Search>
                <SearchField
                  slashFocus
                  controlSize="sm"
                  value={search}
                  onChange={setSearch}
                  placeholder="Search team members"
                  aria-label="Search team members"
                />
              </FilterToolbar.Search>
              <div className="flex flex-wrap items-center gap-1.5">
                <div role="group" aria-label="Roster filter" className="flex flex-wrap gap-1.5">
                  {SCOPES.map((option) => (
                    <Chip
                      key={option.id}
                      pressed={scope === option.id}
                      onClick={() => setScope(option.id)}
                    >
                      {option.label}{" "}
                      <span className="tabular-nums">
                        {members.filter((m) => inRosterScope(m, option.id)).length}
                      </span>
                    </Chip>
                  ))}
                </div>
                {columnsMenu}
              </div>
            </FilterToolbar>
          )}
        />
      </div>
    </SectionBand>
  );
};
