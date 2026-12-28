import { StrictMode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearOfflineUserData } from "@/lib/offline/offlineQueue";
import type { ConfidentialBlock, LiveMeeting } from "../types/meetings";
import {
  confidentialFields,
  meetingFields,
  useMeetingAutosave,
  type ConfidentialFields,
  type MeetingFields,
} from "./useMeetingAutosave";

const meeting = (extra: Partial<LiveMeeting> = {}) =>
  ({
    id: 7,
    revision: 0,
    frequency: "",
    pm_note: "",
    onboarding_discussed: false,
    sections: { workload: [], blockers: [], growth: [] },
    details: { pulse_workload: null, pulse_autonomy: null },
    attendees: [{ user: 5, name: "Ana", role: "member", attended: null, absence_reason: "" }],
    ...extra,
  }) as unknown as LiveMeeting;

type Save = (body: Record<string, unknown> & { revision: number }) => Promise<LiveMeeting>;

/** A server with one row: it refuses a stale revision and merges the rest, like the API. */
const server = (row = meeting()) => {
  const state = { row };
  const save = vi.fn<Save>(async ({ revision, ...body }) => {
    if (revision !== state.row.revision) {
      throw { response: { status: 409, data: { detail: "Changed", current: state.row } } };
    }
    const sections = { ...state.row.sections, ...(body.sections as object) };
    const details = { ...state.row.details, ...(body.details as object) };
    state.row = { ...state.row, ...body, sections, details, revision: revision + 1 } as LiveMeeting;
    return state.row;
  });
  return { state, save };
};

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

const mount = (save: Save, row = meeting(), storageKey: string | undefined = "meeting-7") =>
  renderHook(
    (props: { row: LiveMeeting }) =>
      useMeetingAutosave<LiveMeeting, MeetingFields>({
        row: props.row,
        fields: meetingFields,
        save,
        storageKey,
      }),
    { initialProps: { row } }
  );

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const stored = () => JSON.stringify({ ...sessionStorage }) + JSON.stringify({ ...localStorage });
const NETWORK = Object.assign(new Error("Network Error"), { code: "ERR_NETWORK" });

