import type { SharedMinutes } from "@/types/meetingMinutes";
import api from "@/lib/api";
import { csvCell } from "@/lib/csvSafe";
import { PM_SLA_STATE_LABELS, pmSlaStateOf } from "@/lib/pmLeaveUtils";
import { parseFilenameFromDisposition } from "@/lib/download";
import type { PmSlaLineManager, PmTicketsLineManager } from "@/services/pmMetricsService";
import type { PmLineManagerSummary } from "@/services/pmWorkspaceService";

export type PmGovernanceKind = "meeting" | "idle" | "absence" | "review" | "pip" | "promotion";

export interface PmScorecardSignals {
  pips_awaiting_approval: number;
  unaddressed_absences: number;
  idle_this_month: number;
}

export interface PmScorecardLineManagerRow {
  id: number;
  name: string;
  team_name: string | null;
  team_size: number;
  record_count: number;
  open_idle_count: number;
  unaddressed_absence_count: number;
  active_pip_count: number;
  awaiting_pip_count: number;
}

export interface PmScorecardOverview {
  business_today: string;
  pending_leave_count: number;
  oldest_pending_days: number | null;
  total_records: number;
  signals: PmScorecardSignals;
  line_managers: PmScorecardLineManagerRow[];
}

/** From the shared copy only; null when this PM may not read the minutes. */
export interface PmMeetingFacts {
  template_version: number;
  signals: { label: string; value: string }[];
  open_actions: number;
  escalations: number;
}

export interface PmMeetingTotals {
  shared: number;
  notes: number;
  open_actions: number;
  escalations: number;
}

export interface PmGovernanceRecord {
  id: string;
  record_id: number;
  kind: PmGovernanceKind;
  is_one_on_one: boolean;
  subtype: string | null;
  title: string;
  recorded_date: string;
  status: string;
  status_label: string;
  person_id: number | null;
  person_name: string;
  is_person_employee: boolean;
  line_manager_ids: number[];
  line_manager_id: number;
  line_manager_name: string;
  team_name: string | null;
  decision_owner: string | null;
  shared_summary: string | null;
  /** Only in the detail: the summary in parts, or null for a meeting logged with the old form. */
  minutes?: SharedMinutes | null;
  /** The Line Manager's note for their paired Project Manager. */
  pm_note?: string | null;
  metadata: Record<string, string | null | undefined>;
  /** Meeting rows of the list only. */
  facts?: PmMeetingFacts | null;
}

export interface PmGovernanceRecordsResponse {
  count: number;
  page: number;
  page_size: number;
  results: PmGovernanceRecord[];
}

export interface PmGovernanceRecordsParams {
  line_manager_id?: number;
  type?: PmGovernanceKind;
  subtype?: "one_on_one" | "team_meeting" | "tl_sync";
  status?: string;
  from?: string;
  to?: string;
  search?: string;
  page?: number;
  page_size?: number;
}

const BASE = "/plugins/tl_scorecard/pm";

export const PM_RECORD_TYPE_LABELS: Record<PmGovernanceKind, string> = {
  meeting: "Meeting",
  idle: "Idle",
  absence: "Absence",
  review: "Review",
  pip: "PIP",
  promotion: "Promotion",
};

export const pmScorecardService = {
  async getOverview(): Promise<PmScorecardOverview> {
    const { data } = await api.get<PmScorecardOverview>(`${BASE}/overview/`);
    return data;
  },

  async getRecords(params: PmGovernanceRecordsParams = {}): Promise<PmGovernanceRecordsResponse> {
    const { data } = await api.get<PmGovernanceRecordsResponse>(`${BASE}/records/`, { params });
    return data;
  },

  async getAllRecords(
    params: Omit<PmGovernanceRecordsParams, "page" | "page_size"> = {}
  ): Promise<{ rows: PmGovernanceRecord[]; totalCount: number; truncated: boolean }> {
    const pageSize = 100;
    const maxPages = 20;
    const rows: PmGovernanceRecord[] = [];
    let totalCount = 0;
    for (let page = 1; page <= maxPages; page += 1) {
      const data = await pmScorecardService.getRecords({ ...params, page, page_size: pageSize });
      totalCount = data.count;
      rows.push(...data.results);
      if (rows.length >= data.count || data.results.length === 0) break;
    }
    return { rows, totalCount, truncated: rows.length < totalCount };
  },

  async getMeetingTotals(lineManagerId?: number): Promise<PmMeetingTotals> {
    const { data } = await api.get<PmMeetingTotals>(`${BASE}/meeting-totals/`, {
      params: lineManagerId ? { line_manager_id: lineManagerId } : {},
    });
    return data;
  },

  async getRecordDetail(kind: PmGovernanceKind, recordId: number): Promise<PmGovernanceRecord> {
    const { data } = await api.get<PmGovernanceRecord>(`${BASE}/records/${kind}/${recordId}/`);
    return data;
  },

  /**
   * Every matching record as one workbook. The server refuses above its row
   * ceiling with a 400 whose body is a Blob, so the message is read as text.
   */
  async exportRecords(
    params: Omit<PmGovernanceRecordsParams, "page" | "page_size"> = {}
  ): Promise<{ blob: Blob; filename: string }> {
    try {
      const { data, headers } = await api.get<Blob>(`${BASE}/records/export/`, {
        params,
        responseType: "blob",
      });
      return {
        blob: data,
        filename: parseFilenameFromDisposition(
          headers["content-disposition"],
          "pm-scorecard-records.xlsx"
        ),
      };
    } catch (error) {
      const body = (error as { response?: { data?: unknown } } | null)?.response?.data;
      if (body instanceof Blob) {
        const payload: unknown = await body
          .text()
          .then(JSON.parse)
          .catch(() => null);
        const detail =
          payload && typeof payload === "object" && "detail" in payload
            ? (payload as { detail?: unknown }).detail
            : null;
        const message = Array.isArray(detail)
          ? detail.filter((part): part is string => typeof part === "string").join(" ")
          : typeof detail === "string"
            ? detail
            : "";
        if (message.trim()) throw new Error(message, { cause: error });
      }
      throw error;
    }
  },
};

