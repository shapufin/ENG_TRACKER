/** API service for the Skills plugin. */
import api from "@/lib/api";
import { normalizeList } from "@/lib/api-utils";
import type { PaginatedResponse } from "@/types";
import type {
  SkillCategory,
  Skill,
  UserSkill,
  SkillRatingHistory,
  TeamMatrixRow,
  SkillCoverage,
  SkillMatrixFilters,
  SkillListFilters,
  UserSkillFilters,
  SkillLevelLabels,
  SkillField,
  StandardPublication,
  StandardRevision,
  ReadinessCard,
  TeamReadiness,
  TeamReadinessField,
} from "../types/skills";

const BASE = "/plugins/skills";

const addDefinedParam = (
  query: Record<string, string>,
  key: string,
  value: string | number | boolean | undefined
) => {
  if (value !== undefined && value !== "" && value !== null) query[key] = String(value);
};

// ============================================================================
// CATEGORIES
// ============================================================================

export const skillCategoryService = {
  list: async (activeOnly?: boolean): Promise<SkillCategory[]> => {
    const params: Record<string, string> = {};
    if (activeOnly) addDefinedParam(params, "active", "true");
    const resp = await api.get(`${BASE}/categories/`, { params });
    return normalizeList<SkillCategory>(resp.data);
  },
  get: async (id: number): Promise<SkillCategory> => {
    const resp = await api.get(`${BASE}/categories/${id}/`);
    return resp.data;
  },
  create: async (data: Partial<SkillCategory>): Promise<SkillCategory> => {
    const resp = await api.post(`${BASE}/categories/`, data);
    return resp.data;
  },
  update: async (id: number, data: Partial<SkillCategory>): Promise<SkillCategory> => {
    const resp = await api.patch(`${BASE}/categories/${id}/`, data);
    return resp.data;
  },
  delete: async (id: number): Promise<void> => {
    await api.delete(`${BASE}/categories/${id}/`);
  },
};

// ============================================================================
// SKILLS
// ============================================================================

export const skillService = {
  list: async (filters?: SkillListFilters): Promise<Skill[]> => {
    const params: Record<string, string> = {};
    if (filters) {
      addDefinedParam(params, "category", filters.category);
      addDefinedParam(params, "search", filters.search);
      if (filters.active !== undefined) addDefinedParam(params, "active", filters.active);
    }
    const resp = await api.get(`${BASE}/skills/`, { params });
    return normalizeList<Skill>(resp.data);
  },
  get: async (id: number): Promise<Skill> => {
    const resp = await api.get(`${BASE}/skills/${id}/`);
    return resp.data;
  },
  create: async (data: Partial<Skill>): Promise<Skill> => {
    const resp = await api.post(`${BASE}/skills/`, data);
    return resp.data;
  },
  update: async (id: number, data: Partial<Skill>): Promise<Skill> => {
    const resp = await api.patch(`${BASE}/skills/${id}/`, data);
    return resp.data;
  },
  delete: async (id: number): Promise<void> => {
    await api.delete(`${BASE}/skills/${id}/`);
  },
};

// ============================================================================
// USER SKILLS
// ============================================================================

export const userSkillService = {
  list: async (filters?: UserSkillFilters): Promise<PaginatedResponse<UserSkill>> => {
    const params: Record<string, string> = {};
    if (filters) {
      addDefinedParam(params, "page", filters.page);
      addDefinedParam(params, "user_id", filters.user_id);
      addDefinedParam(params, "skill_id", filters.skill_id);
      addDefinedParam(params, "category", filters.category);
      addDefinedParam(params, "min_level", filters.min_level);
      addDefinedParam(params, "max_level", filters.max_level);
    }
    const resp = await api.get(`${BASE}/user-skills/`, { params });
    return resp.data;
  },
  create: async (data: {
    user?: number;
    skill: number;
    level: number;
    notes?: string;
  }): Promise<UserSkill> => {
    const resp = await api.post(`${BASE}/user-skills/`, data);
    return resp.data;
  },
  update: async (id: number, data: { level?: number; notes?: string }): Promise<UserSkill> => {
    const resp = await api.patch(`${BASE}/user-skills/${id}/`, data);
    return resp.data;
  },
  rate: async (id: number, data: { level: number; notes?: string }): Promise<UserSkill> => {
    const resp = await api.post(`${BASE}/user-skills/${id}/rate/`, data);
    return resp.data;
  },
  delete: async (id: number): Promise<void> => {
    await api.delete(`${BASE}/user-skills/${id}/`);
  },
};

// ============================================================================
// MATRIX
// ============================================================================

