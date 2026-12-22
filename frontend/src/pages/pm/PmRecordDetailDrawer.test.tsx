import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { PmRecordDetailDrawer } from "./PmRecordDetailDrawer";
import { pmScorecardService, type PmGovernanceRecord } from "@/services/pmScorecardService";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";

vi.mock("@/services/pmScorecardService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/pmScorecardService")>();
  return {
    ...actual,
    pmScorecardService: {
      getOverview: vi.fn(),
      getRecords: vi.fn(),
      getAllRecords: vi.fn(),
      getRecordDetail: vi.fn(),
    },
  };
});

vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: { getLineManagerTeam: vi.fn(), getLeaveWindow: vi.fn() },
}));

vi.mock("@/plugins/skills/services/skillsService", () => ({
  userSkillService: { list: vi.fn() },
}));

vi.mock("@/plugins/ticket_kpi/services/ticketKPIService", () => ({
  ticketKPIService: { getMonthlySummary: vi.fn() },
}));

const personRecord: PmGovernanceRecord = {
  id: "meeting-10",
  record_id: 10,
  kind: "meeting",
  is_one_on_one: true,
  subtype: "one_on_one",
  title: "1-on-1",
  recorded_date: "2026-12-18",
  status: "restricted",
  status_label: "1-on-1",
  person_id: 21,
  person_name: "Ana Member",
  is_person_employee: true,
  line_manager_ids: [9],
  line_manager_id: 9,
  line_manager_name: "Bledi Kola",
  team_name: "Alpha",
  decision_owner: null,
  shared_summary: "Weekly sync notes.",
  metadata: {},
};

const teamWithMember = {
  line_manager_id: 9,
  business_today: "2026-12-21",
  results: [
    {
      id: 21,
      name: "Ana Member",
      team_name: "Alpha",
      seniority: "Senior",
      techs: [],
      clients: ["Client A"],
      on_leave_today: false,
      balance: null,
    },
  ],
};

const renderDrawer = (record: PmGovernanceRecord | null = personRecord) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PmRecordDetailDrawer record={record} onOpenChange={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe("PmRecordDetailDrawer person link", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(pmScorecardService.getRecordDetail).mockResolvedValue(personRecord);
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue(teamWithMember);
  });

  it("turns the person into a button that opens the employee drawer and restores focus", async () => {
    renderDrawer();

    const personButton = await screen.findByRole("button", { name: "Ana Member" });
    expect(pmWorkspaceService.getLineManagerTeam).toHaveBeenCalledWith(9);

    fireEvent.click(personButton);
    const employeeDialog = await screen.findByRole("dialog", { name: "Ana Member" });
    expect(await within(employeeDialog).findByText("Annual balance")).toBeInTheDocument();

    fireEvent.keyDown(employeeDialog, { key: "Escape" });
    await waitFor(() => expect(personButton).toHaveFocus());
  });

  it("shows the plain person name when the member is not in the paired team", async () => {
    vi.mocked(pmWorkspaceService.getLineManagerTeam).mockResolvedValue({
      ...teamWithMember,
      results: [],
    });
    renderDrawer();

    expect(await screen.findByText("Ana Member")).toBeInTheDocument();
    await waitFor(() => expect(pmWorkspaceService.getLineManagerTeam).toHaveBeenCalledWith(9));
    expect(screen.queryByRole("button", { name: "Ana Member" })).not.toBeInTheDocument();
  });

  it("keeps the plain name and skips the team lookup for non-employee persons", async () => {
    renderDrawer({ ...personRecord, is_person_employee: false });

    expect(await screen.findByText("Ana Member")).toBeInTheDocument();
    expect(pmWorkspaceService.getLineManagerTeam).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Ana Member" })).not.toBeInTheDocument();
  });
});
