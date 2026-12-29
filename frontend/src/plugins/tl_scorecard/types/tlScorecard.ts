import type { HbprCadence, HbprCadenceStatus } from "@/types/hbprAssignment";

export interface LeaveSla {
  decided_count: number;
  /** Null in months frozen before the count was stored. */
  within_2_days?: number | null;
  pct_within_2_days: number | null;
  pending_at_month_end: number;
}

export interface OvertimeTurnaround {
  decided_count: number;
  avg_turnaround_days: number | null;
  within_sla?: number;
  pct_within_sla?: number | null;
}

export interface MeetingCompliance {
  one_on_one_compliance_pct: number | null;
  /** Members who had a 1-on-1 this month / members counted (excused people removed). Null for HBPR. */
  one_on_one_compliant?: number | null;
  one_on_one_eligible?: number | null;
  tl_sync_count: number;
  team_meetings_held: number;
  team_meetings_with_hrbp: number;
  team_meeting_notes_within_24h: number;
  onboarding_due?: number | null;
  onboarding_done?: number | null;
  onboarding_pct?: number | null;
}

export interface IdleMetrics {
  open_count: number;
  resolved_count: number;
}

export interface SeniorityRatio {
  junior: number;
  mid: number;
  senior: number;
  unset: number;
}

export interface AbsenceMetrics {
  open_count: number;
  breached_5_day_sla: number;
}

export interface PipMetrics {
  active_count: number;
  pending_approval_count: number;
}

export interface PromotionRatio {
  promoted_count: number;
  team_size: number;
  promoted_pct: number | null;
  target_pct: number;
}

/** Cadence prompt carried by the scorecard payload; null when the leader has no open HBPR assignment. */
export interface HbprCadenceBanner {
  assignment_id: number;
  cadence_missing: boolean;
  /** Server-decided: the assigned Line Manager (and staff) only, never the HBPR. */
  can_edit_cadence: boolean;
}

/** Targets the scorecard is measured against, served by the backend (Line Manager KPI). */
export interface ScorecardTargets {
  tl_sync_per_year: number;
  tl_sync_full_year?: number;
  reviews_per_year: number;
  one_on_one_pct: number;
  promotion_pct: number;
  ot_within_sla_pct?: number;
}

export interface Scorecard {
  hbpr_cadence?: HbprCadenceBanner | null;
  month: string;
  team_size: number;
  /** Manager syncs held from 1 January through this month. Live, never frozen. */
  tl_sync_ytd?: number;
  /** Syncs needed by the end of this month to be on pace for the annual target. */
  tl_sync_expected_ytd?: number;
  targets?: ScorecardTargets;
  leave: LeaveSla;
  overtime: OvertimeTurnaround;
  meetings: MeetingCompliance;
  /** True when the month blocks come from the frozen snapshot (final). */
  frozen?: boolean;
  idle: IdleMetrics;
  review_deliveries_ytd: number;
  /**
   * Deprecated seniority mix. The API may return null once the seniority
   * cutover lands, so every reader must guard before dereferencing it.
   */
  seniority: SeniorityRatio | null;
  absences: AbsenceMetrics;
  pip: PipMetrics;
  promotion: PromotionRatio;
  escalation_count: number;
}

export interface EprStageProgress {
  due_date: string;
  completed_on_time: number;
  team_size: number;
  pct_on_time: number | null;
}

/** Mirrors the backend `EprProgressSerializer` (services.epr_metrics). */
export interface EprProgress {
  stages: {
    goal_setting: EprStageProgress;
    mid_year: EprStageProgress;
    final_review: EprStageProgress;
  };
  cycles_with_5plus_goals: number;
  cycles_started: number;
  stages_completed: number;
  stages_with_evidence: number;
}

export interface EscalationCandidate {
  kind: string;
  subject_id: number;
  subject_name: string;
  detail: string;
  since: string;
}

export type EngagementSurveyTeamYearAverage =
  | { year: number; state: "available"; average_score: number; response_count: number }
  | { year: number; state: "empty"; average_score: null; response_count: 0 }
  | { year: number; state: "suppressed"; average_score: null; response_count: null };

export interface EngagementSurveyTeamAverage {
  period: string;
  average_score: number | null;
  response_count: number;
}