export const matrixService = {
  matrix: async (filters?: SkillMatrixFilters): Promise<PaginatedResponse<TeamMatrixRow>> => {
    const params: Record<string, string> = {};
    if (filters) {
      addDefinedParam(params, "category", filters.category);
      if (filters.skill_id?.length) {
        params.skill_id = filters.skill_id.join(",");
      }
      addDefinedParam(params, "min_level", filters.min_level);
      addDefinedParam(params, "max_level", filters.max_level);
      addDefinedParam(params, "search", filters.search);
      addDefinedParam(params, "italian_tl", filters.italian_tl);
      addDefinedParam(params, "albanian_tl", filters.albanian_tl);
      addDefinedParam(params, "tech", filters.tech);
      addDefinedParam(params, "page", filters.page);
      addDefinedParam(params, "page_size", filters.page_size);
    }
    const resp = await api.get(`${BASE}/matrix/matrix/`, { params });
    return resp.data;
  },
  coverage: async (category?: string): Promise<SkillCoverage[]> => {
    const params: Record<string, string> = {};
    addDefinedParam(params, "category", category);
    const resp = await api.get(`${BASE}/matrix/coverage/`, { params });
    return normalizeList<SkillCoverage>(resp.data);
  },
};

// ============================================================================
// GAP REPORT
// ============================================================================

export const gapReportService = {
  gaps: async (category?: string, threshold?: number, topN?: number): Promise<SkillCoverage[]> => {
    const params: Record<string, string> = {};
    addDefinedParam(params, "category", category);
    addDefinedParam(params, "threshold", threshold);
    addDefinedParam(params, "top_n", topN);
    const resp = await api.get(`${BASE}/gap-report/gaps/`, { params });
    return normalizeList<SkillCoverage>(resp.data);
  },
};

// ============================================================================
// EXPORT
// ============================================================================

export const skillExportService = {
  export: async (category?: string, search?: string): Promise<Blob> => {
    const params: Record<string, string> = {};
    addDefinedParam(params, "category", category);
    addDefinedParam(params, "search", search);
    const resp = await api.get(`${BASE}/export/export/`, {
      params,
      responseType: "blob",
    });
    return resp.data;
  },
  /**
   * Wide XLSX workbook: one row per person, one column per skill. Same scoping
   * and filters as `export`, different shape — the long CSV stays available.
   */
  exportXlsx: async (category?: string, search?: string): Promise<Blob> => {
    const params: Record<string, string> = {};
    addDefinedParam(params, "category", category);
    addDefinedParam(params, "search", search);
    const resp = await api.get(`${BASE}/export/export-xlsx/`, {
      params,
      responseType: "blob",
    });
    return resp.data;
  },
};

// ============================================================================
// LEVEL LABELS
// ============================================================================

export const skillLevelLabelsService = {
  get: async (): Promise<SkillLevelLabels> => {
    const resp = await api.get(`${BASE}/level-labels/`);
    return resp.data;
  },
  update: async (data: Partial<SkillLevelLabels>): Promise<SkillLevelLabels> => {
    const resp = await api.patch(`${BASE}/level-labels/1/`, data);
    return resp.data;
  },
};

// ============================================================================
// HISTORY
// ============================================================================

export const historyService = {
  list: async (
    userId?: number,
    skillId?: number,
    page?: number,
    dateFrom?: string,
    dateTo?: string
  ): Promise<PaginatedResponse<SkillRatingHistory>> => {
    const params: Record<string, string> = {};
    addDefinedParam(params, "user_id", userId);
    addDefinedParam(params, "skill_id", skillId);
    addDefinedParam(params, "page", page);
    addDefinedParam(params, "date_from", dateFrom);
    addDefinedParam(params, "date_to", dateTo);
    const resp = await api.get(`${BASE}/history/`, { params });
    return resp.data;
  },
};

export interface ProgressionMonthLevel {
  month: string;
  level: number | null;
}

export interface ProgressionSkill {
  skill_id: number;
  name: string;
  monthly: ProgressionMonthLevel[];
}

export interface ProgressionEvent {
  skill_id: number;
  name: string;
  category: string;
  date: string;
  old_level: number | null;
  new_level: number | null;
  kind: "gain" | "drop" | "added" | "removed";
}

export interface ProgressionMember {
  user_id: number;
  name?: string;
  username?: string;
  full_name?: string;
  /** Employee code. Null when the viewer may not see it (assigned HBPR). */
  code?: string | null;
  first_rating_date: string | null;
  gains: number;
  drops: number;
  certified: number;
  monthly_average: { month: string; value: number | null }[];
  skills: ProgressionSkill[];
  events?: ProgressionEvent[];
  baseline_skills?: { skill_id: number; name: string }[];
}

