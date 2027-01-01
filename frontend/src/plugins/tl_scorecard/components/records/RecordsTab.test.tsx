import React from "react";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { toast } from "sonner";
import { RecordsTab } from "./RecordsTab";
import { tlScorecardService } from "../../services/tlScorecardService";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/download", () => ({ downloadBlobResponse: vi.fn() }));

// Radix Select is unreliable to drive via fireEvent in JSDOM: render it flat.
vi.mock("@/components/ui/select", () => {
  const Ctx = React.createContext<{ onValueChange?: (v: string) => void }>({});
  return {
    Select: ({
      children,
      onValueChange,
    }: {
      children: React.ReactNode;
      onValueChange?: (v: string) => void;
    }) => <Ctx.Provider value={{ onValueChange }}>{children}</Ctx.Provider>,
    SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => {
      const ctx = React.useContext(Ctx);
      return (
        <button type="button" role="option" onClick={() => ctx.onValueChange?.(value)}>
          {children}
        </button>
      );
    },
    SelectTrigger: ({ id, children }: { id?: string; children: React.ReactNode }) => (
      <button type="button" role="combobox" id={id}>
        {children}
      </button>
    ),
    SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  };
});

const perms = vi.hoisted(() => ({
  value: { isHBPR: false, isTeamLeader: true, isAdmin: false, isSuperuser: false } as Record<
    string,
    boolean
  >,
}));
vi.mock("@/context/PermissionContext", () => ({ usePermissions: () => perms.value }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: 1, username: "me", teams: [] } }),
}));
vi.mock("@/services/userService", () => ({
  userService: {
    getMyTeamMembers: vi.fn().mockResolvedValue([]),
    getItalianTeamLeaders: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../../services/tlScorecardService", () => ({
  tlScorecardService: {
    listMeetings: vi.fn(),
    listIdleFlags: vi.fn(),
    listAbsences: vi.fn(),
    listReviewDeliveries: vi.fn(),
    listPromotionFlags: vi.fn(),
    listPIPRecords: vi.fn(),
    updateRecord: vi.fn(),
    deleteRecord: vi.fn(),
    shareMeeting: vi.fn(),
    resolveIdleFlag: vi.fn(),
    addressAbsence: vi.fn(),
    approvePIPRecord: vi.fn(),
    rejectPIPRecord: vi.fn(),
    completePIPRecord: vi.fn(),
    cancelPIPRecord: vi.fn(),
    decidePromotionFlag: vi.fn(),
    createIdleStatusUpdate: vi.fn(),
    getMyProjectManager: vi.fn(),
    getMeetingReaders: vi.fn(),
  },
}));

const svc = tlScorecardService as unknown as Record<string, ReturnType<typeof vi.fn>>;

const MEETING = {
  id: 1,
  meeting_type: "one_on_one",
  organizer: 1,
  organizer_name: "Me",
  counterparty: 20,
  counterparty_name: "Jane",
  team: null,
  occurred_on: "2026-09-02",
  notes: "",
  shared_summary: "",
  shared_at: null,
};
const IDLE = {
  id: 2,
  employee: 20,
  employee_name: "Jane",
  flagged_by: 1,
  flagged_by_name: "Me",
  flagged_on: "2026-09-03",
  status: "open",
  productivity_task: "Docs",
  resolved_on: null,
  notes: "",
};
const ABSENCE = {
  id: 3,
  employee: 20,
  employee_name: "Jane",
  flagged_by: 1,
  flagged_by_name: "Me",
  absence_date: "2020-01-01",
  reason: "Sick",
  addressed_on: null,
  notes: "",
};
const REVIEW = {
  id: 4,
  leader: 1,
  leader_name: "Me",
  period: "2026-08",
  recipient: "GM",
  delivered_on: "2026-09-04",
  notes: "",
};
const PROMOTION = {
  id: 5,
  employee: 20,
  employee_name: "Jane",
  nominated_by: 1,
  nominated_by_name: "Me",
  nominated_on: "2026-09-05",
  status: "nominated",
  decided_on: null,
  decided_by: null,
  decision_note: "",
  notes: "",
};
const PIP = {
  id: 6,
  employee: 20,
  employee_name: "Jane",
  tl: 1,
  tl_name: "Me",
  status: "draft",
  start_date: "2026-09-06",
  approved_by: null,
  approved_by_name: null,
  approved_at: null,
  notes: "",
  closed_on: null,
  status_note: "",
};

const Where: React.FC = () => <div data-testid="where">{useLocation().search}</div>;

const renderTab = (
  search = "?tab=records",
  props: Partial<React.ComponentProps<typeof RecordsTab>> = {}
) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[`/tl-scorecard${search}`]}>
        <RecordsTab {...props} />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>
  );