// Minimal local shape of the engagement plugin's summary response — only the
// field this plugin actually reads. Kept local (not imported from
// plugins/engagement) so this plugin's build never depends on engagement's
// frontend files existing — see the "Plugin removal safety" invariant.
export interface ApprovalEngagementScore {
  engagement_score: number | null;
  score_speed?: number | null;
  score_approval_rate?: number | null;
  score_responsiveness?: number | null;
  score_consistency?: number | null;
}

export interface EngagementTrendPoint {
  month: string;
  engagement_score: number | null;
}

export interface PIPRecord {
  id: number;
  employee: number;
  employee_name: string | null;
  tl: number;
  tl_name: string | null;
  status: "draft" | "active" | "completed" | "cancelled";
  start_date: string;
  approved_by: number | null;
  approved_by_name: string | null;
  approved_at: string | null;
  notes: string;
  closed_on: string | null;
  status_note: string;
  /** What reviewers (staff) may read; `notes` stays the TL's private evidence. */
  shared_notes?: string;
  reference_url?: string;
}

export type MeetingKind = "one_on_one" | "tl_sync" | "team_meeting";

export type MeetingAttendeeRole = "member" | "hrbp" | "observer" | "project_manager";

export interface MeetingAttendee {
  id: number;
  meeting: number;
  user: number;
  user_name: string | null;
  role: MeetingAttendeeRole;
  attended?: boolean | null;
  absence_reason?: "leave" | "shift" | "client_work" | "other" | "";
}

export interface Meeting {
  id: number;
  meeting_type: MeetingKind;
  organizer: number;
  organizer_name: string | null;
  counterparty: number | null;
  counterparty_name: string | null;
  team: number | null;
  team_name?: string | null;
  /** 1 and up: held on its own page; 0 or absent: logged with the old form. */
  template_version?: number;
  occurred_on: string;
  notes: string;
  shared_summary: string;
  shared_at: string | null;
  /** Set when a squad report was released at its deadline. */
  finalised_at?: string | null;
  /** Note for the paired Project Manager; blank for everyone but the organizer and staff. */
  pm_note?: string;
  attendees?: MeetingAttendee[];
  notes_published_at?: string | null;
  reference_url?: string;
  recorded_by?: number | null;
  recorded_by_name?: string | null;
  recorded_at?: string;
  onboarding_discussed?: boolean;
}

/** Who a Line Manager may hand-share minutes with. */
export type MeetingShareRole = "project_manager";

/** `shared_at` is null until that person can read the meeting. */
export interface MeetingReader {
  id: number;
  name: string;
  shared_at: string | null;
}

/** Null means nobody could read the meeting in that role today. */
export type MeetingReaders = Record<MeetingShareRole, MeetingReader | null> & {
  active_grant_roles?: MeetingShareRole[];
  sharing_blocked_reason?: string | null;
  /** Squad meetings: why the Project Manager of today cannot read its note, minutes apart. */
  pm_note_error?: string | null;
};

/** Weekly check-in logged against an idle flag (`status_updates` on the serializer). */
export interface IdleStatusUpdate {
  id: number;
  flag: number;
  /** Monday of the reported week (YYYY-MM-DD). */
  week_of: string;
  status_note: string;
  productivity_task_snapshot: string;
  recorded_by: number | null;
  recorded_by_name: string | null;
  recorded_at: string;
}

export interface IdleFlag {
  id: number;
  employee: number;
  employee_name: string | null;
  flagged_by: number;
  flagged_by_name: string | null;
  flagged_on: string;
  status: "open" | "resolved";
  productivity_task: string;
  resolved_on: string | null;
  notes: string;
  reference_url?: string;
  status_updates?: IdleStatusUpdate[];
}

export interface Absence {
  id: number;
  employee: number;
  employee_name: string | null;
  flagged_by: number;
  flagged_by_name: string | null;
  absence_date: string;
  reason: string;
  addressed_on: string | null;
  notes: string;
  reference_url?: string;
  recorded_at?: string;
}

export interface ReviewDelivery {
  id: number;
  leader: number;
  leader_name: string | null;
  period: string;
  recipient: string;
  delivered_on: string;
  notes: string;
  reference_url?: string;
  recorded_by?: number | null;
  recorded_by_name?: string | null;
  recorded_at?: string;
}