describe("useMeetingAutosave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    localStorage.clear();
  });
  afterEach(() => vi.useRealTimers());

  it("saves once, 0.8 s after the last key, and sends only what changed", async () => {
    const { save } = server();
    const { result } = mount(save);
    expect(result.current.status).toBe("idle");
    act(() => result.current.change("sections.workload", "- To"));
    await wait(700);
    act(() => result.current.change("sections.workload", "- Too many calls"));
    act(() => result.current.change("details.pulse_workload", 4));
    act(() => result.current.change("attendance.5", { attended: false, absence_reason: "leave" }));
    expect(result.current.status).toBe("unsaved");
    await wait(799);
    expect(save).not.toHaveBeenCalled();
    await wait(1);
    expect(save).toHaveBeenCalledExactlyOnceWith({
      revision: 0,
      sections: { workload: ["Too many calls"] },
      details: { pulse_workload: 4 },
      attendance: [{ user: 5, attended: false, absence_reason: "leave" }],
    });
    expect(result.current.status).toBe("saved");
    expect(result.current.savedAt).toBeInstanceOf(Date);
  });

  it("saves at once when the field is left", async () => {
    const { save } = server();
    const { result } = mount(save);
    act(() => result.current.change("pm_note", "Note"));
    act(() => result.current.leave("pm_note"));
    await wait(0);
    expect(save).toHaveBeenCalledExactlyOnceWith({ revision: 0, pm_note: "Note" });
  });

  it("does not touch the text being typed, blank line included", async () => {
    const { save } = server();
    const { result } = mount(save);
    act(() => result.current.change("sections.workload", "One\n\n"));
    await wait(800);
    expect(result.current.status).toBe("saved");
    expect(result.current.value("sections.workload")).toBe("One\n\n");
    act(() => result.current.change("sections.workload", "One\n\n\n"));
    await wait(5000);
    expect(save).toHaveBeenCalledTimes(1); // another blank line changes nothing to save
    act(() => result.current.leave("sections.workload"));
    expect(result.current.value("sections.workload")).toBe("One");
  });

  it("sends one request at a time and keeps what is typed during a slow one", async () => {
    const slow = deferred<LiveMeeting>();
    const save = vi.fn<Save>().mockReturnValueOnce(slow.promise);
    const { result } = mount(save);
    act(() => result.current.change("sections.workload", "One"));
    await wait(800);
    act(() => result.current.change("sections.workload", "One\nTwo"));
    await wait(3000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("saving");
    const first = meeting({
      revision: 1,
      sections: { workload: ["One"], blockers: [], growth: [] },
    });
    save.mockResolvedValueOnce({
      ...first,
      revision: 2,
      sections: { ...first.sections, workload: ["One", "Two"] },
    });
    await act(async () => slow.resolve(first));
    await wait(0);
    expect(result.current.value("sections.workload")).toBe("One\nTwo");
    expect(save).toHaveBeenLastCalledWith({ revision: 1, sections: { workload: ["One", "Two"] } });
    expect(save).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe("saved");
  });

  it("never sends the same text again when the server stores it differently", async () => {
    const save = vi.fn<Save>(async ({ revision }) =>
      meeting({ revision: revision + 1, pm_note: "Stored another way" })
    );
    const { result } = mount(save);
    act(() => result.current.change("pm_note", "Typed"));
    await wait(60_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("saved");
  });

  it("retries by itself while offline, and at once when the connection is back", async () => {
    const { save, state } = server();
    const { result } = mount(save);
    save.mockRejectedValueOnce(NETWORK).mockRejectedValueOnce(NETWORK);
    act(() => result.current.change("pm_note", "Note"));
    await wait(800);
    expect(result.current.status).toBe("offline");
    expect(result.current.value("pm_note")).toBe("Note");
    await wait(5000);
    expect(save).toHaveBeenCalledTimes(2);
    act(() => void window.dispatchEvent(new Event("online")));
    await wait(0);
    expect(state.row.pm_note).toBe("Note");
    expect(result.current.status).toBe("saved");
  });

  it("retries a server error but not a refusal, which waits for the next change", async () => {
    const { save } = server();
    const { result } = mount(save);
    save.mockRejectedValueOnce({ response: { status: 503 } });
    act(() => result.current.change("pm_note", "Note"));
    await wait(800);
    expect(result.current.status).toBe("retrying");
    await wait(5000);
    expect(result.current.status).toBe("saved");

    const refusal = { response: { status: 400, data: { pm_note: ["No"] } } };
    save.mockRejectedValueOnce(refusal);
    act(() => result.current.change("pm_note", "Other"));
    await wait(120_000);
    expect(result.current).toMatchObject({ status: "failed", error: refusal });
    expect(result.current.value("pm_note")).toBe("Other");
    expect(save).toHaveBeenCalledTimes(3);
    act(() => result.current.change("pm_note", "Better"));
    await wait(800);
    expect(result.current).toMatchObject({ status: "saved", error: null });
  });

  it("merges a change made elsewhere in another field", async () => {
    const { save, state } = server();
    const { result } = mount(save);
    state.row = meeting({ revision: 3, pm_note: "From the other tab" });
    act(() => result.current.change("sections.workload", "Mine"));
    await wait(800);
    expect(save.mock.calls.map(([body]) => body.revision)).toEqual([0, 3]);
    expect(state.row).toMatchObject({
      pm_note: "From the other tab",
      sections: { workload: ["Mine"] },
    });
    expect(result.current.status).toBe("saved");
    expect(result.current.value("pm_note")).toBe("From the other tab");
  });

  it.each([
    ["mine", ["Mine"]],
    ["theirs", ["Theirs"]],
  ] as const)("asks when the same field changed elsewhere, then keeps %s", async (choice, kept) => {
    const { save, state } = server();
    const { result } = mount(save);
    const theirs = meeting({ revision: 3 });
    state.row = {
      ...theirs,
      sections: { ...theirs.sections, workload: ["Theirs"] },
    } as LiveMeeting;
    act(() => result.current.change("sections.workload", "Mine"));
    act(() => result.current.change("pm_note", "Another field"));
    await wait(800);
    expect(result.current.status).toBe("conflict");
    expect(result.current.conflicts).toEqual([
      { field: "sections.workload", mine: "Mine", theirs: "Theirs" },
    ]);
    expect(state.row).toMatchObject({
      pm_note: "Another field",
      sections: { workload: ["Theirs"] },
    });
    await expect(act(() => result.current.flush())).resolves.toBe(false);
    expect(state.row.sections.workload).toEqual(["Theirs"]);

    act(() => result.current.resolve("sections.workload", choice));
    await wait(800);
    expect(state.row.sections.workload).toEqual(kept);
    expect(result.current).toMatchObject({ status: "saved", conflicts: [] });
    expect(result.current.value("sections.workload")).toBe(kept[0]);
  });

  it("does not call its own late save a conflict", async () => {
    // The first request timed out here but was stored there.
    const { save, state } = server();
    const { result } = mount(save);
    save.mockRejectedValueOnce(NETWORK);
    act(() => result.current.change("pm_note", "One"));
    await wait(800);
    state.row = meeting({ revision: 1, pm_note: "One" });
    act(() => result.current.change("pm_note", "One two"));
    await wait(800);
    expect(result.current).toMatchObject({ status: "saved", conflicts: [] });
    expect(state.row.pm_note).toBe("One two");
  });

  it("undoes on the server too when the answer of a save was lost", async () => {
    const { save, state } = server();
    const { result } = mount(save);
    save.mockRejectedValueOnce(NETWORK);
    act(() => result.current.change("pm_note", "Note"));
    await wait(800);
    state.row = meeting({ revision: 1, pm_note: "Note" });
    act(() => result.current.change("pm_note", ""));
    await wait(800);
    expect(state.row.pm_note).toBe("");
    expect(result.current).toMatchObject({ status: "saved", conflicts: [] });
  });

  it.each(["still typing", "field left"])(
    "undoes to the text saved before when the answer of a save was lost (%s)",
    async (focus) => {
      const { save, state } = server();
      const { result } = mount(save);
      act(() => result.current.change("pm_note", "One"));
      await wait(800);
      expect(result.current.status).toBe("saved");
      save.mockImplementationOnce(async ({ revision, ...body }) => {
        state.row = { ...state.row, ...body, revision: revision + 1 } as LiveMeeting;
        throw NETWORK; // stored there, not answered here
      });
      act(() => result.current.change("pm_note", "One two"));
      await wait(800);
      expect(state.row.pm_note).toBe("One two");
      act(() => result.current.change("pm_note", "One"));
      if (focus === "field left") act(() => result.current.leave("pm_note"));
      await expect(act(() => result.current.flush())).resolves.toBe(true);
      expect(state.row.pm_note).toBe("One");
      expect(result.current).toMatchObject({ status: "saved", conflicts: [] });
      expect(result.current.value("pm_note")).toBe("One");
    }
  );

  it("saves the other fields when one value is refused", async () => {
    const { save, state } = server();
    const accept = save.getMockImplementation()!;
    const refusal = {
      response: { status: 400, data: { details: { pulse_autonomy: ["Too low"] } } },
    };
    save.mockImplementation(async (body) => {
      const { pulse_autonomy } = (body.details ?? {}) as { pulse_autonomy?: number };
      if (pulse_autonomy !== undefined && pulse_autonomy < 0) throw refusal;
      return accept(body);
    });
    const { result } = mount(save);
    act(() => result.current.change("sections.workload", "Good"));
    act(() => result.current.change("details.pulse_autonomy", -1));
    act(() => result.current.change("details.pulse_workload", 4));
    act(() => result.current.change("pm_note", "Note"));
    await wait(800);
    expect(state.row).toMatchObject({
      sections: { workload: ["Good"] },
      details: { pulse_workload: 4, pulse_autonomy: null },
      pm_note: "Note",
    });
    expect(result.current).toMatchObject({ status: "failed", error: refusal });
    expect(result.current.value("details.pulse_autonomy")).toBe(-1);
    expect(stored()).toContain("pulse_autonomy");

    // The refused value is not sent again with the next change of another field.
    save.mockClear();
    act(() => result.current.change("pm_note", "Longer note"));
    await wait(60_000);
    expect(save).toHaveBeenCalledExactlyOnceWith({
      revision: expect.any(Number),
      pm_note: "Longer note",
    });
    expect(result.current).toMatchObject({ status: "failed", error: refusal });

    // `flush` asks again, once.
    save.mockClear();
    await expect(act(() => result.current.flush())).resolves.toBe(false);
    expect(save).toHaveBeenCalledTimes(1);

    act(() => result.current.change("details.pulse_autonomy", 3));
    await wait(800);
    expect(state.row.details).toMatchObject({ pulse_autonomy: 3 });
    expect(result.current).toMatchObject({ status: "saved", error: null });
  });

  it("has nothing to send once refused text is undone", async () => {
    const save = vi.fn<Save>().mockRejectedValue({ response: { status: 400 } });
    const { result } = mount(save);
    act(() => result.current.change("pm_note", "Note"));
    await wait(800);
    act(() => result.current.change("pm_note", ""));
    await wait(800);
    expect(save).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ status: "idle", error: null });
    expect(sessionStorage).toHaveLength(0);
  });

  it("does not loop on a server that always answers stale", async () => {
    const row = meeting();
    const save = vi
      .fn<Save>()
      .mockRejectedValue({ response: { status: 409, data: { current: row } } });
    const { result } = mount(save, row);
    act(() => result.current.change("pm_note", "Note"));
    await wait(800);
    expect(save).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("failed");
  });

  it("takes a newer row from the page and ignores an older one", () => {
    const { result, rerender } = mount(server().save);
    rerender({ row: meeting({ revision: 2, pm_note: "Newer" }) });
    expect(result.current.value("pm_note")).toBe("Newer");
    rerender({ row: meeting({ revision: 1, pm_note: "Older" }) });
    expect(result.current.value("pm_note")).toBe("Newer");
  });

  it("holds back a section over the limit, saves the rest and says so to flush", async () => {
    const { save, state } = server();
    const { result } = mount(save);
    act(() => result.current.change("sections.workload", "x".repeat(501)));
    act(() => result.current.change("pm_note", "Note"));
    await expect(act(() => result.current.flush())).resolves.toBe(false);
    expect(save).toHaveBeenCalledExactlyOnceWith({ revision: 0, pm_note: "Note" });
    expect(result.current.status).toBe("unsaved");
    expect(result.current.value("sections.workload")).toHaveLength(501);
    act(() => result.current.change("sections.workload", "Short"));
    await expect(act(() => result.current.flush())).resolves.toBe(true);
    expect(state.row.sections.workload).toEqual(["Short"]);
  });

  it("flush waits for the running save and tells when one failed", async () => {
    const slow = deferred<LiveMeeting>();
    const save = vi.fn<Save>().mockReturnValueOnce(slow.promise).mockRejectedValue(NETWORK);
    const { result } = mount(save);
    act(() => result.current.change("pm_note", "One"));
    await wait(800);
    act(() => result.current.change("pm_note", "Two"));
    let saved: boolean | undefined;
    act(() => void result.current.flush().then((ok) => (saved = ok)));
    await wait(0);
    expect(saved).toBeUndefined();
    await act(async () => slow.resolve(meeting({ revision: 1, pm_note: "One" })));
    await wait(0);
    expect(save).toHaveBeenLastCalledWith({ revision: 1, pm_note: "Two" });
    expect(saved).toBe(false);
  });

  it("brings unsaved text back after a reload and saves it", async () => {
    const first = mount(vi.fn<Save>().mockRejectedValue(NETWORK));
    act(() => first.result.current.change("sections.workload", "Half a sen"));
    first.unmount();
    await wait(0);
    const { save, state } = server();
    const { result } = mount(save);
    expect(result.current.value("sections.workload")).toBe("Half a sen");
    await wait(800);
    expect(state.row.sections.workload).toEqual(["Half a sen"]);
    expect(sessionStorage).toHaveLength(0);
  });

  it("asks after a reload when the field changed elsewhere meanwhile", async () => {
    const first = mount(vi.fn<Save>().mockRejectedValue(NETWORK));
    act(() => first.result.current.change("pm_note", "Mine"));
    first.unmount();
    await wait(0);
    const { save } = server(meeting({ revision: 4, pm_note: "Theirs" }));
    const { result } = mount(save, meeting({ revision: 4, pm_note: "Theirs" }));
    await wait(5000);
    expect(result.current.conflicts).toEqual([
      { field: "pm_note", mine: "Mine", theirs: "Theirs" },
    ]);
    expect(save).not.toHaveBeenCalled();
  });

  it("saves when the page is left before the 0.8 s are over", async () => {
    const { save, state } = server();
    const { result, unmount } = mount(save);
    act(() => result.current.change("pm_note", "Last words"));
    unmount();
    await wait(0);
    expect(state.row.pm_note).toBe("Last words");
    expect(sessionStorage).toHaveLength(0);
  });

  it("forgets everything on discard, also when an answer comes late", async () => {
    const slow = deferred<LiveMeeting>();
    const save = vi.fn<Save>().mockReturnValueOnce(slow.promise);
    const { result } = mount(save);
    act(() => result.current.change("pm_note", "One"));
    await wait(800);
    act(() => result.current.change("pm_note", "Two"));
    act(() => result.current.discard());
    await act(async () => slow.reject(NETWORK));
    await wait(60_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(sessionStorage).toHaveLength(0);
  });

  it("ignores what is typed after a discard", async () => {
    const { save } = server();
    const { result } = mount(save);
    act(() => result.current.discard());
    act(() => result.current.change("pm_note", "Late"));
    await wait(60_000);
    expect(save).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
  });

  it("does not write the copy again when its own save ends the session", async () => {
    const save = vi.fn<Save>(async () => {
      clearOfflineUserData(); // what `api.ts` does before it passes the 401 on
      throw { response: { status: 401 } };
    });
    const { result, unmount } = mount(save);
    act(() => result.current.change("pm_note", "Note"));
    expect(stored()).toContain("Note");
    await wait(800);
    expect(save).toHaveBeenCalledTimes(1);
    expect(sessionStorage).toHaveLength(0);
    // The page is still open until the browser has left it.
    act(() => result.current.change("pm_note", "Note, longer"));
    act(() => result.current.leave("pm_note"));
    await expect(act(() => result.current.flush())).resolves.toBe(false);
    expect(sessionStorage).toHaveLength(0);
    unmount();
    await wait(60_000);
    expect(sessionStorage).toHaveLength(0);
  });

  it("keeps a copy again for a page opened after the next sign-in", () => {
    clearOfflineUserData();
    const { result } = mount(vi.fn<Save>().mockRejectedValue(NETWORK));
    act(() => result.current.change("pm_note", "Note"));
    expect(stored()).toContain("Note");
  });

  it("works without browser storage", async () => {
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const { save, state } = server();
    const { result } = mount(save);
    act(() => result.current.change("pm_note", "Note"));
    await wait(800);
    expect(state.row.pm_note).toBe("Note");
    full.mockRestore();
  });

  it("never puts confidential text in the browser's storage", async () => {
    const write = vi.spyOn(Storage.prototype, "setItem");
    const row = {
      attrition_risk: "",
      key_signals: "",
      escalation_needed: false,
      escalation_topic: "",
      escalation_date: null,
      revision: 0,
    } as ConfidentialBlock;
    const save = vi.fn().mockRejectedValue(NETWORK);
    const { result, unmount } = renderHook(() =>
      useMeetingAutosave<ConfidentialBlock, ConfidentialFields>({
        row,
        fields: confidentialFields,
        save,
        storageKey: "confidential-7", // a mistake of the page must not matter
      })
    );
    act(() => result.current.change("key_signals", "SECRET-MARK"));
    await wait(6000);
    expect(save).toHaveBeenLastCalledWith({ revision: 0, key_signals: "SECRET-MARK" });
    expect(result.current.status).toBe("offline");
    unmount();
    await wait(6000);
    expect(write).not.toHaveBeenCalled();
    expect(stored()).not.toContain("SECRET-MARK");
    write.mockRestore();
  });

  it("works in strict mode, where effects run twice", async () => {
    const { save } = server();
    const row = meeting();
    const { result } = renderHook(
      () => useMeetingAutosave<LiveMeeting, MeetingFields>({ row, fields: meetingFields, save }),
      { wrapper: StrictMode }
    );
    act(() => result.current.change("pm_note", "Note"));
    await wait(800);
    expect(save).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("saved");
  });
});
