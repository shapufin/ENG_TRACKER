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
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn() },
}));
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
const shareButton = (name = /^share (tasks with|with|minutes)/i) =>
  screen.getAllByRole("button", { name })[0];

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
    await user.type(box(/new task/i), "Call the client");
    await user.click(shareButton());
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: /^share tasks with/i })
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
    await user.click(within(dialog).getByRole("button", { name: /^share tasks with/i }));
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
        can_share: false,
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
    expect(screen.queryByRole("textbox", { name: /new task/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /(mark|delete) task/i })).toBeNull();
    expect(screen.getByRole("button", { name: "Share again" })).toBeDisabled();
    // The action is still read in full.
    const action = screen.getByText("Order laptop").closest("li")!;
    expect(action).toHaveTextContent(/Ana Hoxha.*20\/12\/2026.*To do.*Flagged for PM/);
  });

  it("offers the author as You with their name, also a Manager who is not the Line Manager", async () => {
    auth.user = { id: 1, username: "marco", full_name: "Marco Rossi" };
    Element.prototype.scrollIntoView = vi.fn();
    const user = await open(oneOnOne({ action_items: [actionItem()] }));
    await user.click(screen.getByRole("combobox", { name: "Who will do it?" }));
    expect(await screen.findByRole("option", { name: "You (Marco Rossi)" })).toBeInTheDocument();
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
    const statuses = () => drawn.names.filter((name) => name.startsWith("Status of task"));
    drawn.names.length = 0;
    await user.type(box(/^workload/i), "a");
    expect(drawn.names).toContain("Autonomy"); // the page itself was drawn
    expect(statuses()).toEqual([]);
    await user.type(box(/^task 2$/i), "c");
    expect(new Set(statuses())).toEqual(new Set(["Status of task 2"]));
    // An untouched row still acts on the newest words and revision.
    await user.click(screen.getByRole("button", { name: "Mark done: task 2" }));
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
        within(screen.getByRole("dialog")).getByRole("button", { name: /^share tasks with/i })
      );
      await waitFor(() => expect(row.shared_at).not.toBeNull());
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(screen.queryByRole("button", { name: "Shared" })).toBeNull();
    });
  });
});

describe("Word download", () => {
  const openMenu = () =>
    fireEvent.keyDown(screen.getByRole("button", { name: /export & more/i }), { key: "Enter" });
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

  it("names the trigger Export & more as a visible outline button", async () => {
    await open(oneOnOne(shared));
    const trigger = screen.getByRole("button", { name: /export & more/i });
    expect(trigger.className).toContain("border-control-edge");
  });

  it("offers no discard and no downloads on a released-only meeting", async () => {
    await open(squad({ finalised_at: "2026-12-09T09:00:00Z" } as Partial<LiveMeeting>));
    openMenu();
    const word = await screen.findByRole("menuitem", { name: "Download Word" });
    expect(word).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("menuitem", { name: /discard/i })).toBeNull();
  });
});