export interface PromotionFlag {
  id: number;
  employee: number;
  employee_name: string | null;
  nominated_by: number;
  nominated_by_name: string | null;
  nominated_on: string;
  status: "nominated" | "promoted" | "declined";
  decided_on: string | null;
  decided_by: number | null;
  decision_note: string;
  notes: string;
}

export interface EPRGoal {
  id: number;
  cycle: number;
  description: string;
}

export type EPRStage = "goal_setting" | "mid_year" | "final_review";

/** Evidence for one completed EPR stage, written by `complete_stage` —
 * the TL/staff view. */
export interface EPRStageRecord {
  id: number;
  cycle: number;
  stage: EPRStage;
  stage_display: string;
  summary: string;
  reference_url: string;
  shared_with_employee: boolean;
  hbpr_present: boolean;
  recorded_by: number;
  recorded_by_name: string | null;
  created_at: string;
}

/**
 * The same row as an HBPR sees it: evidence-EXISTENCE metadata only — the
 * API never sends summary text or the reference URL to a non-owner (mirrors
 * notes redaction).
 */
export interface EPRStageRecordMeta {
  id: number;
  stage: EPRStage;
  has_reference: boolean;
  shared_with_employee: boolean;
  hbpr_present: boolean;
  recorded_by_name: string | null;
  created_at: string;
}

export interface EPRCycle {
  id: number;
  user: number;
  user_name: string | null;
  year: number;
  goal_setting_completed_at: string | null;
  mid_year_completed_at: string | null;
  final_review_completed_at: string | null;
  goals: EPRGoal[];
  goal_count: number;
  /** Full rows for the owning TL/staff; metadata-only for an HBPR. */
  stage_records?: (EPRStageRecord | EPRStageRecordMeta)[];
}

/** Payload for POST epr-cycles/{id}/complete_stage/ — summary is required. */
export interface CompleteEprStagePayload {
  stage: EPRStage;
  summary: string;
  reference_url?: string;
  shared_with_employee?: boolean;
  hbpr_present?: boolean;
  /** Confirmed Workday titles; allowed at Goal Setting and Mid-year only. */
  goal_titles?: string[];
}

/** One evidence row inside the year-end pack (the TL's own content). */
export interface YearEndPackEvidenceRow {
  id: number;
  occurred_on: string;
  shared_summary: string;
  action_items: string;
  reference_url: string;
  recorded_by_name: string | null;
  cancel_reason?: string;
  source?: "meeting" | "earlier" | "skipped";
}

/** GET hbpr-evidence/year-end-pack/?assignment=&year= */
export interface YearEndEvidencePack {
  assignment: {
    id: number;
    albanian_tl_name: string | null;
    hbpr_name: string | null;
    cadence: HbprCadence | null;
    cadence_display?: string;
    cadence_missing?: boolean;
    effective_from: string;
    effective_to: string | null;
  };
  year: number;
  cadence_expected: number;
  cadence_held: number;
  coverage_pct: number | null;
  /** Slots skipped with a reason: not held, but accounted for. */
  cadence_cancelled?: number;
  meetings: YearEndPackEvidenceRow[];
  cancelled_meetings?: YearEndPackEvidenceRow[];
  epr_mid_year: YearEndPackEvidenceRow | null;
  epr_year_end: YearEndPackEvidenceRow | null;
  /** One row per scoreable employee: when each stage was held and whether the HBPR attended. */
  employee_epr: YearEndEmployeeEpr[];
}

export interface YearEndEmployeeStage {
  completed_on: string;
  hbpr_present: boolean;
}

export interface YearEndEmployeeEpr {
  user_id: number;
  user_name: string | null;
  mid_year: YearEndEmployeeStage | null;
  final_review: YearEndEmployeeStage | null;
}

/** One row of GET squad-meetings/. `id` is unique only together with `source`. */
export interface SquadMeetingRow {
  source: "meeting" | "earlier" | "skipped";
  id: number;
  date: string;
  leader: number;
  leader_name: string;
  status: "held" | "cancelled" | "skipped";
  /** Only for `meeting` rows. */
  attendance:
    | {
        user: number;
        user_name: string | null;
        role: string;
        attended: boolean | null;
        absence_reason: string;
      }[]
    | null;
  shared_summary: string;
  action_items: string;
  cancel_reason: string;
}

