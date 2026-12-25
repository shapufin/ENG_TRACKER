import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import { meetingsService, staleRow } from "./meetingsService";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

const LIVE = "/plugins/tl_scorecard/live-meetings/";
const ITEMS = "/plugins/tl_scorecard/action-items/";
const TEMPLATES = "/plugins/tl_scorecard/meeting-templates/";
const row = { id: 7 };

describe("meetingsService", () => {
  beforeEach(() => {
    for (const method of ["get", "post", "patch", "delete"] as const) {
      vi.mocked(api[method]).mockReset().mockResolvedValue({ data: row });
    }
  });

  it.each([
    [
      "start",
      () => meetingsService.start({ meeting_type: "one_on_one", counterparty: 3 }),
      "post",
      [`${LIVE}start/`, { meeting_type: "one_on_one", counterparty: 3 }],
    ],
    ["get", () => meetingsService.get(7), "get", [`${LIVE}7/`]],
    [
      "save",
      () => meetingsService.save(7, { revision: 2, sections: { workload: ["a"] } }),
      "patch",
      [`${LIVE}7/`, { revision: 2, sections: { workload: ["a"] } }],
    ],
    ["share", () => meetingsService.share(7, 2), "post", [`${LIVE}7/share/`, { revision: 2 }]],
    ["sharedMinutes", () => meetingsService.sharedMinutes(7), "get", [`${LIVE}7/minutes/`]],
    [
      "getConfidential",
      () => meetingsService.getConfidential(7),
      "get",
      [`${LIVE}7/confidential/`],
    ],
    [
      "saveConfidential",
      () => meetingsService.saveConfidential(7, { revision: 0, attrition_risk: "low" }),
      "patch",
      [`${LIVE}7/confidential/`, { revision: 0, attrition_risk: "low" }],
    ],
    ["listTemplates", () => meetingsService.listTemplates(), "get", [`${TEMPLATES}`]],
    [
      "publishTemplate",
      () =>
        meetingsService.publishTemplate({
          meeting_type: "team_meeting",
          version: 1,
          sections: [],
          guide: null,
        }),
      "post",
      [TEMPLATES, { meeting_type: "team_meeting", version: 1, sections: [], guide: null }],
    ],
    [
      "createItem",
      () => meetingsService.createItem({ meeting: 7, text: "Order laptop" }),
      "post",
      [ITEMS, { meeting: 7, text: "Order laptop" }],
    ],
    [
      "updateItem",
      () => meetingsService.updateItem(4, { revision: 1, escalate: true }),
      "patch",
      [`${ITEMS}4/`, { revision: 1, escalate: true }],
    ],
    [
      "closeItem outside a meeting",
      () => meetingsService.closeItem(4, 1, null),
      "post",
      [`${ITEMS}4/close/`, { revision: 1, meeting: null }],
    ],
    [
      "reopenItem",
      () => meetingsService.reopenItem(4, 1),
      "post",
      [`${ITEMS}4/reopen/`, { revision: 1 }],
    ],
  ] as const)(
    "%s sends the right request and returns the row",
    async (_name, call, method, args) => {
      await expect(call()).resolves.toBe(row);
      expect(api[method]).toHaveBeenCalledExactlyOnceWith(...args);
    }
  );

  it("discards a meeting and deletes an item", async () => {
    await meetingsService.discard(7);
    await meetingsService.deleteItem(4);
    expect(vi.mocked(api.delete).mock.calls).toEqual([[`${LIVE}7/`], [`${ITEMS}4/`]]);
  });

  it("lists the action items of every page", async () => {
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: { results: [{ id: 1 }], next: "http://x/?page=2" } })
      .mockResolvedValueOnce({ data: { results: [{ id: 2 }], next: null } });
    expect((await meetingsService.listItems()).map((item) => item.id)).toEqual([1, 2]);
    expect(vi.mocked(api.get).mock.calls[0][0]).toBe(ITEMS);
  });

  it("reads the current row from a stale answer only", () => {
    const answer = (status: number, data: unknown) => ({ response: { status, data } });
    expect(staleRow(answer(409, { detail: "Changed", current: row }))).toBe(row);
    expect(staleRow(answer(409, { detail: "This meeting was shared" }))).toBeNull();
    expect(staleRow(answer(400, { current: row }))).toBeNull();
    expect(staleRow(new Error("Network"))).toBeNull();
  });
});
