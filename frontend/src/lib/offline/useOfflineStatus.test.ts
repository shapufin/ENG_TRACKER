import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { enqueue, getQueueCount } from "./offlineQueue";
import { useOfflineStatus } from "./useOfflineStatus";

vi.mock("@/lib/api", () => ({ getFreshAccessToken: vi.fn().mockResolvedValue("token") }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

describe("useOfflineStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("user", JSON.stringify({ id: 7 }));
    enqueue({
      url: "/leave-management/requests/",
      method: "POST",
      body: { request_type: "sick", start_date: "2026-12-14" },
      headers: {},
      description: "Leave submission",
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("tells the user which saved entry the server refused, and why", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(["Overlapping leave request."]), { status: 400 })
    );
    const { result } = renderHook(() => useOfflineStatus());

    await act(async () => window.dispatchEvent(new Event("online")));
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledOnce());

    expect(toast.error).toHaveBeenCalledWith(
      "Leave submission for 2026-12-14 was not saved",
      expect.objectContaining({
        description: "Overlapping leave request. Please enter it again.",
        duration: Infinity,
      })
    );
    expect(getQueueCount()).toBe(0);
    expect(result.current.pendingCount).toBe(0);
  });

  it("stays quiet when the entry was accepted", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 201 }));
    const { result } = renderHook(() => useOfflineStatus());
    await act(() => result.current.flush());
    expect(getQueueCount()).toBe(0);
    expect(toast.error).not.toHaveBeenCalled();
  });
});
