import api from "@/lib/api";
import { normalizeList } from "@/lib/api-utils";
import type { PaginatedResponse } from "@/types";
import type {
  ExportProfile,
  TicketImportBatch,
  BulkReviewResult,
  UploadPreview,
  AnalyzeResponse,
  ImportBatchResponse,
  MonthlyKPI,
  YearlyKPI,
  TicketStandbyLink,
  YearlyReport,
  KPIEvidence,
  TicketListResponse,
  TicketQueryFilters,
  TicketSearchResult,
  TicketOvertimeLink,
} from "../types/ticketKPI";
import type { BreakdownData } from "../components/BreakdownSection";

// Page through the server-scoped collection and keep only the selected normalized ticket.
async function listLinksForTicket<T extends { normalized_ticket: number }>(
  endpoint: "links" | "standby-links",
  ticketId: number,
  signal?: AbortSignal
): Promise<T[]> {
  const url = "/plugins/ticket_kpi/" + endpoint + "/";
  const links: T[] = [];
  for (let page = 1; ; page += 1) {
    const { data } = await api.get<T[] | PaginatedResponse<T>>(url, {
      params: { page, normalized_ticket: ticketId },
      signal,
    });
    links.push(...normalizeList(data).filter((link) => link.normalized_ticket === ticketId));
    if (Array.isArray(data) || !data.next) return links;
  }
}

type TicketQueryParams = {
  month?: string;
  year?: number;
  user_id?: number;
  page?: number;
  page_size?: number;
  /** A ticket column, prefixed with "-" for descending. */
  ordering?: string;
  filters?: TicketQueryFilters;
};

const addDefinedParam = (
  query: Record<string, string>,
  key: string,
  value: string | number | undefined
) => {
  if (value !== undefined && value !== "") query[key] = String(value);
};

const addTicketPeriodParams = (
  query: Record<string, string>,
  { month, year, user_id, page, page_size }: TicketQueryParams
) => {
  addDefinedParam(query, "month", month);
  addDefinedParam(query, "year", year);
  addDefinedParam(query, "user_id", user_id);
  addDefinedParam(query, "page", page);
  addDefinedParam(query, "page_size", page_size);
};

/** A Project Manager names the paired Line Manager whose team to read. */
const lineManagerParam = (lineManagerId?: number) =>
  lineManagerId ? { line_manager_id: lineManagerId } : {};

const addTicketFilterParams = (
  query: Record<string, string>,
  filters: TicketQueryFilters | undefined
) => {
  if (!filters) return;
  for (const key of [
    "status",
    "priority",
    "category",
    "assignee",
    "requester",
    "search",
  ] as const) {
    addDefinedParam(query, key, filters[key]);
  }
  if (filters.sla_breached !== undefined) {
    query.sla_breached = String(filters.sla_breached);
  }
  if (filters.is_standby !== undefined) {
    query.is_standby = String(filters.is_standby);
  }
  for (const [field, value] of Object.entries(filters.dynamicFields ?? {})) {
    addDefinedParam(query, `field_${field}`, value);
  }
};

const buildTicketQueryParams = (params: TicketQueryParams): Record<string, string> => {
  const query: Record<string, string> = {};
  addTicketPeriodParams(query, params);
  addDefinedParam(query, "ordering", params.ordering);
  addTicketFilterParams(query, params.filters);
  return query;
};

