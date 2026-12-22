import api from "@/lib/api";
import { csvCell } from "@/lib/csvSafe";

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
  /** The Line Manager's note for their paired Project Manager. */
  pm_note?: string | null;
  metadata: Record<string, string | null | undefined>;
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

  async getRecordDetail(kind: PmGovernanceKind, recordId: number): Promise<PmGovernanceRecord> {
    const { data } = await api.get<PmGovernanceRecord>(`${BASE}/records/${kind}/${recordId}/`);
    return data;
  },
};

export function buildScorecardOverviewCsv(rows: PmScorecardLineManagerRow[]): string {
  const header = [
    "Line Manager",
    "Team",
    "Team Size",
    "Records",
    "Open Idle",
    "Unaddressed Absences",
    "Active PIPs",
    "PIPs Awaiting Approval",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const row of rows) {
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
        row.shared_summary ? "Shared" : "Restricted or unavailable",
        row.shared_summary ?? "Summary restricted or unavailable",
        row.pm_note ?? "",
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}