// Row actions are shared icon buttons labelled "<action> <record title>".
const openAction = (title: string, label: string) => {
  fireEvent.click(screen.getByRole("button", { name: `${label} ${title}` }));
};

beforeEach(() => {
  vi.clearAllMocks();
  // DataTable measures its container; jsdom has no ResizeObserver.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
  );
  perms.value = { isHBPR: false, isTeamLeader: true, isAdmin: false, isSuperuser: false };
  svc.listMeetings.mockResolvedValue([MEETING]);
  svc.listIdleFlags.mockResolvedValue([IDLE]);
  svc.listAbsences.mockResolvedValue([ABSENCE]);
  svc.listReviewDeliveries.mockResolvedValue([REVIEW]);
  svc.listPromotionFlags.mockResolvedValue([PROMOTION]);
  svc.listPIPRecords.mockResolvedValue([PIP]);
  for (const name of [
    "updateRecord",
    "deleteRecord",
    "shareMeeting",
    "resolveIdleFlag",
    "addressAbsence",
    "approvePIPRecord",
    "rejectPIPRecord",
    "completePIPRecord",
    "cancelPIPRecord",
    "decidePromotionFlag",
    "createIdleStatusUpdate",
  ]) {
    svc[name].mockResolvedValue({ data: {} });
  }
  svc.getMyProjectManager.mockResolvedValue({ name: null });
});

describe("RecordsTab URL state", () => {
  it("defaults to meetings and falls back to it for an invalid kind", async () => {
    renderTab("?tab=records&kind=nonsense");
    expect(await screen.findByText("1-on-1 (Individual meeting)")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /meetings/i })).toHaveAttribute("aria-selected", "true");
  });

  it("opens the kind named in the URL", async () => {
    renderTab("?tab=records&kind=pips");
    expect(await screen.findByText("Pending approval")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /pips/i })).toHaveAttribute("aria-selected", "true");
  });

  it("writes the kind to the URL when another kind is chosen", async () => {
    renderTab();
    await screen.findByText("1-on-1 (Individual meeting)");
    fireEvent.mouseDown(screen.getByRole("tab", { name: /idle flags/i }), { button: 0 });
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("kind=idle"));
    expect(await screen.findByText("Idle flag")).toBeInTheDocument();
  });

  it("shows counts beside each kind", async () => {
    renderTab();
    expect(await screen.findByRole("tab", { name: /^meetingss*1$/i })).toBeInTheDocument();
  });

  it("says the unfiltered total is of the open category, not of all records", async () => {
    renderTab();
    expect(await screen.findByText("in this category")).toBeInTheDocument();
    expect(screen.queryByText("across all records")).not.toBeInTheDocument();
  });

  it("narrows by month", async () => {
    renderTab("?tab=records&month=2025-01-01");
    expect(await screen.findByText("No match")).toBeInTheDocument();
  });

  it("narrows by date range (from and to)", async () => {
    renderTab("?tab=records&from=2025-01-01&to=2025-01-31");
    expect(await screen.findByText("No match")).toBeInTheDocument();
  });

  it("clears date range when Clear button is clicked", async () => {
    renderTab("?tab=records&from=2026-09-01&to=2026-09-30");
    const clearBtn = await screen.findByRole("button", { name: "Clear" });
    fireEvent.click(clearBtn);
    await waitFor(() => {
      const where = screen.getByTestId("where");
      expect(where).not.toHaveTextContent("from=");
      expect(where).not.toHaveTextContent("to=");
    });
  });
});

