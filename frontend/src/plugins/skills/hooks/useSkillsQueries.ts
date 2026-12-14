/** React Query hooks for the Skills plugin. */
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/context/AuthContext";
import { shouldRetryQuery } from "@/lib/api";
import {
  skillCategoryService,
  skillService,
  userSkillService,
  matrixService,
  gapReportService,
  historyService,
  skillExportService,
  skillLevelLabelsService,
  progressionService,
  skillStandardsService,
  skillReadinessService,
} from "../services/skillsService";
import { userService } from "@/services/userService";
import { resolveLevelLabel } from "../utils/proficiencyLevels";
import type {
  SkillMatrixFilters,
  SkillListFilters,
  UserSkillFilters,
  SkillLevelLabels,
  TeamReadiness,
} from "../types/skills";

const CATALOG_QUERY_KEYS = [
  ["skills", "skills"],
  ["skills", "categories"],
  ["skills", "matrix"],
  ["skills", "coverage"],
  ["skills", "gaps"],
  ["skills", "standards"],
  ["skills", "readiness"],
] as const;

const invalidateCatalogQueries = (queryClient: ReturnType<typeof useQueryClient>) => {
  CATALOG_QUERY_KEYS.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
};

// ============================================================================
// CATEGORIES
// ============================================================================

export const useSkillCategories = (activeOnly?: boolean) =>
  useQuery({
    queryKey: ["skills", "categories", { activeOnly }],
    queryFn: () => skillCategoryService.list(activeOnly),
  });

export const useCreateSkillCategory = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: skillCategoryService.create,
    onSuccess: () => invalidateCatalogQueries(qc),
  });
};

export const useUpdateSkillCategory = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: Record<string, unknown> }) =>
      skillCategoryService.update(id, data),
    onSuccess: () => invalidateCatalogQueries(qc),
  });
};

export const useDeleteSkillCategory = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: skillCategoryService.delete,
    onSuccess: () => invalidateCatalogQueries(qc),
  });
};

// ============================================================================
// SKILLS
// ============================================================================

export const useSkills = (filters?: SkillListFilters) =>
  useQuery({
    queryKey: ["skills", "skills", filters],
    queryFn: () => skillService.list(filters),
  });

export const useCreateSkill = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: skillService.create,
    onSuccess: () => invalidateCatalogQueries(qc),
  });
};

export const useUpdateSkill = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: Record<string, unknown> }) =>
      skillService.update(id, data),
    onSuccess: () => invalidateCatalogQueries(qc),
  });
};

// ============================================================================
// USER SKILLS
// ============================================================================

export const useUserSkills = (filters?: UserSkillFilters) =>
  useQuery({
    queryKey: ["skills", "user-skills", filters],
    queryFn: () => userSkillService.list(filters),
  });

export const useCreateUserSkill = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: userSkillService.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["skills", "user-skills"] });
      qc.invalidateQueries({ queryKey: ["skills", "matrix"] });
      qc.invalidateQueries({ queryKey: ["skills", "coverage"] });
      qc.invalidateQueries({ queryKey: ["skills", "gaps"] });
      qc.invalidateQueries({ queryKey: ["skills", "history"] });
      qc.invalidateQueries({ queryKey: ["skills", "progression"] });
      qc.invalidateQueries({ queryKey: ["skills", "readiness"] });
    },
  });
};

export const useUpdateUserSkill = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: { level?: number; notes?: string } }) =>
      userSkillService.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["skills", "user-skills"] });
      qc.invalidateQueries({ queryKey: ["skills", "matrix"] });
      qc.invalidateQueries({ queryKey: ["skills", "coverage"] });
      qc.invalidateQueries({ queryKey: ["skills", "gaps"] });
      qc.invalidateQueries({ queryKey: ["skills", "history"] });
      qc.invalidateQueries({ queryKey: ["skills", "progression"] });
      qc.invalidateQueries({ queryKey: ["skills", "readiness"] });
    },
  });
};

export const useRateUserSkill = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: { level: number; notes?: string } }) =>
      userSkillService.rate(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["skills", "user-skills"] });
      qc.invalidateQueries({ queryKey: ["skills", "matrix"] });
      qc.invalidateQueries({ queryKey: ["skills", "coverage"] });
      qc.invalidateQueries({ queryKey: ["skills", "gaps"] });
      qc.invalidateQueries({ queryKey: ["skills", "history"] });
      qc.invalidateQueries({ queryKey: ["skills", "progression"] });
      qc.invalidateQueries({ queryKey: ["skills", "readiness"] });
    },
  });
};

