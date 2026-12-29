/** Nameless bench, coverage and grade distribution for one Field. */
import { useState } from "react";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { GlassCard } from "@/components/ui/GlassCard";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTeamReadiness, useTeamReadinessFields } from "../hooks/useSkillsQueries";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import type { TeamReadiness, TeamReadinessTarget } from "../types/skills";

const EMPTY_STATES = {
  no_standard: "No standard published",
  no_field_assignments: "No field assignments",
  no_one_below: "No one below this grade",
} as const;

// One row per grade, so L1 to L3 compare at a glance. The standard is named once when none exists.
function Grade({
  target,
  quiet,
}: {
  target: TeamReadinessTarget;
  /** No grade has a standard: the panel already says so. */
  quiet: boolean;
}) {
  return (
    <li className="border-border grid gap-x-4 gap-y-1 border-t py-3 sm:grid-cols-[8rem_1fr]">
      <div>
        <h3 className="text-sm font-semibold break-words">{target.name}</h3>
        <p className="text-muted-foreground text-xs tabular-nums">
          {target.held_count} at this grade
        </p>
      </div>
      {target.state === "ok" ? (
        <div className="min-w-0 space-y-1.5">
          <p className="text-sm font-semibold tabular-nums">
            {target.bench_ready_count} of {target.bench_denominator} ready ({target.bench_pct}%)
          </p>
          <Progress
            value={target.bench_pct ?? 0}
            className="h-1.5"
            indicatorClassName="bg-primary"
            aria-label={`${target.name} bench ready`}
          />
          <p className="text-muted-foreground text-xs">
            Verified {target.verified_cell_count} of {target.eligible_cell_count} required ratings ·
            Rated {target.rated_cell_count} of {target.eligible_cell_count} · Stale confirmations{" "}
            {target.verification_stale_count} · Stale ratings {target.rating_stale_count} · Unknown
            rating age {target.rating_unknown_age_count}
          </p>
        </div>
      ) : (
        !quiet && (
          <p className="text-muted-foreground self-center text-sm">{EMPTY_STATES[target.state]}</p>
        )
      )}
    </li>
  );
}

// The two cohorts differ on purpose (review F-1a-02): the matrix shows the viewer's own
// row, the scorecard measures a leader's bench without the leader. Say who is counted.
const COHORTS = {
  matrix: "Everyone in the matrix, you included (not Managers), regardless of the filters above.",
  scorecard: "Your team only: not you, Managers or Line Managers.",
} as const;

export function TeamReadinessPanel({ scope = "matrix" }: { scope?: TeamReadiness["scope"] }) {
  const fields = useTeamReadinessFields(scope);
  const [chosen, setChosen] = useState<number | null>(null);
  const fieldId = fields.data?.find((field) => field.id === chosen)?.id ?? fields.data?.[0]?.id;
  const team = useTeamReadiness(fieldId, scope);
  const failed = fields.isError ? fields : team.isError ? team : null;
  const status = (failed?.error as { response?: { status?: number } } | null)?.response?.status;
  if (status === 403) return null;
  const noStandard =
    !!team.data?.levels.length && team.data.levels.every((level) => level.state === "no_standard");

  return (
    <GlassCard className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Bench readiness</h2>
          <p className="text-muted-foreground text-sm">Who is ready for the next grade</p>
        </div>
        {!!fields.data?.length && (
          <Select value={String(fieldId)} onValueChange={(value) => setChosen(Number(value))}>
            <SelectTrigger className="w-auto min-w-40" aria-label="Readiness Field">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {fields.data.map((field) => (
                <SelectItem key={field.id} value={String(field.id)}>
                  {field.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      {failed && (
        <ErrorCard
          title="Failed to load bench readiness"
          message="Could not fetch team readiness."
          onRetry={() => void failed.refetch()}
        />
      )}
      {(fields.isLoading || team.isLoading) && (
        <p role="status" className="text-sm">
          Loading readiness…
        </p>
      )}
      {fields.data?.length === 0 && (
        <p className="text-muted-foreground text-sm">No field assignments</p>
      )}
      {!failed && team.data && (
        <>
          {noStandard && (
            <div className="bg-surface-sunken rounded-lg border p-3">
              <p className="text-sm font-semibold">
                No standard published for {team.data.field.name}
              </p>
              <p className="text-muted-foreground text-sm">
                Readiness appears once a grade has its critical skills published.
              </p>
            </div>
          )}
          <ul aria-label="Grades">
            {team.data.levels.map((target) => (
              <Grade key={target.level_id} target={target} quiet={noStandard} />
            ))}
          </ul>
          <ul
            aria-label="Not counted in a grade above"
            className="text-muted-foreground border-border flex flex-wrap gap-x-4 border-t pt-3 text-xs"
          >
            {team.data.grade_distribution
              .filter((grade) => !grade.is_active)
              .map((grade) => (
                <li key={grade.id}>
                  {grade.name} (inactive): {grade.held_count}
                </li>
              ))}
            <li>Unassigned grade: {team.data.unassigned_grade_count}</li>
            <li>Without this Field: {team.data.not_assigned_count}</li>
          </ul>
        </>
      )}
      <p className="text-muted-foreground text-xs">
        {COHORTS[scope]} Bench counts people below each grade, and needs critical skills confirmed
        within 180 days.
      </p>
      {scope === "scorecard" && team.data && (
        <p className="text-muted-foreground text-xs">
          Live as of {formatDateDDMMYYYY(team.data.as_of_date)}
        </p>
      )}
    </GlassCard>
  );
}
