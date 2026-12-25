import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { BrowserRouter, Link, MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLogout } from "@/hooks/useLogout";
import { clearSessionDrafts } from "@/lib/sessionDrafts";
import { meetingsService } from "../../services/meetingsService";
import { tlScorecardService } from "../../services/tlScorecardService";
import type { ActionItem, ConfidentialBlock, LiveMeeting } from "../../types/meetings";
import { MeetingEditor } from "./MeetingEditor";
import { meetingKey } from "./meetingMeta";
import { actionItem, oneOnOne, squad } from "./testMeetings";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const auth = vi.hoisted(() => ({ requestLogout: (_after: () => void) => {} }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: 1 }, ...auth }) }));
vi.mock("../../services/tlScorecardService", () => ({
  listAllPages: vi.fn(),
  tlScorecardService: {
    getMeetingReaders: vi.fn(),
    shareMeetingWith: vi.fn(),
    stopSharingMeeting: vi.fn(),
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
    data: { project_manager: { name: "Piro", shared_at: null }, hbpr: null },
  } as never);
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

  it("a meeting of a closed year cannot be typed in", async () => {
    await open(oneOnOne({ read_only: "2026 is closed, so its meetings are read-only." }));
    expect(screen.getByText(/2026 is closed/)).toBeInTheDocument();
    expect(box(/^workload/i)).toBeDisabled();
    expect(shareButton()).toBeDisabled();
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
    await user.click(screen.getByRole("button", { name: /escalate to pm\/hbpr/i }));
    await waitFor(() => expect(row.action_items[0].escalate).toBe(true));
    await user.click(screen.getByRole("button", { name: /^close action/i }));
    await user.click(await screen.findByRole("button", { name: /^reopen action/i }));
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
    expect(await screen.findByRole("alert")).toHaveTextContent("Close it instead.");
    expect(screen.getByRole("textbox", { name: "Action 1" })).toBeInTheDocument();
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
    expect(await screen.findByText(/not saved/i)).toBeInTheDocument();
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
