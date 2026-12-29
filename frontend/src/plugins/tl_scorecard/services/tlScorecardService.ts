import api from "@/lib/api";
import { normalizeList } from "@/lib/api-utils";
import type { PaginatedResponse } from "@/types";
import type {
  Absence,
  ApprovalEngagementScore,
  CompleteEprStagePayload,
  EprProgress,
  EngagementSurveyTeamAverage,
  EngagementSurveyTeamYearAverage,
  EngagementTrendPoint,
  EPRCycle,
  EPRStage,
  EPRStageRecord,
  EscalationCandidate,
  PIPRecord,
  HbprEvidence,
  HbprEvidenceKind,
  HbprEvidencePayload,
  HbprOverview,
  HbprCadencePayload,
  HbprPartnership,
  IdleFlag,
  Meeting,
  MeetingPlan,
  MeetingPlanPayload,
  MeetingReaders,
  MeetingShareRole,
  PromotionFlag,
  ReviewDelivery,
  Scorecard,
  OneOnOneSchedulePayload,
  TeamMemberSummary,
  YearEndEvidencePack,
} from "../types/tlScorecard";

const BASE = "/plugins/tl_scorecard";

export type RecordResource =
  | "meetings"
  | "idle-flags"
  | "absences"
  | "review-deliveries"
  | "promotion-flags"
  | "pip-records";

// Lists are paginated (50 a page). The Records tab filters client-side, so it needs
// every row: stopping at page one would silently hide an HBPR's older records.
const MAX_PAGES = 40;

export const listAllPages = async <T>(
  path: string,
  params: Record<string, string | number> = {}
): Promise<T[]> => {
  const rows: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { data } = await api.get<T[] | PaginatedResponse<T>>(path, {
      params: { ...params, page },
    });
    rows.push(...normalizeList(data));
    if (Array.isArray(data) || !data.next) break;
  }
  return rows;
};

const listResource = <T>(resource: RecordResource): Promise<T[]> =>
  listAllPages<T>(`${BASE}/${resource}/`);

interface HbprRecordsQuery {
  kind: string;
  leader?: number;
  status?: string;
  period?: string;
  limit: number;
  offset: number;
}

/** Summary export formats the backend `export` action accepts. */
export type SummaryFileFormat = "xlsx" | "pdf";
/** month: last 6 months of trend; year: January to December of the selected month's year. */
export type SummaryScope = "month" | "year";

const leaderParams = (leaderId?: number): Record<string, number> =>
  leaderId ? { leader_id: leaderId } : {};