/** HBPR workspace (GET hbpr/overview/ and hbpr-evidence/). */
export interface PersonRef {
  id: number;
  name: string;
}

// Cadence shape is owned by the core assignment module (the admin page uses the
// same labels); re-exported so this plugin never redefines it.
export type { HbprCadence, HbprCadenceStatus };

export type HbprEvidenceKind = "cadence_meeting" | "epr_mid_year" | "epr_year_end";

/**
 * The HBPR's attention surface: cadence and EPR governance evidence only.
 * There are deliberately no approval/decision counts — the HBPR does not
 * approve a PIP or decide a promotion, so an alert about them would imply an
 * action they cannot take.
 */
export interface HbprNeedsAttention {
  cadence_overdue: number;
  cadence_due: number;
  /** Assignments whose Line Manager has not set a meeting schedule yet. */
  cadence_missing: number;
  missing_mid_year_evidence: number;
  missing_year_end_evidence: number;
  /** Evidence rows recorded within `recent_evidence_days`. */
  recent_evidence: number;
}

/** EPR stage evidence existence only: the API never sends the note text or the link. */
export interface HbprEprStageRow {
  id: number;
  employee_id: number;
  employee_name: string;
  stage: "goal_setting" | "mid_year" | "final_review";
  recorded_on: string;
  recorded_by_name: string;
  has_reference: boolean;
  shared_with_employee: boolean;
  hbpr_present: boolean;
}

/** One assigned Line Manager, with cadence and EPR governance state. */
export interface HbprLeaderRow extends PersonRef {
  assignment_id: number;
  cadence: HbprCadence | null;
  cadence_display?: string;
  cadence_missing: boolean;
  team_size: number;
  last_meeting_on: string | null;
  next_due_on: string | null;
  cadence_status: HbprCadenceStatus;
  epr_mid_year: boolean;
  epr_year_end: boolean;
  epr_stages: HbprEprStageRow[];
  evidence_count: number;
  last_evidence_on: string | null;
}

export interface HbprOverview {
  reporting_year: number;
  recent_evidence_days: number;
  needs_attention: HbprNeedsAttention;
  leaders: HbprLeaderRow[];
}

/** A cadence slot is either held or cancelled with a reason; EPR rows are always held. */
export type HbprEvidenceStatus = "held" | "cancelled";

export interface HbprEvidence {
  id: number;
  assignment: number;
  albanian_tl: number;
  albanian_tl_name: string | null;
  hbpr: number;
  cadence: HbprCadence | null;
  cadence_display?: string;
  kind: HbprEvidenceKind;
  kind_display: string;
  status: HbprEvidenceStatus;
  cancel_reason: string;
  occurred_on: string;
  reporting_year: number | null;
  shared_summary: string;
  action_items: string;
  reference_url: string;
  recorded_by: number;
  recorded_by_name: string | null;
  updated_by: number | null;
  updated_by_name: string | null;
  next_due_on: string | null;
  next_due_moved_from?: string | null;
  cadence_status: HbprCadenceStatus;
  attended_employees?: { user_id: number; name: string }[];
  created_at: string;
  updated_at: string;
}

/**
 * The Line Manager's own HBPR partnership (GET partnership/). The Line Manager authors the
 * evidence but cannot read the staff-only assignment API, so this is where they
 * learn who their HBPR is and what the cadence state is.
 */
export interface HbprPartnershipAssignment {
  id: number;
  hbpr: PersonRef;
  /** Null until the Line Manager sets the schedule. */
  cadence: HbprCadence | null;
  cadence_display?: string;
  cadence_missing: boolean;
  cadence_day_of_week: number | null;
  cadence_nth_week: number | null;
  /** Server-decided: the assigned Line Manager (and staff) may change the schedule. */
  can_edit_cadence: boolean;
  effective_from: string;
  last_meeting_on: string | null;
  next_due_on: string | null;
  /** Set when the due date was a public holiday and the slot moved to the next one. */
  next_due_moved_from?: string | null;
  cadence_status: HbprCadenceStatus;
  epr_mid_year: boolean;
  epr_year_end: boolean;
  evidence_count: number;
  last_evidence_on: string | null;
}

