import type { LiveMeeting, LiveMeetingType, StartMeetingPayload } from "../../types/meetings";
import type { MeetingShareRole } from "../../types/tlScorecard";
import { MEETINGS_PATH } from "./meetingMeta";

/** What the screens must know of one type of live meeting. The server's side is `meeting_types.py`. */
interface MeetingTypeDefinition {
  /** In a sentence. */
  noun: string;
  /** Where the header keeps the name of who it is held with. */
  nameKey: "employee" | "team";
  /** Who reads the minutes first, in a sentence. */
  heldWith: "employee" | "squad";
  icon: "person" | "group";
  /** The tab that lists this type: where "Back" and a discard go. */
  listPath: string;
  /** Never shown for a type that does not say so. */
  hasPrivateNotes: boolean;
  hasPmNote: boolean;
  /** Who may be given the minutes by hand. */
  shareRoles: MeetingShareRole[];
  /** Said above who reads: who gets the minutes with the share itself. */
  readersNote: { shared: string; notShared: string } | null;
  /** `target` is the employee of a 1-on-1; a squad meeting is with all direct reports. */
  startPayload: (target: number) => StartMeetingPayload;
  /** Who can own an action, beside the author. */
  members: (
    meeting: Pick<LiveMeeting, "attendees" | "counterparty">,
    name: string
  ) => { user: number | null; name: string }[];
  /** On the share button. */
  shareLabel: (name: string) => string;
  /** In a sentence. */
  readers: (name: string) => string;
  notIncluded: string;
  /** Who sees the flag of a task, while a Project Manager is paired. */
  flagHint: string;
}

const MEETING_TYPES: Record<LiveMeetingType, MeetingTypeDefinition> = {
  one_on_one: {
    noun: "1-on-1",
    nameKey: "employee",
    heldWith: "employee",
    icon: "person",
    listPath: MEETINGS_PATH,
    hasPrivateNotes: true,
    hasPmNote: false,
    shareRoles: ["project_manager"], // never the HBPR
    readersNote: null,
    startPayload: (counterparty) => ({ meeting_type: "one_on_one", counterparty }),
    members: ({ counterparty }, name) => [{ user: counterparty, name }],
    shareLabel: (name) => `Share with ${name.split(" ")[0]}`,
    readers: (name) => name,
    notIncluded:
      "Not included: your private notes, the allocation and which tasks are flagged. Your Project Manager reads it only when you share it by hand.",
    flagHint: "Your Project Manager sees the flag only if you share the minutes with them.",
  },
  team_meeting: {
    noun: "squad meeting",
    nameKey: "team",
    heldWith: "squad",
    icon: "group",
    listPath: "/tl-scorecard?tab=evidence",
    hasPrivateNotes: false,
    hasPmNote: true,
    shareRoles: [], // the share itself reaches the HBPR and the paired Project Manager
    readersNote: {
      shared: "Your squad and its HBPR can read the minutes.",
      notShared:
        "Your squad, its HBPR and your Project Manager read the minutes once you share them.",
    },
    startPayload: () => ({ meeting_type: "team_meeting" }),
    members: ({ attendees }) => attendees.filter((person) => person.role === "member"),
    shareLabel: () => "Share minutes",
    readers: () => "the squad",
    notIncluded: "Only your Project Manager sees which tasks are flagged.",
    // The HBPR reads the squad's version, which never has the flag.
    flagHint:
      "Only your Project Manager sees the flag in shared minutes. Everyone who reads the minutes sees the task.",
  },
};

export const LIVE_MEETING_TYPES = Object.keys(MEETING_TYPES) as LiveMeetingType[];

/** An unknown type is an error, so it never gets the screen of another one. */
export function meetingType(type: string): MeetingTypeDefinition {
  if (!Object.hasOwn(MEETING_TYPES, type)) throw new Error(`No live meeting of type "${type}"`);
  return MEETING_TYPES[type as LiveMeetingType];
}
