import api from "@/lib/api";

export interface PmSlaTypeTally {
  judged: number;
  on_time: number;
  on_time_pct: number | null;
  breaches: number;
}

export interface PmSlaLineManager {
  id: number;
  on_time_pct: number | null;
  breaches: number;
  overdue_now: number;
  waiting: number;
  /** Waiting requests whose deadline is today. */
  due_today: number;
  oldest_waiting_days: number | null;
  types: {
    leave: PmSlaTypeTally;
    overtime: PmSlaTypeTally;
    standby: PmSlaTypeTally;
  };
}

export interface PmSlaOwnDecisions {
  open: number;
  oldest_waiting_days: number | null;
  overdue_now: number;
  decided: number;
  on_time_pct: number | null;
  breaches: number;
  deadline_working_days: number;
}

export interface PmSlaPendingLeaveDue {
  leave_request_id: number;
  due_on: string;
  due_status: "overdue" | "due_today" | "on_track";
}

export interface PmSlaResponse {
  business_today: string;
  window_days: number;
  line_managers: PmSlaLineManager[];
  own_decisions: PmSlaOwnDecisions;
  pending_leave_due: PmSlaPendingLeaveDue[];
}

export interface PmTicketsLineManager {
  id: number;
  resolved: number | null;
  sla_breaches: number | null;
  /** Closed tickets whose upload does not say whether the SLA was met. */
  closed_without_sla: number | null;
  employees_with_data: number;
  team_size: number;
}

export interface PmTicketsEmployee {
  id: number;
  resolved: number | null;
  sla_breaches: number | null;
  /** Closed tickets whose upload does not say whether the SLA was met. */
  closed_without_sla: number | null;
  closed_without_date: number | null;
  missing_months: string[];
  daily: number[] | null;
  /** SLA breaches per day; null when the upload has no SLA information. */
  daily_breached: number[] | null;
  /** Closed in the 30 days before; null unless every month of it was uploaded. */
  previous_resolved: number | null;
}

export interface PmTicketsResponse {
  business_today: string;
  from: string;
  to: string;
  line_managers: PmTicketsLineManager[];
  employees: PmTicketsEmployee[];
}

export interface PmOvertimeBandHours {
  day: number;
  evening: number;
  night: number;
  weekend_holiday: number;
  untimed: number;
}

export interface PmOvertimeBandsMember extends PmOvertimeBandHours {
  user_id: number;
}

export interface PmOvertimeBandsResponse {
  line_manager_id: number;
  month: string;
  available: boolean;
  reason: string | null;
  total: PmOvertimeBandHours | null;
  members: PmOvertimeBandsMember[];
}

const ENGAGEMENT_PM_BASE = "/plugins/engagement/pm";
const TICKET_KPI_PM_BASE = "/plugins/ticket_kpi/pm";
const PAYROLL_PM_BASE = "/plugins/payroll/pm";

export const pmMetricsService = {
  async getSla(): Promise<PmSlaResponse> {
    const { data } = await api.get<PmSlaResponse>(`${ENGAGEMENT_PM_BASE}/sla/`);
    return data;
  },

  async getTickets(): Promise<PmTicketsResponse> {
    const { data } = await api.get<PmTicketsResponse>(`${TICKET_KPI_PM_BASE}/tickets/`);
    return data;
  },

  async getOvertimeBands(lmId: number, month: string): Promise<PmOvertimeBandsResponse> {
    const { data } = await api.get<PmOvertimeBandsResponse>(
      `${PAYROLL_PM_BASE}/line-managers/${lmId}/overtime-bands/`,
      { params: { month } }
    );
    return data;
  },
};
