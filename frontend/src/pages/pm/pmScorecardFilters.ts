import type { PmGovernanceKind } from "@/services/pmScorecardService";

export type PeriodPreset =
  | "all_time"
  | "this_month"
  | "last_30d"
  | "last_90d"
  | "current_year"
  | "previous_year"
  | "custom";

export const PM_SCORECARD_STATUS_OPTIONS: Partial<
  Record<PmGovernanceKind, Array<{ value: string; label: string }>>
> = {
  pip: [
    { value: "all", label: "All PIP statuses" },
    { value: "awaiting_approval", label: "Awaiting approval" },
    { value: "active", label: "Active / In progress" },
  ],
  absence: [
    { value: "all", label: "All absence statuses" },
    { value: "unaddressed", label: "Unaddressed" },
    { value: "addressed", label: "Addressed" },
  ],
  meeting: [
    { value: "all", label: "All meetings" },
    { value: "one_on_one", label: "1-on-1 meetings" },
    { value: "team_meeting", label: "Team / ops meetings" },
  ],
};