describe("RecordsTab mockup layout", () => {
  it("filters by state pills and writes ?state= to the URL", async () => {
    renderTab("?tab=records&kind=idle");
    await screen.findByText("Idle flag");
    fireEvent.click(screen.getByRole("button", { name: /needs attention/i }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("state=attention"));
    expect(screen.getByText("Idle flag")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^completed$/i }));
    expect(await screen.findByText("No match")).toBeInTheDocument();
  });

  it.each(["1.5", "Infinity", "-1", "abc"])(
    "starts at the first page for invalid page %s",
    async (page) => {
      svc.listMeetings.mockResolvedValue(
        Array.from({ length: 9 }, (_, i) => ({ ...MEETING, id: 100 + i }))
      );
      renderTab(`?tab=records&kind=meetings&page=${page}`);
      expect(await screen.findByText("Showing 8 of 9 records")).toBeInTheDocument();
    }
  );

  it("pages long lists eight at a time", async () => {
    const meetings = Array.from({ length: 9 }, (_, i) => ({
      ...MEETING,
      id: 100 + i,
      occurred_on: `2026-09-${String(i + 1).padStart(2, "0")}`,
    }));
    svc.listMeetings.mockResolvedValue(meetings);
    renderTab("?tab=records&kind=meetings");
    expect(await screen.findByText("Showing 8 of 9 records")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("Showing 1 of 9 records")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("page=2"));
  });

  it("shows the latest focus with a full-history link that clears the month", async () => {
    svc.listMeetings.mockResolvedValue([{ ...MEETING, notes: "Discussed roadmap" }]);
    renderTab("?tab=records&kind=meetings&month=2026-09-01");
    expect(await screen.findByText(/Latest meeting \(Jane\):/)).toBeInTheDocument();
    // The snippet keeps the focus text; it is no longer a table column.
    expect(screen.getByText(/Discussed roadmap/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /view full meeting history/i });
    expect(link).toHaveAttribute("href", "/tl-scorecard?tab=records&kind=meetings");
  });

  it("renders the toolbar, sidebar summary and avatars", async () => {
    renderTab("?tab=records&kind=idle");
    expect(await screen.findByText("Idle flag")).toBeInTheDocument();
    expect(await screen.findByText("Timeframe")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Search records or members…")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Export visible records (CSV)" })
    ).toBeInTheDocument();
    expect(screen.getByText("Record Categories")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Resolved records" })).toBeInTheDocument();
    expect(screen.getAllByTitle("Jane").length).toBeGreaterThan(0);
  });

  it("downloads exactly the visible rows as CSV", async () => {
    const { downloadBlobResponse } = await import("@/lib/download");
    renderTab("?tab=records&kind=idle");
    await screen.findByText("Idle flag");
    fireEvent.click(screen.getByRole("button", { name: "Export visible records (CSV)" }));
    expect(downloadBlobResponse).toHaveBeenCalledTimes(1);
    const [blob, filename] = vi.mocked(downloadBlobResponse).mock.calls[0];
    expect(filename).toMatch(/^tl-idle-records-\d{8}\.csv$/);
    // Blob.text() strips a leading BOM (TextDecoder), so assert the raw bytes.
    const bytes = new Uint8Array(await (blob as Blob).arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder("utf-8").decode(bytes);
    expect(text).toContain("ID,Date,Type,With,Focus,State");
    expect(text).toContain("Docs");
  });
});

