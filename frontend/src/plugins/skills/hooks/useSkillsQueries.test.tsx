import { describe, expect, it, vi, beforeEach } from "vitest";
import { skipToken, useQuery } from "@tanstack/react-query";
import {
  useCreateSkill,
  useUpdateSkill,
  useLevelLabel,
  useMatrixCohortSize,
  useGapReport,
  useProgression,
  usePersonalProgression,
  useCreateUserSkill,
  useUpdateUserSkill,
  useRateUserSkill,
  useDeleteUserSkill,
} from "./useSkillsQueries";
import { gapReportService, matrixService, progressionService } from "../services/skillsService";

const invalidateQueries = vi.fn();
const { useAuth } = vi.hoisted(() => ({ useAuth: vi.fn() }));

vi.mock("@/context/AuthContext", () => ({ useAuth }));

vi.mock("@tanstack/react-query", () => ({
  skipToken: Symbol("skipToken"),
  useQuery: vi.fn(),
  useMutation: vi.fn((options) => options),
  useQueryClient: () => ({ invalidateQueries }),
}));

vi.mock("../services/skillsService", () => ({
  skillCategoryService: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  skillService: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  userSkillService: { create: vi.fn(), update: vi.fn(), rate: vi.fn(), delete: vi.fn() },
  progressionService: { getSummary: vi.fn() },
  matrixService: { matrix: vi.fn() },
  gapReportService: { gaps: vi.fn() },
  historyService: {},
  skillExportService: {},
  skillLevelLabelsService: { get: vi.fn(), update: vi.fn() },
}));

beforeEach(() => vi.clearAllMocks());

type MutationConfiguration = { onSuccess?: () => void };

const configurationOf = (mutation: unknown) => mutation as MutationConfiguration;

