import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { BrowserRouter, Link, MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UserAvatar } from "@/components/calendar/UserAvatar";
import api from "@/lib/api";
import { exportService } from "@/services/exportService";
import { toast } from "sonner";
import { useLogout } from "@/hooks/useLogout";
import { clearSessionDrafts } from "@/lib/sessionDrafts";
import { meetingsService } from "../../services/meetingsService";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { ActionItem, ConfidentialBlock, LiveMeeting } from "../../types/meetings";
import { avatarSeed } from "../avatarSeed";
import { copyMinutes } from "./copyMinutes";
import { MeetingEditor } from "./MeetingEditor";
import { meetingKey } from "./meetingMeta";
import { actionItem, oneOnOne, squad } from "./testMeetings";

vi.mock("./copyMinutes", () => ({ copyMinutes: vi.fn() }));
vi.mock("@/lib/download", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/download")>()),
  downloadBlobResponse: vi.fn(),
}));
vi.mock("@/services/exportService", () => ({ exportService: { renderPdf: vi.fn() } }));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, default: { get: vi.fn() } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const auth = vi.hoisted(() => ({
  user: { id: 1, username: "lira", full_name: "" },
  requestLogout: (_after: () => void) => {},
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
const drawn = vi.hoisted(() => ({ names: [] as string[] }));
vi.mock("@/components/ui/SegmentedSwitch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui/SegmentedSwitch")>();
  return {
    SegmentedSwitch: (props: React.ComponentProps<typeof actual.SegmentedSwitch>) => {
      drawn.names.push(props.ariaLabel);
      return <actual.SegmentedSwitch {...props} />;
    },
  };
});
vi.mock("../../services/tlScorecardService", () => ({
  listAllPages: vi.fn(),
  tlScorecardService: {
    getMeetingReaders: vi.fn(),
    shareMeetingWith: vi.fn(),
    stopSharingMeeting: vi.fn(),
    listMeetingPlans: vi.fn(),
  },
}));

const refusal = (status: number, data: object) => ({ response: { status, data } });
const EMPTY: ConfidentialBlock = {
  attrition_risk: "",
  key_signals: "",
  escalation_needed: false,
  escalation_topic: "",
  escalation_date: null,
  revision: 0,
};

let row: LiveMeeting;
let secret: ConfidentialBlock;
const spies = () => ({
  save: vi.mocked(meetingsService.save),
  share: vi.mocked(meetingsService.share),
});

/** A small server: it answers like the API and keeps what it was sent. */
const serve = (first: LiveMeeting) => {
  row = first;
  secret = EMPTY;
  const items = (next: ActionItem[]) => (row = { ...row, action_items: next } as LiveMeeting);
  const change = (id: number, extra: Partial<ActionItem>) => {
    const now = row.action_items.find((item) => item.id === id)!;
    const next = { ...now, ...extra, revision: now.revision + 1 };
    items(row.action_items.map((item) => (item.id === id ? next : item)));
    return next;
  };
  vi.spyOn(meetingsService, "get").mockImplementation(async () => row);
  vi.spyOn(meetingsService, "save").mockImplementation(async (_id, { revision, ...body }) => {
    const { attendance = [], ...rest } = body;
    const known = [...row.attendees, ...row.guests];
    const people = known.flatMap((person) => {
      const sent = attendance.find(({ user }) => user === person.user);
      const now = row.attendees.find(({ user }) => user === person.user);
      if (!sent && !now) return [];
      return [{ attended: null, absence_reason: "" as const, ...person, ...now, ...sent }];
    });
    row = {
      ...row,
      ...rest,
      attendees: people.filter(
        (person, index) => people.findIndex(({ user }) => user === person.user) === index
      ),
      sections: { ...row.sections, ...body.sections },
      details: { ...row.details, ...body.details },
      revision: revision + 1,
    } as LiveMeeting;
    return row;
  });
  vi.spyOn(meetingsService, "share").mockImplementation(async () => {
    const now = "2026-12-08T10:00:00Z";
    row = { ...row, shared_at: now, first_shared_at: now };
    return row;
  });
  vi.spyOn(meetingsService, "discard").mockResolvedValue();
  vi.spyOn(meetingsService, "getConfidential").mockImplementation(async () => secret);
  vi.spyOn(meetingsService, "saveConfidential").mockImplementation(
    async (_id, { revision, ...body }) => (secret = { ...secret, ...body, revision: revision + 1 })
  );
  vi.spyOn(meetingsService, "createItem").mockImplementation(async ({ text }) => {
    const next = actionItem({ id: 50 + row.action_items.length, text });
    items([...row.action_items, next]);
    return next;
  });
  vi.spyOn(meetingsService, "updateItem").mockImplementation(
    async (id, { revision: _r, ...body }) => change(id, body as Partial<ActionItem>)
  );
  vi.spyOn(meetingsService, "closeItem").mockImplementation(async (id) =>
    change(id, { status: "closed", closed_in: 7 })
  );
  vi.spyOn(meetingsService, "reopenItem").mockImplementation(async (id) =>
    change(id, { status: "open", closed_in: null })
  );
  vi.spyOn(meetingsService, "deleteItem").mockImplementation(async (id) => {
    items(row.action_items.filter((item) => item.id !== id));
  });
};

const Page: React.FC = () => {
  const { data } = useQuery({ queryKey: meetingKey(7), queryFn: () => meetingsService.get(7) });
  return data ? <MeetingEditor meeting={data} /> : null;
};

const openWithClient = async (first: LiveMeeting) => {
  serve(first);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/tl-scorecard/meetings/7"]}>
        <Link to="/elsewhere">Elsewhere</Link>
        <Routes>
          <Route path="/tl-scorecard/meetings/:id" element={<Page />} />
          <Route path="*" element={<p>Another page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  await screen.findByRole("heading", { level: 1 });
  return client;
};
const open = async (first: LiveMeeting) => {
  await openWithClient(first);
  return user;
};
/** What a person does, with the events the page listens to. */
const user = {
  tab: async () => act(async () => (document.activeElement as HTMLElement | null)?.blur()),
  click: async (element: HTMLElement) => {
    await act(async () => element.focus()); // leaves the field that had the focus
    await act(async () => void fireEvent.click(element));
  },
  type: async (element: HTMLElement, words: string) => {
    await act(async () => element.focus());
    const text = words.replace("{Enter}", "");
    const before = (element as HTMLTextAreaElement).value;
    await act(async () => void fireEvent.change(element, { target: { value: before + text } }));
    if (words !== text) await act(async () => void fireEvent.keyDown(element, { key: "Enter" }));
  },
};
const box = (name: RegExp) => screen.getByRole("textbox", { name });
const shareButton = (name = /^share with/i) => screen.getAllByRole("button", { name })[0];

/** Buttons that leave the way the command palette, the search, the menus and an alert do. */
const Exits: React.FC = () => {
  const navigate = useNavigate();
  const logOut = useLogout();
  return (
    <>
      <button onClick={() => void navigate("/elsewhere")}>Go by code</button>
      <button onClick={() => void navigate("/elsewhere", { replace: true })}>
        Replace by code
      </button>
      <button onClick={() => void navigate("/tl-scorecard/meetings/7")}>To the meeting</button>
      <button onClick={logOut}>Log out</button>
    </>
  );
};

/** The router of the app, with a page before and after the meeting in the history. */
const openInBrowser = async (first: LiveMeeting) => {
  serve(first);
  window.history.pushState(null, "", "/before");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <Exits />
        <Routes>
          <Route path="/tl-scorecard/meetings/:id" element={<Page />} />
          <Route path="*" element={<p>Another page</p>} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
  await user.click(screen.getByRole("button", { name: "To the meeting" }));
  await screen.findByRole("heading", { level: 1 });
  return user;
};
const goBack = async () => {
  await act(async () => {
    window.history.back();
    await new Promise((done) => setTimeout(done, 50));
  });
};
const leaveQuestion = () => screen.findByRole("dialog", { name: /leave without saving/i });

/** A request the test answers itself. */
const held = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

beforeEach(() => {
  auth.requestLogout = (after) => {
    clearSessionDrafts();
    after();
  };
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  vi.mocked(tlScorecardService.getMeetingReaders).mockResolvedValue({
    data: { project_manager: { id: 9, name: "Piro", shared_at: null } },
  } as never);
  vi.mocked(tlScorecardService.listMeetingPlans).mockResolvedValue({ data: [] } as never);
});

describe("one-on-one", () => {
  it("starts with nothing chosen, and a second click clears a choice", async () => {
    const user = await open(oneOnOne());
    expect(screen.getAllByRole("button", { pressed: false }).length).toBeGreaterThan(15);
    expect(screen.queryByRole("button", { pressed: true })).toBeNull();
    const workload = screen.getByRole("group", { name: /^workload/i });
    await user.click(within(workload).getByRole("button", { name: "5" }));
    await waitFor(() => expect(spies().save).toHaveBeenCalled());
    expect(spies().save.mock.lastCall![1].details).toEqual({ pulse_workload: 5 });
    await user.click(within(workload).getByRole("button", { name: "5" }));
    await waitFor(() =>
      expect(spies().save.mock.lastCall![1].details).toEqual({ pulse_workload: null })
    );
    expect(screen.getByText(/5 = too much/i)).toBeInTheDocument();
  });

  it("writes one point per line and ties the limit to the box", async () => {
    const user = await open(oneOnOne());
    const area = box(/^workload/i);
    await user.type(area, "- One\n• Two");
    await user.tab();
    await waitFor(() =>
      expect(spies().save.mock.lastCall?.[1].sections).toEqual({ workload: ["One", "Two"] })
    );
    fireEvent.change(area, { target: { value: "x\n".repeat(13) } });
    expect(area).toHaveAccessibleDescription(/at most 12 points/i);
    expect(area).toBeInvalid();
  });

  it("shows the questions of the month of the meeting", async () => {
    await open(oneOnOne());
    expect(screen.getByText("Core question?")).toBeInTheDocument();
    expect(screen.getByText("Even question?")).toBeInTheDocument();
    expect(screen.queryByText("Odd question?")).toBeNull();
  });

  it("shares only after everything typed is saved", async () => {
    const user = await open(oneOnOne());
    await user.type(box(/^workload/i), "Last words");
    await user.type(box(/new action/i), "Call the client");
    await user.click(shareButton());
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: /^share with/i })
    );
    await waitFor(() => expect(spies().share).toHaveBeenCalledWith(7, 1));
    // The share button is disabled now, so the keyboard goes to the name of the meeting.
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());
    expect(row.sections.workload).toEqual(["Last words"]);
    expect(row.action_items.map((item) => item.text)).toEqual(["Call the client"]);
    expect((await screen.findAllByText("Shared on time")).length).toBeGreaterThan(0);
  });

  it("does not share when something could not be saved", async () => {
    const user = await open(oneOnOne());
    spies().save.mockRejectedValue(refusal(400, { sections: ["Refused"] }));
    await user.type(box(/^workload/i), "Text");
    await user.click(shareButton());
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /^share with/i }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/not saved/i);
    expect(spies().share).not.toHaveBeenCalled();
  });

  it("keeps private notes out of the browser storage and warns before they are lost", async () => {
    const user = await open(oneOnOne());
    vi.mocked(meetingsService.saveConfidential).mockRejectedValue(new Error("offline"));
    await user.type(await screen.findByRole("textbox", { name: /key signals/i }), "SECRET-MARK");
    await user.type(box(/^workload/i), "Public words");
    expect(JSON.stringify({ ...sessionStorage })).toContain("Public words");
    expect(JSON.stringify([{ ...sessionStorage }, { ...localStorage }])).not.toContain("SECRET");
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);

    await user.click(screen.getByRole("link", { name: "Elsewhere" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(/not saved/i);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Another page")).toBeNull();
    await user.click(screen.getByRole("link", { name: "Elsewhere" }));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: /leave/i })
    );
    expect(await screen.findByText("Another page")).toBeInTheDocument();
  });

  it("saves private notes on the way out without a question", async () => {
    const user = await open(oneOnOne());
    await user.type(await screen.findByRole("textbox", { name: /key signals/i }), "Quiet");
    await user.click(screen.getByRole("link", { name: "Elsewhere" }));
    expect(await screen.findByText("Another page")).toBeInTheDocument();
    expect(secret.key_signals).toBe("Quiet");
  });

  it("asks which text to keep when it was changed somewhere else", async () => {
    const user = await open(oneOnOne());
    const theirs = oneOnOne({ revision: 4, sections: { workload: ["Theirs"], blockers: [] } });
    spies().save.mockRejectedValueOnce(refusal(409, { detail: "Changed", current: theirs }));
    await user.type(box(/^workload/i), "Mine");
    await user.tab();
    const notice = await screen.findByRole("region", { name: /changed somewhere else/i });
    expect(notice).toHaveTextContent("Theirs");
    // The writer may be far down the page: the header leads to the choice.
    await user.click(screen.getByRole("button", { name: "Show both versions" }));
    expect(notice).toHaveFocus();
    await user.click(within(notice).getByRole("button", { name: /keep mine/i }));
    await waitFor(() => expect(row.sections.workload).toEqual(["Mine"]));
  });

  it("a meeting of a closed year is a page to read, not a form", async () => {
    await open(
      oneOnOne({
        read_only: "2026 is closed, so its meetings are read-only.",
        shared_at: "2026-12-08T10:00:00Z",
        edited_since_share: true,
        sections: { workload: ["Too many calls"], blockers: [] },
        action_items: [
          actionItem({ owner: 5, owner_name: "Ana Hoxha", due_date: "2026-12-20", escalate: true }),
        ],
      })
    );
    expect(screen.getByText(/2026 is closed/)).toBeInTheDocument();
    // Read-only and not disabled: a disabled box is dimmed below a readable contrast.
    for (const field of [
      box(/^workload/i),
      await screen.findByRole("textbox", { name: "Key signals" }),
    ]) {
      expect(field).toHaveAttribute("readonly");
      expect(field).toBeEnabled();
    }
    for (const choice of within(screen.getByRole("group", { name: /^autonomy/i })).getAllByRole(
      "button"
    ))
      expect(choice).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Onboarding meeting" })).toBeDisabled();
    // Nothing invites to write, save or share.
    expect(screen.queryByText(/saves as you type/i)).toBeNull();
    expect(screen.queryByText(/until you share again/i)).toBeNull();
    expect(screen.queryByRole("textbox", { name: /new action/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /(close|delete) action/i })).toBeNull();
    expect(screen.getByRole("button", { name: "Share again" })).toBeDisabled();
    // The action is still read in full.
    const action = screen.getByText("Order laptop").closest("li")!;
    expect(action).toHaveTextContent(/Ana Hoxha.*20\/12\/2026.*Open.*Escalated/);
  });

  it("offers the author by name as owner, also a Manager who is not the Line Manager", async () => {
    auth.user = { id: 1, username: "marco", full_name: "Marco Rossi" };
    Element.prototype.scrollIntoView = vi.fn();
    const user = await open(oneOnOne({ action_items: [actionItem()] }));
    await user.click(screen.getByRole("combobox", { name: /owner/i }));
    expect(await screen.findByRole("option", { name: "Marco Rossi" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Lira" })).toBeNull();
    auth.user = { id: 1, username: "lira", full_name: "" };
  });

  it("sends a Manager to no squad schedule: only a Line Manager has them", async () => {
    await open(squad({ header: { ...squad().header, line_manager: null } }));
    expect(await screen.findByText("No schedule")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "See the schedules" })).toBeNull();
  });

  it("draws again only the action that is typed in", async () => {
    const rows = [1, 2, 3].map((id) => actionItem({ id, text: `Action text ${id}` }));
    const user = await open(oneOnOne({ action_items: rows }));
    const statuses = () => drawn.names.filter((name) => name.startsWith("Status of action"));
    drawn.names.length = 0;
    await user.type(box(/^workload/i), "a");
    expect(drawn.names).toContain("Autonomy"); // the page itself was drawn
    expect(statuses()).toEqual([]);
    await user.type(box(/^action 2$/i), "c");
    expect(new Set(statuses())).toEqual(new Set(["Status of action 2"]));
    // An untouched row still acts on the newest words and revision.
    await user.click(screen.getByRole("button", { name: "Close action 2" }));
    await waitFor(() =>
      expect(row.action_items[1]).toMatchObject({ text: "Action text 2c", status: "closed" })
    );
  });

  it("names the refused field in the header and marks it in the form", async () => {
    const user = await open(oneOnOne());
    spies().save.mockImplementation(async (_id, { revision, ...body }) => {
      if (body.sections?.blockers) throw refusal(400, { sections: ["This text is not allowed."] });
      return (row = { ...row, revision: revision + 1 } as LiveMeeting);
    });
    await user.type(box(/^blockers/i), "Bad");
    await user.tab();
    await waitFor(() => expect(box(/^blockers/i)).toBeInvalid());
    expect(box(/^blockers/i)).toHaveAccessibleDescription(/this text is not allowed/i);
    expect(box(/^workload/i)).toBeValid();
    expect(within(screen.getByRole("banner")).getByRole("status")).toHaveTextContent(
      /not saved.*blockers.*not allowed/i
    );
    await user.type(box(/^blockers/i), " no more");
    expect(box(/^blockers/i)).toBeValid();
  });

  it("marks a refused private note as well", async () => {
    const user = await open(oneOnOne());
    vi.mocked(meetingsService.saveConfidential).mockRejectedValue(
      refusal(400, { key_signals: ["Too long."] })
    );
    const signals = await screen.findByRole("textbox", { name: "Key signals" });
    await user.type(signals, "Words");
    await user.tab();
    await waitFor(() => expect(signals).toBeInvalid());
    const panel = screen.getByRole("region", { name: "Private notes" });
    expect(within(panel).getByRole("status")).toHaveTextContent(/not saved.*key signals/i);
  });

  it("shows one colour for one person here and in the lists", async () => {
    await open(oneOnOne());
    const { container } = render(
      <UserAvatar name="Ana Hoxha" size="md" colorSeed={avatarSeed("Ana Hoxha")} />
    );
    expect(screen.getAllByTitle("Ana Hoxha")[0].className).toBe(
      (container.firstChild as HTMLElement).className
    );
  });

  describe("on a phone", () => {
    beforeEach(() => {
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query.includes("max-width"),
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
    });
    afterEach(() => void vi.unstubAllGlobals());

    it("the share bar goes when there is nothing to share", async () => {
      const user = await open(oneOnOne({ sections: { workload: ["Text"], blockers: [] } }));
      await user.click(shareButton());
      await user.click(
        within(screen.getByRole("dialog")).getByRole("button", { name: /^share with/i })
      );
      await waitFor(() => expect(row.shared_at).not.toBeNull());
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(screen.queryByRole("button", { name: "Shared" })).toBeNull();
    });
  });
});

