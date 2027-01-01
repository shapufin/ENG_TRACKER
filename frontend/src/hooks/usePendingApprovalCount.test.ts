import { usePendingMonths } from "./usePendingMonths";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { createWrapper } from "@/test/hookTestUtils";
import { overtimeService } from "@/services/overtimeService";
import { standbyService } from "@/services/standbyService";
import { leaveService } from "@/services/leaveService";
import { usePendingApprovalCount } from "./usePendingApprovalCount";
afterEach(() => {
  vi.restoreAllMocks();
});

it("withholds a partial total and recovers after a failed source succeeds", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rows = [{ month: "2027-01-01", count: 3 }];
  vi.spyOn(overtimeService, "getTeamPendingMonths").mockResolvedValue(rows);
  vi.spyOn(leaveService, "getTeamPendingMonths").mockResolvedValue(rows);
  let fail!: (error: Error) => void;
  const delayed = new Promise<typeof rows>((_, reject) => {
    fail = reject;
  });
  vi.spyOn(standbyService, "getTeamPendingMonths")
    .mockReturnValueOnce(delayed)
    .mockResolvedValue(rows);
  const { result } = renderHook(() => usePendingApprovalCount(true), {
    wrapper: createWrapper(client),
  });
  await waitFor(() => expect(client.isFetching()).toBe(1));
  expect(result.current.total).toBe(0);
  fail(new Error("offline"));
  await waitFor(() => expect(result.current.failed).toBe(true));
  expect(result.current.total).toBe(0);
  await client.refetchQueries({ queryKey: ["team", "standby", "pending-months"] });
  await waitFor(() => expect(result.current).toEqual({ failed: false, total: 9 }));
});

it("removes denied months from the picker even after a later outage", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = ["team", "standby", "pending-months"];
  client.setQueryData(key, [{ month: "2025-11-01", count: 3 }], { updatedAt: 1 });
  vi.spyOn(overtimeService, "getTeamPendingMonths").mockResolvedValue([]);
  vi.spyOn(leaveService, "getTeamPendingMonths").mockResolvedValue([]);
  vi.spyOn(standbyService, "getTeamPendingMonths")
    .mockRejectedValueOnce({ response: { status: 403 } })
    .mockRejectedValue(new Error("offline"));
  const { result } = renderHook(() => usePendingMonths({ canManageTeam: true }), {
    wrapper: createWrapper(client),
  });
  await waitFor(() => expect(result.current.failed).toBe(true));
  expect(result.current.standby).toEqual([]);
  await client.refetchQueries({ queryKey: key });
  await waitFor(() => expect(result.current.standby).toEqual([]));
});