describe("catalog mutation invalidation", () => {
  it("refreshes dependent matrix and gap data after creating a skill", () => {
    const mutation = configurationOf(useCreateSkill());

    mutation.onSuccess?.();

    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["skills", "skills"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["skills", "categories"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["skills", "matrix"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["skills", "coverage"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["skills", "gaps"] });
  });

  it("refreshes dependent data after updating a skill", () => {
    const updateMutation = configurationOf(useUpdateSkill());

    updateMutation.onSuccess?.();

    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["skills", "matrix"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["skills", "coverage"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["skills", "gaps"] });
  });
});

describe("useMatrixCohortSize", () => {
  it("reads the unfiltered cohort count with a one-row request", () => {
    vi.mocked(useQuery).mockReturnValue({ data: 5 } as never);
    useMatrixCohortSize();

    const options = vi.mocked(useQuery).mock.calls.at(-1)?.[0] as {
      queryKey: unknown;
      queryFn: () => unknown;
      select: (page: { count: number }) => number;
    };
    expect(options.queryKey).toEqual(["skills", "matrix", "cohort-size"]);
    options.queryFn();
    // page_size 1 keeps the request to a count plus a single row; the page's
    // own filters and page size must not leak into the cohort denominator.
    expect(matrixService.matrix).toHaveBeenCalledWith({ page_size: 1 });
    expect(options.select({ count: 7 })).toBe(7);
  });
});

describe("useGapReport", () => {
  it.each([undefined, NaN, Infinity, -Infinity, 0, 6])(
    "skips the request for threshold %s",
    (threshold) => {
      useGapReport("backend", threshold, 5);

      expect(useQuery).toHaveBeenCalledWith(
        expect.objectContaining({ enabled: false, queryFn: skipToken })
      );
      expect(gapReportService.gaps).not.toHaveBeenCalled();
    }
  );

  it.each([1, 3.5, 5])("requests gaps for threshold %s", (threshold) => {
    useGapReport("backend", threshold, 5);

    const options = vi.mocked(useQuery).mock.lastCall?.[0];
    expect(options).toMatchObject({
      enabled: true,
      queryKey: ["skills", "gaps", { category: "backend", threshold, topN: 5 }],
    });
    if (typeof options?.queryFn === "function") {
      options.queryFn({} as Parameters<typeof options.queryFn>[0]);
    }
    expect(gapReportService.gaps).toHaveBeenCalledExactlyOnceWith("backend", threshold, 5);
  });
});

describe("useProgression", () => {
  it("uses the local error state and only retries transient failures", () => {
    useProgression(7, "2026-01-01", "2026-12-31");

    const options = vi.mocked(useQuery).mock.lastCall?.[0] as {
      meta: unknown;
      retry: (failureCount: number, error: { response: { status: number } }) => boolean;
    };
    expect(options.meta).toEqual({ silentError: true });
    expect(options.retry(0, { response: { status: 400 } })).toBe(false);
    expect(options.retry(0, { response: { status: 401 } })).toBe(false);
    expect(options.retry(0, { response: { status: 403 } })).toBe(false);
    expect(options.retry(0, { response: { status: 404 } })).toBe(false);
    expect(options.retry(0, { response: { status: 429 } })).toBe(false);
    expect(options.retry(0, { response: { status: 500 } })).toBe(true);
    expect(options.retry(1, { response: { status: 500 } })).toBe(false);
  });
});

describe("usePersonalProgression", () => {
  const queryOptions = () =>
    vi.mocked(useQuery).mock.calls.at(-1)?.[0] as {
      queryKey: unknown;
      queryFn: (() => unknown) | typeof skipToken;
      enabled: boolean;
      retry: (failureCount: number, error: { response: { status: number } }) => boolean;
    };

  beforeEach(() => {
    useAuth.mockReturnValue({ user: { id: 7 } });
  });

  it.each([undefined, 23])("keys and forwards the request for user %s", (userId) => {
    usePersonalProgression(10, userId, 12);

    const { queryKey, queryFn, enabled } = queryOptions();
    expect(queryKey).toEqual(["skills", "progression", "summary", 7, userId ?? "self", 10, 12]);
    expect(enabled).toBe(true);
    expect(queryFn).toBeTypeOf("function");
    if (typeof queryFn === "function") queryFn();
    expect(progressionService.getSummary).toHaveBeenCalledExactlyOnceWith(10, userId, 12);
  });

  it("skips the query when no skill is selected", () => {
    usePersonalProgression();

    expect(queryOptions()).toMatchObject({ queryFn: skipToken, enabled: false });
  });

  it("disables the query without an authenticated user", () => {
    useAuth.mockReturnValue({ user: null });
    usePersonalProgression(10);

    expect(queryOptions().enabled).toBe(false);
  });

  it.each([
    [403, 0, false],
    [404, 0, false],
    [500, 0, true],
    [500, 1, true],
    [500, 2, false],
  ])("retries status %i at failure count %i only when allowed", (status, count, expected) => {
    usePersonalProgression(10);

    expect(queryOptions().retry(count, { response: { status } })).toBe(expected);
  });
});

describe("rating mutation invalidation", () => {
  it.each([
    ["creation", useCreateUserSkill],
    ["update", useUpdateUserSkill],
    ["rating", useRateUserSkill],
    ["deletion", useDeleteUserSkill],
  ])("refreshes progression and dependent data after %s", (_action, useRatingMutation) => {
    configurationOf(useRatingMutation()).onSuccess?.();

    for (const key of [
      "user-skills",
      "matrix",
      "coverage",
      "gaps",
      "history",
      "progression",
      "readiness",
    ]) {
      expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["skills", key] });
    }
  });
});

describe("useLevelLabel", () => {
  it("returns the custom label when loaded", () => {
    vi.mocked(useQuery).mockReturnValue({ data: { level_3_label: "Rockstar" } } as never);
    expect(useLevelLabel(3)).toBe("Rockstar");
  });

  it("falls back to the hardcoded default while the fetch is pending", () => {
    vi.mocked(useQuery).mockReturnValue({ data: undefined } as never);
    expect(useLevelLabel(3)).toBe("Proficient");
  });

  it("falls back to the hardcoded default when the custom label is blank", () => {
    vi.mocked(useQuery).mockReturnValue({ data: { level_3_label: "" } } as never);
    expect(useLevelLabel(3)).toBe("Proficient");
  });

  it("falls back to L{n} for an out-of-range level with no custom data", () => {
    vi.mocked(useQuery).mockReturnValue({ data: undefined } as never);
    expect(useLevelLabel(9)).toBe("L9");
  });
});