describe("Word download", () => {
  const openMenu = () =>
    fireEvent.keyDown(screen.getByRole("button", { name: /more actions/i }), { key: "Enter" });
  const shared = { shared_at: "2026-12-08T10:00:00Z" };
  const url = "/plugins/tl_scorecard/meeting-word/7/";

  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.get).mockResolvedValue({ data: new Blob(["x"]), headers: {} });
  });

  it("leaves private notes out unless the author ticks them", async () => {
    const user = await open(oneOnOne(shared));
    openMenu();
    const include = await screen.findByRole("menuitemcheckbox", {
      name: "Include my private notes",
    });
    expect(include).toHaveAttribute("aria-checked", "false");
    await user.click(screen.getByRole("menuitem", { name: "Download Word" }));
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith(url, { params: {}, responseType: "blob" })
    );

    openMenu();
    await user.click(
      await screen.findByRole("menuitemcheckbox", { name: "Include my private notes" })
    );
    await user.click(screen.getByRole("menuitem", { name: "Download Word" }));
    await waitFor(() =>
      expect(api.get).toHaveBeenLastCalledWith(url, {
        params: { private: 1 },
        responseType: "blob",
      })
    );
  });

  it("offers no private notes on a squad meeting", async () => {
    await open(squad(shared));
    openMenu();
    expect(await screen.findByRole("menuitem", { name: "Download Word" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitemcheckbox")).not.toBeInTheDocument();
  });
});

describe("copy and PDF", () => {
  const menuItem = async (name: string) => {
    fireEvent.keyDown(screen.getByRole("button", { name: /more actions/i }), { key: "Enter" });
    return screen.findByRole("menuitem", { name });
  };

  it("wait for the first share, and say so", async () => {
    await open(oneOnOne());
    await menuItem("Copy minutes");
    for (const name of ["Copy minutes", "Download PDF", "Download Word"]) {
      const item = screen.getByRole("menuitem", { name });
      expect(item).toHaveAttribute("aria-disabled", "true");
      expect(item).toHaveAccessibleDescription(/share the minutes first/i);
    }
  });

  it("take the shared version from the server, never the text on the page", async () => {
    const user = await open(
      oneOnOne({ shared_at: "2026-12-08T10:00:00Z", edited_since_share: true })
    );
    const shared = vi.spyOn(meetingsService, "sharedMinutes").mockResolvedValue({} as never);
    vi.mocked(copyMinutes).mockImplementation(async (load) => void (await load()));
    const copy = await menuItem("Copy minutes");
    expect(copy).toHaveAccessibleDescription(/version you shared/i);
    // A discard cannot be undone, so it does not look like the copy above it.
    expect(screen.getByRole("menuitem", { name: /discard/i })).toHaveClass("text-tone-danger-text");
    await user.click(copy);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Minutes copied"));
    expect(shared).toHaveBeenCalledWith(7);
    vi.mocked(exportService.renderPdf).mockResolvedValue({ blob: new Blob(), filename: "m.pdf" });
    await user.click(await menuItem("Download PDF"));
    expect(exportService.renderPdf).toHaveBeenCalledWith("tl_scorecard.meeting", { meeting: 7 });
  });

  it("say when a copy failed", async () => {
    const user = await open(oneOnOne({ shared_at: "2026-12-08T10:00:00Z" }));
    vi.mocked(copyMinutes).mockRejectedValue(new Error("refused"));
    await user.click(await menuItem("Copy minutes"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });
});

describe("action items", () => {
  it("adds, edits, closes, reopens", async () => {
    const user = await open(oneOnOne());
    await user.type(box(/new action/i), "Order laptop{Enter}");
    const text = await screen.findByRole("textbox", { name: "Action 1" });
    expect(text).toHaveValue("Order laptop");
    expect(box(/new action/i)).toHaveValue("");
    await user.type(text, " today");
    await user.tab();
    await waitFor(() => expect(row.action_items[0].text).toBe("Order laptop today"));
    await user.click(screen.getByRole("button", { name: /escalate to pm/i }));
    await waitFor(() => expect(row.action_items[0].escalate).toBe(true));
    await user.click(screen.getByRole("button", { name: /^close action/i }));
    // The same place, so the keyboard does not start again at the top of the page.
    expect(await screen.findByRole("button", { name: /^reopen action/i })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: /^reopen action/i }));
    await waitFor(() => expect(row.action_items[0].status).toBe("open"));
  });

  it("marks what was carried over and says why it cannot be deleted", async () => {
    const user = await open(
      oneOnOne({ action_items: [actionItem({ opened_in: 3, opened_on: "2026-11-10" })] })
    );
    expect(screen.getByText(/from 10\/11\/2026/i)).toBeInTheDocument();
    vi.mocked(meetingsService.deleteItem).mockRejectedValue(
      refusal(409, { detail: "Somebody may have read it. Close it instead." })
    );
    await user.click(screen.getByRole("button", { name: /^delete action/i }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Delete action" })
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Close it instead.");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("textbox", { name: "Action 1" })).toBeInTheDocument();
  });

  it("asks before it deletes, naming the action, and keeps the keyboard in the list", async () => {
    const user = await open(oneOnOne({ action_items: [actionItem()] }));
    await user.type(box(/^action 1/i), " today");
    await user.click(screen.getByRole("button", { name: "Delete action 1" }));
    const dialog = screen.getByRole("dialog", { name: /delete this action/i });
    expect(dialog).toHaveTextContent("Order laptop today");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(meetingsService.deleteItem).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Delete action 1" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Delete action 1" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Delete action" })
    );
    await waitFor(() => expect(row.action_items).toEqual([]));
    await waitFor(() => expect(box(/new action/i)).toHaveFocus());
  });

  describe("an action whose answer was lost", () => {
    /** Stored, but the browser hears nothing. */
    const loseTheAnswer = () => {
      const create = vi.mocked(meetingsService.createItem);
      const store = create.getMockImplementation()!;
      create.mockImplementationOnce(async (payload) => {
        await store(payload);
        throw new Error("Network Error");
      });
      return create;
    };

    it("is found again, so the words do not go back to the box", async () => {
      const user = await open(oneOnOne());
      const create = loseTheAnswer();
      await user.type(box(/new action/i), "Call the client{Enter}");
      expect(await screen.findByRole("textbox", { name: "Action 1" })).toHaveValue(
        "Call the client"
      );
      expect(box(/new action/i)).toHaveValue("");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(create).toHaveBeenCalledTimes(1);
    });

    it("is looked for before a second try when the first look failed too", async () => {
      const user = await open(oneOnOne());
      const create = loseTheAnswer();
      vi.mocked(meetingsService.get).mockRejectedValue(new Error("Network Error"));
      await user.type(box(/new action/i), "Call the client{Enter}");
      expect(await screen.findByRole("alert")).toBeInTheDocument();
      expect(box(/new action/i)).toHaveValue("Call the client");
      vi.mocked(meetingsService.get).mockImplementation(async () => row);
      await user.type(box(/new action/i), "{Enter}");
      await waitFor(() => expect(box(/new action/i)).toHaveValue(""));
      expect(create).toHaveBeenCalledTimes(1);
      expect(row.action_items).toHaveLength(1);
    });

    it("does not take an older action with the same words for the new one", async () => {
      const user = await open(oneOnOne({ action_items: [actionItem({ text: "Call" })] }));
      vi.mocked(meetingsService.createItem).mockRejectedValueOnce(new Error("Network Error"));
      await user.type(box(/new action/i), "Call{Enter}");
      expect(await screen.findByRole("alert")).toBeInTheDocument();
      expect(box(/new action/i)).toHaveValue("Call");
    });
  });

  it("keeps the words when they could not be saved", async () => {
    const user = await open(oneOnOne());
    vi.mocked(meetingsService.createItem).mockRejectedValue(new Error("offline"));
    await user.type(box(/new action/i), "Important{Enter}");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(box(/new action/i)).toHaveValue("Important");
  });
});

describe("squad meeting", () => {
  it("keeps the text of both topics", async () => {
    const user = await open(squad());
    expect(box(/^rotating topic/i)).toHaveValue("Lesson");
    await user.click(
      within(screen.getByRole("group", { name: "Topic" })).getByRole("button", { name: /^B/ })
    );
    expect(box(/^rotating topic/i)).toHaveValue("Runbook");
    await waitFor(() => expect(row.details).toMatchObject({ topic_type: "improvement" }));
    expect(row.sections.topic_knowledge).toEqual(["Lesson"]);
  });

  it("names a squad without a team, and offers a new report as a member", async () => {
    const base = squad();
    await open(
      squad({
        team: null,
        header: { ...base.header, team: null },
        guests: [{ user: 12, name: "Ben Dema", role: "member" }],
      })
    );
    expect(screen.queryByText(/former member/i)).toBeNull();
    expect(screen.getByRole("button", { name: "Add member: Ben Dema" })).toBeInTheDocument();
  });

  it("reads the attendance of a closed year at full contrast, with nothing to add", async () => {
    await open(squad({ read_only: "2026 is closed, so its meetings are read-only." }));
    const ana = screen.getByRole("button", { name: /^Ana Hoxha: not recorded/ });
    expect(ana).toBeDisabled();
    expect(ana.className).not.toMatch(/disabled:opacity/);
    expect(screen.queryByRole("button", { name: "Mark the rest present" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^add project manager/i })).toBeNull();
  });

  it("toggles attendance and asks a general reason", async () => {
    const user = await open(squad());
    await user.click(screen.getByRole("button", { name: /^Ana Hoxha: not recorded/ }));
    await user.click(await screen.findByRole("button", { name: /^Ana Hoxha: present/ }));
    const reasons = await screen.findByRole("group", { name: /why ana hoxha/i });
    await user.click(within(reasons).getByRole("button", { name: "Leave" }));
    await waitFor(() =>
      expect(spies().save.mock.lastCall![1].attendance).toEqual([
        { user: 5, attended: false, absence_reason: "leave" },
      ])
    );
    await user.click(screen.getByRole("button", { name: /add project manager: piro/i }));
    await waitFor(() => expect(spies().save.mock.lastCall![1].attendance![0].user).toBe(9));
  });

  it("marks the rest present for members only, leaving HBPR and PM guests unrecorded", async () => {
    const user = await open(
      squad({
        attendees: [
          { user: 5, name: "Ana Hoxha", role: "member", attended: null, absence_reason: "" },
          { user: 7, name: "Ben Dema", role: "member", attended: null, absence_reason: "" },
          { user: 8, name: "Elira Kola", role: "hrbp", attended: null, absence_reason: "" },
        ],
      })
    );
    await user.click(screen.getByRole("button", { name: "Mark the rest present" }));
    await waitFor(() =>
      expect(spies().save.mock.lastCall![1].attendance).toEqual([
        { user: 5, attended: true, absence_reason: "" },
        { user: 7, attended: true, absence_reason: "" },
      ])
    );
    expect(
      screen.getByRole("button", { name: /^Elira Kola \(HBPR\): not recorded/ })
    ).toBeInTheDocument();
  });

  it("keeps the keyboard in the attendance when a button goes away", async () => {
    const user = await open(squad());
    await user.click(screen.getByRole("button", { name: "Mark the rest present" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^Ana Hoxha: present/ })).toHaveFocus()
    );
    await user.click(screen.getByRole("button", { name: /add project manager: piro/i }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^Piro .*: present/ })).toHaveFocus()
    );
  });

  it("does not take the keyboard back from somebody who has moved on", async () => {
    const user = await open(squad());
    const answer = held<LiveMeeting>();
    spies().save.mockReturnValueOnce(answer.promise);
    await user.click(screen.getByRole("button", { name: /add project manager: piro/i }));
    await user.type(box(/^priorities/i), "Next");
    await act(async () =>
      answer.resolve({
        ...row,
        revision: 1,
        attendees: [
          ...row.attendees,
          { user: 9, name: "Piro", role: "project_manager", attended: true, absence_reason: "" },
        ],
      } as LiveMeeting)
    );
    expect(await screen.findByRole("button", { name: /^Piro .*: present/ })).toBeInTheDocument();
    expect(box(/^priorities/i)).toHaveFocus();
  });

  it("reads how often it repeats from the schedule, where it can be changed", async () => {
    vi.mocked(tlScorecardService.listMeetingPlans).mockResolvedValue({
      data: [
        { id: 1, meeting_type: "tl_sync", team: null, cadence_display: "Monthly" },
        { id: 2, meeting_type: "team_meeting", team: null, cadence_display: "Weekly (Monday)" },
      ],
    } as never);
    await open(squad());
    expect(await screen.findByText("Weekly (Monday)")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Frequency" })).toBeNull();
    // Squad meetings, their schedule included, live on the Squad Meeting tab.
    for (const name of [/change the schedule/i, /back to meetings/i])
      expect(screen.getByRole("link", { name })).toHaveAttribute(
        "href",
        "/tl-scorecard?tab=evidence"
      );
  });

  it("gives the note to the Project Manager only by hand", async () => {
    const user = await open(squad());
    const note = box(/note for your project manager/i);
    await user.type(note, "For Piro");
    await user.tab();
    expect(screen.getByText(/not part of the minutes/i)).toBeInTheDocument();
    expect(spies().save).not.toHaveBeenCalled();
    expect(spies().share).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /send note/i }));
    await waitFor(() => expect(row.pm_note).toBe("For Piro"));
  });

  it("offers the minutes to the Project Manager only after the squad has them", async () => {
    await open(squad());
    const button = await screen.findByRole("button", { name: "Share with Project Manager" });
    expect(button).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Share with HBPR" })).toBeNull();
    expect(screen.getByText(/read the minutes once you share them/i)).toBeInTheDocument();
  });

  it("says that the squad can read shared minutes, not that it will", async () => {
    await open(squad({ shared_at: "2026-12-08T10:00:00Z" }));
    expect(
      await screen.findByText("Your squad and its HBPR can read the minutes.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/once you share them/i)).toBeNull();
  });
});

