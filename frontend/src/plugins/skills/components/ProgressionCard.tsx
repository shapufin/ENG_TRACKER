/**
 * Team skill progression for the TL scorecard. Display only.
 *
 * Mounted by plugins/tlScorecardRoute.tsx with `tlId` and `year`. Renders
 * nothing when the viewer has no skills view grant (403).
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
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const yOf = (value: number) => SPARK_H - 4 - ((value - 1) / 4) * (SPARK_H - 8);

const monthName = (iso: string) => MONTH_SHORT[Number(iso.slice(5, 7)) - 1] ?? iso;

/** Step line: horizontal, then vertical, between consecutive samples. A null month breaks the line. */
const sparkPath = (levels: (number | null)[]): string => {
  const step = levels.length > 1 ? SPARK_W / (levels.length - 1) : 0;
  let d = "";
  let previous: number | null = null;
  for (let index = 0; index < levels.length; index += 1) {
    const value = levels[index];
    if (value === null) {
      previous = null;
      continue;
    }
    const x = (index * step).toFixed(1);
    d +=
      previous === null
        ? `M${x} ${yOf(value).toFixed(1)} `
        : `L${x} ${yOf(previous).toFixed(1)} L${x} ${yOf(value).toFixed(1)} `;
    previous = value;
  }
  return d;
};

/** Levels up to the server's current month. Future months are not observations. */
const observed = (levels: (number | null)[], months: string[], todayKey: string) =>
  levels.map((value, index) =>
    !todayKey || (months[index] ?? "").slice(0, 7) <= todayKey ? value : null
  );

/** Range and last rated value. Gaps are not counted as levels. */
const describeLevels = (levels: (number | null)[]): string => {
  const rated = levels.filter((v): v is number => v !== null);
  if (rated.length === 0) return "no rating in this period";
  return `levels ${Math.min(...rated)} to ${Math.max(...rated)}, last ${rated[rated.length - 1]}`;
};

/** Month by month, up to the current month only. A gap reads "not rated". */
const describeMonths = (levels: (number | null)[], months: string[], todayKey: string): string => {
  return levels
    .map((value, index) => ({ month: months[index] ?? "", value }))
    .filter(({ month }) => !todayKey || month.slice(0, 7) <= todayKey)
    .map(({ month, value }) => `${monthName(month)} ${value === null ? "not rated" : value}`)
    .join(", ");
};

const Sparkline: React.FC<{
  levels: (number | null)[];
  months: string[];
  todayKey: string;
  label?: string;
  decorative?: boolean;
}> = ({ levels, months, todayKey, label, decorative = false }) => {
  const step = levels.length > 1 ? SPARK_W / (levels.length - 1) : 0;
  const accessible = decorative
    ? {}
    : { role: "img", "aria-label": `${label}. ${describeMonths(levels, months, todayKey)}` };
  return (
    <svg
      {...accessible}
      aria-hidden={decorative ? "true" : undefined}
      viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
      className="h-10 w-[120px] shrink-0"
      preserveAspectRatio="none"
    >
      <path
        d={sparkPath(levels)}
        fill="none"
        stroke="hsl(var(--chart-1))"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
      />
      {levels.map((value, index) =>
        value === null ? null : (
          <circle key={index} cx={index * step} cy={yOf(value)} r={2} fill="hsl(var(--chart-1))" />
        )
      )}
    </svg>
  );
};

const SkillRow: React.FC<{ skill: ProgressionSkill; months: string[]; todayKey: string }> = ({
  skill,
  months,
  todayKey,
}) => {
  const levels = skill.monthly.map((m) => m.level);
  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <span className="text-foreground min-w-0 truncate text-sm">{skill.name}</span>
      <Sparkline
        levels={levels}
        months={months}
        todayKey={todayKey}
        label={`${skill.name}: ${describeLevels(observed(levels, months, todayKey))}`}
      />
    </li>
  );
};

