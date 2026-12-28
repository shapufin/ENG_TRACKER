/**
 * Payroll plugin API service.
 */
import api, { getErrorStatus } from "@/lib/api";
import { normalizeList } from "@/lib/api-utils";
import { downloadBlobResponse, parseFilenameFromDisposition } from "@/lib/download";
import type { PaginatedResponse } from "@/types";
import type {
  PayrollConfiguration,
  PayrollContributionRate,
  PayrollLine,
  PayrollPreviewResult,
  PayrollRun,
  PayrollRunCreatePayload,
  ClosureStatus,
  PayrollTaxBracket,
  PayrollOvertimeCategory,
  PayrollRuleSet,
  PayrollRuleSetAtomicSavePayload,
  PayrollWorkCalendar,
  PayrollWorkCalendarMonthSummary,
  WageAssignment,
  ConfigurationChoices,
  EligibleUser,
  WageBulkItem,
  WageBulkCreateResult,
  PayrollWorkday,
} from "../types";
import type { PayrollRunAccess, PayrollRunYears } from "../types";

const BASE = "/plugins/payroll";

/** A renderer outage is a retryable condition, not a failure of the user's request. */
function mapPdfServiceError(error: unknown): unknown {
  const status = getErrorStatus(error);
  if (status === 502 || status === 503 || status === 504) {
    return new Error("PDF service is busy or unavailable, try again in a minute", {
      cause: error,
    });
  }
  return error;
}

export interface SkippedUser {
  user_id: number;
  username: string;
  reason: string;
}

/** Newline-joined "username: reason" lines (max 5 + "+K more"), or null when nothing was skipped. */
export function describeSkippedUsers(skipped: SkippedUser[] | undefined): string | null {
  if (!skipped?.length) return null;
  const lines = skipped.slice(0, 5).map((row) => `${row.username}: ${row.reason}`);
  const extra = skipped.length - lines.length;
  if (extra > 0) lines.push(`+${extra} more`);
  return lines.join("\n");
}