describe("discard", () => {
  const discard = async (preview: object) => {
    const user = await open(oneOnOne());
    vi.spyOn(meetingsService, "discardPreview").mockResolvedValue(preview as never);
    fireEvent.keyDown(screen.getByRole("button", { name: /more actions/i }), { key: "Enter" });
    await user.click(await screen.findByRole("menuitem", { name: /discard/i }));
    return { user, dialog: await screen.findByRole("dialog") };
  };

  it("names what goes and what stays, then leaves the page", async () => {
    const { user, dialog } = await discard({
      reason: null,
      deleted: ["Typed today"],
      kept: ["Read by others"],
      reopened: [],
    });
    expect(await within(dialog).findByText("Typed today")).toBeInTheDocument();
    expect(within(dialog).getByText("Read by others")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /discard/i }));
    expect(await screen.findByText("Another page")).toBeInTheDocument();
    expect(meetingsService.discard).toHaveBeenCalledWith(7);
  });

  it("says why it is not possible", async () => {
    const { dialog } = await discard({
      reason: "The scorecard is final.",
      deleted: [],
      kept: [],
      reopened: [],
    });
    expect(await within(dialog).findByText("The scorecard is final.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /discard/i })).toBeDisabled();
  });
});

describe("leaving the page", () => {
  const exits: [string, () => Promise<void>][] = [
    ["the Back button", goBack],
    ["navigation by code", () => user.click(screen.getByRole("button", { name: "Go by code" }))],
    [
      "a replace by code",
      () => user.click(screen.getByRole("button", { name: "Replace by code" })),
    ],
    ["a log out", () => user.click(screen.getByRole("button", { name: "Log out" }))],
  ];

  it.each(exits)("%s asks before an unsent note is lost", async (_name, exit) => {
    await openInBrowser(squad());
    await user.type(box(/note for your project manager/i), "Half a note");
    await exit();
    const dialog = await leaveQuestion();
    expect(window.location.pathname).toBe("/tl-scorecard/meetings/7");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(box(/note for your project manager/i)).toHaveValue("Half a note");
    expect(row.pm_note).toBe("");
    // The question comes every time, and "leave" then does what was asked.
    await exit();
    await user.click(within(await leaveQuestion()).getByRole("button", { name: /leave/i }));
    expect(await screen.findByText("Another page")).toBeInTheDocument();
    expect(window.location.pathname).not.toContain("meetings");
  });

  it.each(exits)("%s saves an action that is still being typed", async (_name, exit) => {
    await openInBrowser(oneOnOne({ action_items: [actionItem()] }));
    await user.type(box(/^action 1/i), " today");
    await user.type(box(/new action/i), "Call the client");
    await exit();
    expect(await screen.findByText("Another page")).toBeInTheDocument();
    expect(row.action_items.map((item) => item.text)).toEqual([
      "Order laptop today",
      "Call the client",
    ]);
  });

  it.each(exits)("%s keeps private words the server did not take", async (_name, exit) => {
    await openInBrowser(oneOnOne());
    vi.mocked(meetingsService.saveConfidential).mockRejectedValue(new Error("offline"));
    await user.type(await screen.findByRole("textbox", { name: /key signals/i }), "Private");
    await exit();
    await user.click(within(await leaveQuestion()).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("textbox", { name: /key signals/i })).toHaveValue("Private");
  });

  it("a log out also saves the public text, because it clears the copy of this tab", async () => {
    let savedBefore: unknown;
    auth.requestLogout = (after) => {
      savedBefore = row.sections.workload;
      clearSessionDrafts();
      after();
    };
    await openInBrowser(oneOnOne());
    await user.type(box(/^workload/i), "Last words");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Log out" })));
    expect(await screen.findByText("Another page")).toBeInTheDocument();
    expect(savedBefore).toEqual(["Last words"]);
  });

  it("the end of a session is never held back", async () => {
    await openInBrowser(squad());
    await user.type(box(/note for your project manager/i), "Half a note");
    act(() => clearSessionDrafts());
    await user.click(screen.getByRole("button", { name: "Go by code" }));
    expect(await screen.findByText("Another page")).toBeInTheDocument();
  });

  it("asks nothing when nothing is unsaved", async () => {
    await openInBrowser(squad());
    await goBack();
    expect(screen.getByText("Another page")).toBeInTheDocument();
  });

  it("discarding the meeting takes its unsent words along", async () => {
    await openInBrowser(squad());
    await user.type(box(/note for your project manager/i), "Half a note");
    vi.spyOn(meetingsService, "discardPreview").mockResolvedValue({
      reason: null,
      deleted: [],
      kept: [],
      reopened: [],
    } as never);
    fireEvent.keyDown(screen.getByRole("button", { name: /more actions/i }), { key: "Enter" });
    await user.click(await screen.findByRole("menuitem", { name: /discard/i }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: /discard/i })).toBeEnabled()
    );
    await user.click(within(dialog).getByRole("button", { name: /discard/i }));
    expect(await screen.findByText("Another page")).toBeInTheDocument();
  });
});