export interface PmScorecardOverviewCsvContext {
  slaById?: ReadonlyMap<number, PmSlaLineManager>;
  ticketsById?: ReadonlyMap<number, PmTicketsLineManager>;
  queueById?: ReadonlyMap<number, PmLineManagerSummary>;
}

const UNAVAILABLE = "Unavailable";

export function buildScorecardOverviewCsv(
  rows: PmScorecardLineManagerRow[],
  context: PmScorecardOverviewCsvContext = {}
): string {
  const header = [
    "Line Manager",
    "Team",
    "Team Size",
    "Records",
    "Open Idle",
    "Unaddressed Absences",
    "Active PIPs",
    "PIPs Awaiting Approval",
    "Clients",
    "On time %",
    "Leave on time %",
    "Overtime on time %",
    "Standby on time %",
    "Waiting",
    "Oldest waiting (days)",
    "Breaches (30d)",
    "Tickets closed (30d)",
    "Ticket SLA breaches (30d)",
    "Closed tickets without SLA info",
    "People with ticket upload",
    "SLA status",
    "Queue",
  ];
  // undefined: the source did not load. null: it did, and there is nothing to report;
  // the file then says so in the same words as the screen.
  const known = (value: number | null | undefined, whenNull: string) =>
    value === undefined ? UNAVAILABLE : (value ?? whenNull);
  const pct = (value: number | null | undefined) =>
    value == null ? known(value, "No decisions") : `${value}%`;
  const lines = [header.map(csvCell).join(",")];
  for (const row of rows) {
    const sla = context.slaById?.get(row.id);
    const tickets = context.ticketsById?.get(row.id);
    const queue = context.queueById?.get(row.id);
    lines.push(
      [
        row.name,
        row.team_name ?? "",
        row.team_size,
        row.record_count,
        row.open_idle_count,
        row.unaddressed_absence_count,
        row.active_pip_count,
        row.awaiting_pip_count,
        queue ? queue.clients.join("; ") : UNAVAILABLE,
        pct(sla?.on_time_pct),
        pct(sla?.types.leave.on_time_pct),
        pct(sla?.types.overtime.on_time_pct),
        pct(sla?.types.standby.on_time_pct),
        known(sla?.waiting, UNAVAILABLE),
        known(sla?.oldest_waiting_days, "None waiting"),
        known(sla?.breaches, UNAVAILABLE),
        known(tickets?.resolved, "No upload"),
        known(tickets?.sla_breaches, tickets?.resolved == null ? "No upload" : "SLA unknown"),
        known(tickets?.closed_without_sla, "No upload"),
        known(tickets?.employees_with_data, UNAVAILABLE),
        PM_SLA_STATE_LABELS[pmSlaStateOf(sla)],
        queue?.team_queue_count ?? UNAVAILABLE,
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

export function buildScorecardRecordsCsv(rows: PmGovernanceRecord[]): string {
  const header = [
    "Date",
    "Type",
    "Subtype",
    "Title",
    "Person",
    "Line Manager",
    "Team",
    "Status",
    "Decision Owner",
    "Summary visibility",
    "Shared Summary",
    "Note for PM",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const row of rows) {
    // Only a meeting has a summary that can be withheld; other kinds stay empty.
    const isMeeting = row.kind === "meeting";
    lines.push(
      [
        row.recorded_date,
        row.is_one_on_one ? "Meeting (1-on-1)" : PM_RECORD_TYPE_LABELS[row.kind],
        row.subtype ?? "",
        row.title,
        row.person_name,
        row.line_manager_name,
        row.team_name ?? "",
        row.status_label,
        row.decision_owner ?? "",
        row.shared_summary ? "Shared" : isMeeting ? "Restricted or unavailable" : "",
        row.shared_summary ?? (isMeeting ? "Summary restricted or unavailable" : ""),
        row.pm_note ?? "",
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}