export const tlScorecardService = {
  getScorecard: (month?: string, leaderId?: number) => {
    const params: Record<string, string | number> = leaderParams(leaderId);
    if (month) params.month = month;
    return api.get<Scorecard>(`${BASE}/scorecard/`, { params });
  },

  getTrend: (months = 6) => api.get<Scorecard[]>(`${BASE}/trend/`, { params: { months } }),

  getEprProgress: (year: number) =>
    api.get<EprProgress>(`${BASE}/epr-progress/`, { params: { year } }),

  // Hits the engagement plugin's own public REST endpoint directly rather
  // than importing its service module — see ApprovalEngagementScore's
  // comment in types/tlScorecard.ts for why.
  getApprovalEngagementScore: (month?: string) =>
    api.get<ApprovalEngagementScore>("/plugins/engagement/metrics/summary/", {
      params: month ? { month } : undefined,
    }),
  getApprovalEngagementTrend: (month: string, months = 6) =>
    api.get<EngagementTrendPoint[]>("/plugins/engagement/metrics/trend/", {
      params: { month, months },
    }),

  getEngagementSurveyTeamAverage: (period?: string) => {
    const params: Record<string, string> = {};
    if (period) params.period = period;
    return api.get<EngagementSurveyTeamAverage>(
      `${BASE}/engagement-survey-responses/team-average/`,
      { params }
    );
  },

  getEngagementSurveyTeamYearAverage: (year: number) =>
    api.get<EngagementSurveyTeamYearAverage>(
      `${BASE}/engagement-survey-responses/team-year-average/`,
      { params: { year } }
    ),

  submitEngagementSurveyResponse: (data: { period: string; score: number }) =>
    api.post(`${BASE}/engagement-survey-responses/`, data),

  createMeeting: (data: {
    meeting_type: string;
    counterparty: number | null;
    team: number | null;
    occurred_on: string;
    notes: string;
    reference_url?: string;
    onboarding_discussed?: boolean;
    pm_note?: string;
  }) => api.post(`${BASE}/meetings/`, data),

  /** The caller's own Project Manager, or null when none is paired. */
  getMyProjectManager: () =>
    api
      .get<{ name: string | null }>(`${BASE}/meetings/project-manager/`)
      .then((response) => response.data),

  createIdleFlag: (data: {
    employee: number;
    flagged_on: string;
    productivity_task: string;
    notes: string;
    reference_url?: string;
  }) => api.post(`${BASE}/idle-flags/`, data),

  /** Weekly status log entry for an idle flag (one per flag per week, server-enforced). */
  createIdleStatusUpdate: (data: {
    flag: number;
    week_of: string;
    status_note: string;
    productivity_task_snapshot?: string;
  }) => api.post(`${BASE}/idle-status-updates/`, data),

  createReviewDelivery: (data: {
    period: string;
    recipient: string;
    delivered_on: string;
    notes?: string;
    reference_url?: string;
  }) => api.post(`${BASE}/review-deliveries/`, data),

  getTeamMembers: (leaderId?: number) =>
    api.get<TeamMemberSummary[]>(`${BASE}/team-members/`, { params: leaderParams(leaderId) }),

  setOneOnOnePlans: (data: OneOnOneSchedulePayload) => api.post(`${BASE}/one-on-one-plans/`, data),

  clearOneOnOnePlans: (employeeIds: number[]) =>
    api.post(`${BASE}/one-on-one-plans/clear/`, { employee_ids: employeeIds }),

  /** Skip the 1-on-1 that is due now; a reason is required and it is not a held meeting.
   *  `due_on` is the date shown: the server answers 409 when another slot is due by now. */
  skipOneOnOne: (data: { employee: number; reason: string; due_on: string; all_due?: boolean }) =>
    api.post(`${BASE}/one-on-one-plans/skip/`, data),

  /** The caller's own recurring squad and Manager meetings, with the next slot. */
  listMeetingPlans: () => api.get<MeetingPlan[]>(`${BASE}/meeting-plans/`),

  /** Creates the plan for a squad or Manager, or replaces its schedule. */
  saveMeetingPlan: (data: MeetingPlanPayload) =>
    api.post<MeetingPlan>(`${BASE}/meeting-plans/`, data),

  /** Removes the schedule only: logged meetings and skips stay. */
  removeMeetingPlan: (id: number) => api.delete(`${BASE}/meeting-plans/${id}/`),

  /** Skips the slot that is due now; a reason is required and it is not a held meeting. */
  /** `allDue` skips every slot up to today with the one reason. `dueOn` is the date shown:
   *  the server answers 409 when another slot is due by now. */
  skipMeetingPlan: (id: number, reason: string, allDue: boolean, dueOn: string) =>
    api.post<MeetingPlan>(`${BASE}/meeting-plans/${id}/skip/`, {
      reason,
      due_on: dueOn,
      ...(allDue ? { all_due: true } : {}),
    }),

  getEscalations: (leaderId?: number) =>
    api.get<EscalationCandidate[]>(`${BASE}/escalations/`, { params: leaderParams(leaderId) }),

  createAbsence: (data: {
    employee: number;
    absence_date: string;
    reason: string;
    notes: string;
    reference_url?: string;
  }) => api.post(`${BASE}/absences/`, data),

  createPromotionFlag: (data: { employee: number; nominated_on: string; notes: string }) =>
    api.post(`${BASE}/promotion-flags/`, data),

  listPIPRecords: () => listResource<PIPRecord>("pip-records"),
  listMeetings: () => listResource<Meeting>("meetings"),
  listIdleFlags: () => listResource<IdleFlag>("idle-flags"),
  listAbsences: () => listResource<Absence>("absences"),
  listReviewDeliveries: () => listResource<ReviewDelivery>("review-deliveries"),
  listPromotionFlags: () => listResource<PromotionFlag>("promotion-flags"),

  updateRecord: (resource: RecordResource, id: number, data: Record<string, unknown>) =>
    api.patch(`${BASE}/${resource}/${id}/`, data),
  deleteRecord: (resource: RecordResource, id: number) => api.delete(`${BASE}/${resource}/${id}/`),

  /** `projectManager`, for squad minutes, is who the form named: null for nobody, undefined while unknown. */
  shareMeeting: (id: number, summary: string, projectManager?: number | null) =>
    api.post(`${BASE}/meetings/${id}/share/`, { summary, expected_reader_id: projectManager }),
  /** Organizer's own 1-on-1 only: who could read it, and who can now. */
  getMeetingReaders: (id: number) => api.get<MeetingReaders>(`${BASE}/meetings/${id}/readers/`),
  shareMeetingWith: (id: number, role: MeetingShareRole, expectedReaderId: number) =>
    api.post<MeetingReaders>(`${BASE}/meetings/${id}/share-with/`, {
      role,
      expected_reader_id: expectedReaderId,
    }),
  stopSharingMeeting: (id: number, role: MeetingShareRole) =>
    api.post<MeetingReaders>(`${BASE}/meetings/${id}/stop-sharing/`, { role }),
  resolveIdleFlag: (id: number) => api.post(`${BASE}/idle-flags/${id}/resolve/`),
  addressAbsence: (id: number) => api.post(`${BASE}/absences/${id}/address/`),
  rejectPIPRecord: (id: number, status_note: string) =>
    api.post<PIPRecord>(`${BASE}/pip-records/${id}/reject/`, { status_note }),
  completePIPRecord: (id: number) => api.post<PIPRecord>(`${BASE}/pip-records/${id}/complete/`),
  cancelPIPRecord: (id: number, status_note: string) =>
    api.post<PIPRecord>(`${BASE}/pip-records/${id}/cancel/`, { status_note }),
  decidePromotionFlag: (
    id: number,
    data: { status: "promoted" | "declined"; decision_note: string }
  ) => api.post<PromotionFlag>(`${BASE}/promotion-flags/${id}/decide/`, data),

  createPIPRecord: (data: {
    employee: number;
    start_date: string;
    notes: string;
    shared_notes?: string;
    reference_url?: string;
  }) =>
    // Status is server-controlled: a new plan starts as a draft awaiting HR approval.
    api.post<PIPRecord>(`${BASE}/pip-records/`, data),

  approvePIPRecord: (id: number) => api.post<PIPRecord>(`${BASE}/pip-records/${id}/approve/`),

  listEPRCycles: (): Promise<EPRCycle[]> => listAllPages<EPRCycle>(`${BASE}/epr-cycles/`),

  createEPRCycle: (data: { user: number; year: number }) =>
    api.post<EPRCycle>(`${BASE}/epr-cycles/`, data),

  /** Preview-only Workday parse; the PDF bytes are never persisted server-side. */
  parseEPRGoalPdf: (cycleId: number, stage: EPRStage, file: File) => {
    const form = new FormData();
    form.append("stage", stage);
    form.append("file", file);
    return api.post<{ goal_titles: string[] }>(
      `${BASE}/epr-cycles/${cycleId}/parse_goal_pdf/`,
      form,
      { headers: { "Content-Type": "multipart/form-data" } }
    );
  },

  /** The only writer of `*_completed_at`: stamps the stage AND records its
   * evidence (summary required) in one request. */
  completeEPRStage: (cycleId: number, data: CompleteEprStagePayload) =>
    api.post<EPRCycle>(`${BASE}/epr-cycles/${cycleId}/complete_stage/`, data),

  /** Corrections to stage evidence (summary / reference / shared flag). */
  updateEPRStageRecord: (
    recordId: number,
    data: Partial<Pick<EPRStageRecord, "summary" | "reference_url" | "shared_with_employee">>
  ) => api.patch<EPRStageRecord>(`${BASE}/epr-stage-records/${recordId}/`, data),

  /** Packaged per-assignment+year evidence summary for the TL's year-end
   * review (assigned TL / owning HBPR / staff). */
  getEvidencePack: (assignmentId: number, year: number) =>
    api.get<YearEndEvidencePack>(`${BASE}/hbpr-evidence/year-end-pack/`, {
      params: { assignment: assignmentId, year },
    }),

  getHbprOverview: (year?: number) =>
    api.get<HbprOverview>(`${BASE}/hbpr/overview/`, { params: year ? { year } : undefined }),

  /** Governance evidence for the viewer's assignments (HBPR and the Line Manager). */
  /** One server-side page of one governance record kind (scope + redaction by the API). */
  getHbprRecordsPage: (params: HbprRecordsQuery) =>
    api.get<{ count: number; results: unknown[] }>(`${BASE}/hbpr/records/`, { params }),

  /** Per-kind counts under the same scope as the records pages (sidebar badges). */
  getHbprRecordsSummary: (params: { leader?: number; period?: string; q?: string }) =>
    api.get<Record<string, number>>(`${BASE}/hbpr/records_summary/`, { params }),

  /** Server-side CSV of the filtered records (the table is server-paged). */
  downloadHbprRecordsCsv: (params: {
    kind: string;
    leader?: number;
    status?: string;
    period?: string;
    q?: string;
  }) =>
    api.get<Blob>(`${BASE}/hbpr/records/`, {
      params: { ...params, file_format: "csv" },
      responseType: "blob",
    }),

  /** One server-side page of evidence (DRF page numbers), filtered by reporting year/leader. */
  listHbprEvidencePage: (params: Record<string, string | number>) =>
    api.get<PaginatedResponse<HbprEvidence>>(`${BASE}/hbpr-evidence/`, { params }),

  listHbprEvidence: (
    params: { year?: number; kind?: HbprEvidenceKind; assignment?: number } = {}
  ) => listAllPages<HbprEvidence>(`${BASE}/hbpr-evidence/`, params),

  /** The Line Manager's own HBPR partnership (staff/HBPR must pass a leaderId). */
  getPartnership: (leaderId?: number, year?: number) => {
    const params: Record<string, number> = leaderParams(leaderId);
    if (year) params.year = year;
    return api.get<HbprPartnership>(`${BASE}/partnership/`, { params });
  },

  /** The assigned Line Manager changes their own meeting schedule; returns the fresh partnership. */
  updatePartnershipCadence: (data: HbprCadencePayload, year?: number) =>
    api.post<HbprPartnership>(`${BASE}/partnership/cadence/`, data, {
      params: year ? { year } : undefined,
    }),

  createHbprEvidence: (data: HbprEvidencePayload) =>
    api.post<HbprEvidence>(`${BASE}/hbpr-evidence/`, data),

  updateHbprEvidence: (id: number, data: Partial<HbprEvidencePayload>) =>
    api.patch<HbprEvidence>(`${BASE}/hbpr-evidence/${id}/`, data),

  exportSummary: (
    month: string | undefined,
    leaderId: number | undefined,
    fileFormat: SummaryFileFormat,
    scope: SummaryScope
  ) => {
    const params: Record<string, string | number> = {
      ...leaderParams(leaderId),
      file_format: fileFormat,
      scope,
    };
    if (month) params.month = month;
    return api.get<Blob>(`${BASE}/export/`, { params, responseType: "blob" });
  },
};