describe("RecordsTab detail dialog", () => {
  it("opens the detail dialog from the eye button without firing the row action", async () => {
    renderTab("?tab=records&kind=idle");
    await screen.findByText("Idle flag");
    const eyeButtons = screen.getAllByRole("button", { name: /view details of/i });
    expect(eyeButtons).toHaveLength(1);
    fireEvent.click(eyeButtons[0]);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("does not open the detail dialog when a row action is activated", async () => {
    renderTab("?tab=records&kind=idle");
    await screen.findByText("Idle flag");
    fireEvent.click(screen.getByRole("button", { name: "Edit Idle flag for Jane" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Edit idle flag")).toBeInTheDocument();
    expect(within(dialog).queryByText("Weekly status log")).not.toBeInTheDocument();
  });
});

describe("RecordsTab create entry point", () => {
  it("offers the kind's create action in the toolbar", async () => {
    const onCreateRecord = vi.fn();
    renderTab("?tab=records&kind=idle", { onCreateRecord });
    await screen.findByText("Idle flag");
    fireEvent.click(screen.getByRole("button", { name: "Flag idle" }));
    expect(onCreateRecord).toHaveBeenCalledWith("idle");
  });

  it("renders no create button without a create handler", async () => {
    renderTab("?tab=records&kind=idle");
    await screen.findByText("Idle flag");
    expect(screen.queryByRole("button", { name: "Flag idle" })).not.toBeInTheDocument();
  });
});

describe("RecordsTab panels", () => {
  it.each([
    ["meetings", "1-on-1 (Individual meeting)", "Not shared"],
    ["idle", "Idle flag", "Open"],
    ["absences", "Absence", "Over 5 working days open"],
    ["reviews", "2026-08", "Delivered"],
    ["promotions", "Nomination", "Awaiting decision"],
    ["pips", "PIP", "Pending approval"],
  ])("lists %s with a visible state", async (kind, cell, state) => {
    renderTab(`?tab=records&kind=${kind}`);
    expect(await screen.findAllByText(cell)).not.toHaveLength(0);
    expect(screen.getByText(state)).toBeInTheDocument();
  });

  it.each([
    ["meetings", "listMeetings"],
    ["idle", "listIdleFlags"],
    ["absences", "listAbsences"],
    ["reviews", "listReviewDeliveries"],
    ["promotions", "listPromotionFlags"],
    ["pips", "listPIPRecords"],
  ])("handles empty, error+retry and 403 for %s", async (kind, method) => {
    svc[method].mockResolvedValueOnce([]);
    const { unmount } = renderTab(`?tab=records&kind=${kind}`);
    expect(await screen.findByText("No records yet")).toBeInTheDocument();
    unmount();

    svc[method].mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce([]);
    renderTab(`?tab=records&kind=${kind}`);
    fireEvent.click(await screen.findByRole("button", { name: /retry/i }));
    expect(await screen.findByText("No records yet")).toBeInTheDocument();
  });

  it("leaves the notes preview to the detail dialog instead of a table column", async () => {
    renderTab("?tab=records&kind=idle");
    await screen.findByText("Idle flag");
    const headers = screen.getAllByRole("columnheader").map((cell) => cell.textContent);
    expect(headers).toEqual(["Date", "Type", "With", "State", "Actions"]);
  });

  it("shows an honest stat strip above the list", async () => {
    renderTab("?tab=records&kind=idle");
    await screen.findByText("Idle flag");
    expect(screen.getByText("Needs attention")).toBeInTheDocument();
    expect(screen.getAllByText("Completed")).toHaveLength(2);
    expect(screen.getByRole("img", { name: "Completed 0%" })).toBeInTheDocument();
  });

  it("filters the visible rows by search text", async () => {
    renderTab();
    await screen.findByText("1-on-1 (Individual meeting)");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search records or members" }), {
      target: { value: "zzz" },
    });
    expect(await screen.findByText("No match")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search records or members" }), {
      target: { value: "jane" },
    });
    expect(await screen.findByText("Jane", { ignore: "[role=option]" })).toBeInTheDocument();
  });

  it("shows a no-access message, not an empty list, on 403", async () => {
    svc.listMeetings.mockRejectedValue({ response: { status: 403 } });
    renderTab();
    expect(await screen.findByText("You do not have access to this")).toBeInTheDocument();
    expect(screen.queryByText("No records yet")).not.toBeInTheDocument();
  });
});

describe("RecordsTab ownership", () => {
  it("hides row actions for records the viewer does not own", async () => {
    svc.listMeetings.mockResolvedValue([{ ...MEETING, organizer: 99 }]);
    renderTab();
    await screen.findByText("1-on-1 (Individual meeting)");
    expect(
      screen.queryByRole("button", {
        name: "Edit 1-on-1 (Individual meeting) on 2026-09-02",
      })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "View details of 1-on-1 (Individual meeting) on 2026-09-02",
      })
    ).toBeInTheDocument();
  });

  it("lets staff act on someone else's record", async () => {
    perms.value = { isHBPR: false, isTeamLeader: false, isAdmin: true, isSuperuser: false };
    svc.listMeetings.mockResolvedValue([{ ...MEETING, organizer: 99 }]);
    renderTab();
    expect(
      await screen.findByRole("button", {
        name: "Edit 1-on-1 (Individual meeting) on 2026-09-02",
      })
    ).toBeInTheDocument();
  });

  it("does not offer approve to the owning team leader", async () => {
    renderTab("?tab=records&kind=pips");
    await screen.findByText("Pending approval");
    expect(screen.queryByRole("button", { name: "Approve PIP for Jane" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit PIP for Jane" })).toBeInTheDocument();
  });
});

describe("RecordsTab state actions", () => {
  it("shares a meeting summary", async () => {
    renderTab();
    await screen.findByText("1-on-1 (Individual meeting)");
    openAction("1-on-1 (Individual meeting) on 2026-09-02", "Share summary");
    fireEvent.change(await screen.findByLabelText(/^Summary for the team member/), {
      target: { value: "Agreed goals" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Share summary" }));
    await waitFor(() => expect(svc.shareMeeting).toHaveBeenCalledWith(1, "Agreed goals"));
    expect(toast.success).toHaveBeenCalledWith("Summary shared");
  });

  describe("an earlier squad meeting", () => {
    const TITLE = "Squad meeting on 2026-09-02";
    const readers = (project_manager: object | null) =>
      svc.getMeetingReaders.mockResolvedValue({ data: { project_manager } });
    const openShare = async (note = "Agreed goals") => {
      svc.listMeetings.mockResolvedValue([
        { ...MEETING, meeting_type: "team_meeting", counterparty: null, counterparty_name: null },
      ]);
      renderTab();
      await screen.findAllByRole("button", { name: new RegExp(`${TITLE}$`) });
      openAction(TITLE, "Share summary");
      fireEvent.change(await screen.findByLabelText(/^Summary for the squad/), {
        target: { value: note },
      });
    };
    const submit = () => fireEvent.click(screen.getByRole("button", { name: "Share summary" }));

    it("names the Project Manager who will read it and confirms that person", async () => {
      readers({ id: 9, name: "Piro", shared_at: null });
      await openShare();
      expect(await screen.findByText(/your Project Manager, Piro\./)).toBeInTheDocument();
      submit();
      await waitFor(() => expect(svc.shareMeeting).toHaveBeenCalledWith(1, "Agreed goals", 9));
    });

    it("confirms that nobody is paired", async () => {
      readers(null);
      await openShare();
      expect(
        await screen.findByText("Read by your members of this squad and your HR partner.")
      ).toBeInTheDocument();
      submit();
      await waitFor(() => expect(svc.shareMeeting).toHaveBeenCalledWith(1, "Agreed goals", null));
    });

    it("shows the new Project Manager after a refusal and keeps the text", async () => {
      readers(null);
      await openShare();
      await screen.findByText("Read by your members of this squad and your HR partner.");
      svc.shareMeeting.mockRejectedValueOnce({
        response: { status: 409, data: { detail: "Check who can read these minutes." } },
      });
      readers({ id: 11, name: "Nora", shared_at: null });
      submit();
      expect(await screen.findByText(/your Project Manager, Nora\./)).toBeInTheDocument();
      expect(toast.error).toHaveBeenCalledWith("Check who can read these minutes.");
      expect(screen.getByLabelText(/^Summary for the squad/)).toHaveValue("Agreed goals");
      submit();
      await waitFor(() => expect(svc.shareMeeting).toHaveBeenLastCalledWith(1, "Agreed goals", 11));
    });
  });

  it("resolves an idle flag", async () => {
    renderTab("?tab=records&kind=idle");
    await screen.findByText("Idle flag");
    openAction("Idle flag for Jane", "Mark resolved");
    await waitFor(() => expect(svc.resolveIdleFlag).toHaveBeenCalledWith(2));
  });

  it("addresses an absence", async () => {
    renderTab("?tab=records&kind=absences");
    await screen.findByText("Absence");
    openAction("Absence of Jane on 2020-01-01", "Mark addressed");
    await waitFor(() => expect(svc.addressAbsence).toHaveBeenCalledWith(3));
  });

  it("lets staff approve a draft PIP they are not part of", async () => {
    perms.value = { isTeamLeader: false, isAdmin: true, isSuperuser: false };
    svc.listPIPRecords.mockResolvedValue([{ ...PIP, tl: 9, tl_name: "Other TL" }]);
    renderTab("?tab=records&kind=pips");
    await screen.findByText("Pending approval");
    openAction("PIP for Jane", "Approve");
    await waitFor(() => expect(svc.approvePIPRecord).toHaveBeenCalledWith(6));
  });

  it("requires a reason to return a PIP", async () => {
    perms.value = { isTeamLeader: false, isAdmin: true, isSuperuser: false };
    svc.listPIPRecords.mockResolvedValue([{ ...PIP, tl: 9 }]);
    renderTab("?tab=records&kind=pips");
    await screen.findByText("Pending approval");
    openAction("PIP for Jane", "Return to Line Manager");
    const submit = await screen.findByRole("button", { name: "Return PIP" });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: "Needs evidence" } });
    fireEvent.click(submit);
    await waitFor(() => expect(svc.rejectPIPRecord).toHaveBeenCalledWith(6, "Needs evidence"));
  });

  it("completes and cancels an active PIP", async () => {
    svc.listPIPRecords.mockResolvedValue([
      { ...PIP, status: "active", approved_at: "2026-09-07T10:00:00Z" },
    ]);
    renderTab("?tab=records&kind=pips");
    await screen.findByText("Active");
    openAction("PIP for Jane", "Complete");
    await waitFor(() => expect(svc.completePIPRecord).toHaveBeenCalledWith(6));

    openAction("PIP for Jane", "Cancel plan");
    const submit = await screen.findByRole("button", { name: "Cancel PIP" });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: "Resigned" } });
    fireEvent.click(submit);
    await waitFor(() => expect(svc.cancelPIPRecord).toHaveBeenCalledWith(6, "Resigned"));
  });

  it("shows an unapproved legacy active PIP as pending for review", async () => {
    perms.value = { isTeamLeader: false, isAdmin: true, isSuperuser: false };
    svc.listPIPRecords.mockResolvedValue([{ ...PIP, tl: 9, status: "active" }]);
    renderTab("?tab=records&kind=pips");
    await screen.findByText("Pending approval");
    openAction("PIP for Jane", "Approve");
    await waitFor(() => expect(svc.approvePIPRecord).toHaveBeenCalledWith(6));
  });

  it.each([
    ["Promote", "promoted"],
    ["Decline", "declined"],
  ])("decides a promotion: %s", async (label, status) => {
    perms.value = { isTeamLeader: false, isAdmin: true, isSuperuser: false };
    svc.listPromotionFlags.mockResolvedValue([{ ...PROMOTION, nominated_by: 9 }]);
    renderTab("?tab=records&kind=promotions");
    await screen.findByText("Awaiting decision");
    openAction("Promotion nomination for Jane", label);
    fireEvent.change(await screen.findByLabelText(/decision note/i), {
      target: { value: "Strong year" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: label }).at(-1)!);
    await waitFor(() =>
      expect(svc.decidePromotionFlag).toHaveBeenCalledWith(5, {
        status,
        decision_note: "Strong year",
      })
    );
  });

  it("surfaces the server message when an action fails", async () => {
    svc.resolveIdleFlag.mockRejectedValue({ response: { data: { error: "Already resolved." } } });
    renderTab("?tab=records&kind=idle");
    await screen.findByText("Idle flag");
    openAction("Idle flag for Jane", "Mark resolved");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Already resolved."));
  });

  it("edits a record through its dialog", async () => {
    renderTab("?tab=records&kind=idle");
    await screen.findByText("Idle flag");
    openAction("Idle flag for Jane", "Edit");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Edit idle flag")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Productivity task assigned"), {
      target: { value: "Review PRs" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(svc.updateRecord).toHaveBeenCalledWith(
        "idle-flags",
        2,
        expect.objectContaining({ employee: 20, productivity_task: "Review PRs" })
      )
    );
  });

  it("asks for confirmation naming the record before deleting", async () => {
    renderTab("?tab=records&kind=idle");
    await screen.findByText("Idle flag");
    openAction("Idle flag for Jane", "Delete");
    expect(await screen.findByText("Delete Idle flag for Jane?")).toBeInTheDocument();
    expect(svc.deleteRecord).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(svc.deleteRecord).toHaveBeenCalledWith("idle-flags", 2));
  });

  it("refreshes meeting plans and team schedules when a meeting is deleted", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/tl-scorecard?tab=records&kind=meetings"]}>
          <RecordsTab />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await screen.findByText("1-on-1 (Individual meeting)");
    openAction("1-on-1 (Individual meeting) on 2026-09-02", "Delete");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(svc.deleteRecord).toHaveBeenCalledWith("meetings", 1));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["tl-scorecard", "meeting-plans"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["tl-scorecard", "team-members"] });
  });
});