export const useDeleteUserSkill = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: userSkillService.delete,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["skills", "user-skills"] });
      qc.invalidateQueries({ queryKey: ["skills", "matrix"] });
      qc.invalidateQueries({ queryKey: ["skills", "coverage"] });
      qc.invalidateQueries({ queryKey: ["skills", "gaps"] });
      qc.invalidateQueries({ queryKey: ["skills", "history"] });
      qc.invalidateQueries({ queryKey: ["skills", "progression"] });
      qc.invalidateQueries({ queryKey: ["skills", "readiness"] });
    },
  });
};

// ============================================================================
// MATRIX
// ============================================================================

export const useMatrix = (filters?: SkillMatrixFilters) =>
  useQuery({
    queryKey: ["skills", "matrix", filters],
    queryFn: () => matrixService.matrix(filters),
  });

export const useCoverage = (category?: string) =>
  useQuery({
    queryKey: ["skills", "coverage", { category }],
    queryFn: () => matrixService.coverage(category),
  });

/**
 * Size of the eligible-member cohort behind the Team KPI summaries.
 *
 * Coverage, gap and KPI figures are computed over every visible member and
 * ignore the page's search/level/leader filters, but the coverage payload
 * carries no member total. This reads the same matrix endpoint without filters
 * so the summaries divide by their own cohort instead of the filtered,
 * paginated page.
 */
export const useMatrixCohortSize = () =>
  useQuery({
    queryKey: ["skills", "matrix", "cohort-size"],
    queryFn: () => matrixService.matrix({ page_size: 1 }),
    select: (page) => page.count,
  });

// ============================================================================
// GAP REPORT
// ============================================================================

export const useGapReport = (category?: string, threshold?: number, topN?: number) => {
  const enabled =
    threshold !== undefined && Number.isFinite(threshold) && threshold >= 1 && threshold <= 5;
  return useQuery({
    queryKey: ["skills", "gaps", { category, threshold, topN }],
    queryFn: enabled ? () => gapReportService.gaps(category, threshold, topN) : skipToken,
    enabled,
    meta: { silentError: true },
  });
};

// ============================================================================
// EXPORT
// ============================================================================

export const useExportMatrix = () =>
  useMutation({
    mutationFn: ({ category, search }: { category?: string; search?: string }) =>
      skillExportService.export(category, search),
  });

/** Wide XLSX workbook — see `skillExportService.exportXlsx`. */
export const useExportMatrixXlsx = () =>
  useMutation({
    mutationFn: ({ category, search }: { category?: string; search?: string }) =>
      skillExportService.exportXlsx(category, search),
  });

// ============================================================================
// HISTORY
// ============================================================================

export const useHistory = (
  userId?: number,
  skillId?: number,
  page?: number,
  dateFrom?: string,
  dateTo?: string
) =>
  useQuery({
    queryKey: ["skills", "history", { userId, skillId, page, dateFrom, dateTo }],
    queryFn: () => historyService.list(userId, skillId, page, dateFrom, dateTo),
    staleTime: 15_000,
  });

// ============================================================================
// LEVEL LABELS
// ============================================================================

export const useSkillLevelLabels = () =>
  useQuery({
    queryKey: ["skills", "level-labels"],
    queryFn: () => skillLevelLabelsService.get(),
    staleTime: 5 * 60_000,
  });

export const useUpdateSkillLevelLabels = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<SkillLevelLabels>) => skillLevelLabelsService.update(data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["skills", "level-labels"] }),
  });
};

// Re-exported from utils so non-React callers (KPI computation) can resolve
// labels without importing the query layer. Import sites keep working.
export { resolveLevelLabel };

/** Single-level convenience hook — see `resolveLevelLabel` for the fallback rule. */
export const useLevelLabel = (level: number): string => {
  const { data } = useSkillLevelLabels();
  return resolveLevelLabel(level, data);
};

