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
  it("names the team member and the PM for a 1-on-1", () => {
    expect(meetingShareCopy(meeting({}), "Pia Manager")).toEqual({
      fieldLabel: "Summary for the team member",
      helper: "Read by Jane and by your Project Manager.",
    });
  });

  it("drops the PM from a 1-on-1 when unpaired", () => {
    expect(meetingShareCopy(meeting({}), null).helper).toBe("Read by Jane.");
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

  it("never names the PM for a squad meeting", () => {
    expect(meetingShareCopy(meeting({ meeting_type: "team_meeting" }), "Pia Manager")).toEqual({
      fieldLabel: "Summary for the squad",
      helper:
        "Read by your members of this squad and your HR partner, not by your Project Manager.",
    });
  });

  it("still names a possible Project Manager while the pairing is unknown", () => {
    const meeting = { meeting_type: "one_on_one", counterparty_name: "Ana" } as never;
    expect(meetingShareCopy(meeting, undefined).helper).toBe(
      "Read by Ana and by your Project Manager, if you have one."
    );
  });
});