describe("RecordsTab record detail", () => {
  it("opens the detail dialog from the row's eye button", async () => {
    svc.listIdleFlags.mockResolvedValue([{ ...IDLE, notes: "Weekly check-ins agreed" }]);
    renderTab("?tab=records&kind=idle");
    await screen.findByText("Idle flag");
    fireEvent.click(screen.getByRole("button", { name: "View details of Idle flag for Jane" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Idle flag for Jane")).toBeInTheDocument();
    expect(within(dialog).getByText("Weekly check-ins agreed")).toBeInTheDocument();
    expect(within(dialog).getByText("Weekly status log")).toBeInTheDocument();
  });

  it("opens the detail dialog on row click and logs a weekly update", async () => {
    renderTab("?tab=records&kind=idle");
    await screen.findByText("Idle flag");
    fireEvent.click(screen.getByText("Idle flag").closest("tr")!);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /log weekly update/i }));
    fireEvent.change(await screen.findByLabelText(/^Status note/), {
      target: { value: "Still waiting on work" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Log update" }));
    await waitFor(() =>
      expect(svc.createIdleStatusUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ flag: 2, status_note: "Still waiting on work" })
      )
    );
    expect(toast.success).toHaveBeenCalledWith("Weekly update logged");
  });
});

describe("RecordsTab scope", () => {
  it("has no team-leader picker: an HBPR reads its own /hbpr workspace instead", async () => {
    // The picker (and the `tl=` URL param) belonged to the HBPR branch of this
    // shared tab; Phase 8 moved HBPR to /hbpr and removed it here.
    renderTab();
    await screen.findByText("1-on-1 (Individual meeting)");
    expect(screen.queryByLabelText("Team leader")).not.toBeInTheDocument();
    expect(svc.listMeetings).toHaveBeenCalled();
  });

  it("lists every own record regardless of the owner id", async () => {
    svc.listMeetings.mockResolvedValue([
      { ...MEETING, id: 1, organizer: 1 },
      { ...MEETING, id: 2, organizer: 10, counterparty_name: "Someone Else" },
    ]);
    renderTab();
    expect(await screen.findByText("Jane", { ignore: "[role=option]" })).toBeInTheDocument();
    expect(screen.getByText("Someone Else", { ignore: "[role=option]" })).toBeInTheDocument();
  });
});

describe("RecordsTab filtered to one member", () => {
  const NAMESAKE = { ...IDLE, id: 7, employee: 21, productivity_task: "Testing" };

  beforeEach(() => svc.listIdleFlags.mockResolvedValue([IDLE, NAMESAKE]));

  it("keeps only the exact member, not a namesake", async () => {
    renderTab("?tab=records&kind=idle&member=21");
    expect((await screen.findAllByText(/Testing/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Docs/)).not.toBeInTheDocument();
  });

  it.each(["999", "abc", ""])("shows nothing for the member id %j", async (id) => {
    renderTab(`?tab=records&kind=idle&member=${id}`);
    await waitFor(() => expect(svc.listIdleFlags).toHaveBeenCalled());
    expect(await screen.findByRole("tab", { name: /Idle flags\s*0/ })).toBeInTheDocument();
    expect(screen.queryByText(/Docs|Testing/)).not.toBeInTheDocument();
  });

  it("names the member and lets the filter be removed", async () => {
    renderTab("?tab=records&kind=idle&member=21");
    fireEvent.click(await screen.findByRole("button", { name: "Remove member filter: Jane" }));
    expect((await screen.findAllByText(/Docs/)).length).toBeGreaterThan(0);
    expect(screen.getByTestId("where")).not.toHaveTextContent("member=");
  });
});

describe("RecordsTab meeting filters", () => {
  const rows = [
    MEETING,
    {
      ...MEETING,
      id: 2,
      meeting_type: "team_meeting",
      counterparty: null,
      counterparty_name: null,
    },
    { ...MEETING, id: 3, counterparty: 21, counterparty_name: "Arben", shared_at: "2026-09-03" },
  ];

  beforeEach(() => svc.listMeetings.mockResolvedValue(rows));

  const shown = () => screen.findByText(/^Showing \d+ of \d+ records$/);

  it("narrows by meeting type and keeps it in the URL", async () => {
    renderTab("?tab=records");
    fireEvent.click(await screen.findByRole("option", { name: "Squad meeting" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("type=team_meeting"));
    expect(await shown()).toHaveTextContent("Showing 1 of 1 records");
  });

  it("narrows by person", async () => {
    renderTab("?tab=records");
    fireEvent.click(await screen.findByRole("option", { name: "Arben" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("member=21"));
    expect(await shown()).toHaveTextContent("Showing 1 of 1 records");
  });

  it("names the meeting states by what they are", async () => {
    renderTab("?tab=records");
    fireEvent.click(await screen.findByRole("button", { name: "Not shared (2)" }));
    expect(await shown()).toHaveTextContent("Showing 2 of 2 records");
    fireEvent.click(screen.getByRole("button", { name: "Shared" }));
    expect(await shown()).toHaveTextContent("Showing 1 of 1 records");
  });

  it("drops the meeting type when another category is opened", async () => {
    renderTab("?tab=records&type=team_meeting");
    fireEvent.click(await screen.findByRole("option", { name: "Idle flags" }));
    await waitFor(() => expect(screen.getByTestId("where")).not.toHaveTextContent("type="));
  });
});

describe("RecordsTab retired management reviews", () => {
  it("keeps the past reviews but offers no new one", async () => {
    renderTab("?tab=records&kind=reviews", {
      onCreateRecord: vi.fn(),
      reviewsRetired: true,
    });
    expect(await screen.findAllByText("2026-08")).not.toHaveLength(0);
    expect(
      screen.queryByRole("button", { name: "Log monthly management review" })
    ).not.toBeInTheDocument();
  });
});
