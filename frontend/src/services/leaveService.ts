import { paginatedFetchAll } from "@/lib/download";
import api from "@/lib/api";
import type {
  AdminLeaveRequestsPage,
  AdminLeaveUserSummariesPage,
  LeaveRequest,
  LeaveBalance,
  GlobalSettings,
  PaginatedResponse,
  LeaveBalanceSummary,
  PendingMonthEntry,
} from "@/types";
import { bulkApproveEntities, rejectEntity } from "./bulkActionHelpers";
import { requestWithOfflineQueue } from "@/lib/offline/offlineQueue";

interface AdminLeaveRequestParams {
  status?: string;
  user?: string;
  request_type?: string;
  italian_tl?: string;
  albanian_tl?: string;
  date_from?: string;
  date_to?: string;
  date_overlap?: string;
  search?: string;
  page?: number;
  page_size?: number;
}

export const leaveService = {
  async getReportRequests(params: Record<string, string | undefined>) {
    const results = await paginatedFetchAll<LeaveRequest>(({ page, page_size }) =>
      api.get<PaginatedResponse<LeaveRequest>>("/leave-management/requests/admin_requests/", {
        params: { ...params, report: "true", page, page_size },
      })
    );
    return {
      results: results.map((row) => ({
        ...row,
        days_requested: row.days_in_window ?? row.days_requested,
      })),
    };
  },

  async getAdminRequests(params?: AdminLeaveRequestParams): Promise<AdminLeaveRequestsPage> {
    const { data } = await api.get<AdminLeaveRequestsPage>(
      "/leave-management/requests/admin_requests/",
      { params }
    );
    return data;
  },

  async getAdminUserSummaries(
    params?: AdminLeaveRequestParams
  ): Promise<AdminLeaveUserSummariesPage> {
    const { data } = await api.get<AdminLeaveUserSummariesPage>(
      "/leave-management/requests/admin_user_summaries/",
      { params }
    );
    return data;
  },

  async getRequests(params?: {
    user?: number;
    workspace_ids?: string;
    calendar?: boolean;
    status?: string;
    request_type?: "vacation" | "sick" | "recovery_holiday";
    page?: number;
    page_size?: number;
    ignore_date_filter?: string;
  }): Promise<PaginatedResponse<LeaveRequest>> {
    const { data } = await api.get<PaginatedResponse<LeaveRequest>>("/leave-management/requests/", {
      params,
    });
    return data;
  },

  /**
   * Every request the caller may see, page by page. The leave page counts and exports
   * this list, so it must never stop at one page (audit 2026-11-17 M5: 1000 rows).
   */
  async getAllRequests(params?: { ignore_date_filter?: string }): Promise<LeaveRequest[]> {
    const rows: LeaveRequest[] = [];
    for (let page = 1; ; page += 1) {
      const { data } = await api.get<PaginatedResponse<LeaveRequest>>(
        "/leave-management/requests/",
        { params: { ...params, page_size: 1000, page } }
      );
      rows.push(...(data.results ?? []));
      if (!data.next) return rows;
    }
  },

  async getRequest(id: number): Promise<LeaveRequest> {
    const { data } = await api.get<LeaveRequest>(`/leave-management/requests/${id}/`);
    return data;
  },

  async createRequest(payload: {
    user?: number;
    request_type: "vacation" | "sick" | "recovery_holiday";
    start_date: string;
    end_date: string;
    reason?: string;
    is_half_day?: boolean;
    half_day_period?: "morning" | "afternoon" | null;
  }): Promise<LeaveRequest> {
    return requestWithOfflineQueue(
      async (key) => {
        const { data } = await api.post<LeaveRequest>("/leave-management/requests/", payload, {
          headers: { "Idempotency-Key": key },
        });
        return data;
      },
      {
        url: "/leave-management/requests/",
        method: "POST",
        body: payload,
        headers: {},
        description: "Leave submission",
      }
    );
  },

  async updateRequest(id: number, payload: Partial<LeaveRequest>): Promise<LeaveRequest> {
    const { data } = await api.put<LeaveRequest>(`/leave-management/requests/${id}/`, payload);
    return data;
  },

  async deleteRequest(id: number): Promise<void> {
    await api.delete(`/leave-management/requests/${id}/`);
  },

  async getTeamLogs(params?: {
    workspace_ids?: string;
    status?: string;
    request_type?: "vacation" | "sick" | "recovery_holiday";
    page?: number;
    page_size?: number;
  }): Promise<PaginatedResponse<LeaveRequest>> {
    const { data } = await api.get<PaginatedResponse<LeaveRequest>>(
      "/leave-management/requests/team_logs/",
      { params }
    );
    return data;
  },

  async getTeamPending(params?: {
    workspace_ids?: string;
    date_from?: string;
    date_to?: string;
    request_type?: "vacation" | "sick" | "recovery_holiday";
  }): Promise<LeaveRequest[]> {
    const { data } = await api.get<LeaveRequest[]>("/leave-management/requests/team_pending/", {
      params,
    });
    return data;
  },

  async getTeamPendingMonths(): Promise<PendingMonthEntry[]> {
    const { data } = await api.get<PendingMonthEntry[]>(
      "/leave-management/requests/team_pending_months/"
    );
    return data;
  },

  async getTeamBalances(params?: { workspace_ids?: string }): Promise<LeaveBalance[]> {
    const { data } = await api.get<LeaveBalance[] | PaginatedResponse<LeaveBalance>>(
      "/leave-management/balances/team_balances/",
      { params }
    );
    return Array.isArray(data) ? data : (data.results ?? []);
  },

  async approve(id: number, expectedStatus?: string): Promise<LeaveRequest> {
    const url = `/leave-management/requests/${id}/approve/`;
    const { data } = expectedStatus
      ? await api.post<LeaveRequest>(url, { expected_status: expectedStatus })
      : await api.post<LeaveRequest>(url);
    return data;
  },

  async reject(
    id: number,
    rejectionReason: string,
    expectedStatus?: string
  ): Promise<LeaveRequest> {
    if (!expectedStatus) {
      return rejectEntity<LeaveRequest>("/leave-management/requests", id, rejectionReason);
    }
    const { data } = await api.post<LeaveRequest>(`/leave-management/requests/${id}/reject/`, {
      rejection_reason: rejectionReason,
      expected_status: expectedStatus,
    });
    return data;
  },

  async bulkApprove(
    ids: number[]
  ): Promise<{ approved_count: number; failed_ids: number[]; total_requested: number }> {
    return bulkApproveEntities("/leave-management/requests", ids);
  },

  async bulkReject(
    ids: number[],
    rejectionReason: string
  ): Promise<{ rejected_count: number; failed_ids: number[]; total_requested: number }> {
    const { data } = await api.post("/leave-management/requests/bulk_reject/", {
      ids,
      rejection_reason: rejectionReason,
    });
    return data;
  },

  async getAllBalances(): Promise<LeaveBalance[]> {
    return paginatedFetchAll<LeaveBalance>(
      ({ page, page_size }) =>
        api.get<PaginatedResponse<LeaveBalance>>("/leave-management/balances/", {
          params: { page, page_size },
        }),
      1000
    );
  },

  async getBalances(params?: Record<string, unknown>): Promise<LeaveBalance[]> {
    // Backend returns paginated response; normalize here until API is standardized
    const { data } = await api.get<PaginatedResponse<LeaveBalance>>("/leave-management/balances/", {
      params,
    });
    return data.results ?? [];
  },

  async createBalance(payload: Partial<LeaveBalance>): Promise<LeaveBalance> {
    const { data } = await api.post<LeaveBalance>("/leave-management/balances/", payload);
    return data;
  },

  async updateBalance(id: number, payload: Partial<LeaveBalance>): Promise<LeaveBalance> {
    const { data } = await api.patch<LeaveBalance>(`/leave-management/balances/${id}/`, payload);
    return data;
  },

  async deleteBalance(id: number): Promise<void> {
    await api.delete(`/leave-management/balances/${id}/`);
  },

  async getSettings(): Promise<GlobalSettings> {
    const { data } = await api.get<{ results: GlobalSettings[] }>("/leave-management/settings/");
    if (!data.results?.length) throw new Error("GlobalSettings record not found");
    return data.results[0];
  },

  async updateSettings(payload: Partial<GlobalSettings>): Promise<GlobalSettings> {
    const current = await leaveService.getSettings();
    const { data } = await api.patch<GlobalSettings>(
      `/leave-management/settings/${current.id}/`,
      payload
    );
    return data;
  },

  async getPmRequests(params?: {
    user?: number;
    page?: number;
    page_size?: number;
    status?: string;
    request_type?: string;
    year?: number;
  }): Promise<PaginatedResponse<LeaveRequest>> {
    const { data } = await api.get<PaginatedResponse<LeaveRequest>>(
      "/leave-management/requests/pm_requests/",
      { params }
    );
    return data;
  },

  async getUserBalanceSummary(): Promise<LeaveBalanceSummary> {
    const { data } = await api.get<LeaveBalanceSummary>(
      "/leave-management/balances/user_balance_summary/"
    );
    return data;
  },
};
