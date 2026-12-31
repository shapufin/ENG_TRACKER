import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { overtimeService } from "@/services/overtimeService";
import { standbyService } from "@/services/standbyService";
import { useOvertimeLogsPage } from "./useOvertimeLogsPage";
import { useStandbyLogsPage } from "./useStandbyLogsPage";

vi.mock("@/services/overtimeService", () => ({
  overtimeService: { getAdminLogs: vi.fn(), reject: vi.fn() },
}));
vi.mock("@/services/standbyService", () => ({
  standbyService: { getAdminLogs: vi.fn(), reject: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

const cases = [
  { name: "overtime", useHook: useOvertimeLogsPage, service: overtimeService },
  { name: "standby", useHook: useStandbyLogsPage, service: standbyService },
];

describe.each(cases)("$name reject dialog", ({ useHook, service }) => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(service.getAdminLogs).mockResolvedValue({ results: [], count: 0 } as never);
  });

  it("closes after the server accepts the rejection", async () => {
    vi.mocked(service.reject).mockResolvedValue({} as never);
    const { result } = renderHook(() => useHook(), { wrapper });
    act(() => result.current.handleSingleReject(7));
    act(() => result.current.handleRejectionConfirm("wrong day"));
    await waitFor(() => expect(result.current.rejectionDialogOpen).toBe(false));
    expect(service.reject).toHaveBeenCalledWith(7, "wrong day");
  });

  it("stays open with its target when the rejection fails", async () => {
    vi.mocked(service.reject).mockRejectedValueOnce(new Error("conflict"));
    vi.mocked(service.reject).mockResolvedValue({} as never);
    const { result } = renderHook(() => useHook(), { wrapper });
    act(() => result.current.handleSingleReject(7));
    act(() => result.current.handleRejectionConfirm("wrong day"));
    await waitFor(() => expect(result.current.isRejecting).toBe(false));
    expect(result.current.rejectionDialogOpen).toBe(true);
    act(() => result.current.handleRejectionConfirm("wrong day"));
    await waitFor(() => expect(service.reject).toHaveBeenCalledTimes(2));
  });
});
