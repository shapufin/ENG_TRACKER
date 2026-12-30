import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";
import {
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_GRID_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_ROW_HOVER_CLASS,
} from "@/components/ui/tableStyles";
import { cn } from "@/lib/utils";
import { getInitials } from "@/lib/pmLeaveUtils";
import { matrixService } from "@/plugins/skills/services/skillsService";
import type { TeamMatrixRow } from "@/plugins/skills/types/skills";
import type { PmTeamMember } from "@/services/pmWorkspaceService";
import { PmEmployeeDrawer } from "./PmEmployeeDrawer";

interface PmSkillsTabProps {
  managerId: number;
  teamMembers: PmTeamMember[];
  today: string;
}

type SkillsView = "summary" | "matrix";

interface SkillRating {
  skillId: number;
  name: string;
  level: number;
}

interface SkillColumn {
  id: number;
  name: string;
}

interface CoverageCard {
  skill: SkillColumn;
  proficient: number;
  average: number;
  rated: number;
  covered: boolean;
}

const MIN_RATINGS_FOR_WEAKEST = 3;
const COVERAGE_CARD_COUNT = 6;

async function loadSkillsMatrix(managerId: number): Promise<TeamMatrixRow[]> {
  const rows = new Map<number, TeamMatrixRow>();
  for (const filters of [{ albanian_tl: managerId }, { italian_tl: managerId }]) {
    const seen = new Set<string>();
    let page = 1;
    for (;;) {
      const result = await matrixService.matrix({ ...filters, page, page_size: 100 });
      for (const row of result.results) rows.set(row.user_id, row);
      if (!result.next) break;
      if (seen.has(result.next) || result.results.length === 0)
        throw new Error("Skills pagination did not advance");
      seen.add(result.next);
      page += 1;
    }
  }
  return Array.from(rows.values());
}

function ratingsByMember(rows: TeamMatrixRow[], teamIds: Set<number>) {
  const map = new Map<number, Map<number, SkillRating>>();
  for (const row of rows) {
    if (!teamIds.has(row.user_id)) continue;
    const skills = new Map<number, SkillRating>();
    for (const skill of row.skills) {
      const existing = skills.get(skill.skill_id);
      if (!existing || skill.level > existing.level) {
        skills.set(skill.skill_id, {
          skillId: skill.skill_id,
          name: skill.skill_name,
          level: skill.level,
        });
      }
    }
    map.set(row.user_id, skills);
  }
  return map;
}

function sortedRatings(ratings: SkillRating[]): SkillRating[] {
  return [...ratings].sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
}

function SkillDots({ level }: { level: number }) {
  return (
    <span role="img" aria-label={`${level} of 5`} className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((step) => (
        <span
          key={step}
          className={cn("h-1.5 w-1.5 rounded-full", step <= level ? "bg-primary" : "bg-border")}
        />
      ))}
    </span>
  );
}

