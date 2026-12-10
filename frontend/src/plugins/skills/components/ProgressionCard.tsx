/**
 * Team skill progression for the TL scorecard. Display only.
 *
 * Mounted through PluginSlot("tl-scorecard-progression") with `tlId` and
 * `year`. Renders nothing when the viewer has no skills view grant (403).
 */
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useProgression } from "../hooks/useSkillsQueries";
import type { ProgressionMember, ProgressionSkill } from "../services/skillsService";

export interface ProgressionCardProps {
  tlId: number;
  year: number;
}

const statusOf = (error: unknown): number | undefined =>
  (error as { response?: { status?: number } })?.response?.status;

const SPARK_W = 120;
const SPARK_H = 40;

/** Level 1-5 as a step-free line; a null month breaks the line instead of inventing a point. */
const Sparkline: React.FC<{ levels: (number | null)[]; label: string }> = ({ levels, label }) => {
  const step = levels.length > 1 ? SPARK_W / (levels.length - 1) : 0;
  const yOf = (value: number) => SPARK_H - 4 - ((value - 1) / 4) * (SPARK_H - 8);
  let path = "";
  let pen = false;
  levels.forEach((value, index) => {
    if (value === null) {
      pen = false;
      return;
    }
    path += `${pen ? "L" : "M"}${(index * step).toFixed(1)} ${yOf(value).toFixed(1)} `;
    pen = true;
  });
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
      className="h-10 w-full max-w-30"
      preserveAspectRatio="none"
    >
      <path
        d={path}
        fill="none"
        stroke="hsl(var(--chart-1))"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
};

const describeLevels = (levels: (number | null)[]): string => {
  const rated = levels.filter((v): v is number => v !== null);
  if (rated.length === 0) return "no rating in this period";
  return `level ${rated[0]} to ${rated[rated.length - 1]}`;
};

const SkillRow: React.FC<{ skill: ProgressionSkill }> = ({ skill }) => {
  const levels = skill.monthly.map((m) => m.level);
  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <span className="text-foreground min-w-0 truncate text-sm">{skill.name}</span>
      <Sparkline levels={levels} label={`${skill.name}: ${describeLevels(levels)}`} />
    </li>
  );
};

const MemberRow: React.FC<{ member: ProgressionMember; periodStart: string; year: number }> = ({
  member,
  periodStart,
  year,
}) => {
  const [open, setOpen] = useState(false);
  const averages = member.monthly_average.map((m) => m.value);
  const name = member.name || `Member ${member.user_id}`;
  const historyStarts =
    member.first_rating_date !== null && member.first_rating_date > periodStart
      ? member.first_rating_date
      : null;
  return (
    <li className="border-line-subtle border-t py-3 first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md text-left focus-visible:outline-2"
      >
        <span className="min-w-0">
          <span className="text-foreground block truncate text-sm font-medium">{name}</span>
          <span className="text-muted-foreground block text-xs">
            {`${member.gains} gained, ${member.drops} dropped`}
            {historyStarts ? ` · History starts ${historyStarts}` : ""}
          </span>
        </span>
        <Sparkline
          levels={averages}
          label={`${name} average level in ${year}: ${describeLevels(averages)}`}
        />
      </button>
      {open && (
        <ul className="mt-2 pl-0">
          {member.skills.length === 0 ? (
            <li className="text-muted-foreground py-2 text-xs">
              No skill ratings for this member.
            </li>
          ) : (
            member.skills.map((skill) => <SkillRow key={skill.skill_id} skill={skill} />)
          )}
        </ul>
      )}
    </li>
  );
};

export const ProgressionCard: React.FC<ProgressionCardProps> = ({ tlId, year }) => {
  const periodStart = `${year}-01-01`;
  const periodEnd = `${year}-12-31`;
  const query = useProgression(tlId, periodStart, periodEnd);

  if (query.isError && statusOf(query.error) === 403) {
    return null;
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
        Skill progression, {year}
      </p>

      {query.isLoading && (
        <p aria-busy="true" className="text-muted-foreground text-sm">
          Loading skill progression
        </p>
      )}

      {query.isError && statusOf(query.error) !== 403 && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-muted-foreground text-sm">Skill progression could not be loaded.</p>
          <button
            type="button"
            onClick={() => query.refetch()}
            className="text-primary min-h-11 text-sm font-medium hover:underline"
          >
            Try again
          </button>
        </div>
      )}

      {query.data && (
        <>
          <div className="flex flex-col gap-1">
            <p className="text-foreground text-4xl font-semibold tabular-nums">
              {`${query.data.summary.gains} gained, ${query.data.summary.drops} dropped`}
            </p>
            <p className="text-muted-foreground text-xs">
              {`${query.data.summary.certified} currently certified, dated in ${year}`}
            </p>
          </div>

          {query.data.members.length === 0 ? (
            <p className="text-muted-foreground text-sm">No team members to show for {year}.</p>
          ) : (
            <ul>
              {[...query.data.members]
                .sort((a, b) => b.gains - a.gains || a.user_id - b.user_id)
                .map((member) => (
                  <MemberRow
                    key={member.user_id}
                    member={member}
                    periodStart={periodStart}
                    year={year}
                  />
                ))}
            </ul>
          )}

          <Link
            to="/skills"
            className="text-primary inline-flex min-h-11 items-center text-xs font-medium hover:underline"
          >
            Open Skills Matrix
          </Link>
        </>
      )}
    </div>
  );
};

export default ProgressionCard;
