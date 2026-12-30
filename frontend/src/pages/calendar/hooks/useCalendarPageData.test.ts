import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { leaveService } from "@/services/leaveService";
import { createWrapper } from "@/test/hookTestUtils";
import type { User } from "@/types";
import { useCalendarPageData } from "./useCalendarPageData";

const viewer = vi.hoisted(() => ({ user: { id: 1, is_staff: false } }));

vi.mock("@/context/AuthContext", () => ({ useAuth: () => viewer }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/services/leaveService", () => ({
  leaveService: {
    createRequest: vi.fn().mockResolvedValue({}),
    getBalances: vi.fn().mockResolvedValue([]),
    getSettings: vi.fn().mockResolvedValue({ carry_over_applied_year: 2026 }),
  },
}));
vi.mock("@/hooks/useCalendarQueries", () => ({
  useCalendarQueries: () => ({ normalizedWorkspaceUsers: [], groupedWorkspaceUsers: [] }),
}));
vi.mock("@/hooks/useCalendarEvents", () => ({
  useCalendarEvents: () => ({ events: [], leaveRequests: [], holidayData: [] }),
}));
vi.mock("@/components/calendar/hooks/useWorkspaceData", () => ({
  useWorkspaceData: () => ({ data: [] }),
}));

const book = async (requestType: "sick" | "vacation") => {
  const client = new QueryClient();
  const { result } = renderHook(
    () => useCalendarPageData(viewer.user as unknown as User, false, false, [], vi.fn(), false),
    { wrapper: createWrapper(client) }
  );
  await waitFor(() => expect(client.getQueryData(["admin", "global-settings"])).toBeDefined());
  act(() => {
    result.current.setDateRange("2025-12-29", "2025-12-30");
    result.current.setRequestType(requestType);
  });
  await act(async () =>
    result.current.handleSubmit({ preventDefault: vi.fn() } as unknown as React.FormEvent)
  );
};

describe("booking leave from the calendar in a closed year", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    viewer.user.is_staff = false;
  });

  it("is refused with the reason", async () => {
    await book("sick");
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Year 2025 is closed"));
    expect(leaveService.createRequest).not.toHaveBeenCalled();
  });

  it("passes for an administrator recording sick leave", async () => {
    viewer.user.is_staff = true;
    await book("sick");
    expect(leaveService.createRequest).toHaveBeenCalled();
  });
});
