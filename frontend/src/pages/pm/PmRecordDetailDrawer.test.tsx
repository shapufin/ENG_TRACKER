import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { sharedMinutes } from "@/components/meetings/testMinutes";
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
  status_label: "Minutes only",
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

const renderDrawer = (
  record: PmGovernanceRecord | null = personRecord,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
) => {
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

  it("shows a note for the PM first, then the shared summary", async () => {
    const record = {
      ...personRecord,
      pm_note: "Please look at the goals.",
      shared_summary: "Weekly sync notes.",
    };
    vi.mocked(pmScorecardService.getRecordDetail).mockResolvedValue(record);
    renderDrawer(record);

    const note = await screen.findByText("Note for you");
    expect(screen.getByText("Please look at the goals.")).toBeInTheDocument();
    expect(screen.getByText("Weekly sync notes.")).toBeInTheDocument();
    const summary = screen.getByText("Shared summary");
    expect(note.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows only the shared summary when there is no PM note", async () => {
    const record = { ...personRecord, pm_note: null };
    vi.mocked(pmScorecardService.getRecordDetail).mockResolvedValue(record);
    renderDrawer(record);

    expect(await screen.findByText("Weekly sync notes.")).toBeInTheDocument();
    expect(screen.queryByText("Note for you")).not.toBeInTheDocument();
  });

  it("shows only the PM note when no summary was shared", async () => {
    const record = {
      ...personRecord,
      pm_note: "Only the PM note.",
      shared_summary: null,
    };
    vi.mocked(pmScorecardService.getRecordDetail).mockResolvedValue(record);
    renderDrawer(record);

    expect(await screen.findByText("Only the PM note.")).toBeInTheDocument();
    expect(screen.getByText("Summary restricted or unavailable")).toBeInTheDocument();
  });

  it("drops the loaded copy when the record is no longer available", async () => {
    vi.mocked(pmScorecardService.getRecordDetail).mockRejectedValue({
      response: { status: 404 },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, "invalidateQueries");
    renderDrawer({ ...personRecord, pm_note: "Context." }, client);

    expect(
      await screen.findByText("This record is no longer available to you")
    ).toBeInTheDocument();
    expect(screen.queryByText("Weekly sync notes.")).not.toBeInTheDocument();
    expect(screen.queryByText("Context.")).not.toBeInTheDocument();
    expect(screen.queryByText(/Showing the latest loaded summary/)).not.toBeInTheDocument();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["pm", "scorecard", "records"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["pm", "scorecard", "overview"] });
  });

  it("drops the loaded copy when access is refused", async () => {
    vi.mocked(pmScorecardService.getRecordDetail).mockRejectedValue({
      response: { status: 403 },
    });
    renderDrawer({ ...personRecord, pm_note: "Context." });

    expect(
      await screen.findByText("This record is no longer available to you")
    ).toBeInTheDocument();
    expect(screen.queryByText("Weekly sync notes.")).not.toBeInTheDocument();
    expect(screen.queryByText("Context.")).not.toBeInTheDocument();
  });

  it("keeps the loaded copy when the refresh fails for another reason", async () => {
    vi.mocked(pmScorecardService.getRecordDetail).mockRejectedValue({
      response: { status: 500 },
    });
    renderDrawer();

    expect(await screen.findByText(/Showing the latest loaded summary/)).toBeInTheDocument();
    expect(screen.getByText("Weekly sync notes.")).toBeInTheDocument();
  });

  it("shows the parts of new minutes with a PDF, and no word about private notes", async () => {
    const [item] = sharedMinutes().action_items;
    vi.mocked(pmScorecardService.getRecordDetail).mockResolvedValue({
      ...personRecord,
      minutes: sharedMinutes({ action_items: [{ ...item, escalate: true }] }),
    });
    renderDrawer();
    expect(await screen.findByRole("heading", { name: "Workload & EPR" })).toBeInTheDocument();
    expect(screen.getByText("Flagged for you")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /PDF/ })).toBeEnabled();
    expect(screen.queryByText("Weekly sync notes.")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/private/i);
  });

  it("keeps the last section scrollable and the title and Close button outside the scroll body", async () => {
    renderDrawer();
    const title = await screen.findByRole("heading", { name: "1-on-1" });
    const lastSection = screen.getByRole("region", { name: "Shared summary" });
    const closeButtons = screen.getAllByRole("button", { name: "Close" });

    expect(lastSection.closest(".overflow-y-auto")).not.toBeNull();
    expect(title.closest(".overflow-y-auto")).toBeNull();
    closeButtons.forEach((close) => expect(close.closest(".overflow-y-auto")).toBeNull());
  });

  it("explains that the squad minutes were not shared with this PM", async () => {
    const record = {
      ...personRecord,
      subtype: "team_meeting",
      pm_note: "Squad context.",
      shared_summary: null,
    };
    vi.mocked(pmScorecardService.getRecordDetail).mockResolvedValue(record);
    renderDrawer(record);

    expect(await screen.findByText("Squad context.")).toBeInTheDocument();
    expect(
      screen.getByText("The Line Manager has not shared the squad minutes with you.")
    ).toBeInTheDocument();
    expect(screen.queryByText("Summary restricted or unavailable")).not.toBeInTheDocument();
  });

  it.each([
    ["absence", "Unaddressed", null],
    ["promotion", "Nominated", null],
    ["review", "Delivered", "Delivered to Ops for 2026-12."],
    ["idle", "Open", null],
    ["pip", "Active", null],
  ] as const)("shows no summary block for a %s record", async (kind, status_label, summary) => {
    const record = {
      ...personRecord,
      kind,
      subtype: null,
      is_one_on_one: false,
      status_label,
      shared_summary: summary,
    };
    vi.mocked(pmScorecardService.getRecordDetail).mockResolvedValue(record);
    renderDrawer(record);

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Read-only record from your paired Line Manager.");
    expect(dialog).not.toHaveTextContent(/summary|restricted|shared|delivered to/i);
  });

  it.each([
    ["idle", "Productivity task", "Update the runbook."],
    ["pip", "Shared notes", "Weekly goals aligned."],
  ] as const)("names the text of a %s record after its field", async (kind, heading, text) => {
    const record = {
      ...personRecord,
      kind,
      subtype: null,
      is_one_on_one: false,
      shared_summary: text,
    };
    vi.mocked(pmScorecardService.getRecordDetail).mockResolvedValue(record);
    renderDrawer(record);

    expect(await screen.findByRole("heading", { name: heading })).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText("Shared summary")).not.toBeInTheDocument();
  });
});
