import { describe, expect, it } from "vitest";
import type { Meeting } from "../../types/tlScorecard";
import { meetingShareCopy } from "./meetingShareCopy";

const meeting = (overrides: Partial<Meeting>): Meeting =>
  ({
    id: 1,
    meeting_type: "one_on_one",
    organizer: 1,
    organizer_name: "Me",
    counterparty: 20,
    counterparty_name: "Jane",
    team: null,
    occurred_on: "2026-12-18",
    notes: "",
    shared_summary: "",
    shared_at: null,
    ...overrides,
  }) as Meeting;

describe("meetingShareCopy", () => {
  it("never names the PM for a 1-on-1, paired, unpaired or unknown", () => {
    for (const pmName of ["Pia Manager", null, undefined]) {
      expect(meetingShareCopy(meeting({}), pmName)).toEqual({
        fieldLabel: "Summary for the team member",
        helper: "Read by Jane. Anyone you have shared this 1-on-1 with reads it too.",
      });
    }
  });

  it("names the Manager, HR partner and PM for a Manager meeting", () => {
    expect(
      meetingShareCopy(meeting({ meeting_type: "tl_sync", counterparty_name: "Marco" }), "Pia")
    ).toEqual({
      fieldLabel: "Summary for the Manager",
      helper: "Read by Marco, your HR partner and your Project Manager.",
    });
    expect(
      meetingShareCopy(meeting({ meeting_type: "tl_sync", counterparty_name: "Marco" }), null)
        .helper
    ).toBe("Read by Marco and your HR partner.");
  });

  it("names the PM for a squad meeting, which reaches them with the squad", () => {
    const helper = (pmName: string | null | undefined) =>
      meetingShareCopy(meeting({ meeting_type: "team_meeting" }), pmName).helper;
    expect(helper("Pia Manager")).toBe(
      "Read by your members of this squad, your HR partner and your Project Manager, Pia Manager."
    );
    expect(helper(null)).toBe("Read by your members of this squad and your HR partner.");
    expect(helper(undefined)).toContain("your Project Manager, if you have one");
  });

  it("still names a possible Project Manager while the pairing is unknown", () => {
    expect(
      meetingShareCopy(meeting({ meeting_type: "tl_sync", counterparty_name: "Marco" }), undefined)
        .helper
    ).toBe("Read by Marco, your HR partner and your Project Manager, if you have one.");
  });
});
