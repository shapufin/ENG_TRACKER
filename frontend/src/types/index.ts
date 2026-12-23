// fallow-ignore-file unused-type
export * from "./auth";
import type { User } from "./auth";

export interface Tech {
  id: number;
  name: string;
  code: string;
  description?: string;
  is_active: boolean;
  /** Active users holding this Tech. */
  members_count?: number;
  /** The Tech's own ordered grade scale, rank-ascending. */
  levels?: TechLevel[];
  created_at?: string;
  updated_at?: string;
}

/** One grade within a Tech's scale (Infrastructure L1/L2/L3). */
export interface TechLevel {
  id: number;
  tech: number;
  tech_code?: string;
  name: string;
  code: string;
  /** Order within the Tech; higher means more senior. */
  rank: number;
  description?: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

/** The level part of an assignment, as returned nested on a user's techs. */
export interface TechLevelSummary {
  id: number;
  name: string;
  code: string;
  rank: number;
}

/** A Tech a user is assigned to, plus the grade they hold in it. */
export interface UserTechAssignment {
  id: number;
  name: string;
  code: string;
  /** Null when assigned but ungraded, or when the level was deactivated. */
  level: TechLevelSummary | null;
}

/** Write shape for a Tech assignment. A bare number keeps any level already
 * held; an object applies the given level (null clears it). */
export type TechAssignmentInput = number | { tech: number; level: number | null };

export interface TechMember {
  id: number;
  username: string;
  email: string;
  full_name: string;
  level: TechLevelSummary | null;
}

export interface TechLevelFacet {
  id: number;
  name: string;
  code: string;
  rank: number;
  count: number;
}

export interface TechFacet {
  id: number;
  name: string;
  code: string;
  count: number;
  levels: TechLevelFacet[];
  no_level_count: number;
}

export interface TechFacetsResponse {
  techs: TechFacet[];
  no_tech_count: number;
}

export interface Team {
  id: number;
  name: string;
  code: string;
  description: string;
  parent_team: number | null;
  parent_team_name?: string;
  team_leader: User | null;
  team_leader_id?: number | null;
  /** Display-only: the Manager/Line Manager most of the team's active members share. */
  italian_tl?: Pick<User, "id" | "username" | "first_name" | "last_name"> | null;
  albanian_tl?: Pick<User, "id" | "username" | "first_name" | "last_name"> | null;
  sub_teams_count?: number;
  calendar_group: string;
  members_count?: number;
  /** False once the team is archived (hidden from pickers, members unassigned). */
  is_active?: boolean;
  archived_at?: string | null;
  archived_by?: number | null;
  /** Why an active team cannot be archived yet; empty means it can. Only the team list sends it. */
  archive_blockers?: string[] | null;
  created_at: string;
  updated_at: string;
}

/** Records nothing points at (admin "Data check"). */
export interface OrphanReport {
  users_without_team: Array<{ id: number; username: string; full_name: string }>;
  teams_without_leader: Array<{ id: number; name: string; code: string; members_count: number }>;
  empty_teams: Array<{ id: number; name: string; code: string; members_count: number }>;
  unassigned_clients: Array<{ id: number; name: string; code: string }>;
}

/** A team that already works some of a person's clients (admin "Data check"). */
export interface TeamMoveOption {
  team: { id: number; name: string; code: string };
  /** False when nobody could approve this team's requests yet. */
  has_approver: boolean;
  /** Which of the person's clients this team already works, with the person's own approved overtime hours. */
  clients: Array<{ id: number; name: string; code: string; hours: number }>;
  /** Distinct teammates in that team working those clients. */
  sharing: number;
  /** Approved overtime hours those teammates logged on those clients in the lookback window. */
  team_hours: number;
}

/** Someone works clients nobody on their own teams works (admin "Data check"): one row per person. */
export interface TeamMoveSuggestion {
  user_id: number;
  username: string;
  full_name: string;
  current_teams: Array<{ id: number; name: string; code: string }>;
  /** The team covering most of their uncovered clients. */
  recommendation: TeamMoveOption;
  alternatives: TeamMoveOption[];
  /** Uncovered clients the recommended team does not work: needs a manual look. */
  remaining_clients: Array<{ id: number; name: string; code: string; hours: number }>;
  /** "overtime" when the person logged approved hours on these clients, else only a client assignment. */
  basis: "overtime" | "assignment";
  person_hours: number;
  lookback_days: number;
}

/** A former member an archived team can re-add on restore, with the saved membership metadata. */
export interface TeamRestoreCandidate {
  id: number;
  username: string;
  full_name: string;
  joined_date: string | null;
  is_primary_team: boolean;
}

/** Calendar visibility an archived team keeps through its workspace and calendar group. */
export interface TeamWorkspaceSharing {
  workspace_id: number | null;
  calendar_group: string;
  is_public: boolean;
  allowed_users_count: number;
}

/** What archiving, purging or deleting a team would touch (admin endpoint). */
export interface TeamLifecycle {
  id: number;
  is_active: boolean;
  archived_at: string | null;
  purge_eligible_at: string | null;
  last_activity: string | null;
  members_count: number;
  archive_blockers: string[];
  delete_blockers: string[];
  purge_blockers: string[];
  unarchive_blockers: string[];
  /** Records that block a delete, keyed by relation (user_memberships, sub_teams, ...). */
  counts: Record<string, number>;
  /** Rows a delete would detach (kept with the team's name), keyed by relation. */
  cascade_counts: Record<string, number>;
  restore_candidates_available?: boolean;
  restore_candidates: TeamRestoreCandidate[];
  workspace_sharing: TeamWorkspaceSharing | null;
}

/** A TL link that still points at a leader of a team the user just left. */
export interface TeamLinkWarning {
  code: "tl_link_remains";
  field: "italian_tl" | "albanian_tl";
  user_id: number;
  leader_username: string | null;
  member_id: number;
  member_username: string;
  teams: string[];
  message: string;
}

export interface CalendarWorkspace {
  id: number;
  name: string;
  code: string;
  description: string;
  color: string;
  icon: string;
  is_public: boolean;
  team: number | null;
  team_name?: string;
  team_code?: string;
  team_calendar_group?: string;
  /** False when the team is archived; its workspace is hidden from non-staff. */
  team_is_active?: boolean;
  /** Set when the team was deleted and this workspace was kept without it. */
  detached_at?: string | null;
  default_view: string;
  show_overtime: boolean;
  show_standby: boolean;
  show_vacation: boolean;
  show_holidays: boolean;
}

export interface UserCalendarPreference {
  id: number;
  calendar: number;
  calendar_name?: string;
  calendar_color?: string;
  is_active: boolean;
  is_default: boolean;
  display_color?: string;
  sort_order?: number;
  show_only_my_entries?: boolean;
  show_only_my_team?: boolean;
}

export interface LeaveBalanceSummary {
  user_id: number;
  username: string;
  full_name: string;
  year: number;
  vacation: LeaveTypeSummary;
  /** @deprecated Sick leave is not balanced; field removed from API. */
  sick?: LeaveTypeSummary;
}

export interface LeaveTypeSummary {
  carry_over: LeaveBalanceDetail | null;
  current_year: LeaveBalanceDetail | null;
  total_available: number;
  total_used: number;
  total_pending: number;
}

export interface LeaveBalanceDetail {
  id: number;
  total_days: number;
  used_days: number;
  pending_days: number;
  available_days: number;
  effective_available_days: number;
  expires_at?: string | null;
  is_expired?: boolean;
  accrual_start_date?: string | null;
  monthly_accrued_days?: number;
  yearly_entitlement?: number;
  live_accrued_balance?: number;
}

export interface UserProfile {
  id: number;
  user: User;
  /** Primary team (backward compat) — SerializerMethodField returns an object, not a bare ID. */
  team: { id: number; name: string; code: string; calendar_group: string } | null;
  team_name?: string;
  team_code?: string;
  /** All team IDs (M2M). Writeable via PrimaryKeyRelatedField. */
  teams: number[];
  /** Full team objects (read-only). */
  teams_detail?: Team[];
  /** Independent technology assignments. Reads back as bare Tech ids; writes
   * accept either bare ids or {tech, level} pairs (see TechAssignmentInput). */
  techs: number[];
  /** Read-only: each assigned Tech with the grade held in it. */
  techs_detail?: UserTechAssignment[];
  clients?: number[];
  clients_detail?: Client[];
  albanian_tl: number | null;
  albanian_tl_name?: string;
  italian_tl: number | null;
  italian_tl_name?: string;
  is_hr_user: boolean;
  is_italian_tl_role?: boolean;
  is_albanian_tl_role?: boolean;
  /** Admin-only: this person must use a second factor. Absent for non-staff viewers. */
  mfa_required?: boolean;
  /** Admin-only: the person has a second factor set up. Absent for non-staff viewers. */
  mfa_enabled?: boolean;
  phone: string;
  /** Optional unique employee code. */
  code?: string | null;
  hire_date: string | null;
  groups: string[];
  current_month_overtime_hours?: number;
  current_month_standby_hours?: number;
  created_at: string;
  updated_at: string;
}

export interface Client {
  id: number;
  name: string;
  code: string;
  description: string;
  is_active: boolean;
  created_at: string;
}

export type Status = "pending" | "approved" | "rejected";

export type EventTypeVariant =
  | "overtime"
  | "standby"
  | "vacation"
  | "sick"
  | "recovery_holiday"
  | "holiday";

export interface OvertimeLog {
  id: number;
  user: number;
  user_name?: string;
  /** Optional employee code. */
  user_code?: string | null;
  user_full_name?: string;
  /** Tech + held level labels, e.g. ["Infrastructure L3"]. */
  user_tech_levels?: string[];
  team_id?: number | null;
  team_name?: string;
  client: number;
  client_name?: string;
  client_code?: string;
  date: string;
  submitted_at?: string;
  requested_processing_period?: string | null;
  resolved_settlement_period?: string | null;
  approval_period_close?: number | null;
  is_carried_over?: boolean;
  requested_period_label?: string | null;
  resolved_period_label?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  hours: number;
  /** Paid block this entry shares with others that start in the same hour. */
  paid_window_start?: string | null;
  paid_window_end?: string | null;
  description: string;
  evidence_type: "ticket" | "email" | "call" | "other";
  evidence: string;
  ticket_references: string[];
  reference_code: string;
  status: Status;
  status_display?: string;
  approved_by: number | null;
  approved_by_name?: string;
  approved_at: string | null;
  rejection_reason: string;
  created_at: string;
  updated_at: string;
}

export interface StandbyLog {
  id: number;
  user: number;
  user_name?: string;
  /** Optional employee code. */
  user_code?: string | null;
  user_full_name?: string;
  /** Tech + held level labels, e.g. ["Infrastructure L3"]. */
  user_tech_levels?: string[];
  team_id?: number | null;
  team_name?: string;
  pattern: number | null;
  pattern_name?: string;
  client_ids?: number[];
  client_names?: string[];
  date: string;
  submitted_at?: string;
  requested_processing_period?: string | null;
  resolved_settlement_period?: string | null;
  approval_period_close?: number | null;
  is_carried_over?: boolean;
  requested_period_label?: string | null;
  resolved_period_label?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  hours: number;
  description: string;
  evidence: string;
  status: Status;
  status_display?: string;
  approved_by: number | null;
  approved_by_name?: string;
  approved_at: string | null;
  rejection_reason: string;
  created_at: string;
  updated_at: string;
}

export interface LeaveRequest {
  id: number;
  user: number;
  user_name?: string;
  /** Optional employee code. */
  user_code?: string | null;
  user_full_name?: string;
  team_id?: number | null;
  team_name?: string;
  user_leave_balance?: number;
  request_type: "vacation" | "sick" | "recovery_holiday";
  request_type_display?: string;
  start_date: string;
  end_date: string;
  /** 0.5 for a half day. */
  days_requested: number;
  /** Counted working days clipped to an opt-in HR date window. */
  days_in_window?: number;
  is_half_day?: boolean;
  half_day_period?: "morning" | "afternoon" | null;
  reason: string;
  status: Status | "cancelled";
  status_display?: string;
  approved_by: number | null;
  approved_by_name?: string;
  approved_at: string | null;
  balance_id?: number | null;
  rejection_reason: string;
  submitted_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface GlobalSettings {
  id: number;
  default_yearly_leave_days: number;
  carry_over_expiry_month: number;
  carry_over_expiry_day: number;
  carry_over_enabled: boolean;
  carry_over_applied_year: number | null;
  business_timezone: string;
  /** Company-wide second-factor requirement (superuser-controlled). */
  mfa_required: boolean;
  created_at: string;
  updated_at: string;
}

export interface LeaveBalance {
  id: number;
  user: number;
  user_name?: string;
  leave_type: "vacation" | "sick";
  year: number;
  total_days: number;
  used_days: number;
  pending_days: number;
  available_days: number;
  effective_available_days?: number;
  /** Earned so far this year (1.83 per month, rounded half up); the whole allowance without accrual. */
  accrued_days?: number;
  yearly_entitlement?: number;
  live_accrued_balance?: number;
  is_carry_over?: boolean;
  expires_at?: string | null;
  accrual_start_date?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

/** One page of an admin Hours Logs list (overtime or standby). */
export interface AdminLogsPage<T> extends PaginatedResponse<T> {
  /** Per-status counts for the same search and date window, ignoring the status filter. */
  status_counts?: { total: number; pending: number; approved: number; rejected: number };
}

/** One page of the admin Leave Requests list. */
export interface AdminLeaveRequestsPage extends PaginatedResponse<LeaveRequest> {
  /** Counts for the same filters except status, so the chips stay meaningful. */
  status_counts?: {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
    vacation: number;
    sick: number;
    recovery_holiday: number;
  };
}

/** Complete server aggregates for one employee in the admin leave workspace. */
export interface AdminLeaveUserSummary {
  user_id: number;
  user_name: string;
  user_full_name: string;
  user_code?: string | null;
  team_id?: number | null;
  team_name?: string | null;
  request_count: number;
  pending_count: number;
  approved_count: number;
  rejected_count: number;
  vacation_count: number;
  sick_count: number;
  recovery_holiday_count: number;
  approved_vacation_days: number;
  pending_vacation_days: number;
  approved_sick_days: number;
  pending_sick_days: number;
  approved_recovery_holiday_days: number;
  pending_recovery_holiday_days: number;
  vacation_available_balance: number;
  days_in_window?: number;
}

/** One server-paginated employee page; count is employees, never requests. */
export type AdminLeaveUserSummariesPage = PaginatedResponse<AdminLeaveUserSummary>;

/** Month with pending item count returned by team_pending_months endpoints. */
export interface PendingMonthEntry {
  month: string;
  count: number;
}

export interface OvertimeSummary {
  total_hours: number;
  total_entries: number;
  approved_hours: number;
  pending_hours: number;
  rejected_hours: number;
  /** Own hours worked in an earlier month but processed this month (not in the totals). */
  carried_hours?: number;
}

export interface StandbySummary {
  total_hours: number;
  total_entries: number;
  approved_hours: number;
  pending_hours: number;
  rejected_hours: number;
}

export interface DashboardStats {
  total_users: number;
  /** Active accounts only; the rest of the dashboard counts active users. */
  active_users?: number;
  total_overtime_hours: number;
  total_standby_hours: number;
  pending_overtime: number;
  approved_overtime: number;
  rejected_overtime: number;
  pending_standby: number;
  approved_standby: number;
  rejected_standby: number;
  pending_leaves: number;
  approved_leaves: number;
  rejected_leaves: number;
  avg_overtime_hours: number;
  active_teams_count: number;
}

/** Response of GET /dashboard/widgets/hr_overview/ (any HR/admin viewer).
 * Org-wide: the personal OT/SB endpoints can never serve pure-HR viewers. */
export interface HROverview {
  stats: DashboardStats;
  /** Current month's approved overtime per active user (`stats.avg_overtime_hours` is lifetime). */
  month_avg_overtime_hours: number;
  /** Pending/approved/rejected across OT + standby + leave, org-wide. */
  status_counts: { pending: number; approved: number; rejected: number };
  /** Approved hours per month, oldest first, 6 points. */
  monthly_hours: { month: string; label: string; overtime: number; standby: number }[];
  recent_overtime: {
    id: number;
    user_name: string;
    hours: number;
    date: string;
    status: string;
  }[];
  recent_standby: {
    id: number;
    user_name: string;
    hours: number;
    date: string;
    status: string;
  }[];
  /** Pending leave, oldest submission first; capped server-side. */
  pending_leave: {
    id: number;
    user_name: string;
    days_requested: number;
    status: string;
    start_date: string;
    end_date: string;
  }[];
  /** Org pending-leave total — may exceed pending_leave's cap. */
  pending_leave_total: number;
}

/** Response of GET /dashboard/widgets/admin_overview/ (staff/superuser only). */
export interface AdminOverview {
  headcount: {
    total_users: number;
    active_users: number;
    inactive_users: number;
    new_hires_30d: number;
    never_logged_in: number;
  };
  coverage_gaps: {
    teams_without_leader: number;
    users_without_team: number;
    users_without_tech: number;
    employees_without_tl: number;
    al_tls_without_hbpr_assignment: number;
  };
  /** Approved hours of the current business month (not lifetime totals). */
  month_hours: { overtime: number; standby: number };
  pending_backlog: {
    overtime: { count: number; hours: number };
    standby: { count: number; hours: number };
    leave: { count: number; days: number };
  };
  approval_aging: {
    buckets: string[];
    overtime: number[];
    standby: number[];
    leave: number[];
  };
  leave_utilization: {
    year: number;
    total_days: number;
    used_days: number;
    pending_days: number;
    available_days: number;
    utilization_pct: number | null;
  };
  carryover_expiry: { window_days: number; days_at_risk: number; users_affected: number };
  period_close: {
    period: string;
    tls_total: number;
    tls_closed: number;
    tls_open: number;
    open_tls: { id: number; name: string }[];
  };
  /** Null unless the viewer is a superuser. */
  backup: {
    count: number;
    last_created_at: string | null;
    age_hours: number | null;
    size_mb: number | null;
    stale: boolean;
  } | null;
}

export interface UserStats {
  total_users: number;
  italian_tl_count: number;
  albanian_tl_count: number;
  no_tl_count: number;
  active_today_count: number;
}

export interface CalendarGroupStats {
  active_groups: number;
  teams_grouped: number;
  teams_ungrouped: number;
  total_teams: number;
  groups: Array<{
    calendar_group: string;
    team_count: number;
  }>;
}

export interface PublicHoliday {
  id: number;
  name: string;
  date: string;
  country_code?: string;
  is_global: boolean;
  description?: string;
  calendar?: number | null;
  calendar_name?: string;
}

export interface SiteBranding {
  id: number;
  site_name: string;
  logo: string | null;
  logo_url: string | null;
}

/** Public site-wide maintenance state (GET /dashboard/maintenance/).
 *
 * `active` is the effective state: the switch is on AND the window has not
 * expired. Branding rides along because this is the only API the SPA can rely
 * on while everything else answers 503. */
export interface MaintenanceStatus {
  active: boolean;
  title: string;
  message: string;
  started_at: string | null;
  ends_at: string | null;
  updated_at: string | null;
  site_name: string;
  logo_url: string | null;
}

export interface TeamDashboardStats {
  pending_team_overtime: number;
  pending_team_standby: number;
  pending_team_leaves: number;
  team_size: number;
  approved_count?: number;
  rejected_count?: number;
  total_count?: number;
  active_operator_count?: number;
}

export interface PendingTrendData {
  date: string;
  count: number;
  /** First point only: requests submitted before the 14-day window, included in count. */
  includes_earlier?: number;
}

export interface TopPendingUser {
  user_id: number;
  user_name: string;
  pending_count: number;
}

export interface QueueHighlight {
  id: number;
  type: "overtime" | "standby" | "leave";
  user_name: string;
  date: string;
  details: string;
  status: Status;
  tag?: string | null;
  hours?: number | null;
  days?: number | null;
}

export interface MonthlyComparisonData {
  granularity?: "week" | "month";
  current_month: {
    month: number;
    year: number;
    month_name: string;
    data: {
      overtime: number;
      standby: number;
      leave: number;
      total: number;
    };
    daily_average: number;
  };
  previous_month: {
    month: number;
    year: number;
    month_name: string;
    data: {
      overtime: number;
      standby: number;
      leave: number;
      total: number;
    };
    daily_average: number;
  };
  comparison: {
    percent_change: number;
    is_positive: boolean;
    trend: "increasing" | "decreasing" | "stable";
  };
}

export interface GroupPluginAccess {
  plugin_name: string;
  action: string;
}

export interface Group {
  id: number;
  name: string;
  code: string;
  description?: string;
  created_at?: string;
  member_count?: number;
  plugin_access?: GroupPluginAccess[];
}

export interface Role {
  id: number;
  name: string;
  code: string;
  description: string;
  created_at: string;
}

export interface PermissionItem {
  id: number;
  module: string;
  action: string;
  description: string;
  created_at: string;
}

export interface UserRole {
  id: number;
  user: number;
  user_name?: string;
  role: number;
  role_name?: string;
  team: number | null;
  team_name?: string;
  is_active: boolean;
}

export interface UserGroup {
  id: number;
  user: number;
  user_name?: string;
  group: number;
  group_name?: string;
}

/** Lightweight user record returned by the group member-candidates endpoint. */
export interface MemberCandidate {
  id: number;
  username: string;
  email: string;
  full_name: string;
}

export interface RolePermission {
  id: number;
  role: number;
  role_name?: string;
  permission: number;
  permission_codename?: string;
  permission_module?: string;
  permission_action?: string;
}

export interface ScheduledReport {
  id: number;
  name: string;
  description: string;
  schedule_type: "daily" | "weekly" | "monthly";
  schedule_type_display: string;
  recipients: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  filter_preset: Record<string, any>;
  report_format: "excel" | "csv" | "pdf";
  report_format_display: string;
  is_active: boolean;
  last_run_at: string | null;
  next_run_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReportTemplate {
  id: number;
  name: string;
  description: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  layout_config: Record<string, any>;
  column_selection: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  chart_config: Record<string, any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  branding_config: Record<string, any>;
  created_at: string;
  updated_at: string;
}

export interface ApiError {
  response?: {
    data?: Record<string, string | string[]>;
    status?: number;
  };
  message: string;
}

/** The Admin Users role-tab filter. Lives here (not in the tab component or
 * the page hook) so neither has to import from the other. */
export type TLFilter =
  | "all"
  | "employee"
  | "italian_tl"
  | "albanian_tl"
  | "hbpr"
  | "hr"
  | "cr_admin"
  | "project_manager";

/** A user who still has the blocked TL as their italian_tl/albanian_tl —
 * must be reassigned or cleared before that TL role can be revoked. */
export interface TlDependent {
  profile_id: number;
  user_id: number;
  username: string;
}

/** One TL revoke that bulk_update/update_user rejected because dependents
 * still point at them. See apps/users/viewsets.py's blocked_revocations.
 * HBPR-guard entries (role hbpr/albanian_tl, dependents empty) carry
 * assignment_count for the open HBPR↔Line Manager assignments blocking the revoke. */
export interface BlockedRevocation {
  user_id: number;
  username: string;
  role: "italian_tl" | "albanian_tl" | "hbpr";
  dependents: TlDependent[];
  assignment_count?: number;
}

/** Response of GET /dashboard/widgets/admin_trends/ (staff/superuser only). */
export interface AdminTrends {
  /** "YYYY-MM", oldest first, current month last (always 12). */
  months: string[];
  hours: { overtime: number[]; standby: number[]; pending_overtime: number[] };
  /** Business days per month. */
  leave_days: { vacation: number[]; sick: number[]; recovery_holiday: number[] };
  overtime_by_client: {
    client_id: number | null;
    name: string;
    hours: number;
    share_pct: number;
  }[];
  team_comparison: {
    team_id: number;
    name: string;
    team_size: number;
    overtime_hours: number;
    standby_hours: number;
    leave_days: number;
    overtime_per_capita: number | null;
  }[];
  who_is_out: {
    date: string;
    on_leave: {
      user_id: number;
      name: string;
      team: string | null;
      request_type: string;
      until: string;
    }[];
    on_standby: { user_id: number; name: string; team: string | null }[];
    upcoming_leave_14d: number;
  };
}

/** Response of GET /dashboard/widgets/admin_people/ (staff/superuser only). */
export interface AdminPeople {
  roles: {
    italian_tl: number;
    albanian_tl: number;
    hr: number;
    hbpr: number;
    staff: number;
    employees: number;
    employees_without_tl: number;
  };
  techs: {
    tech_id: number;
    name: string;
    count: number;
    levels: { code: string | null; name: string; rank: number; count: number }[];
  }[];
  approver_sla: {
    user_id: number;
    name: string;
    decisions_30d: number;
    approval_rate_pct: number;
    avg_decision_hours: number;
  }[];
  rejections: {
    month: string;
    by_type: { overtime: number; standby: number; leave: number };
    top_reasons: { reason: string; count: number }[];
  };
}