describe("an action that is still being created", () => {
  it("is not saved yet: leaving waits, and a failure brings the words back", async () => {
    await openInBrowser(oneOnOne());
    const create = held<ActionItem>();
    vi.mocked(meetingsService.createItem).mockReturnValue(create.promise);
    await user.type(box(/new action/i), "Important{Enter}");
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);
    await user.click(screen.getByRole("button", { name: "Go by code" }));
    expect(screen.queryByText("Another page")).toBeNull();
    await act(async () => create.reject(new Error("offline")));
    await user.click(within(await leaveQuestion()).getByRole("button", { name: "Cancel" }));
    expect(box(/new action/i)).toHaveValue("Important");
  });

  it("keeps Share waiting, and a failure stops it", async () => {
    await open(oneOnOne());
    const create = held<ActionItem>();
    vi.mocked(meetingsService.createItem).mockReturnValue(create.promise);
    await user.type(box(/new action/i), "Important");
    await user.click(shareButton()); // leaves the box, which starts the create
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /^share with/i }));
    expect(spies().share).not.toHaveBeenCalled();
    await act(async () => create.reject(new Error("offline")));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/not saved/i);
    expect(spies().share).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(box(/new action/i)).toHaveValue("Important");
  });
});

describe("an action changed in another tab", () => {
  it.each([
    ["deleted", () => []],
    ["closed", () => [actionItem({ status: "closed", revision: 1 })]],
  ])("%s while it is edited here: the words move to the empty row", async (_what, theirs) => {
    const client = await openWithClient(oneOnOne({ action_items: [actionItem()] }));
    await user.type(box(/^action 1/i), " today");
    row = { ...row, action_items: theirs() } as LiveMeeting;
    await act(async () => client.invalidateQueries());
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Action 1" })).toBeNull());
    await user.click(screen.getByRole("link", { name: "Elsewhere" }));
    await user.click(within(await leaveQuestion()).getByRole("button", { name: "Cancel" }));
    expect(box(/new action/i)).toHaveValue("Order laptop today");
    expect(screen.getByRole("alert")).toHaveTextContent(/closed or deleted somewhere else/i);
    // Nothing is stuck: the next try saves it as a new action.
    await user.click(screen.getByRole("link", { name: "Elsewhere" }));
    expect(await screen.findByText("Another page")).toBeInTheDocument();
    expect(row.action_items.at(-1)!.text).toBe("Order laptop today");
  });
});

