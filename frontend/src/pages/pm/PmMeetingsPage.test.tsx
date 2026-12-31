import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { PmMeetingsPage } from "./PmMeetingsPage";
import { MOBILE_CARD_QUERY } from "@/components/ui/DataTableCards";
import { pmScorecardService, type PmGovernanceRecord } from "@/services/pmScorecardService";
import { pmWorkspaceService } from "@/services/pmWorkspaceService";

vi.mock("@/services/pmScorecardService", () => ({
  PM_RECORD_TYPE_LABELS: { meeting: "Meeting" },
  pmScorecardService: {
    getRecords: vi.fn(),
    getMeetingTotals: vi.fn(),
    getRecordDetail: vi.fn(),
    exportRecords: vi.fn(),
  },
}));
vi.mock("@/services/pmWorkspaceService", () => ({
  pmWorkspaceService: { getLineManagers: vi.fn() },
}));

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);

const row = {
  id: "meeting-1",
  record_id: 1,
  kind: "meeting",
  subtype: "one_on_one",
  title: "1-on-1",
  recorded_date: "2026-12-11",
  status_label: "Minutes only",
  person_name: "Arben Krasniqi",
  line_manager_name: "Elira Hoxha",
  team_name: null,
  facts: {
    template_version: 1,
    signals: [{ label: "Workload pulse", value: "4/5 (5 = too much)" }],
    open_actions: 2,
    escalations: 1,
  },
} as unknown as PmGovernanceRecord;

function renderPage(url = "/pm/meetings") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <PmMeetingsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("PmMeetingsPage", () => {
  beforeEach(() => {
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({ results: [] } as never);
    vi.mocked(pmScorecardService.getRecords).mockResolvedValue({
      count: 1,
      page: 1,
      page_size: 10,
      results: [row],
    });
    vi.mocked(pmScorecardService.getMeetingTotals).mockResolvedValue({
      shared: 5,
      notes: 2,
      open_actions: 8,
      escalations: 3,
    });
  });

  it("shows the totals and each meeting's signals and open actions", async () => {
    renderPage();
    const strip = await screen.findByRole("region", { name: "Shared meeting figures" });
    await waitFor(() => expect(within(strip).getByText("8")).toBeInTheDocument());
    expect(await screen.findByText("Arben Krasniqi")).toBeInTheDocument();
    expect(screen.getByText("W4")).toBeInTheDocument();
    expect(screen.getByText("1 flagged")).toBeInTheDocument();
    expect(pmScorecardService.getRecords).toHaveBeenCalledWith(
      expect.objectContaining({ type: "meeting" })
    );
  });

  it("puts the figures in the same card as the table", async () => {
    renderPage();
    const strip = await screen.findByRole("region", { name: "Shared meeting figures" });
    const table = await screen.findByRole("table");
    expect(table.closest(".rounded-xl")).toContainElement(strip);
  });

  it("opens a meeting from the Inspect label of a phone card", async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query === MOBILE_CARD_QUERY,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })) as never;
    try {
      renderPage();
      fireEvent.click(await screen.findByText("Inspect"));
      expect(await screen.findByRole("dialog")).toBeInTheDocument();
    } finally {
      window.matchMedia = original;
    }
  });

  it("opens on the Line Manager named in the address", async () => {
    renderPage("/pm/meetings?manager=3");
    await waitFor(() =>
      expect(pmScorecardService.getRecords).toHaveBeenCalledWith(
        expect.objectContaining({ line_manager_id: 3 })
      )
    );
  });

  it("asks the server for one kind of meeting", async () => {
    renderPage();
    await screen.findByText("Arben Krasniqi");
    fireEvent.click(screen.getByRole("button", { name: "Squad" }));
    await waitFor(() =>
      expect(pmScorecardService.getRecords).toHaveBeenLastCalledWith(
        expect.objectContaining({ subtype: "team_meeting", page: 1 })
      )
    );
  });

  it("searches on the server", async () => {
    renderPage();
    await screen.findByText("Arben Krasniqi");
    fireEvent.change(screen.getByPlaceholderText("Search meetings or people..."), {
      target: { value: "arben" },
    });
    await waitFor(() =>
      expect(pmScorecardService.getRecords).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "arben" })
      )
    );
  });

  it("exports exactly the filtered meetings to Excel", async () => {
    vi.mocked(pmScorecardService.exportRecords).mockRejectedValue(new Error("boom"));
    renderPage("/pm/meetings?manager=3");
    await screen.findByText("Arben Krasniqi");
    fireEvent.click(screen.getByRole("button", { name: "Squad" }));
    const button = screen.getByRole("button", { name: "Export Excel" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() =>
      expect(pmScorecardService.exportRecords).toHaveBeenCalledWith({
        type: "meeting",
        subtype: "team_meeting",
        line_manager_id: 3,
      })
    );
  });

  it("offers no export when nothing matches", async () => {
    vi.mocked(pmScorecardService.getRecords).mockResolvedValue({
      count: 0,
      page: 1,
      page_size: 10,
      results: [],
    });
    renderPage();
    await screen.findByText("Nothing has been shared with you yet");
    expect(screen.getByRole("button", { name: "Export Excel" })).toBeDisabled();
  });

  it("says so when the list cannot be loaded", async () => {
    vi.mocked(pmScorecardService.getRecords).mockRejectedValue(new Error("boom"));
    renderPage();
    expect(await screen.findByText(/could not be loaded/i)).toBeInTheDocument();
  });

  it("keeps the search and filters when the list cannot be loaded", async () => {
    vi.mocked(pmScorecardService.getRecords).mockRejectedValue(new Error("boom"));
    renderPage();
    await screen.findByText(/could not be loaded/i);
    expect(screen.getByPlaceholderText("Search meetings or people...")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Squad" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Filter by Line Manager" })).toBeInTheDocument();
  });
});