/** Full replacement of the meeting schedule (POST partnership/cadence/). */
export interface HbprCadencePayload {
  cadence: HbprCadence;
  cadence_day_of_week: number | null;
  cadence_nth_week: number | null;
}

export interface HbprPartnership {
  reporting_year: number;
  assignment: HbprPartnershipAssignment | null;
}

/** Create/edit payload for governance evidence (the assigned Line Manager only). */
export interface HbprEvidencePayload {
  assignment: number;
  kind: HbprEvidenceKind;
  status?: HbprEvidenceStatus;
  cancel_reason?: string;
  occurred_on: string;
  reporting_year?: number | null;
  shared_summary?: string;
  action_items?: string;
  reference_url?: string;
}

export type TeamWageStatus = "ok" | "missing" | "conflict" | "unavailable";

/** One team member on the TL scorecard Team tab. Money and days arrive as DRF decimal strings. */
export interface TeamMemberSummary {
  id: number;
  full_name: string;
  username: string;
  email: string;
  /** Optional employee code. */
  code?: string | null;
  seniority_level: string | null;
  wage: {
    gross_monthly: string | null;
    effective_from: string | null;
    status: TeamWageStatus;
  };
  leave: {
    total_days: string;
    used_days: string;
    pending_days: string;
    available_days: string;
    upcoming: {
      start_date: string;
      end_date: string;
      request_type: string;
      business_days: number;
    }[];
  };
  epr: {
    year: number;
    goal_count: number;
    goal_setting_done: boolean;
    mid_year_done: boolean;
    final_review_done: boolean;
    next_stage: EPRStage | null;
  };
  governance: {
    open_pip: boolean;
    pip_status: string | null;
    open_idle_flags: number;
    open_absences: number;
    pending_promotion: boolean;
  };
  meetings: {
    last_one_on_one_on: string | null;
    /** Recurring 1-on-1 schedule and the next slot; null when none is set. */
    plan: OneOnOnePlan | null;
  };
}

export type OneOnOneStatus = "upcoming" | "due" | "overdue";

export interface OneOnOnePlan {
  cadence: "weekly" | "biweekly" | "monthly";
  cadence_day_of_week: number | null;
  cadence_nth_week: number | null;
  cadence_display: string;
  next_due_on: string;
  status: OneOnOneStatus;
  /** The date the slot moved from, and why (public holiday or the employee's leave). */
  moved_from: string | null;
  moved_reason: "holiday" | "leave" | null;
}

export interface OneOnOneSchedulePayload {
  employee_ids: number[];
  cadence: "weekly" | "biweekly" | "monthly";
  cadence_day_of_week: number | null;
  cadence_nth_week: number | null;
}

export type MeetingPlanType = "team_meeting" | "tl_sync";

export type MeetingPlanStatus = "overdue" | "due" | "upcoming" | "inactive";

/** A recurring squad meeting or Manager meeting (GET meeting-plans/). */
export interface MeetingPlan {
  id: number;
  meeting_type: MeetingPlanType;
  /** The squad, for a squad meeting; null otherwise. */
  team: number | null;
  /** The Manager, for a Manager meeting; null otherwise. */
  counterparty: number | null;
  /** The squad's or Manager's display name. */
  with_name: string;
  cadence: "weekly" | "biweekly" | "monthly";
  cadence_day_of_week: number | null;
  cadence_nth_week: number | null;
  cadence_display: string;
  /** Null when the plan is inactive (archived team or departed Manager). */
  next_due_on: string | null;
  status: MeetingPlanStatus;
  /** The date the slot moved from, and why (public holiday or the leader's own leave). */
  moved_from: string | null;
  moved_reason: "holiday" | "leave" | null;
}

/** Create or replace the plan for one squad or one Manager (POST meeting-plans/). */
export interface MeetingPlanPayload {
  meeting_type: MeetingPlanType;
  team: number | null;
  counterparty: number | null;
  cadence: "weekly" | "biweekly" | "monthly";
  cadence_day_of_week: number | null;
  cadence_nth_week: number | null;
}

/** How the "Minutes within 24 working-day hours" figure is counted. */
export const MINUTES_RULE_TEXT =
  "Counted from the start of the meeting; weekends and public holidays do not count. Older meetings keep the earlier rule.";
