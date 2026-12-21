/** TypeScript types for the Skills plugin. */

/** Shared view-mode union for the Skills Team page toolbar + state. */
export type SkillsViewMode = "matrix" | "dense" | "heatmap" | "list";

export interface SkillCategory {
  id: number;
  name: string;
  code: string;
  description: string;
  is_active: boolean;
  skill_count?: number;
  tech_id?: number | null;
  created_at: string;
  updated_at: string;
}

export interface Skill {
  id: number;
  category: number;
  category_name?: string;
  category_code?: string;
  name: string;
  code: string;
  description: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserSkill {
  id: number;
  user: number;
  username?: string;
  skill: number;
  skill_name?: string;
  skill_code?: string;
  category_name?: string;
  category_code?: string;
  level: number;
  notes: string;
  last_updated_by: number | null;
  last_updated_by_name?: string | null;
  last_updated_at: string;
  created_at: string;
}

export interface SkillRatingHistory {
  id: number;
  user_skill: number | null;
  user: number | null;
  username?: string | null;
  skill: number | null;
  skill_name?: string | null;
  old_level: number | null;
  new_level: number | null;
  changed_by: number | null;
  changed_by_name?: string | null;
  source: string;
  changed_at: string;
}

export interface TeamMatrixRow {
  user_id: number;
  username: string;
  /** Display name (falls back to username when first/last name are unset). */
  full_name?: string;
  skills: {
    user_skill_id: number;
    skill_id: number;
    skill_name: string;
    category_name: string;
    level: number;
  }[];
}

export interface SkillCoverage {
  skill_id: number;
  skill_name: string;
  category_name: string;
  team_count: number;
  avg_level: number;
}

export interface SkillMatrixFilters {
  category?: string;
  skill_id?: number[];
  min_level?: number;
  max_level?: number;
  search?: string;
  italian_tl?: number;
  albanian_tl?: number;
  tech?: number;
  page?: number;
  page_size?: number;
}

export interface SkillListFilters {
  category?: string;
  search?: string;
  active?: boolean;
}

export interface UserSkillFilters {
  page?: number;
  user_id?: number;
  skill_id?: number;
  category?: string;
  min_level?: number;
  max_level?: number;
}

export interface SkillLevelLabels {
  id: number;
  level_1_label: string;
  level_2_label: string;
  level_3_label: string;
  level_4_label: string;
  level_5_label: string;
  created_at: string;
  updated_at: string;
}

export interface SkillField {
  id: number;
  name: string;
  code: string;
  levels: { id: number; name: string; code: string; rank: number }[];
  categories: Pick<SkillCategory, "id" | "name" | "code" | "is_active">[];
}

export interface StandardRequirement {
  skill_id: number;
  required_level: number;
  is_critical: boolean;
}

export interface StandardPublication {
  tech_level_id: number;
  effective_from: string;
  requirements: StandardRequirement[];
}

export interface StandardRevision extends Omit<StandardPublication, "requirements"> {
  id: number;
  published_at: string;
  published_by: number | null;
  publisher_name: string | null;
  requirements: (StandardRequirement & {
    skill_name: string;
    skill_is_active: boolean;
    category_is_active: boolean;
  })[];
}

export type EvidenceAgeState = "fresh" | "stale" | "unknown" | "missing";

export interface ReadinessRequirement {
  skill_id: number;
  skill_name: string;
  required_level: number;
  is_critical: boolean;
  current_level: number | null;
  verified_level: number | null;
  invalid: boolean;
  unmet: boolean;
  rating_age_days: number | null;
  rating_age_state: EvidenceAgeState;
  verification_age_days: number | null;
  verification_age_state: EvidenceAgeState;
  blocker_reason: "unrated" | "unverified" | "below_requirement" | null;
}

export interface ReadinessEvaluation {
  revision_id: number | null;
  effective_from: string | null;
  state: "no_standard" | "no_ratings" | "evaluated";
  ready: boolean | null;
  required_count: number;
  rated_count: number;
  verified_count: number;
  unrated_count: number;
  unverified_rated_count: number;
  invalid_count: number;
  self_readiness_pct: number | null;
  verified_readiness_pct: number | null;
  calibration_gap_pp: number | null;
  rating_coverage_pct: number | null;
  verified_coverage_pct: number | null;
  rating_stale_count: number;
  rating_unknown_age_count: number;
  verification_stale_count: number;
  verification_unknown_age_count: number;
  blockers: { skill_id: number; reason: "unrated" | "unverified" | "below_requirement" }[];
  requirements: ReadinessRequirement[];
}

export interface ReadinessGrade {
  id: number;
  name: string;
  rank: number;
  evaluation: ReadinessEvaluation;
}

export interface ReadinessCard {
  field: { id: number; name: string; code: string };
  held_grade: ReadinessGrade | null;
  next_grade: ReadinessGrade | null;
  below_held_standard: boolean | null;
  next_grade_ready: boolean | null;
}

export interface TeamReadinessField {
  id: number;
  name: string;
  code: string;
  assigned_count: number;
}

export interface TeamReadinessTarget {
  level_id: number;
  name: string;
  rank: number;
  state: "ok" | "no_standard" | "no_field_assignments" | "no_one_below";
  revision_id: number | null;
  effective_from: string | null;
  required_count: number;
  held_count: number;
  eligible_count: number;
  eligible_cell_count: number;
  rated_cell_count: number;
  verified_cell_count: number;
  rating_coverage_pct: number | null;
  verified_coverage_pct: number | null;
  rating_stale_count: number;
  rating_unknown_age_count: number;
  verification_stale_count: number;
  verification_unknown_age_count: number;
  bench_ready_count: number;
  bench_denominator: number;
  bench_pct: number | null;
}

export interface TeamReadiness {
  as_of_date: string;
  scope: "matrix" | "scorecard";
  field: { id: number; name: string; code: string };
  cohort_count: number;
  field_assigned_count: number;
  not_assigned_count: number;
  unassigned_grade_count: number;
  grade_distribution: {
    id: number;
    name: string;
    rank: number;
    is_active: boolean;
    held_count: number;
  }[];
  levels: TeamReadinessTarget[];
}