export const PmSkillsTab: React.FC<PmSkillsTabProps> = ({ managerId, teamMembers, today }) => {
  const [view, setView] = useState<SkillsView>("summary");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const skills = useQuery({
    queryKey: ["pm", "skills", "matrix", managerId],
    queryFn: () => loadSkillsMatrix(managerId),
  });

  const { columns, ratingsMap, coverage, members } = useMemo(() => {
    const teamIds = new Set(teamMembers.map((member) => member.id));
    const ratingsMap = ratingsByMember(skills.data ?? [], teamIds);
    const byId = new Map<number, SkillColumn>();
    for (const ratings of ratingsMap.values()) {
      for (const rating of ratings.values()) {
        if (!byId.has(rating.skillId)) {
          byId.set(rating.skillId, { id: rating.skillId, name: rating.name });
        }
      }
    }
    const columns = Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));

    const coverage: CoverageCard[] = columns
      .map((skill) => {
        const levels = teamMembers
          .map((member) => ratingsMap.get(member.id)?.get(skill.id)?.level)
          .filter((level): level is number => typeof level === "number");
        const proficient = levels.filter((level) => level >= 4).length;
        const average =
          levels.length > 0 ? levels.reduce((sum, level) => sum + level, 0) / levels.length : 0;
        return {
          skill,
          proficient,
          average,
          rated: levels.length,
          covered: proficient > 0,
        };
      })
      .sort((a, b) => b.rated - a.rated || a.skill.name.localeCompare(b.skill.name))
      .slice(0, COVERAGE_CARD_COUNT);

    const members = teamMembers.map((member) => {
      const ratings = Array.from(ratingsMap.get(member.id)?.values() ?? []);
      const sorted = sortedRatings(ratings);
      return {
        member,
        strongest: sorted.slice(0, 2),
        weakest: ratings.length >= MIN_RATINGS_FOR_WEAKEST ? sorted[sorted.length - 1] : null,
        ratingCount: ratings.length,
        ratings: sorted,
      };
    });

    return { columns, ratingsMap, coverage, members };
  }, [skills.data, teamMembers]);

  const hasRatings = columns.length > 0;

  return (
    <section
      aria-label="Team skills"
      className="border-border bg-card shadow-card space-y-4 rounded-xl border p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-foreground text-sm font-semibold">Team skills</h2>
          {hasRatings && (
            <Badge variant="secondary" className="font-mono text-xs tabular-nums">
              {teamMembers.length}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasRatings && (
            <SegmentedSwitch<SkillsView>
              ariaLabel="Skills view"
              size="xs"
              tone="view"
              value={view}
              onChange={setView}
              options={[
                { value: "summary", label: "Summary" },
                { value: "matrix", label: "Full matrix" },
              ]}
            />
          )}
          <span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Read-only ratings
          </span>
        </div>
      </div>

      {skills.isLoading ? (
        <div className="space-y-2" role="status" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="bg-muted h-10 animate-pulse rounded-md" />
          ))}
        </div>
      ) : skills.isError ? (
        <ErrorCard
          title="Skills unavailable"
          message="Team skills could not be loaded."
          onRetry={() => void skills.refetch()}
        />
      ) : !hasRatings ? (
        <p className="text-muted-foreground p-8 text-center text-sm">
          {teamMembers.length === 0
            ? "No team members are currently in scope."
            : "No skill ratings recorded for this team."}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
            {coverage.map((card) => (
              <div
                key={card.skill.id}
                className={cn(
                  "rounded-xl border p-3 shadow-xs",
                  card.covered
                    ? "border-border bg-card"
                    : "border-tone-warning-border bg-tone-warning-surface"
                )}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <span className="text-foreground truncate text-xs font-semibold">
                    {card.skill.name}
                  </span>
                  <Badge
                    variant={card.covered ? "secondary" : "outline"}
                    className={cn(
                      "shrink-0 text-xs font-semibold",
                      !card.covered &&
                        "border-tone-warning-border bg-tone-warning-surface text-tone-warning-text"
                    )}
                  >
                    {card.covered ? "Covered" : "Gap"}
                  </Badge>
                </div>
                <p className="mt-2 flex items-baseline justify-between gap-1 text-xs tabular-nums">
                  <span className="text-muted-foreground">{card.proficient} at level 4+</span>
                  <span className="text-foreground font-mono font-medium">
                    avg {card.average.toFixed(1)}
                  </span>
                </p>
                <p className="text-muted-foreground mt-0.5 text-xs tabular-nums">
                  {card.rated} of {teamMembers.length} rated
                </p>
              </div>
            ))}
          </div>

          {view === "summary" ? (
            <>
              <div className="border-border bg-card divide-line-subtle divide-y overflow-hidden rounded-xl border lg:hidden">
                {members.map(({ member, strongest, weakest, ratingCount }) => (
                  <div key={member.id} className="space-y-2 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="bg-muted text-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                        >
                          {getInitials(member.name)}
                        </span>
                        <div className="min-w-0">
                          <p className="text-foreground truncate text-sm font-medium">
                            {member.name}
                          </p>
                          <p className="text-muted-foreground truncate text-xs">
                            {[member.team_name, member.seniority].filter(Boolean).join(" · ") ||
                              "Team member"}
                          </p>
                        </div>
                      </div>
                      <PmEmployeeDrawer
                        member={member}
                        today={today}
                        initialTab="skills"
                        triggerLabel="Open"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      {strongest.length ? (
                        strongest.map((rating) => (
                          <span key={rating.skillId} className="inline-flex items-center gap-1.5">
                            <span className="text-foreground font-medium">{rating.name}</span>
                            <SkillDots level={rating.level} />
                          </span>
                        ))
                      ) : (
                        <span className="text-muted-foreground">No ratings recorded</span>
                      )}
                    </div>
                    <p className="text-xs">
                      {weakest ? (
                        <span className="border-tone-warning-border bg-tone-warning-surface text-tone-warning-text inline-flex items-center rounded-md border px-2 py-0.5 font-medium">
                          Weakest: {weakest.name} · {weakest.level}/5
                        </span>
                      ) : (
                        <span className="text-muted-foreground">
                          {ratingCount === 0
                            ? "No ratings recorded"
                            : "Not enough ratings for a weakest skill"}
                        </span>
                      )}
                    </p>
                    {member.clients.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {member.clients.slice(0, 3).map((client) => (
                          <Badge key={client} variant="outline" className="text-xs font-normal">
                            {client}
                          </Badge>
                        ))}
                        {member.clients.length > 3 && (
                          <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                            +{member.clients.length - 3}
                          </Badge>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="border-border bg-card hidden overflow-x-auto rounded-xl border lg:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className={TABLE_HEAD_ROW_CLASS}>
                      <th className={TABLE_HEAD_CELL_CLASS}>Employee</th>
                      <th className={TABLE_HEAD_CELL_CLASS}>Strongest 2 skills</th>
                      <th className={TABLE_HEAD_CELL_CLASS}>Weakest skill</th>
                      <th className={TABLE_HEAD_CELL_CLASS}>Clients</th>
                      <th className={cn(TABLE_HEAD_CELL_CLASS, "text-right")}>
                        <span className="sr-only">Open</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                    {members.map(({ member, strongest, weakest, ratings }) => (
                      <Fragment key={member.id}>
                        <tr className={TABLE_ROW_HOVER_CLASS}>
                          <td className={TABLE_BODY_CELL_CLASS}>
                            <div className="flex items-center gap-2.5">
                              <span
                                aria-hidden="true"
                                className="bg-muted text-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                              >
                                {getInitials(member.name)}
                              </span>
                              <div className="min-w-0">
                                <p className="text-foreground truncate font-medium">
                                  {member.name}
                                </p>
                                <p className="text-muted-foreground truncate text-xs">
                                  {[member.team_name, member.seniority]
                                    .filter(Boolean)
                                    .join(" · ") || "Team member"}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className={TABLE_BODY_CELL_CLASS}>
                            {strongest.length ? (
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                {strongest.map((rating) => (
                                  <span
                                    key={rating.skillId}
                                    className="inline-flex items-center gap-1.5"
                                  >
                                    <span className="text-foreground text-xs font-medium">
                                      {rating.name}
                                    </span>
                                    <SkillDots level={rating.level} />
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-muted-foreground text-xs">
                                No ratings recorded
                              </span>
                            )}
                          </td>
                          <td className={TABLE_BODY_CELL_CLASS}>
                            {weakest ? (
                              <span className="border-tone-warning-border bg-tone-warning-surface text-tone-warning-text inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap">
                                {weakest.name} · {weakest.level}/5
                              </span>
                            ) : (
                              <span className="text-muted-foreground text-xs">—</span>
                            )}
                          </td>
                          <td className={TABLE_BODY_CELL_CLASS}>
                            {member.clients.length === 0 ? (
                              <span className="text-muted-foreground text-xs">No clients</span>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1">
                                {member.clients.slice(0, 2).map((client) => (
                                  <Badge
                                    key={client}
                                    variant="outline"
                                    className="text-xs font-normal"
                                  >
                                    {client}
                                  </Badge>
                                ))}
                                {member.clients.length > 2 && (
                                  <Badge
                                    variant="secondary"
                                    className="font-mono text-xs tabular-nums"
                                  >
                                    +{member.clients.length - 2}
                                  </Badge>
                                )}
                              </div>
                            )}
                          </td>
                          <td className={cn(TABLE_BODY_CELL_CLASS, "text-right")}>
                            <div className="flex items-center justify-end gap-3">
                              {ratings.length > 0 && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="control-xs"
                                  aria-expanded={expandedId === member.id}
                                  aria-label={`Bars for ${member.name}`}
                                  onClick={() =>
                                    setExpandedId((id) => (id === member.id ? null : member.id))
                                  }
                                >
                                  Bars
                                  <ChevronDown
                                    aria-hidden="true"
                                    className={cn(
                                      "ml-1 h-3 w-3",
                                      expandedId === member.id && "rotate-180"
                                    )}
                                  />
                                </Button>
                              )}
                              <PmEmployeeDrawer
                                member={member}
                                today={today}
                                initialTab="skills"
                                triggerLabel="Open"
                              />
                            </div>
                          </td>
                        </tr>
                        {expandedId === member.id && (
                          <tr>
                            <td colSpan={5} className="bg-muted/40 px-3 py-3">
                              <ul
                                aria-label={`Skill levels of ${member.name}`}
                                className="grid gap-x-8 gap-y-2 md:grid-cols-2 xl:grid-cols-3"
                              >
                                {ratings.map((rating) => (
                                  <li
                                    key={rating.skillId}
                                    className="flex items-center gap-2 text-xs"
                                  >
                                    <span
                                      className="text-foreground w-36 truncate"
                                      title={rating.name}
                                    >
                                      {rating.name}
                                    </span>
                                    <span
                                      aria-hidden="true"
                                      className="bg-border h-1.5 flex-1 overflow-hidden rounded-full"
                                    >
                                      <span
                                        className="bg-primary block h-full rounded-full"
                                        style={{ width: `${rating.level * 20}%` }}
                                      />
                                    </span>
                                    <span className="text-foreground font-mono tabular-nums">
                                      {rating.level}/5
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="border-border bg-card overflow-x-auto rounded-xl border">
              <div
                role="table"
                aria-label="Skill matrix"
                className="min-w-max"
                style={{
                  ["--skills-matrix-cols" as string]: `11rem repeat(${columns.length}, 4.5rem)`,
                }}
              >
                <div
                  role="row"
                  className={cn(
                    TABLE_HEAD_GRID_CLASS,
                    "grid grid-cols-[var(--skills-matrix-cols)]"
                  )}
                >
                  <div role="columnheader" className="bg-card sticky left-0 z-20">
                    Employee
                  </div>
                  {columns.map((skill) => (
                    <div
                      key={skill.id}
                      role="columnheader"
                      className="text-center"
                      title={skill.name}
                    >
                      <span className="block truncate">{skill.name}</span>
                    </div>
                  ))}
                </div>
                <div role="rowgroup" className={TABLE_BODY_DIVIDER_CLASS}>
                  {members.map(({ member }) => {
                    const ratings = ratingsMap.get(member.id);
                    return (
                      <div
                        key={member.id}
                        role="row"
                        className="group grid grid-cols-[var(--skills-matrix-cols)] gap-4 px-3 py-2.5"
                      >
                        <div
                          role="cell"
                          className="bg-card group-hover:bg-table-hover sticky left-0 z-10 flex items-center gap-2.5"
                        >
                          <span
                            aria-hidden="true"
                            className="bg-muted text-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                          >
                            {getInitials(member.name)}
                          </span>
                          <div className="min-w-0">
                            <p className="text-foreground truncate font-medium">{member.name}</p>
                            <p className="text-muted-foreground truncate text-xs">
                              {member.seniority ?? member.team_name ?? "Team member"}
                            </p>
                          </div>
                        </div>
                        {columns.map((skill) => {
                          const level = ratings?.get(skill.id)?.level;
                          return (
                            <div key={skill.id} role="cell" className="text-center">
                              {typeof level === "number" ? (
                                <span className="text-foreground font-mono text-xs font-semibold tabular-nums">
                                  {level}/5
                                </span>
                              ) : (
                                <>
                                  <span className="text-muted-foreground" aria-hidden="true">
                                    –
                                  </span>
                                  <span className="sr-only">Not rated</span>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