describe("PmMeetingsPage, what the list shows", () => {
  beforeEach(() => {
    vi.mocked(pmWorkspaceService.getLineManagers).mockResolvedValue({ results: [] } as never);
    vi.mocked(pmScorecardService.getRecords)
      .mockReset()
      .mockResolvedValue({
        count: 1,
        page: 1,
        page_size: 10,
        results: [row],
      });
    vi.mocked(pmScorecardService.getMeetingTotals).mockResolvedValue({
      shared: 5,
      notes: 2,
      open_actions: 8,
      escalations: 3,
    });
  });

  it("does not show the previous filter's rows while the next ones load", async () => {
    renderPage();
    expect(await screen.findByText("Arben Krasniqi")).toBeInTheDocument();
    vi.mocked(pmScorecardService.getRecords).mockReturnValue(new Promise(() => {}));
    fireEvent.click(screen.getByRole("button", { name: "Squad" }));
    await waitFor(() => expect(screen.queryByText("Arben Krasniqi")).toBeNull());
    expect(screen.getByText("Loading meetings...")).toBeInTheDocument();
    expect(screen.getByText("Figures count every meeting type.")).toBeInTheDocument();
  });

  it("opens the meeting an alert links to", async () => {
    vi.mocked(pmScorecardService.getRecordDetail).mockResolvedValue({
      ...row,
      title: "Linked 1-on-1",
      metadata: {},
    } as never);
    renderPage("/pm/meetings?meeting=1");
    expect(await screen.findByRole("dialog", { name: "Linked 1-on-1" })).toBeInTheDocument();
    expect(pmScorecardService.getRecordDetail).toHaveBeenCalledWith("meeting", 1);
  });

  it("says so when the linked meeting is no longer readable", async () => {
    vi.mocked(pmScorecardService.getRecordDetail).mockRejectedValue({ response: { status: 404 } });
    renderPage("/pm/meetings?meeting=9");
    expect(
      await screen.findByText("The meeting in that alert is not available to you.")
    ).toBeInTheDocument();
  });
});