describe("what the page says about the Project Manager", () => {
  it("a refused note is not called readable, and can be sent again", async () => {
    await open(squad());
    spies().save.mockRejectedValue(refusal(400, { pm_note: ["Refused"] }));
    await user.type(box(/note for your project manager/i), "For Piro");
    await user.click(screen.getByRole("button", { name: /send note/i }));
    await waitFor(() => expect(box(/note for your project manager/i)).toBeInvalid());
    expect(within(screen.getByRole("banner")).getByRole("status")).toHaveTextContent(
      /not saved.*note for your project manager/i
    );
    expect(screen.queryByText(/can read this note/i)).toBeNull();
    expect(screen.getByText("Not sent yet.")).toBeInTheDocument();
    const calls = spies().save.mock.calls.length;
    await user.click(screen.getByRole("button", { name: /send note/i }));
    await waitFor(() => expect(spies().save.mock.calls.length).toBeGreaterThan(calls));
    expect(spies().save.mock.lastCall![1].pm_note).toBe("For Piro");
  });

  it("a note whose removal failed is still readable", async () => {
    await open(squad({ pm_note: "Old" }));
    spies().save.mockRejectedValue(new Error("offline"));
    await act(
      async () =>
        void fireEvent.change(box(/note for your project manager/i), { target: { value: "" } })
    );
    await user.click(screen.getByRole("button", { name: /remove note/i }));
    expect(await screen.findByText("Piro still reads the earlier note.")).toBeInTheDocument();
  });

  it("an escalation in a squad meeting promises the Project Manager only", async () => {
    await open(squad({ action_items: [actionItem({ employee: null, team: 3 })] }));
    expect(screen.getByRole("button", { name: "Escalate to PM" })).toBeInTheDocument();
    expect(screen.getByText(/only in the version for your Project Manager\./)).toBeInTheDocument();
  });

  it("sharing again says that whoever was given the minutes reads the new version", async () => {
    await open(oneOnOne({ shared_at: "2026-12-08T10:00:00Z", edited_since_share: true }));
    await user.click(screen.getByRole("button", { name: "Share again" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(/already shared it with.*new version/i);
  });
});
