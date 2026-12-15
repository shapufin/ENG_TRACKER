/** Nameless bench, coverage and grade distribution for one Field. */
import { useState } from "react";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { GlassCard } from "@/components/ui/GlassCard";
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

function Target({ target }: { target: TeamReadinessTarget }) {
  return (
    <li className="border-border space-y-1 border-t py-3">
      <h4 className="text-sm font-semibold">{target.name}</h4>
      {target.state !== "ok" ? (
        <p className="text-muted-foreground text-sm">{EMPTY_STATES[target.state]}</p>
      ) : (
        <>
          <p className="font-mono text-lg font-bold tabular-nums">
            {target.bench_ready_count} of {target.bench_denominator} ready ({target.bench_pct}%)
          </p>
          <p className="text-muted-foreground text-xs">
            Verified {target.verified_cell_count} of {target.eligible_cell_count} required ratings ·
            Rated {target.rated_cell_count} of {target.eligible_cell_count} · Stale confirmations{" "}
            {target.verification_stale_count} · Stale ratings {target.rating_stale_count} · Unknown
            rating age {target.rating_unknown_age_count}
          </p>
        </>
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

  return (
    <GlassCard className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Bench readiness</h2>
          <p className="text-muted-foreground text-xs">
            {COHORTS[scope]} Bench counts people below each grade, and needs critical skills
            confirmed within 180 days.
          </p>
          {scope === "scorecard" && team.data && (
            <p className="text-muted-foreground text-xs">
              Live as of {formatDateDDMMYYYY(team.data.as_of_date)}
            </p>
          )}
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
          <ul aria-label="Grade distribution" className="flex flex-wrap gap-x-4 text-sm">
            {team.data.grade_distribution.map((grade) => (
              <li key={grade.id}>
                {grade.name}
                {grade.is_active ? "" : " (inactive)"}: {grade.held_count}
              </li>
            ))}
            <li>Unassigned grade: {team.data.unassigned_grade_count}</li>
            <li>Without this Field: {team.data.not_assigned_count}</li>
          </ul>
          <ul>
            {team.data.levels.map((target) => (
              <Target key={target.level_id} target={target} />
            ))}
          </ul>
        </>
      )}
    </GlassCard>
  );
}
