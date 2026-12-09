import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { useBulkOperations } from "./useBulkOperations";
import { useAdminRejectMutation } from "./useAdminRejectMutation";
import { createWrapper } from "@/test/hookTestUtils";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn() } }));
import { toast } from "sonner";
vi.mock("@/lib/error-handler", () => ({ handleApiError: vi.fn() }));

const DASHBOARD = { queryKey: ["dashboard"] };
const client = () => {
  const queryClient = new QueryClient();
  return { queryClient, spy: vi.spyOn(queryClient, "invalidateQueries") };
};

describe("dashboard refresh after request mutations", () => {
  it.each(["bulkApproveMutation", "bulkDeleteMutation"] as const)("%s", async (name) => {
    const { queryClient, spy } = client();
    const done = vi.fn().mockResolvedValue({ approved_count: 1, deleted_count: 1 });
    const { result } = renderHook(
      () => useBulkOperations({ queryKey: ["team"], approveFn: done, deleteFn: done }),
      { wrapper: createWrapper(queryClient) }
    );
    await result.current[name].mutateAsync([1]);
    expect(spy).toHaveBeenCalledWith(DASHBOARD);
  });

  it("admin rejection", async () => {
    const { queryClient, spy } = client();
    const { result } = renderHook(() => useAdminRejectMutation(vi.fn().mockResolvedValue({})), {
      wrapper: createWrapper(queryClient),
    });
    await result.current.mutateAsync({ id: 1, reason: "No" });
    expect(spy).toHaveBeenCalledWith(DASHBOARD);
  });
});

describe("partial bulk outcomes", () => {
  it.each(["bulkApproveMutation", "bulkRejectMutation"] as const)(
    "%s reports failed IDs instead of unconditional success",
    async (name) => {
      const { result } = renderHook(
        () =>
          useBulkOperations({
            queryKey: ["team"],
            approveFn: vi.fn().mockResolvedValue({ approved_count: 1, failed_ids: [2] }),
            rejectFn: vi.fn().mockResolvedValue({ rejected_count: 1, failed_ids: [2] }),
          }),
        { wrapper: createWrapper(new QueryClient()) }
      );
      if (name === "bulkApproveMutation") await result.current[name].mutateAsync([1, 2]);
      else await result.current[name].mutateAsync({ ids: [1, 2], reason: "No" });
      expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("1 failed"));
    }
  );

  it("reports failed IDs from bulk delete responses", async () => {
    const { result } = renderHook(
      () =>
        useBulkOperations({
          queryKey: ["standby"],
          deleteFn: vi
            .fn()
            .mockResolvedValue({ deleted_count: 1, failed_ids: [2], total_requested: 2 }),
        }),
      { wrapper: createWrapper(new QueryClient()) }
    );
    await result.current.bulkDeleteMutation.mutateAsync([1, 2]);
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("1 failed"));
  });
});