export interface ProgressionPayload {
  leader_id: number;
  months: string[];
  /** The server's current date (business timezone). Months after it are not observations. */
  today: string;
  summary: { gains: number; drops: number; certified: number; member_count: number };
  members: ProgressionMember[];
}

export interface PersonalProgressionPoint {
  month: string;
  is_complete: boolean;
  is_to_date: boolean;
  exclusive_endpoint: string;
  observed_level: number | null;
  observed_at: string | null;
  state: "unknown" | "removed" | "observed" | "carried";
  carried: boolean;
}

export interface PersonalProgressionEvent {
  id: number;
  old_level: number | null;
  new_level: number | null;
  kind: ProgressionEvent["kind"] | "unchanged";
  source: string;
  changed_by_name: string | null;
  changed_at: string;
  business_date: string;
}

export interface PersonalProgressionSummary {
  user: { id: number; username: string; full_name: string };
  skill: { id: number; name: string; category_name: string; is_active: boolean };
  as_of_date: string;
  as_of_timestamp: string;
  months_count: number;
  current_level: number | null;
  anchor: { level: number | null; changed_at: string; state: "observed" | "removed" } | null;
  points: PersonalProgressionPoint[];
  events: PersonalProgressionEvent[];
}

export const progressionService = {
  get: async (
    leaderId: number,
    periodStart: string,
    periodEnd: string
  ): Promise<ProgressionPayload> => {
    const resp = await api.get(`${BASE}/progression/`, {
      params: { leader_id: leaderId, period_start: periodStart, period_end: periodEnd },
    });
    return resp.data;
  },
  getSummary: async (
    skillId: number,
    userId?: number,
    months?: number
  ): Promise<PersonalProgressionSummary> => {
    const resp = await api.get(`${BASE}/progression/summary/`, {
      params: { skill_id: skillId, user_id: userId, months },
    });
    return resp.data;
  },
};

async function allCatalogPages<T>(
  resource: string,
  signal: AbortSignal,
  filters?: Record<string, string>
): Promise<T[]> {
  const rows: T[] = [];
  let page = 1;
  for (;;) {
    const { data } = await api.get<PaginatedResponse<T> | T[]>(`${BASE}/${resource}/`, {
      params: { ...filters, page },
      signal,
    });
    if (Array.isArray(data)) return data;
    rows.push(...data.results);
    if (!data.next) return rows;
    page += 1;
  }
}

export const skillStandardsService = {
  fields: (signal: AbortSignal) => allCatalogPages<SkillField>("fields", signal),
  categories: (signal: AbortSignal) => allCatalogPages<SkillCategory>("categories", signal),
  activeSkills: (signal: AbortSignal) =>
    allCatalogPages<Skill>("skills", signal, { active: "true" }),
  bindCategory: async ({ categoryId, techId }: { categoryId: number; techId: number | null }) => {
    await api.put(`${BASE}/categories/${categoryId}/field/`, { tech_id: techId });
  },
  revisions: async (techLevelId: number, signal: AbortSignal): Promise<StandardRevision[]> => {
    const { data } = await api.get<StandardRevision[]>(`${BASE}/standards/`, {
      params: { tech_level_id: techLevelId },
      signal,
    });
    return data;
  },
  publish: async (publication: StandardPublication): Promise<StandardRevision> => {
    const { data } = await api.post<StandardRevision>(`${BASE}/standards/`, publication);
    return data;
  },
};

export const skillReadinessService = {
  person: (userId: number | undefined, signal: AbortSignal) =>
    allCatalogPages<ReadinessCard>(
      "readiness/person",
      signal,
      userId === undefined ? undefined : { user_id: String(userId) }
    ),
  teamFields: (scope: TeamReadiness["scope"], signal: AbortSignal) =>
    allCatalogPages<TeamReadinessField>("readiness/team/fields", signal, { scope }),
  team: async (
    techId: number,
    scope: TeamReadiness["scope"],
    signal: AbortSignal
  ): Promise<TeamReadiness> => {
    const { data } = await api.get<TeamReadiness>(`${BASE}/readiness/team/`, {
      params: { tech_id: techId, scope },
      signal,
    });
    return data;
  },
  confirm: async (userSkillId: number, expectedLevel: number) => {
    await api.post(`${BASE}/user-skills/${userSkillId}/confirm/`, {
      expected_level: expectedLevel,
    });
  },
};