describe("copy and PDF", () => {
  const menuItem = async (name: string) => {
    fireEvent.keyDown(screen.getByRole("button", { name: /export & more/i }), { key: "Enter" });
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
    expect(copy).toHaveAccessibleDescription(/as you last shared them/i);
    // What was shared cannot be discarded, so it is not offered.
    expect(screen.queryByRole("menuitem", { name: /discard/i })).toBeNull();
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
    await user.type(box(/new task/i), "Order laptop{Enter}");
    const text = await screen.findByRole("textbox", { name: "Task 1" });
    expect(text).toHaveValue("Order laptop");
    expect(box(/new task/i)).toHaveValue("");
    await user.type(text, " today");
    await user.tab();
    await waitFor(() => expect(row.action_items[0].text).toBe("Order laptop today"));
    await user.click(screen.getByRole("button", { name: "Flag for PM" }));
    await waitFor(() => expect(row.action_items[0].escalate).toBe(true));
    await user.click(screen.getByRole("button", { name: "Mark done: task 1" }));
    // The same place, so the keyboard does not start again at the top of the page.
    expect(await screen.findByRole("button", { name: /^reopen task/i })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: /^reopen task/i }));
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
    await user.click(screen.getByRole("button", { name: /^delete task/i }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Delete task" })
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Close it instead.");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("textbox", { name: "Task 1" })).toBeInTheDocument();
  });

  it("asks before it deletes, naming the action, and keeps the keyboard in the list", async () => {
    const user = await open(oneOnOne({ action_items: [actionItem()] }));
    await user.type(box(/^task 1/i), " today");
    await user.click(screen.getByRole("button", { name: "Delete task 1" }));
    const dialog = screen.getByRole("dialog", { name: /delete this task/i });
    expect(dialog).toHaveTextContent("Order laptop today");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(meetingsService.deleteItem).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Delete task 1" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Delete task 1" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Delete task" })
    );
    await waitFor(() => expect(row.action_items).toEqual([]));
    await waitFor(() => expect(box(/new task/i)).toHaveFocus());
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
      await user.type(box(/new task/i), "Call the client{Enter}");
      expect(await screen.findByRole("textbox", { name: "Task 1" })).toHaveValue("Call the client");
      expect(box(/new task/i)).toHaveValue("");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(create).toHaveBeenCalledTimes(1);
    });

    it("is looked for before a second try when the first look failed too", async () => {
      const user = await open(oneOnOne());
      const create = loseTheAnswer();
      vi.mocked(meetingsService.get).mockRejectedValue(new Error("Network Error"));
      await user.type(box(/new task/i), "Call the client{Enter}");
      expect(await screen.findByRole("alert")).toBeInTheDocument();
      expect(box(/new task/i)).toHaveValue("Call the client");
      vi.mocked(meetingsService.get).mockImplementation(async () => row);
      await user.type(box(/new task/i), "{Enter}");
      await waitFor(() => expect(box(/new task/i)).toHaveValue(""));
      expect(create).toHaveBeenCalledTimes(1);
      expect(row.action_items).toHaveLength(1);
    });

    it("does not take an older action with the same words for the new one", async () => {
      const user = await open(oneOnOne({ action_items: [actionItem({ text: "Call" })] }));
      vi.mocked(meetingsService.createItem).mockRejectedValueOnce(new Error("Network Error"));
      await user.type(box(/new task/i), "Call{Enter}");
      expect(await screen.findByRole("alert")).toBeInTheDocument();
      expect(box(/new task/i)).toHaveValue("Call");
    });
  });

  it("keeps the words when they could not be saved", async () => {
    const user = await open(oneOnOne());
    vi.mocked(meetingsService.createItem).mockRejectedValue(new Error("offline"));
    await user.type(box(/new task/i), "Important{Enter}");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(box(/new task/i)).toHaveValue("Important");
  });
});

