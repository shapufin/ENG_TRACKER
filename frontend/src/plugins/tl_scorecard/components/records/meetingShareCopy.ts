import type { Meeting } from "../../types/tlScorecard";

export interface MeetingShareCopy {
  fieldLabel: string;
  helper: string;
}

/**
 * Who reads a shared meeting summary depends on the meeting type. A Manager
 * meeting names the Project Manager while one is paired; a 1-on-1 never does,
 * because it reaches a PM or HBPR only by a separate share. Squad summaries never
 * reach a Project Manager (docs/hbpr-and-scorecard.md, "Who reads what").
 */
export const meetingShareCopy = (
  meeting: Meeting,
  /** Name, null when unpaired, undefined while unknown (loading or failed). */
  pmName: string | null | undefined
): MeetingShareCopy => {
  // Never leave out a possible reader: an unknown PM is named as a possibility.
  const pm =
    pmName === undefined ? "your Project Manager, if you have one" : "your Project Manager";
  const mayHavePm = pmName !== null;
  const counterparty = meeting.counterparty_name ?? "the other person";
  if (meeting.meeting_type === "tl_sync") {
    return {
      fieldLabel: "Summary for the Manager",
      helper: mayHavePm
        ? `Read by ${counterparty}, your HR partner and ${pm}.`
        : `Read by ${counterparty} and your HR partner.`,
    };
  }
  if (meeting.meeting_type === "team_meeting") {
    return {
      fieldLabel: "Summary for the squad",
      helper:
        "Read by your members of this squad and your HR partner, not by your Project Manager.",
    };
  }
  return {
    fieldLabel: "Summary for the team member",
    helper: `Read by ${counterparty}. Anyone you have shared this 1-on-1 with reads it too.`,
  };
};