/**
 * Search users by username/email for the history page filter.
 * Uses the core /users/users/ endpoint (admin/HR scope). Returns
 * undefined data when the query is disabled or the user lacks permission.
 */
export const useUsersSearch = (query: string, enabled: boolean) =>
  useQuery({
    queryKey: ["users", "search", query],
    queryFn: () => userService.getUsers({ search: query, page_size: 20 }),
    enabled: enabled && query.length >= 2,
    staleTime: 15_000,
  });

/** Skill progression for one team leader's team over a period. */
export const useProgression = (
  leaderId: number | undefined,
  periodStart: string,
  periodEnd: string
) =>
  useQuery({
    queryKey: ["skills", "progression", leaderId, periodStart, periodEnd],
    queryFn: () => progressionService.get(leaderId as number, periodStart, periodEnd),
    enabled: leaderId !== undefined,
    retry: shouldRetryQuery,
    meta: { silentError: true },
  });

export const usePersonalProgression = (skillId?: number, userId?: number, months = 6) => {
  const { user } = useAuth();
  const authUserId = user?.id;
  return useQuery({
    queryKey: [
      "skills",
      "progression",
      "summary",
      authUserId ?? null,
      userId ?? "self",
      skillId ?? null,
      months,
    ],
    queryFn:
      skillId === undefined
        ? skipToken
        : () => progressionService.getSummary(skillId, userId, months),
    enabled: Boolean(authUserId) && skillId !== undefined,
    retry: (failureCount, error) => {
      const status = (error as { response?: { status?: number } })?.response?.status;
      return status !== 403 && status !== 404 && failureCount < 2;
    },
  });
};

export function useStandardsFields() {
  return useQuery({
    queryKey: ["skills", "standards", "fields"],
    queryFn: ({ signal }) => skillStandardsService.fields(signal),
  });
}

export function useStandardsCategories() {
  return useQuery({
    queryKey: ["skills", "standards", "categories"],
    queryFn: ({ signal }) => skillStandardsService.categories(signal),
  });
}

export function useStandardsActiveSkills() {
  return useQuery({
    queryKey: ["skills", "standards", "active-skills"],
    queryFn: ({ signal }) => skillStandardsService.activeSkills(signal),
  });
}

export function useStandardRevisions(gradeId: number) {
  return useQuery({
    queryKey: ["skills", "standards", "revisions", gradeId],
    queryFn: ({ signal }) => skillStandardsService.revisions(gradeId, signal),
  });
}

export function useBindStandardCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: skillStandardsService.bindCategory,
    onSuccess: () => invalidateCatalogQueries(qc),
  });
}

export function usePublishStandard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: skillStandardsService.publish,
    onSettled: (_data, _error, draft) => {
      qc.invalidateQueries({ queryKey: ["skills", "readiness"] });
      return qc.invalidateQueries({
        queryKey: ["skills", "standards", "revisions", draft.tech_level_id],
      });
    },
  });
}

// Readiness keys carry the signed-in user so one session never renders another's figures.
export function usePersonReadiness(userId?: number) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["skills", "readiness", "person", user?.id ?? null, userId ?? "self"],
    queryFn: ({ signal }) => skillReadinessService.person(userId, signal),
    enabled: Boolean(user?.id),
  });
}

export function useTeamReadinessFields(scope: TeamReadiness["scope"]) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["skills", "readiness", "fields", user?.id ?? null, scope],
    queryFn: ({ signal }) => skillReadinessService.teamFields(scope, signal),
    enabled: Boolean(user?.id),
    // The panel reports its own errors, and a 403 hides it without a toast.
    meta: { silentError: true },
  });
}

export function useTeamReadiness(techId: number | undefined, scope: TeamReadiness["scope"]) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["skills", "readiness", "team", user?.id ?? null, scope, techId ?? null],
    queryFn:
      techId === undefined
        ? skipToken
        : ({ signal }) => skillReadinessService.team(techId, scope, signal),
    meta: { silentError: true },
  });
}

export function useConfirmRating() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, level }: { id: number; level: number }) =>
      skillReadinessService.confirm(id, level),
    onSettled: () => {
      // A refused confirmation usually means the rating changed under the viewer.
      qc.invalidateQueries({ queryKey: ["skills", "matrix"] });
      qc.invalidateQueries({ queryKey: ["skills", "readiness"] });
    },
  });
}