describe("squad meeting", () => {
  it("has no topic to choose, and keeps the team score", async () => {
    await open(squad({ sections: { priorities: [] } } as Partial<LiveMeeting>));
    expect(
      screen.queryByRole("textbox", { name: /topic and presenter|rotating topic/i })
    ).toBeNull();
    expect(screen.queryByRole("group", { name: "Format" })).toBeNull();
    expect(screen.queryByText(/planned topic/i)).toBeNull();
    expect(screen.getByText(/how is the team feeling today/i)).toBeInTheDocument();
  });

  it("shows the planned topic on one line, and removing it clears it", async () => {
    const base = squad();
    const user = await open(
      squad({ details: { ...base.details, topic_title: "Ana: Backups" } } as Partial<LiveMeeting>)
    );
    expect(screen.getByText("Ana: Backups")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove planned topic" }));
    // The button goes with the line, so the keyboard stays in the section.
    expect(screen.getByRole("region", { name: "Meeting details" })).toHaveFocus();
    await waitFor(() => expect(row.details).toMatchObject({ topic_title: "" }));
    expect(screen.queryByText("Ana: Backups")).toBeNull();
  });

  it("never hides topic text that an older meeting already has", async () => {
    const user = await open(squad());
    expect(box(/^rotating topic/i)).toHaveValue("Lesson");
    // Cleared to be written again: the box stays, also once that is saved.
    await act(
      async () => void fireEvent.change(box(/^rotating topic/i), { target: { value: "" } })
    );
    await user.tab();
    await waitFor(() => expect(row.sections.topic_knowledge).toEqual([]));
    await act(async () => new Promise((done) => setTimeout(done, 50))); // the answer is drawn
    expect(box(/^rotating topic/i)).toHaveValue("");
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

  it("shows the author of a locked report the copy that was released", async () => {
    await open(
      squad({
        read_only: "This report is locked.",
        released: {
          meeting_type: "team_meeting",
          date: "2026-12-08",
          header: {},
          summary: [],
          attendance: [],
          sections: [{ key: "priorities", heading: "Priorities", bullets: ["As it went out"] }],
          action_items: [],
        },
      })
    );
    const released = screen.getByRole("group", { name: "Report as released" });
    expect(within(released).getByText("As it went out")).toBeInTheDocument();
    expect(within(released).queryByRole("button", { name: /Download/ })).not.toBeInTheDocument();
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
    expect(screen.getByText(/stays out of the squad minutes/i)).toBeInTheDocument();
    expect(spies().save).not.toHaveBeenCalled();
    expect(spies().share).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /send note/i }));
    await waitFor(() => expect(row.pm_note).toBe("For Piro"));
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
  const openMenu = () =>
    fireEvent.keyDown(screen.getByRole("button", { name: /export & more/i }), { key: "Enter" });

  it("is not offered once the meeting was shared", async () => {
    await open(squad({ shared_at: "2026-12-08T10:00:00Z" }));
    openMenu();
    expect(await screen.findByRole("menuitem", { name: "Copy minutes" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /discard/i })).toBeNull();
  });

  // It cannot be undone, so it does not look like the copy above it.
  it("is marked as destructive", async () => {
    await open(oneOnOne());
    openMenu();
    expect(await screen.findByRole("menuitem", { name: /discard/i })).toHaveClass(
      "text-tone-danger-text"
    );
  });

  const discard = async (preview: object) => {
    const user = await open(oneOnOne());
    vi.spyOn(meetingsService, "discardPreview").mockResolvedValue(preview as never);
    fireEvent.keyDown(screen.getByRole("button", { name: /export & more/i }), { key: "Enter" });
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
    await user.type(box(/^task 1/i), " today");
    await user.type(box(/new task/i), "Call the client");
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
    fireEvent.keyDown(screen.getByRole("button", { name: /export & more/i }), { key: "Enter" });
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
    await user.type(box(/new task/i), "Important{Enter}");
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);
    await user.click(screen.getByRole("button", { name: "Go by code" }));
    expect(screen.queryByText("Another page")).toBeNull();
    await act(async () => create.reject(new Error("offline")));
    await user.click(within(await leaveQuestion()).getByRole("button", { name: "Cancel" }));
    expect(box(/new task/i)).toHaveValue("Important");
  });

  it("keeps Share waiting, and a failure stops it", async () => {
    await open(oneOnOne());
    const create = held<ActionItem>();
    vi.mocked(meetingsService.createItem).mockReturnValue(create.promise);
    await user.type(box(/new task/i), "Important");
    await user.click(shareButton()); // leaves the box, which starts the create
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /^share tasks with/i }));
    expect(spies().share).not.toHaveBeenCalled();
    await act(async () => create.reject(new Error("offline")));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/not saved/i);
    expect(spies().share).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(box(/new task/i)).toHaveValue("Important");
  });
});