export const ticketKPIService = {
  // Admin: Export Profiles
  async getProfiles(): Promise<ExportProfile[]> {
    const { data } = await api.get<ExportProfile[] | PaginatedResponse<ExportProfile>>(
      "/plugins/ticket_kpi/profiles/"
    );
    return normalizeList(data);
  },
  // The list endpoint is lightweight (no mapping/transforms/clients); editing needs the full row.
  getProfile: (id: number) => api.get<ExportProfile>(`/plugins/ticket_kpi/profiles/${id}/`),
  createProfile: (data: Partial<ExportProfile>) =>
    api.post<ExportProfile>("/plugins/ticket_kpi/profiles/", data),
  updateProfile: (id: number, data: Partial<ExportProfile>) =>
    api.patch<ExportProfile>(`/plugins/ticket_kpi/profiles/${id}/`, data),
  deleteProfile: (id: number) => api.delete(`/plugins/ticket_kpi/profiles/${id}/`),
  testMapping: (id: number, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.post<UploadPreview>(`/plugins/ticket_kpi/profiles/${id}/test_mapping/`, form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
  autoDetect: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.post<AnalyzeResponse>("/plugins/ticket_kpi/profiles/auto_detect/", form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },

  // User: Upload
  analyzeFile: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.post<AnalyzeResponse>("/plugins/ticket_kpi/upload/analyze/", form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
  previewUpload: (
    file: File,
    profileId: number,
    month?: string,
    fieldMappingOverrides?: Record<string, string>,
    statusOverrides?: Record<string, string>,
    targetUserId?: number
  ) => {
    const form = new FormData();
    form.append("file", file);
    form.append("profile_id", String(profileId));
    if (month) form.append("month", month);
    if (fieldMappingOverrides && Object.keys(fieldMappingOverrides).length > 0) {
      form.append("field_mapping_overrides", JSON.stringify(fieldMappingOverrides));
    }
    if (statusOverrides && Object.keys(statusOverrides).length > 0) {
      form.append("status_overrides", JSON.stringify(statusOverrides));
    }
    if (targetUserId) form.append("target_user_id", String(targetUserId));
    return api.post<UploadPreview>("/plugins/ticket_kpi/upload/preview/", form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
  commitUpload: (
    file: File,
    profileId: number,
    month?: string,
    override: boolean = false,
    clientIds?: number[],
    fieldMappingOverrides?: Record<string, string>,
    saveMappingOverrides?: boolean,
    statusOverrides?: Record<string, string>,
    targetUserId?: number
  ) => {
    const form = new FormData();
    form.append("file", file);
    form.append("profile_id", String(profileId));
    if (month) form.append("month", month);
    form.append("override", String(override));
    if (clientIds && clientIds.length > 0) {
      form.append("client_ids", clientIds.join(","));
    }
    if (fieldMappingOverrides && Object.keys(fieldMappingOverrides).length > 0) {
      form.append("field_mapping_overrides", JSON.stringify(fieldMappingOverrides));
    }
    if (statusOverrides && Object.keys(statusOverrides).length > 0) {
      form.append("status_overrides", JSON.stringify(statusOverrides));
    }
    if (saveMappingOverrides) {
      form.append("save_mapping_overrides", "true");
    }
    if (targetUserId) form.append("target_user_id", String(targetUserId));
    return api.post<ImportBatchResponse>("/plugins/ticket_kpi/upload/import_batch/", form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
  async getMyBatches(): Promise<TicketImportBatch[]> {
    const { data } = await api.get<TicketImportBatch[] | PaginatedResponse<TicketImportBatch>>(
      "/plugins/ticket_kpi/upload/my_batches/"
    );
    return normalizeList(data);
  },
  async getTeamBatches(month?: string): Promise<TicketImportBatch[]> {
    const batches: TicketImportBatch[] = [];
    for (let page = 1; ; page++) {
      const { data } = await api.get<TicketImportBatch[] | PaginatedResponse<TicketImportBatch>>(
        "/plugins/ticket_kpi/upload/team_batches/",
        { params: page === 1 ? (month ? { month } : undefined) : { month, page } }
      );
      batches.push(...normalizeList(data));
      if (Array.isArray(data) || !data.next) return batches;
    }
  },
  deleteBatch: (id: number) => api.delete(`/plugins/ticket_kpi/upload/${id}/delete_batch/`),
  deleteTeamBatch: (id: number) =>
    api.delete(`/plugins/ticket_kpi/upload/${id}/delete_team_batch/`),
  reviewBatch: (id: number) =>
    api.post<{ message: string; reviewed_at: string; reviewed_by: string }>(
      `/plugins/ticket_kpi/upload/${id}/review_batch/`
    ),
  unreviewBatch: (id: number) =>
    api.post<{ message: string }>(`/plugins/ticket_kpi/upload/${id}/unreview_batch/`),
  bulkReviewBatches: (batchIds: number[]) =>
    api.post<BulkReviewResult>("/plugins/ticket_kpi/upload/bulk_review_batches/", {
      batch_ids: batchIds,
    }),

  // Dashboard
  getMonthlySummary: (month: string, userId?: number, compareMonth?: string) =>
    api.get<MonthlyKPI>("/plugins/ticket_kpi/dashboard/monthly_summary/", {
      params: {
        month,
        ...(userId ? { user_id: userId } : {}),
        ...(compareMonth ? { compare_month: compareMonth } : {}),
      },
    }),
  getDashboardYearSummary: (year: number, userId?: number) =>
    api.get<YearlyKPI>("/plugins/ticket_kpi/dashboard/monthly_summary/", {
      params: { year, ...(userId ? { user_id: userId } : {}) },
    }),
  async getTrend(months: number = 12, userId?: number, year?: number): Promise<MonthlyKPI[]> {
    const { data } = await api.get<MonthlyKPI[] | PaginatedResponse<MonthlyKPI>>(
      "/plugins/ticket_kpi/dashboard/trend/",
      {
        params: {
          ...(year === undefined ? { months } : { year }),
          ...(userId ? { user_id: userId } : {}),
        },
      }
    );
    return normalizeList(data);
  },
  getCategories: (
    period: string | number,
    userId?: number,
    filters?: { clientId?: number | null; statusGroup?: string | null }
  ) =>
    api.get<BreakdownData>("/plugins/ticket_kpi/dashboard/categories/", {
      params: {
        ...(typeof period === "number" ? { year: period } : { month: period }),
        ...(userId ? { user_id: userId } : {}),
        ...(filters?.clientId ? { client_id: filters.clientId } : {}),
        ...(filters?.statusGroup ? { status_group: filters.statusGroup } : {}),
      },
    }),

  // Team (TL)
  getTeamSummary: (month: string, lineManagerId?: number) =>
    api.get<{
      month: string;
      members_with_data: number;
      total_tickets: number;
      avg_tickets_per_member: number;
      p50_resolution_hours?: number | null;
      p90_resolution_hours?: number | null;
      avg_resolution_hours?: number;
      sla_compliance_pct?: number;
      members: Array<{
        user_id: number;
        username: string;
        name: string;
        total_tickets: number;
        closed_tickets?: number;
        open_tickets?: number;
        avg_resolution_hours?: number;
        sla_compliance_pct?: number;
        sla_breached_count?: number;
        fields_populated?: string[];
        field_breakdowns?: Record<string, Record<string, number>>;
      }>;
    }>("/plugins/ticket_kpi/dashboard/team_summary/", {
      params: { month, ...lineManagerParam(lineManagerId) },
    }),
  async getTeamTrend(
    months: number = 6,
    month?: string,
    lineManagerId?: number
  ): Promise<
    Array<{
      month: string;
      total_tickets: number;
      avg_resolution_hours?: number;
      sla_compliance_pct?: number;
    }>
  > {
    const { data } = await api.get<
      | Array<{
          month: string;
          total_tickets: number;
          avg_resolution_hours?: number;
          sla_compliance_pct?: number;
        }>
      | PaginatedResponse<{
          month: string;
          total_tickets: number;
          avg_resolution_hours?: number;
          sla_compliance_pct?: number;
        }>
    >("/plugins/ticket_kpi/dashboard/team_trend/", {
      params: { months, ...(month ? { month } : {}), ...lineManagerParam(lineManagerId) },
    });
    return normalizeList(data);
  },
  getTeamYearlySummary: (year: number, lineManagerId?: number) =>
    api.get<{
      year: number;
      users_with_data: number;
      total_tickets: number;
      avg_resolution_hours?: number;
      sla_compliance_pct?: number;
      monthly_breakdown: Array<{
        month: string;
        total_tickets: number;
        avg_resolution_hours?: number;
      }>;
      per_user_summary: Array<{
        user_id: number;
        username: string;
        name: string;
        total_tickets: number;
        avg_resolution_hours?: number;
        sla_compliance_pct?: number;
        fields_populated?: string[];
        months_with_data?: number;
      }>;
    }>("/plugins/ticket_kpi/dashboard/team_yearly_summary/", {
      params: { year, ...lineManagerParam(lineManagerId) },
    }),

  // Reports
  getYearlySummary: (year: number, userIds?: number[], teamId?: number) =>
    api.get<YearlyReport>("/plugins/ticket_kpi/reports/yearly_summary/", {
      params: {
        year,
        ...(userIds ? { user_ids: userIds.join(",") } : {}),
        ...(teamId ? { team_id: teamId } : {}),
      },
    }),
  exportExcel: (year: number, userIds?: number[]) =>
    api.get(`/plugins/ticket_kpi/reports/export_excel/`, {
      params: {
        year,
        ...(userIds ? { user_ids: userIds.join(",") } : {}),
      },
      responseType: "blob",
    }),
  exportCSV: (year: number, userIds?: number[]) =>
    api.get(`/plugins/ticket_kpi/reports/export_csv/`, {
      params: {
        year,
        ...(userIds ? { user_ids: userIds.join(",") } : {}),
      },
      responseType: "blob",
    }),
  downloadReport: async (
    year: number,
    format: "excel" | "csv",
    userIds?: number[]
  ): Promise<Blob> => {
    const response =
      format === "excel"
        ? await api.get(`/plugins/ticket_kpi/reports/export_excel/`, {
            params: { year, ...(userIds ? { user_ids: userIds.join(",") } : {}) },
            responseType: "blob",
          })
        : await api.get(`/plugins/ticket_kpi/reports/export_csv/`, {
            params: { year, ...(userIds ? { user_ids: userIds.join(",") } : {}) },
            responseType: "blob",
          });
    return response.data as Blob;
  },

  /** Ticket rows as CSV: one person's, or the leader's whole team. */
  async exportTickets(params: TicketQueryParams & { team?: boolean }): Promise<Blob> {
    const response = await api.get("/plugins/ticket_kpi/dashboard/tickets_export/", {
      params: { ...buildTicketQueryParams(params), ...(params.team ? { team: "true" } : {}) },
      responseType: "blob",
    });
    return response.data as Blob;
  },

  // KPI Evidence
  async getEvidence(params?: {
    month?: string;
    client_id?: number;
    status?: string;
    user_id?: number;
  }): Promise<KPIEvidence[]> {
    const url = "/plugins/ticket_kpi/evidence/";
    const { data } = await api.get<KPIEvidence[] | PaginatedResponse<KPIEvidence>>(url, { params });
    const rows = normalizeList(data);
    // The API pages at 50; follow `next` so a big squad is never silently cut off.
    let next = !Array.isArray(data) && data?.next ? 2 : 0;
    while (next && next <= 50) {
      const res = await api.get<PaginatedResponse<KPIEvidence>>(url, {
        params: { ...params, page: next },
      });
      rows.push(...normalizeList(res.data));
      next = res.data.next ? next + 1 : 0;
    }
    return rows;
  },
  getEvidenceDetail: (id: number) => api.get<KPIEvidence>(`/plugins/ticket_kpi/evidence/${id}/`),
  createEvidence: (form: FormData) =>
    api.post<KPIEvidence>("/plugins/ticket_kpi/evidence/", form, {
      headers: { "Content-Type": "multipart/form-data" },
    }),
  updateEvidence: (id: number, form: FormData) =>
    api.patch<KPIEvidence>(`/plugins/ticket_kpi/evidence/${id}/`, form, {
      headers: { "Content-Type": "multipart/form-data" },
    }),
  deleteEvidence: (id: number) => api.delete(`/plugins/ticket_kpi/evidence/${id}/`),
  reviewEvidence: (id: number, status: "approved" | "rejected") =>
    api.post<KPIEvidence>(`/plugins/ticket_kpi/evidence/${id}/review/`, { status }),
  unreviewEvidence: (id: number) =>
    api.post<KPIEvidence>(`/plugins/ticket_kpi/evidence/${id}/unreview/`),
  getEmailPreview: (id: number) =>
    api.get<{ [key: string]: unknown }>(`/plugins/ticket_kpi/evidence/${id}/email_preview/`),

  /** Download/preview an evidence file as a blob (authenticated). */
  async downloadEvidenceFile(id: number): Promise<Blob> {
    const { data } = await api.get<Blob>(`/plugins/ticket_kpi/evidence/${id}/download/`, {
      responseType: "blob",
    });
    return data;
  },

  // Ticket-overtime links
  async searchTickets(
    query: string,
    kind: "overtime" | "standby" = "overtime"
  ): Promise<{ results: TicketSearchResult[] }> {
    const { data } = await api.get<{ results: TicketSearchResult[] }>(
      kind === "standby"
        ? "/plugins/ticket_kpi/standby-links/search_tickets/"
        : "/plugins/ticket_kpi/links/search_tickets/",
      { params: { q: query } }
    );
    return data;
  },
  async getOvertimeLinks(overtimeLogId: number): Promise<{ results: TicketOvertimeLink[] }> {
    const { data } = await api.get<{ results: TicketOvertimeLink[] }>(
      "/plugins/ticket_kpi/links/overtime_links/",
      { params: { overtime_log_id: overtimeLogId } }
    );
    return data;
  },
  async getLinks(params?: {
    review_status?: "pending" | "confirmed" | "rejected";
  }): Promise<TicketOvertimeLink[]> {
    const { data } = await api.get<TicketOvertimeLink[] | PaginatedResponse<TicketOvertimeLink>>(
      "/plugins/ticket_kpi/links/",
      { params }
    );
    return normalizeList(data);
  },
  async createLink(
    overtimeLogId: number,
    normalizedTicketId: number,
    note = ""
  ): Promise<TicketOvertimeLink> {
    const { data } = await api.post<TicketOvertimeLink>("/plugins/ticket_kpi/links/", {
      overtime_log: overtimeLogId,
      normalized_ticket: normalizedTicketId,
      note,
    });
    return data;
  },
  async deleteLink(linkId: number): Promise<void> {
    await api.delete(`/plugins/ticket_kpi/links/${linkId}/`);
  },
  async reviewLink(
    linkId: number,
    decision: "confirmed" | "rejected"
  ): Promise<TicketOvertimeLink> {
    const { data } = await api.post<TicketOvertimeLink>(
      `/plugins/ticket_kpi/links/${linkId}/review/`,
      { decision }
    );
    return data;
  },

  async getStandbyLinks(standbyLogId: number): Promise<{ results: TicketStandbyLink[] }> {
    const { data } = await api.get<{ results: TicketStandbyLink[] }>(
      "/plugins/ticket_kpi/standby-links/standby_links/",
      { params: { standby_log_id: standbyLogId } }
    );
    return data;
  },
  async listStandbyLinks(params?: { review_status?: TicketStandbyLink["review_status"] }) {
    const { data } = await api.get<TicketStandbyLink[] | PaginatedResponse<TicketStandbyLink>>(
      "/plugins/ticket_kpi/standby-links/",
      { params }
    );
    return normalizeList(data);
  },
  async createStandbyLink(standbyLogId: number, normalizedTicketId: number, note = "") {
    const { data } = await api.post<TicketStandbyLink>("/plugins/ticket_kpi/standby-links/", {
      standby_log: standbyLogId,
      normalized_ticket: normalizedTicketId,
      note,
    });
    return data;
  },
  async deleteStandbyLink(linkId: number): Promise<void> {
    await api.delete("/plugins/ticket_kpi/standby-links/" + linkId + "/");
  },
  async reviewStandbyLink(linkId: number, decision: "confirmed" | "rejected") {
    const { data } = await api.post<TicketStandbyLink>(
      "/plugins/ticket_kpi/standby-links/" + linkId + "/review/",
      { decision }
    );
    return data;
  },
  getLinksForTicket(ticketId: number, signal?: AbortSignal) {
    return Promise.allSettled([
      listLinksForTicket<TicketOvertimeLink>("links", ticketId, signal),
      listLinksForTicket<TicketStandbyLink>("standby-links", ticketId, signal),
    ]);
  },

  // Ticket records (detailed view with dynamic fields + server-side filters)
  // Either `month` (YYYY-MM-DD) or `year` (YYYY) must be provided.
  async getTickets(params: TicketQueryParams): Promise<TicketListResponse> {
    const { data } = await api.get<TicketListResponse>("/plugins/ticket_kpi/dashboard/tickets/", {
      params: buildTicketQueryParams(params),
    });
    return data;
  },
};
