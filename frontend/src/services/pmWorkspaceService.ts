import { parseFilenameFromDisposition } from "@/lib/download";
import api from "@/lib/api";

export interface PmLeaveBalance {
  year: number;
  allowance: number;
  carry_over: number;
  used: number;
  pending: number;
  remaining: number;
}

export type PmSlaStatus = "breached" | "near_sla" | "healthy";

export interface PmSlaDayPoint {
  date: string;
  pending_count: number;
  breached: boolean;
}

export interface PmLineManagerSummary {
  id: number;
  name: string;
  team_name: string | null;
  seniority: string | null;
  clients: string[];
  team_size: number;
  away_today: number;
  on_leave_today: boolean;
  pending_leave_count: number;
  oldest_pending_days: number | null;
  balance: PmLeaveBalance | null;
  team_queue_count?: number;
  pending_leave_team_count?: number;
  pending_overtime_count?: number;
  pending_standby_count?: number;
  oldest_team_pending_days?: number | null;
  avg_decision_hours_30d?: number | null;
  sla_threshold?: number;
  sla_status?: PmSlaStatus;
  breaches_this_month?: number;
  sla_series_30d?: PmSlaDayPoint[];
}

export interface PmOvertimeStandbyEntry {
  id: number;
  category: "overtime" | "standby";
  user_id: number;
  user_name: string;
  work_date: string;
  payroll_month: string;
  carried_over_from_month: string | null;
  hours: number;
  start_time: string | null;
  end_time: string | null;
  status: "pending" | "approved" | "rejected";
  clients: string[];
  decided_at: string | null;
}

export interface PmOvertimeStandbyMemberRollup {
  user_id: number;
  user_name: string;
  team_name: string | null;
  seniority: string | null;
  clients: string[];
  /** Approved plus pending; rejected entries never count. */
  overtime_hours: number;
  approved_overtime_hours: number;
  pending_overtime_hours: number;
  overtime_count: number;
  standby_hours: number;
  approved_standby_hours: number;
  pending_standby_hours: number;
  standby_shifts: number;
  carried_count: number;
  pending_count: number;
  /** This person's own month; the team's stays open while anyone's is. */
  period_status: "closed" | "open";
}

export interface PmOvertimeStandbySummary {
  /** Approved plus pending; rejected entries never count. */
  overtime_hours: number;
  approved_overtime_hours: number;
  pending_overtime_hours: number;
  overtime_count: number;
  standby_hours: number;
  approved_standby_hours: number;
  pending_standby_hours: number;
  standby_shifts: number;
  carried_count: number;
  pending_count: number;
  approved_count: number;
  rejected_count: number;
}

export interface PmLineManagerOvertimeStandbyResponse {
  line_manager_id: number;
  month: string;
  period_status: "closed" | "open";
  closed_at: string | null;
  closed_by_name: string | null;
  summary: PmOvertimeStandbySummary;
  members: PmOvertimeStandbyMemberRollup[];
  entries: PmOvertimeStandbyEntry[];
  business_today: string;
}

export interface PmLineManagersResponse {
  results: PmLineManagerSummary[];
  business_today: string;
}

export interface PmTeamMember {
  id: number;
  name: string;
  team_name: string | null;
  seniority: string | null;
  techs: string[];
  clients: string[];
  on_leave_today: boolean;
  balance: PmLeaveBalance | null;
}

export interface PmLineManagerTeamResponse {
  line_manager_id: number;
  results: PmTeamMember[];
  business_today: string;
}

export interface PmWorkspaceLeaveRow {
  id: number;
  user_id: number;
  user_name: string;
  is_line_manager: boolean;
  line_manager_ids: number[];
  team_name: string | null;
  seniority: string | null;
  clients: string[];
  request_type: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  start_date: string;
  end_date: string;
  days_in_window: number;
  days_counted: number | null;
  is_half_day: boolean;
  half_day_period: string | null;
  decided_by: string | null;
  decided_at: string | null;
  reason?: string;
  rejection_reason?: string;
}

export interface PmWorkspaceLeaveResponse {
  /** Global public holidays inside the window. */
  holidays?: string[];
  results: PmWorkspaceLeaveRow[];
  from: string;
  to: string;
  business_today: string;
}

const BASE = "/users/pm-workspace";

export const pmWorkspaceService = {
  async getLineManagers(): Promise<PmLineManagersResponse> {
    const { data } = await api.get<PmLineManagersResponse>(`${BASE}/line-managers/`);
    return data;
  },

  async getLineManagerTeam(lmId: number): Promise<PmLineManagerTeamResponse> {
    const { data } = await api.get<PmLineManagerTeamResponse>(
      `${BASE}/line-managers/${lmId}/team/`
    );
    return data;
  },

  async getLeaveWindow(params: {
    from: string;
    to: string;
    history?: "all";
  }): Promise<PmWorkspaceLeaveResponse> {
    const { data } = await api.get<PmWorkspaceLeaveResponse>(`${BASE}/leave/`, { params });
    return data;
  },

  async getLineManagerOvertimeStandby(
    lmId: number,
    month?: string
  ): Promise<PmLineManagerOvertimeStandbyResponse> {
    const { data } = await api.get<PmLineManagerOvertimeStandbyResponse>(
      `${BASE}/line-managers/${lmId}/overtime-standby/`,
      { params: month ? { month } : undefined }
    );
    return data;
  },

  async downloadLineManagerOvertimeStandbyWorkbook(
    lmId: number,
    month: string,
    userId?: number
  ): Promise<{ blob: Blob; filename: string }> {
    const { data, headers } = await api.get<Blob>(
      `${BASE}/line-managers/${lmId}/overtime-standby/`,
      {
        params: { month, export: "xlsx", ...(userId ? { user_id: userId } : {}) },
        responseType: "blob",
      }
    );
    // The server knows whether this month is closed for these people; without its
    // name, never claim the figures are final.
    const subject = userId ? `employee-${userId}` : `lm-${lmId}`;
    return {
      blob: data,
      filename: parseFilenameFromDisposition(
        headers["content-disposition"],
        `pm-ot-standby-${subject}-${month}-provisional.xlsx`
      ),
    };
  },
};