export const payrollService = {
  // --- Configuration ---
  async getConfiguration(): Promise<PayrollConfiguration> {
    const { data } = await api.get<PayrollConfiguration>(`${BASE}/configuration/`);
    return data;
  },

  async updateConfiguration(payload: Partial<PayrollConfiguration>): Promise<PayrollConfiguration> {
    const { data } = await api.patch<PayrollConfiguration>(`${BASE}/configuration/1/`, payload);
    return data;
  },

  async getConfigurationChoices(): Promise<ConfigurationChoices> {
    const { data } = await api.get<ConfigurationChoices>(`${BASE}/configuration/choices/`);
    return data;
  },

  // --- Wages ---
  async getWages(params?: Record<string, unknown>): Promise<WageAssignment[]> {
    const { data } = await api.get<WageAssignment[] | PaginatedResponse<WageAssignment>>(
      `${BASE}/wages/`,
      { params }
    );
    return normalizeList(data);
  },

  async createWage(payload: Partial<WageAssignment>): Promise<WageAssignment> {
    const { data } = await api.post<WageAssignment>(`${BASE}/wages/`, payload);
    return data;
  },

  async updateWage(id: number, payload: Partial<WageAssignment>): Promise<WageAssignment> {
    const { data } = await api.patch<WageAssignment>(`${BASE}/wages/${id}/`, payload);
    return data;
  },

  async deleteWage(id: number): Promise<void> {
    await api.delete(`${BASE}/wages/${id}/`);
  },

  async getWageHistory(userId?: number): Promise<WageAssignment[]> {
    const { data } = await api.get<WageAssignment[] | PaginatedResponse<WageAssignment>>(
      `${BASE}/wages/history/`,
      { params: userId ? { user_id: userId } : undefined }
    );
    return normalizeList(data);
  },

  async getEligibleUsers(): Promise<EligibleUser[]> {
    const { data } = await api.get<EligibleUser[]>(`${BASE}/wages/eligible_users/`);
    return data;
  },

  async bulkCreateWages(assignments: WageBulkItem[]): Promise<WageBulkCreateResult> {
    const { data } = await api.post<WageBulkCreateResult>(`${BASE}/wages/bulk_create/`, {
      assignments,
    });
    return data;
  },

  // --- Rule sets ---
  async getRuleSets(params?: Record<string, unknown>): Promise<PayrollRuleSet[]> {
    const { data } = await api.get<PayrollRuleSet[] | PaginatedResponse<PayrollRuleSet>>(
      `${BASE}/rule-sets/`,
      { params }
    );
    return normalizeList(data);
  },

  async cloneRuleSet(
    id: number,
    payload: {
      code: string;
      version: string;
      effective_from: string;
      name?: string;
      effective_to?: string | null;
      is_active?: boolean;
      source?: string;
      notes?: string;
      validation_status?: string;
    }
  ): Promise<PayrollRuleSet> {
    const { data } = await api.post<PayrollRuleSet>(`${BASE}/rule-sets/${id}/clone/`, payload);
    return data;
  },

  async saveRuleSet(id: number, payload: PayrollRuleSetAtomicSavePayload): Promise<PayrollRuleSet> {
    const { data } = await api.post<PayrollRuleSet>(
      `${BASE}/rule-sets/${id}/atomic-save/`,
      payload
    );
    return data;
  },

  async createTaxBracket(ruleSetId: number, payload: Partial<PayrollTaxBracket>) {
    const { data } = await api.post(`${BASE}/rule-sets/${ruleSetId}/tax-brackets/`, payload);
    return data as PayrollTaxBracket;
  },
  async updateTaxBracket(id: number, ruleSetId: number, payload: Partial<PayrollTaxBracket>) {
    const { data } = await api.patch(`${BASE}/rule-sets/${ruleSetId}/tax-brackets/${id}/`, payload);
    return data as PayrollTaxBracket;
  },
  async deleteTaxBracket(id: number, ruleSetId: number) {
    await api.delete(`${BASE}/rule-sets/${ruleSetId}/tax-brackets/${id}/`);
  },
  async createContribution(ruleSetId: number, payload: Partial<PayrollContributionRate>) {
    const { data } = await api.post(`${BASE}/rule-sets/${ruleSetId}/contributions/`, payload);
    return data as PayrollContributionRate;
  },
  async updateContribution(
    id: number,
    ruleSetId: number,
    payload: Partial<PayrollContributionRate>
  ) {
    const { data } = await api.patch(
      `${BASE}/rule-sets/${ruleSetId}/contributions/${id}/`,
      payload
    );
    return data as PayrollContributionRate;
  },
  async deleteContribution(id: number, ruleSetId: number) {
    await api.delete(`${BASE}/rule-sets/${ruleSetId}/contributions/${id}/`);
  },
  async createOvertimeCategory(ruleSetId: number, payload: Partial<PayrollOvertimeCategory>) {
    const { data } = await api.post(`${BASE}/rule-sets/${ruleSetId}/overtime-categories/`, payload);
    return data as PayrollOvertimeCategory;
  },
  async updateOvertimeCategory(
    id: number,
    ruleSetId: number,
    payload: Partial<PayrollOvertimeCategory>
  ) {
    const { data } = await api.patch(
      `${BASE}/rule-sets/${ruleSetId}/overtime-categories/${id}/`,
      payload
    );
    return data as PayrollOvertimeCategory;
  },
  async deleteOvertimeCategory(id: number, ruleSetId: number) {
    await api.delete(`${BASE}/rule-sets/${ruleSetId}/overtime-categories/${id}/`);
  },

  // --- Work calendar ---
  async getWorkCalendars(params?: Record<string, unknown>): Promise<PayrollWorkCalendar[]> {
    const { data } = await api.get<PayrollWorkCalendar[] | PaginatedResponse<PayrollWorkCalendar>>(
      `${BASE}/work-calendar/`,
      { params }
    );
    return normalizeList(data);
  },

  async createWorkCalendarYear(year: number): Promise<PayrollWorkCalendar> {
    const { data } = await api.post<PayrollWorkCalendar>(`${BASE}/work-calendar/create_year/`, {
      year,
    });
    return data;
  },

  async generateWorkCalendarYear(id: number): Promise<{ status: string; workday_count: number }> {
    const { data } = await api.post<{ status: string; workday_count: number }>(
      `${BASE}/work-calendar/${id}/generate_year/`
    );
    return data;
  },

  async getWorkCalendarMonthSummary(
    id: number,
    month: number
  ): Promise<PayrollWorkCalendarMonthSummary> {
    const { data } = await api.get<PayrollWorkCalendarMonthSummary>(
      `${BASE}/work-calendar/${id}/month_summary/`,
      { params: { month } }
    );
    return data;
  },

  async addHoliday(calendarId: number, date: string, name: string): Promise<PayrollWorkday> {
    const { data } = await api.post<PayrollWorkday>(
      `${BASE}/work-calendar/${calendarId}/holidays/add/`,
      { date, name }
    );
    return data;
  },

  async updateHoliday(
    calendarId: number,
    workdayId: number,
    name: string
  ): Promise<PayrollWorkday> {
    const { data } = await api.patch<PayrollWorkday>(
      `${BASE}/work-calendar/${calendarId}/holidays/${workdayId}/update/`,
      { name }
    );
    return data;
  },

  async removeHoliday(calendarId: number, workdayId: number): Promise<void> {
    await api.delete(`${BASE}/work-calendar/${calendarId}/holidays/${workdayId}/remove/`);
  },

  async syncHolidays(calendarId: number): Promise<{
    status: string;
    synced_to_hr: number;
    synced_to_payroll: number;
    total_holidays: number;
  }> {
    const { data } = await api.post<{
      status: string;
      synced_to_hr: number;
      synced_to_payroll: number;
      total_holidays: number;
    }>(`${BASE}/work-calendar/${calendarId}/sync_holidays/`);
    return data;
  },

  // --- Runs ---
  async getRuns(params?: Record<string, unknown>): Promise<PayrollRun[]> {
    const { data } = await api.get<PayrollRun[] | PaginatedResponse<PayrollRun>>(`${BASE}/runs/`, {
      params,
    });
    return normalizeList(data);
  },

  /**
   * What the viewer may do with whole runs: act on every team's payroll ("company") or only
   * their own team ("team"), and whether they may change a run by hand (HR may not: the
   * lifecycle is automatic).
   */
  async getRunAccess(): Promise<PayrollRunAccess> {
    const { data } = await api.get<PayrollRunAccess>(`${BASE}/runs/scope/`);
    return { run_scope: data.run_scope, can_mutate_runs: data.can_mutate_runs === true };
  },

  /**
   * The server's business year and the years worth offering in the filter.
   *
   * The default year must never come from the browser clock: a viewer in another
   * timezone (or with a wrong machine clock) would open the wrong year.
   */
  async getRunYears(): Promise<PayrollRunYears> {
    const { data } = await api.get<{ business_year: number; years: number[] }>(
      `${BASE}/runs/scope/`
    );
    return { businessYear: data.business_year, years: data.years };
  },

  async getRun(id: number): Promise<PayrollRun> {
    const { data } = await api.get<PayrollRun>(`${BASE}/runs/${id}/`);
    return data;
  },

  async getPeriodClosureStatus(runId: number): Promise<ClosureStatus> {
    const { data } = await api.get<ClosureStatus>(`${BASE}/runs/${runId}/period-closure-status/`);
    return data;
  },

  async createRun(
    payload: PayrollRunCreatePayload
  ): Promise<PayrollRun & { skipped_users?: SkippedUser[] }> {
    const { data } = await api.post<PayrollRun & { skipped_users?: SkippedUser[] }>(
      `${BASE}/runs/`,
      payload
    );
    return data;
  },

  async generateRun(
    id: number,
    userIds?: number[]
  ): Promise<{
    status: string;
    line_count: number;
    run: PayrollRun;
    skipped_users: SkippedUser[];
  }> {
    const { data } = await api.post(`${BASE}/runs/${id}/generate/`, {
      user_ids: userIds ?? [],
    });
    return data;
  },

  async generateLine(
    runId: number,
    userId: number
  ): Promise<{ status: string; line: PayrollLine }> {
    const { data } = await api.post(`${BASE}/runs/${runId}/generate_line/`, {
      user_id: userId,
    });
    return data;
  },

  async finalizeRun(id: number): Promise<PayrollRun> {
    const { data } = await api.post<PayrollRun>(`${BASE}/runs/${id}/finalize/`);
    return data;
  },

  async cancelRun(id: number): Promise<PayrollRun> {
    const { data } = await api.post<PayrollRun>(`${BASE}/runs/${id}/cancel/`);
    return data;
  },

  async deleteRun(id: number): Promise<void> {
    await api.delete(`${BASE}/runs/${id}/`);
  },

  async getRunLines(id: number): Promise<PayrollLine[]> {
    const { data } = await api.get<PayrollLine[]>(`${BASE}/runs/${id}/lines/`);
    return data;
  },

  async previewCalculation(
    userId: number,
    year: number,
    month: number
  ): Promise<PayrollPreviewResult> {
    const { data } = await api.post<PayrollPreviewResult>(`${BASE}/runs/preview/`, {
      user_id: userId,
      year,
      month,
    });
    return data;
  },

  // --- Exports ---
  async exportRunExcel(id: number): Promise<void> {
    const response = await api.get(`${BASE}/runs/${id}/export_excel/`, {
      responseType: "blob",
    });
    downloadBlobResponse(
      response.data,
      parseFilenameFromDisposition(
        response.headers["content-disposition"],
        `payroll_run_${id}.xlsx`
      )
    );
  },

  // A run of more than 50 payslips renders in parts that only the server can merge, so the whole-run
  // download stays on the run endpoint, which mints the same `payroll.run` tickets part by part.
  async exportRunPdf(id: number): Promise<void> {
    try {
      const response = await api.get(`${BASE}/runs/${id}/export_pdf/`, {
        responseType: "blob",
        timeout: 120_000,
      });
      downloadBlobResponse(
        response.data,
        parseFilenameFromDisposition(
          response.headers["content-disposition"],
          `payroll_run_${id}.pdf`
        )
      );
    } catch (error) {
      throw mapPdfServiceError(error);
    }
  },

  // Stays on the run endpoint (not POST /exports/pdf/) so the server writes its `payroll_payslip_pdf` audit row.
  async downloadPayslip(runId: number, lineId: number): Promise<void> {
    try {
      const response = await api.get(`${BASE}/runs/${runId}/payslip/`, {
        params: { line_id: lineId },
        responseType: "blob",
        timeout: 60_000,
      });
      const filename = parseFilenameFromDisposition(
        response.headers["content-disposition"],
        `payslip_${lineId}.pdf`
      );
      downloadBlobResponse(response.data, filename);
    } catch (error) {
      throw mapPdfServiceError(error);
    }
  },
};
