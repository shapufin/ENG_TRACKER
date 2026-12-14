/** Readiness per Field for one person: assigned and next grade against their Standards. */
import { Badge } from "@/components/ui/badge";
import { ErrorCard } from "@/components/ui/ErrorCard";
import { GlassCard } from "@/components/ui/GlassCard";
import { formatDateDDMMYYYY } from "@/lib/date-format-utils";
import { usePersonReadiness, useSkillLevelLabels } from "../hooks/useSkillsQueries";
import { resolveLevelLabel } from "../utils/proficiencyLevels";
import type { ReadinessEvaluation, ReadinessGrade, ReadinessRequirement } from "../types/skills";

const BLOCKER_REASONS = {
  unrated: "not rated",
  unverified: "not confirmed by a reviewer",
  below_requirement: "below the required level",
} as const;

const pct = (value: number | null) => (value === null ? "—" : `${value}%`);

function age(label: string, days: number | null, state: ReadinessRequirement["rating_age_state"]) {
  if (state === "missing") return `${label}: none`;
  if (days === null) return `${label}: age unknown`;
  return `${label}: ${days} day${days === 1 ? "" : "s"} old${state === "stale" ? " (stale)" : ""}`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="font-mono text-lg font-bold tabular-nums">{value}</dd>
    </div>
  );
}

function Evaluation({ evaluation, of }: { evaluation: ReadinessEvaluation; of: string }) {
  const { data: labels } = useSkillLevelLabels();
  const level = (value: number) => `L${value} ${resolveLevelLabel(value, labels)}`;
  if (evaluation.state === "no_standard") {
    return <p className="text-muted-foreground text-sm">No standard published</p>;
  }
  const names = new Map(evaluation.requirements.map((row) => [row.skill_id, row.skill_name]));
  return (
    <div className="space-y-3">
      {evaluation.state === "no_ratings" && <p className="text-sm">No ratings yet</p>}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Verified readiness" value={pct(evaluation.verified_readiness_pct)} />
        <Stat label="Self-rated readiness" value={pct(evaluation.self_readiness_pct)} />
        <Stat
          label="Calibration gap"
          value={
            evaluation.calibration_gap_pp === null ? "—" : `${evaluation.calibration_gap_pp} pp`
          }
        />
      </dl>
      <ul className="text-muted-foreground flex flex-wrap gap-x-4 text-xs">
        <li>
          {evaluation.rated_count} of {evaluation.required_count} rated
        </li>
        <li>
          {evaluation.verified_count} of {evaluation.required_count} verified
        </li>
        <li>{evaluation.verification_stale_count} stale confirmations</li>
        <li>{evaluation.rating_stale_count} stale ratings</li>
        {evaluation.invalid_count > 0 && (
          <li>
            {evaluation.invalid_count} invalid rating{evaluation.invalid_count === 1 ? "" : "s"}
          </li>
        )}
        {evaluation.rating_unknown_age_count > 0 && (
          <li>{evaluation.rating_unknown_age_count} ratings of unknown age</li>
        )}
      </ul>
      {evaluation.blockers.length > 0 && (
        <div>
          <p className="text-sm font-medium">Critical blockers</p>
          <ul className="list-disc pl-5 text-sm">
            {evaluation.blockers.map((blocker) => (
              <li key={blocker.skill_id}>
                {names.get(blocker.skill_id)}: {BLOCKER_REASONS[blocker.reason]}
              </li>
            ))}
          </ul>
        </div>
      )}
      <details>
        <summary className="focus-visible:outline-ring min-h-11 cursor-pointer content-center rounded-xs text-sm focus-visible:outline-2">
          Requirements for {of}
          {evaluation.effective_from &&
            `, effective ${formatDateDDMMYYYY(evaluation.effective_from)}`}
        </summary>
        <ul className="divide-border divide-y pt-1">
          {evaluation.requirements.map((row) => (
            <li key={row.skill_id} className="py-2 text-sm">
              <span className="font-medium">{row.skill_name}</span>{" "}
              {row.is_critical && <Badge variant="warning">Critical</Badge>}{" "}
              {row.unmet && !row.is_critical && <Badge variant="neutral">Below requirement</Badge>}
              <p className="text-muted-foreground text-xs">
                Required {level(row.required_level)} · Rated{" "}
                {row.invalid ? "invalid" : row.current_level ? level(row.current_level) : "—"} ·
                Verified {row.verified_level ? level(row.verified_level) : "—"}
              </p>
              <p className="text-muted-foreground text-xs">
                {age("Rating", row.rating_age_days, row.rating_age_state)} ·{" "}
                {age("Confirmation", row.verification_age_days, row.verification_age_state)}
              </p>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Grade({
  heading,
  grade,
  field,
}: {
  heading: string;
  grade: ReadinessGrade;
  field: string;
}) {
  return (
    <section className="border-border space-y-2 border-t pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-semibold">
          {heading}: {grade.name}
        </h4>
        {grade.evaluation.ready !== null && (
          <Badge variant={grade.evaluation.ready ? "success" : "neutral"}>
            {grade.evaluation.ready ? "Ready" : "Not ready"}
          </Badge>
        )}
      </div>
      <Evaluation evaluation={grade.evaluation} of={`${field}, ${grade.name}`} />
    </section>
  );
}

export function ReadinessPanel({ userId }: { userId?: number }) {
  const readiness = usePersonReadiness(userId);
  // A hidden, inactive or unknown person: retrying cannot succeed.
  const unavailable =
    (readiness.error as { response?: { status?: number } } | null)?.response?.status === 404;
  return (
    <section aria-label="Grade readiness" className="space-y-3">
      <h2 className="text-lg font-semibold">Grade readiness</h2>
      {unavailable && (
        <p className="text-muted-foreground text-sm">Readiness is not available for this person.</p>
      )}
      {readiness.isError && !unavailable && (
        <ErrorCard
          title="Failed to load readiness"
          message="Could not fetch readiness against the Standards."
          onRetry={() => void readiness.refetch()}
        />
      )}
      {readiness.isLoading && (
        <p role="status" className="text-sm">
          Loading readiness…
        </p>
      )}
      {readiness.data?.length === 0 && (
        <p className="text-muted-foreground text-sm">No field assignments</p>
      )}
      {readiness.data?.map((card) => (
        <GlassCard key={card.field.id} className="space-y-3 p-4">
          <h3 className="font-semibold">{card.field.name}</h3>
          {card.held_grade ? (
            <Grade heading="Assigned grade" grade={card.held_grade} field={card.field.name} />
          ) : (
            <p className="text-muted-foreground text-sm">Unassigned grade</p>
          )}
          {card.next_grade && (
            <Grade heading="Next grade" grade={card.next_grade} field={card.field.name} />
          )}
        </GlassCard>
      ))}
    </section>
  );
}
