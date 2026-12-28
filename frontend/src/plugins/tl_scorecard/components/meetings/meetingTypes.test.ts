import { expect, it } from "vitest";
import { LIVE_MEETING_TYPES, meetingType } from "./meetingTypes";

it("knows the types that have a live page, in the order of the switches", () => {
  expect(LIVE_MEETING_TYPES).toEqual(["one_on_one", "team_meeting"]);
});

it("refuses an unknown type instead of treating it as another one", () => {
  for (const type of ["tl_sync", "", "toString"]) expect(() => meetingType(type)).toThrow(type);
});

it("only a 1-on-1 has private notes, and only a squad meeting a note for the PM", () => {
  const having = (test: (type: ReturnType<typeof meetingType>) => boolean) =>
    LIVE_MEETING_TYPES.filter((type) => test(meetingType(type)));
  expect(having((type) => type.hasPrivateNotes)).toEqual(["one_on_one"]);
  expect(having((type) => type.hasPmNote)).toEqual(["team_meeting"]);
});

it("hands minutes to the Project Manager only, and never promises the HBPR a 1-on-1", () => {
  for (const type of LIVE_MEETING_TYPES)
    expect(meetingType(type).shareRoles).toEqual(["project_manager"]);
  const { handReaders, notIncluded, escalateLabel, escalationReaders } = meetingType("one_on_one");
  expect([handReaders, notIncluded, escalateLabel, escalationReaders].join(" ")).not.toContain(
    "HBPR"
  );
});