describe("an action changed in another tab", () => {
  it.each([
    ["deleted", () => []],
    ["closed", () => [actionItem({ status: "closed", revision: 1 })]],
  ])("%s while it is edited here: the words move to the empty row", async (_what, theirs) => {
    const client = await openWithClient(oneOnOne({ action_items: [actionItem()] }));
    await user.type(box(/^task 1/i), " today");
    row = { ...row, action_items: theirs() } as LiveMeeting;
    await act(async () => client.invalidateQueries());
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Task 1" })).toBeNull());
    await user.click(screen.getByRole("link", { name: "Elsewhere" }));
    await user.click(within(await leaveQuestion()).getByRole("button", { name: "Cancel" }));
    expect(box(/new task/i)).toHaveValue("Order laptop today");
    expect(screen.getByRole("alert")).toHaveTextContent(/finished or deleted somewhere else/i);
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

  it("sharing again says that whoever was given the minutes reads the new version", async () => {
    await open(oneOnOne({ shared_at: "2026-12-08T10:00:00Z", edited_since_share: true }));
    await user.click(screen.getByRole("button", { name: "Share again" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(/already shared it with.*new version/i);
  });
});

const readers = (project_manager: object | null) =>
  vi
    .mocked(tlScorecardService.getMeetingReaders)
    .mockResolvedValue({ data: { project_manager } } as never);
const PIRO = { id: 9, name: "Piro", shared_at: null };
const SHARED_AT = "2026-12-08T10:00:00Z";

describe("tasks", () => {
  const task = actionItem({ employee: null, team: 3 });

  it("says what a task is, and keeps the text apart from who, when and how far", async () => {
    await open(squad({ action_items: [task, actionItem({ id: 2, status: "ongoing" })] }));
    expect(screen.getByRole("heading", { name: "Tasks" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Add what someone agreed to do. Unfinished tasks come back at the next meeting."
      )
    ).toBeInTheDocument();
    expect(screen.getByText("2 unfinished")).toBeInTheDocument();
    expect(box(/new task/i)).toHaveAttribute("placeholder", "Add a task and press Enter");
    expect(screen.getAllByRole("combobox", { name: "Who will do it?" })[0]).toHaveTextContent(
      "Unassigned"
    );
    const status = screen.getByRole("group", { name: "Status of task 2" });
    expect(within(status).getByRole("button", { name: "In progress" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });

  it("shows the flag as a pressed button with its words, and stores the same field", async () => {
    const user = await open(squad({ action_items: [task] }));
    const flag = () => screen.getByRole("button", { name: "Flag for PM" });
    expect(flag()).toHaveAttribute("aria-pressed", "false");
    expect(within(flag()).getByText("Flag for PM")).not.toHaveClass("sr-only");
    await user.click(flag());
    await waitFor(() => expect(flag()).toHaveAttribute("aria-pressed", "true"));
    expect(meetingsService.updateItem).toHaveBeenLastCalledWith(1, { revision: 0, escalate: true });
  });

  it.each([
    ["squad", squad, PIRO, /only your project manager sees the flag in shared minutes\./i],
    ["1-on-1", oneOnOne, PIRO, /only if you share the minutes with them\./i],
    ["squad without a PM", squad, null, /^no project manager is paired right now\.$/i],
  ])("explains the flag once for a %s", async (_name, make, pm, words) => {
    readers(pm);
    await open(make({ action_items: [task, actionItem({ id: 2 })] }));
    expect(await screen.findAllByText(words)).toHaveLength(1);
  });

  it("explains no flag while there is no task", async () => {
    await open(squad());
    expect(screen.queryByText(/sees the flag/i)).toBeNull();
  });

  it("a finished task says Done and can be reopened", async () => {
    await open(
      squad({ action_items: [actionItem({ status: "closed", closed_on: "2026-12-08" })] })
    );
    expect(screen.getByText(/^Done 08\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reopen task 1" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Flag for PM" })).toBeNull();
  });
});

describe("next squad meeting", () => {
  const region = () => screen.getByRole("region", { name: "Next squad meeting (optional)" });
  const details = squad().details as Extract<
    LiveMeeting,
    { meeting_type: "team_meeting" }
  >["details"];
  const withNext = (extra: Partial<typeof details>, more: Partial<LiveMeeting> = {}) =>
    squad({ details: { ...details, ...extra }, ...more } as Partial<LiveMeeting>);
  const presenter = () => within(region()).queryByRole("textbox", { name: "Presenter (optional)" });

  it("asks one topic, and a presenter only on request", async () => {
    const user = await open(squad());
    expect(within(region()).getByText(/fill this in when you start the next/i)).toBeInTheDocument();
    const topic = within(region()).getByRole("textbox", { name: "Topic" });
    expect(topic).toHaveAttribute("placeholder", "Example: How to restore a backup");
    expect(presenter()).toBeNull();
    await user.click(within(region()).getByRole("button", { name: "Add presenter" }));
    expect(presenter()).toHaveFocus();
    await user.type(topic, "Backups: part 2");
    await user.type(presenter()!, "Ana");
    await user.tab();
    await waitFor(() =>
      expect(row.details).toMatchObject({ next_topic: "Backups: part 2", next_presenter: "Ana" })
    );
  });

  it("shows a stored presenter, and keeps the box while it is cleared", async () => {
    const user = await open(withNext({ next_presenter: "Ben" }));
    expect(presenter()).toHaveValue("Ben");
    await act(async () => void fireEvent.change(presenter()!, { target: { value: "" } }));
    await user.tab();
    await waitFor(() => expect(row.details).toMatchObject({ next_presenter: "" }));
    expect(presenter()).toHaveValue("");
  });

  it("shows the presenter when another tab wrote one", async () => {
    const client = await openWithClient(squad());
    row = withNext({ next_presenter: "Ben" }, { revision: 1 });
    await act(async () => client.invalidateQueries());
    await waitFor(() => expect(presenter()).toHaveValue("Ben"));
  });

  it("offers nothing to add in a closed year", async () => {
    await open(squad({ read_only: "2026 is closed, so its meetings are read-only." }));
    expect(screen.queryByRole("button", { name: "Add presenter" })).toBeNull();
  });

  it("warns only when the two together do not fit the next meeting", async () => {
    await open(withNext({ next_topic: "x".repeat(250), next_presenter: "Ana" }));
    expect(screen.queryByText(/first 255 characters/i)).toBeNull();
    fireEvent.change(presenter()!, { target: { value: "Ana Hoxha" } });
    expect(screen.getByText("Only the first 255 characters will carry over.")).toBeInTheDocument();
  });
});

describe("mood of the squad", () => {
  it("asks one question, explains the scale and says where the score goes", async () => {
    const user = await open(squad());
    const mood = screen.getByRole("group", {
      name: /^how is the team feeling today\? \(optional\)/i,
    });
    expect(screen.getByText("1 = very low · 5 = very good")).toBeInTheDocument();
    expect(mood).toHaveAccessibleDescription(/one score together.*appear in the minutes/i);
    await user.click(within(mood).getByRole("button", { name: "4" }));
    await waitFor(() => expect(row.details).toMatchObject({ team_pulse: 4 }));
    await user.click(within(mood).getByRole("button", { name: "4" }));
    await waitFor(() => expect(row.details).toMatchObject({ team_pulse: null }));
  });
});

describe("one Share for the squad minutes", () => {
  const status = () => screen.getByRole("region", { name: "Who can read this squad meeting" });
  const openShare = async (user: Awaited<ReturnType<typeof open>>, name = "Share minutes") => {
    await user.click(screen.getByRole("button", { name }));
    return screen.getByRole("dialog");
  };
  const hbpr = { user: 8, name: "Elira", role: "hrbp" as const };
  const guests = [hbpr, { user: 9, name: "Piro", role: "project_manager" as const }];

  it("names everybody who reads them, and shares with that Project Manager", async () => {
    const user = await open(squad({ guests }));
    expect(
      await within(status()).findByText("Piro cannot read these minutes.")
    ).toBeInTheDocument();
    expect(within(status()).queryByRole("button")).toBeNull();
    const dialog = await openShare(user);
    expect(dialog).toHaveTextContent(
      "Share these minutes with your squad, your assigned HBPR and your paired Project Manager, Piro?"
    );
    expect(dialog).toHaveTextContent(/your pm note is sent separately/i);
    expect(dialog).toHaveTextContent(/can no longer be deleted/i);
    readers({ ...PIRO, shared_at: SHARED_AT });
    await user.click(within(dialog).getByRole("button", { name: "Share minutes" }));
    expect(await within(status()).findByText("Shared with Piro.")).toBeInTheDocument();
    expect(spies().share).toHaveBeenCalledWith(7, 0, 9);
    expect(screen.getByRole("button", { name: "Shared" })).toBeDisabled();
  });

  it("stops the Project Manager's access after a confirmation, and Share again gives it back", async () => {
    readers({ ...PIRO, shared_at: SHARED_AT });
    const stop = vi
      .mocked(tlScorecardService.stopSharingMeeting)
      .mockResolvedValue({ data: { project_manager: PIRO } } as never);
    const user = await open(squad({ shared_at: SHARED_AT, guests }));
    await user.click(
      await within(status()).findByRole("button", { name: "Stop sharing with Piro" })
    );
    const confirm = screen.getByRole("dialog", { name: "Stop sharing with Piro?" });
    expect(confirm).toHaveTextContent(/the squad keeps the minutes/i);
    expect(stop).not.toHaveBeenCalled();
    readers(PIRO);
    await user.click(within(confirm).getByRole("button", { name: "Stop sharing" }));
    expect(
      await within(status()).findByText("Piro cannot read these minutes.")
    ).toBeInTheDocument();
    expect(stop).toHaveBeenCalledWith(7, "project_manager");
    expect(within(status()).queryByRole("button")).toBeNull();
    const dialog = await openShare(user, "Share again");
    expect(dialog).toHaveTextContent(/project manager, Piro\?/i);
    readers({ ...PIRO, shared_at: SHARED_AT });
    await user.click(within(dialog).getByRole("button", { name: "Share again" }));
    expect(await within(status()).findByText("Shared with Piro.")).toBeInTheDocument();
    expect(spies().share).toHaveBeenCalledWith(7, 0, 9);
  });

  it("leaves out who is not assigned, and the squad is not held back", async () => {
    readers(null);
    const user = await open(squad({ guests: [] }));
    expect(await within(status()).findByText("No Project Manager paired.")).toBeInTheDocument();
    const dialog = await openShare(user);
    expect(dialog).toHaveTextContent("Share these minutes with your squad?");
    expect(dialog).not.toHaveTextContent(/hbpr|project manager/i);
    await user.click(within(dialog).getByRole("button", { name: "Share minutes" }));
    await waitFor(() => expect(spies().share).toHaveBeenCalledWith(7, 0, null));
  });

  it("speaks of any Project Manager while it cannot tell which one", async () => {
    vi.mocked(tlScorecardService.getMeetingReaders).mockRejectedValue(new Error("offline"));
    const user = await open(squad({ guests }));
    expect(await within(status()).findByRole("button", { name: "Try again" })).toBeInTheDocument();
    const dialog = await openShare(user);
    expect(dialog).toHaveTextContent(
      "Your squad and any assigned HBPR or paired Project Manager can read these minutes."
    );
    await user.click(within(dialog).getByRole("button", { name: "Share minutes" }));
    await waitFor(() => expect(spies().share).toHaveBeenCalledWith(7, 0, undefined));
  });

  it("asks again with the new name when the Project Manager changed meanwhile", async () => {
    const user = await open(squad({ guests }));
    await within(status()).findByText(/Piro cannot read/);
    const dialog = await openShare(user);
    spies().share.mockRejectedValueOnce(
      refusal(409, { detail: "Your Project Manager has changed." })
    );
    readers({ id: 11, name: "Nora", shared_at: null });
    await user.click(within(dialog).getByRole("button", { name: "Share minutes" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/has changed/);
    await waitFor(() => expect(dialog).toHaveTextContent(/project manager, Nora\?/i));
    await user.click(within(dialog).getByRole("button", { name: "Share minutes" }));
    await waitFor(() => expect(spies().share).toHaveBeenLastCalledWith(7, 0, 11));
  });

  it("minutes from before a pairing are given only by an explicit Share again", async () => {
    const user = await open(squad({ shared_at: SHARED_AT, guests }));
    const again = await screen.findByRole("button", { name: "Share again" });
    expect(again).toBeEnabled();
    expect(spies().share).not.toHaveBeenCalled();
    expect(await openShare(user, "Share again")).toHaveTextContent(/project manager, Piro\?/i);
  });

  it("the note goes to the current Project Manager, not to who sat in the meeting", async () => {
    readers({ id: 11, name: "Nora", shared_at: null });
    await open(squad({ guests: [] }));
    expect(
      await screen.findByText(/send this separately.*squad minutes.*Nora/i)
    ).toBeInTheDocument();
  });

  describe("a Project Manager paired after the meeting", () => {
    const ERROR =
      "The Project Manager was paired after this meeting, so they could not read this note.";
    const late = () =>
      vi.mocked(tlScorecardService.getMeetingReaders).mockResolvedValue({
        data: {
          project_manager: { id: 11, name: "Nora", shared_at: SHARED_AT },
          pm_note_error: ERROR,
        },
      } as never);

    it("is not said to read an earlier note, which can still be removed", async () => {
      late();
      const user = await open(squad({ shared_at: SHARED_AT, pm_note: "Old", guests }));
      expect(await screen.findByText(new RegExp(ERROR))).toBeInTheDocument();
      expect(screen.queryByText(/Nora (can read|reads|still reads)/)).toBeNull();
      const note = box(/note for your project manager/i);
      await user.type(note, " and more");
      expect(screen.queryByText(/Nora (can read|reads|still reads)/)).toBeNull();
      expect(screen.getByRole("button", { name: "Send note" })).toBeDisabled();
      await act(async () => void fireEvent.change(note, { target: { value: "" } }));
      await user.click(screen.getByRole("button", { name: "Remove note" }));
      await waitFor(() => expect(row.pm_note).toBe(""));
    });

    it("reads the squad minutes all the same", async () => {
      late();
      await open(squad({ shared_at: SHARED_AT, guests }));
      expect(await within(status()).findByText("Shared with Nora.")).toBeInTheDocument();
    });
  });

  it("a 1-on-1 keeps its own share by hand", async () => {
    await open(oneOnOne({ shared_at: SHARED_AT }));
    expect(await screen.findByRole("button", { name: "Share with Project Manager" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Shared" })).toBeDisabled();
  });
});

describe("a carried task that is not checked", () => {
  const carried = (extra: Partial<ActionItem> = {}) =>
    actionItem({
      id: 3,
      opened_in: 3,
      opened_on: "2026-12-01",
      review: { outcome: "pending", reason: "" },
      history: [],
      ...extra,
    });
  const status = () => screen.queryByRole("group", { name: /status of task 1/i });
  const check = (name: string) => screen.getByRole("button", { name });

  it("says so before Share is pressed, and Share goes to the check instead of failing", async () => {
    const user = await open(oneOnOne({ action_items: [carried()] }));
    expect(screen.getByText(/1 carried task to check before sharing/i)).toBeInTheDocument();
    await user.click(shareButton());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(check("Done")).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Go to task" }));
    expect(check("Done")).toHaveFocus();
    expect(spies().share).not.toHaveBeenCalled();
  });

  it("offers one way to say how the task went", async () => {
    await open(oneOnOne({ action_items: [carried()] }));
    expect(status()).toBeNull();
  });

  it("warns a squad leader that the report is not released until then", async () => {
    await open(
      squad({
        action_items: [carried({ employee: null })],
        release_due_at: "2099-12-09T09:00:00Z",
        guests: [{ user: 9, name: "Piro", role: "project_manager" }],
      } as Partial<LiveMeeting>)
    );
    expect(await screen.findByText(/will not go to the Project Manager and HBPR/i)).toBeTruthy();
  });

  it("shares once the reason is typed, saving it first", async () => {
    const user = await open(oneOnOne({ action_items: [carried()] }));
    await user.click(check("Still open"));
    await user.type(box(/why is task 1/i), "Supplier");
    const reviewItem = vi.spyOn(meetingsService, "reviewItem").mockImplementation(async () => {
      row = {
        ...row,
        action_items: [carried({ review: { outcome: "still_open", reason: "Supplier" } })],
      };
      return row;
    });
    await user.click(shareButton());
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: /^share tasks with/i })
    );
    await waitFor(() => expect(spies().share).toHaveBeenCalled());
    expect(reviewItem).toHaveBeenCalled();
  });

  it("is silent once every task is checked", async () => {
    await open(
      oneOnOne({ action_items: [carried({ review: { outcome: "still_open", reason: "x" } })] })
    );
    expect(screen.queryByText(/to check before sharing/i)).toBeNull();
    expect(status()).not.toBeNull();
  });
});

describe("who gets what from a share", () => {
  const LATER = "2099-12-09T09:00:00Z";
  const released = {
    release_due_at: "2026-12-09T09:00:00Z",
    finalised_at: "2026-12-09T09:00:00Z",
    read_only: "This report is locked.",
    can_share: true,
  };
  const phone = () =>
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 767px)",
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  afterEach(() => vi.unstubAllGlobals());

  it("keeps Share on a phone for a released report the squad does not have", async () => {
    phone();
    const user = await open(squad(released as Partial<LiveMeeting>));
    await user.click(shareButton(/^share minutes/i));
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText(/share the released report with your squad/i)
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/edit it and share again/i)).toBeNull();
  });

  it("offers no Share on a phone once the server refuses one", async () => {
    phone();
    await open(squad({ ...released, can_share: false } as Partial<LiveMeeting>));
    expect(screen.queryByRole("button", { name: /^share minutes/i })).toBeNull();
  });

  it("tells the leader an employee gets the tasks only", async () => {
    const user = await open(oneOnOne());
    await user.click(shareButton(/^share tasks with/i));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/gets the tasks of this 1-on-1 only/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/discussion notes, the allocation/i)).toBeInTheDocument();
  });

  it("says what the Project Manager gets before the hand share", async () => {
    await open(oneOnOne({ shared_at: "2026-12-08T10:00:00Z" }));
    const share = await screen.findByRole("button", { name: "Share with Project Manager" });
    expect(share).toHaveAccessibleDescription(/discussion notes, allocation, flags/i);
    expect(share).toHaveAccessibleDescription(/not your private notes/i);
  });

  it("says HBPR and Project Manager wait for the deadline, before and after the share", async () => {
    await open(squad({ release_due_at: LATER } as Partial<LiveMeeting>));
    expect(
      await screen.findByText(/your squad reads them once you share\. .*at its deadline/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/your project manager read the minutes once/i)).toBeNull();
  });

  it("does not say the HBPR can already read a shared report that is not released", async () => {
    await open(
      squad({ release_due_at: LATER, shared_at: "2026-12-08T10:00:00Z" } as Partial<LiveMeeting>)
    );
    expect(
      await screen.findByText(/your squad can read them\. .*at its deadline/i)
    ).toBeInTheDocument();
    expect(screen.queryByText("Your squad and its HBPR can read the minutes.")).toBeNull();
  });

  it("says private notes reach Word only when chosen", async () => {
    await open(oneOnOne());
    expect(await screen.findByText(/left out of word unless you tick/i)).toBeInTheDocument();
    expect(screen.queryByText(/never shared or exported/i)).toBeNull();
    // Calm vault, not a warning: neutral surface, no warning tone wash.
    const header = screen.getByRole("heading", { name: "Private notes" }).parentElement
      ?.parentElement;
    expect(header?.className).toContain("bg-muted");
    expect(header?.className).not.toContain("tone-warning");
  });
});