const MemberRow: React.FC<{
  member: ProgressionMember;
  months: string[];
  todayKey: string;
  periodStart: string;
  year: number;
}> = ({ member, months, todayKey, periodStart, year }) => {
  const [open, setOpen] = useState(false);
  const averages = member.monthly_average.map((m) => m.value);
  const name = member.name || `Member ${member.user_id}`;
  const summary = `${name} average level in ${year}: ${describeLevels(observed(averages, months, todayKey))}. ${describeMonths(averages, months, todayKey)}`;
  const historyStarts =
    member.first_rating_date !== null && member.first_rating_date > periodStart
      ? member.first_rating_date
      : null;
  return (
    <li className="border-line-subtle border-t py-2.5 first:border-t-0 md:[&:nth-child(-n+2)]:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md text-left focus-visible:outline-2"
      >
        <span className="min-w-0 flex-1">
          <span className="text-foreground block truncate text-sm font-medium">{name}</span>
          <span className="text-muted-foreground block text-xs">
            {`${member.gains} gained, ${member.drops} dropped`}
            {historyStarts ? ` · History starts ${historyStarts}` : ""}
          </span>
        </span>
        <Sparkline levels={averages} months={months} todayKey={todayKey} decorative />
      </button>
      <p className="sr-only">{summary}</p>
      {open && (
        <ul className="mt-2 pl-0">
          {member.skills.length === 0 ? (
            <li className="text-muted-foreground py-2 text-xs">
              No skill ratings for this member.
            </li>
          ) : (
            member.skills.map((skill) => (
              <SkillRow key={skill.skill_id} skill={skill} months={months} todayKey={todayKey} />
            ))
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

  const data = query.data;
  // The server says which month is current, in the business timezone.
  const todayKey = (data?.today ?? "").slice(0, 7);
  // Gains or drops alone count as ratings: a rating can rise and be deleted before any month end.
  const hasRatings =
    data !== undefined &&
    (data.summary.gains > 0 ||
      data.summary.drops > 0 ||
      data.members.some((m) => m.monthly_average.some((x) => x.value !== null)));

  return (
    <section className="border-line-subtle bg-card text-card-foreground overflow-hidden rounded-xl border shadow-[var(--shadow-card)]">
      <div className="border-line-subtle bg-muted/50 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5">
        <p className="text-foreground text-xs font-semibold sm:text-sm">
          Skill progression, {year}
        </p>
        {data && (
          <Link
            to="/skills"
            className="text-primary inline-flex min-h-11 items-center gap-1 text-xs font-semibold hover:underline"
          >
            Open Skills Matrix <span aria-hidden="true">→</span>
          </Link>
        )}
      </div>

      <div className="flex flex-col gap-3 p-4">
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
              className="text-foreground min-h-11 text-sm font-medium underline underline-offset-4"
            >
              Try again
            </button>
          </div>
        )}

        {data && (
          <>
            {data.members.length === 0 ? (
              <p className="text-muted-foreground text-sm">No team members to show for {year}.</p>
            ) : !hasRatings ? (
              <p className="text-muted-foreground text-sm">No skill ratings recorded in {year}.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-foreground text-2xl font-bold tabular-nums">
                    {`${data.summary.gains} gained, ${data.summary.drops} dropped`}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {`${data.summary.certified} currently certified, dated in ${year}`}
                  </p>
                </div>
                <ul className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
                  {[...data.members]
                    .sort((a, b) => b.gains - a.gains || a.user_id - b.user_id)
                    .map((member) => (
                      <MemberRow
                        key={member.user_id}
                        member={member}
                        months={data.months}
                        todayKey={todayKey}
                        periodStart={periodStart}
                        year={year}
                      />
                    ))}
                </ul>
              </>
            )}
            {data.members.length > 0 && !hasRatings && (
              <p className="text-muted-foreground text-xs">
                {`${data.summary.certified} currently certified, dated in ${year}`}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
};
