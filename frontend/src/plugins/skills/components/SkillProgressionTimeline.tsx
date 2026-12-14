import { useId, useState } from "react";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { GlassCard } from "@/components/ui/GlassCard";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toneFillClass } from "@/components/ui/tone";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";
import { usePersonalProgression, useSkillLevelLabels } from "../hooks/useSkillsQueries";
import type { PersonalProgressionPoint } from "../services/skillsService";
import { resolveLevelLabel } from "../utils/proficiencyLevels";

const dateFormat = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const monthFormat = new Intl.DateTimeFormat("en", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const axisMonthFormat = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" });

// The API dates and timestamp prefixes already represent Europe/Tirane.
const businessDate = (value: string) => new Date(`${value.slice(0, 10)}T00:00:00Z`);
const levelPosition = (level: number) => (level - 1) * 20 + 10;

function MonthlySteps({
  points,
  removalMonths,
}: {
  points: PersonalProgressionPoint[];
  removalMonths: ReadonlySet<string>;
}) {
  return (
    <div aria-hidden="true" className="bg-muted/40 flex gap-2 rounded-md px-3 pt-3 pb-7">
      <div className="text-muted-foreground relative h-24 w-4 shrink-0 font-mono text-xs">
        {[1, 3, 5].map((level) => (
          <span
            key={level}
            className="absolute translate-y-1/2"
            style={{ bottom: `${levelPosition(level)}%` }}
          >
            {level}
          </span>
        ))}
      </div>
      <div className="relative flex h-24 min-w-0 flex-1">
        {[1, 3, 5].map((level) => (
          <div
            key={level}
            className="border-border absolute inset-x-0 border-t"
            style={{ bottom: `${levelPosition(level)}%` }}
          />
        ))}
        {points.map((point, index) => {
          const level = point.observed_level;
          const fill = toneFillClass[point.carried ? "neutral" : "accent"];
          const previous = removalMonths.has(point.month.slice(0, 7))
            ? null
            : (points[index - 1]?.observed_level ?? null);
          const next = points[index + 1];
          const continues =
            next && next.observed_level !== null && !removalMonths.has(next.month.slice(0, 7));
          const showMonthOnMobile =
            points.length <= 6 ||
            index === points.length - 1 ||
            (index % 2 === 0 && index < points.length - 2);

          return (
            <div key={point.month} className="relative min-w-0 flex-1">
              {level !== null && (
                <>
                  {previous !== null && (
                    <>
                      <span
                        className={cn("absolute left-0 h-0.5 w-1/2", fill)}
                        style={{ bottom: `${levelPosition(previous)}%` }}
                      />
                      <span
                        className={cn("absolute left-1/2 w-0.5", fill)}
                        style={{
                          bottom: `${levelPosition(Math.min(level, previous))}%`,
                          height: `${Math.abs(level - previous) * 20}%`,
                        }}
                      />
                    </>
                  )}
                  {continues && (
                    <span
                      className={cn("absolute right-0 h-0.5 w-1/2", fill)}
                      style={{ bottom: `${levelPosition(level)}%` }}
                    />
                  )}
                  <span
                    className={cn(
                      "absolute left-1/2 size-2 -translate-x-1/2 translate-y-1/2 rounded-full",
                      fill
                    )}
                    style={{ bottom: `${levelPosition(level)}%` }}
                  />
                </>
              )}
              <span
                className={cn(
                  "text-muted-foreground absolute inset-x-0 top-full text-center text-xs",
                  !showMonthOnMobile && "hidden sm:block"
                )}
              >
                {axisMonthFormat.format(businessDate(point.month))}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SkillProgressionTimeline({
  skillId,
  userId,
}: {
  skillId: number;
  userId?: number;
}) {
  const [months, setMonths] = useState(6);
  const windowId = useId();
  const headingId = useId();
  const { user } = useAuth();
  const { data, isLoading, error, refetch } = usePersonalProgression(skillId, userId, months);
  const { data: labels } = useSkillLevelLabels();
  const timeline = error ? undefined : data;
  const removalMonths = new Set(
    timeline?.events
      .filter((event) => event.kind === "removed")
      .map((event) => event.business_date.slice(0, 7))
  );
  const unratedLabel =
    timeline?.points.at(-1)?.state === "removed" ? "Rating removed" : "No recorded rating";
  const levelLabel = (level: number) => `L${level} · ${resolveLevelLabel(level, labels)}`;

  return (
    <section aria-labelledby={headingId} className="mb-4">
      <GlassCard className="space-y-4 p-4" delay={0}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 wrap-break-word">
            <p className="text-muted-foreground text-sm">Monthly progression</p>
            <h2 id={headingId} className="text-lg font-semibold">
              {timeline?.skill.name ?? "Skill timeline"}
            </h2>
            {timeline && (
              <p className="text-muted-foreground text-sm">
                {timeline.user.id === user?.id ? "Your timeline" : timeline.user.full_name}
                {" · As of "}
                <time dateTime={timeline.as_of_date}>
                  {dateFormat.format(businessDate(timeline.as_of_date))}
                </time>
              </p>
            )}
          </div>
          <div className="w-full shrink-0 sm:w-40">
            <Label htmlFor={windowId}>Timeline window</Label>
            <Select value={String(months)} onValueChange={(value) => setMonths(Number(value))}>
              <SelectTrigger id={windowId} className="mt-1 min-h-11 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[3, 6, 12].map((count) => (
                  <SelectItem key={count} value={String(count)}>
                    {count} months
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {isLoading && (
          <p role="status" className="text-muted-foreground text-sm">
            Loading timeline…
          </p>
        )}
        {error && (
          <ErrorCard
            title="Failed to load timeline"
            message="This timeline is unavailable. Retry to check access and reload it."
            onRetry={() => void refetch()}
          />
        )}
        {timeline && (
          <>
            <p className="text-sm wrap-break-word">
              <span className="text-muted-foreground">Current level</span>{" "}
              <strong>
                {timeline.current_level === null
                  ? unratedLabel
                  : levelLabel(timeline.current_level)}
              </strong>
            </p>
            <MonthlySteps points={timeline.points} removalMonths={removalMonths} />
            <ol
              aria-label="Monthly progression"
              className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6"
            >
              {timeline.points.map((point) => (
                <li
                  key={point.month}
                  className="border-border min-w-0 space-y-1 rounded-md border p-2.5 text-sm wrap-break-word"
                >
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <time className="font-medium" dateTime={point.month}>
                      {monthFormat.format(businessDate(point.month))}
                    </time>
                    {point.is_to_date && (
                      <span className="text-muted-foreground text-xs">To date</span>
                    )}
                  </div>
                  {point.observed_level !== null && (
                    <p className="font-semibold">{levelLabel(point.observed_level)}</p>
                  )}
                  <p className="text-muted-foreground text-xs">
                    {point.state === "unknown"
                      ? "No recorded rating"
                      : point.state === "removed"
                        ? "Rating removed"
                        : point.carried
                          ? "Carried from "
                          : "Observed "}
                    {point.observed_at && (
                      <time dateTime={point.observed_at}>
                        {point.state === "removed" && " · "}
                        {dateFormat.format(businessDate(point.observed_at))}
                      </time>
                    )}
                    {point.state === "observed" &&
                      removalMonths.has(point.month.slice(0, 7)) &&
                      " · Replaced a removed rating"}
                  </p>
                </li>
              ))}
            </ol>
          </>
        )}
      </GlassCard>
    </section>
  );
}
