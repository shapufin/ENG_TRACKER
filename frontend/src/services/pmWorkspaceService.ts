import api from "@/lib/api";

export interface PmLeaveBalance {
  year: number;
  allowance: number;
  carry_over: number;
  used: number;
  pending: number;
  remaining: number;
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
};
