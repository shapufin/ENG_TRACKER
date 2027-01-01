import { it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { createWrapper } from "@/test/hookTestUtils";
import api from "@/lib/api";
import { useStandbyQueries } from "./useStandbyQueries";
import { enqueue, getQueue } from "@/lib/offline/offlineQueue";
import { toast } from "sonner";
vi.mock("./useActiveClients", () => ({ useActiveClients: () => ({ data: [] }) }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn() } }));
it("queues both shifts when a connection drops during an overnight submission", async () => {
  localStorage.setItem("user", JSON.stringify({ id: 7 }));
  const post = vi.spyOn(api, "post").mockRejectedValue(new Error("network unavailable"));
  const { result } = renderHook(() => useStandbyQueries({ isAdmin: false }), {
    wrapper: createWrapper(new QueryClient()),
  });
  await act(async () => {
    await expect(
      result.current.createMutation.mutateAsync({
        date: "2027-06-10",
        start_time: "18:00",
        end_time: "09:00",
      })
    ).rejects.toThrow(/saved/);
  });
  expect(post).toHaveBeenCalledTimes(1);
  expect(getQueue("7").map((q) => q.body)).toEqual([
    { date: "2027-06-10", start_time: "18:00", end_time: "00:00" },
    { date: "2027-06-11", start_time: "00:00", end_time: "09:00" },
  ]);
  expect(new Set(getQueue("7").map((q) => q.idempotencyKey)).size).toBe(2);
  expect(toast.info).toHaveBeenCalledWith(expect.stringContaining("will sync"));
});

it("does not enqueue a partial shift with one free slot", async () => {
  localStorage.setItem("user", JSON.stringify({ id: 8 }));
  for (let i = 0; i < 49; i++)
    enqueue({
      url: "/standby/logs/",
      method: "POST",
      body: {},
      headers: {},
      description: "existing",
    });
  vi.spyOn(api, "post").mockRejectedValue(new Error("offline"));
  const { result } = renderHook(() => useStandbyQueries({ isAdmin: false }), {
    wrapper: createWrapper(new QueryClient()),
  });
  await expect(
    result.current.createMutation.mutateAsync({
      date: "2027-06-10",
      start_time: "18:00",
      end_time: "09:00",
    })
  ).rejects.toThrow(/queue is full/);
  expect(getQueue("8")).toHaveLength(49);
});

it("queues only the remaining row after the first time block succeeds", async () => {
  localStorage.setItem("user", JSON.stringify({ id: 9 }));
  vi.spyOn(api, "post")
    .mockResolvedValueOnce({ data: {} })
    .mockRejectedValueOnce(new Error("offline"));
  const { result } = renderHook(() => useStandbyQueries({ isAdmin: false }), {
    wrapper: createWrapper(new QueryClient()),
  });
  await expect(
    result.current.createMutation.mutateAsync({
      date: "2027-06-10",
      start_time: "18:00",
      end_time: "09:00",
    })
  ).rejects.toThrow(/saved/);
  expect(getQueue("9").map((row) => row.body)).toEqual([
    { date: "2027-06-11", start_time: "00:00", end_time: "09:00" },
  ]);
});
