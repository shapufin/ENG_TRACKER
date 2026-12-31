import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { pmMetricsService } from "@/services/pmMetricsService";
import { pmWorkspaceService, type PmOvertimeStandbyEntry } from "@/services/pmWorkspaceService";
import { triggerCsvDownload } from "@/lib/pmLeaveUtils";
import { PmOvertimeStandbyDrawer } from "./PmOvertimeStandbyDrawer";

vi.mock("@/lib/pmLeaveUtils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pmLeaveUtils")>()),
  triggerCsvDownload: vi.fn(),
}));
vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: {
    getLineManagerTeam: vi.fn(),
    downloadLineManagerOvertimeStandbyWorkbook: vi.fn(),
  },
}));
vi.mock("@/services/pmMetricsService", () => ({
  pmMetricsService: { getOvertimeBands: vi.fn() },
}));

const member = {
  user_id: 21,
  user_name: "Ana Member",
  team_name: "Alpha",
  seniority: "Senior",
  clients: ["Client A"],
  overtime_hours: 4,
  approved_overtime_hours: 4,
  pending_overtime_hours: 0,
  overtime_count: 1,
  standby_hours: 0,
  approved_standby_hours: 0,
  pending_standby_hours: 0,
  standby_shifts: 0,
  carried_count: 0,
  pending_count: 0,
};

const entry: PmOvertimeStandbyEntry = {
  id: 1,
  category: "overtime",
  user_id: 21,
  user_name: "Ana Member",
  work_date: "2026-12-10",
  payroll_month: "2026-12",
  carried_over_from_month: null,
  hours: 4,
  start_time: "18:00",
  end_time: "22:00",
  status: "approved",
  clients: ["Client A"],
  decided_at: null,
};

const renderDrawer = (periodStatus: "open" | "closed" = "closed") =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <PmOvertimeStandbyDrawer
          managerId={9}
          member={{ ...member, period_status: periodStatus }}
          month="2026-12"
          today="2026-12-27"
          entries={[entry]}
          open
          onCloseAutoFocus={vi.fn()}
          onOpenChange={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );

describe("PmOvertimeStandbyDrawer scroll contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue({
      line_manager_id: 9,
      business_today: "2026-12-27",
      results: [],
    } as never);
    vi.mocked(pmMetricsService.getOvertimeBands).mockResolvedValue({
      line_manager_id: 9,
      month: "2026-12",
      available: false,
      reason: null,
      total: null,
      members: [],
    } as never);
  });

  it.each([
    ["open", "pm-ot-standby-employee-21-2026-12-provisional.csv"],
    ["closed", "pm-ot-standby-employee-21-2026-12.csv"],
  ] as const)("names the CSV from this person's own month (%s)", (status, filename) => {
    renderDrawer(status);
    fireEvent.click(screen.getByRole("button", { name: "Export employee CSV" }));
    expect(triggerCsvDownload).toHaveBeenCalledWith(filename, expect.any(String));
  });

  it("puts the last entry inside the scroll body and keeps the title and actions outside it", () => {
    renderDrawer();

    // The hero also renders the name as an h2; the dialog title is the sr-only one.
    const title = screen
      .getAllByRole("heading", { name: "Ana Member" })
      .find((heading) => heading.classList.contains("sr-only"))!;
    const lastEntry = screen.getByText("2026-12-10");
    const exportButton = screen.getByRole("button", { name: "Export employee CSV" });

    const scroller = lastEntry.closest(".overflow-y-auto");
    expect(scroller).not.toBeNull();
    expect(title.closest(".overflow-y-auto")).toBeNull();
    expect(exportButton.closest(".overflow-y-auto")).toBeNull();
  });
});
