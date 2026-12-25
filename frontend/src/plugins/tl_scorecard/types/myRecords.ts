import type { SharedMinutes } from "@/types/meetingMinutes";

export interface MyOneOnOne {
  id: number;
  occurred_on: string;
  with_name: string;
  summary: string;
  /** The summary in parts; null for a meeting logged with the old form. */
  minutes?: SharedMinutes | null;
}

/** A squad meeting summary shared with the members of that squad. */
export interface MyTeamMeeting {
  id: number;
  occurred_on: string;
  with_name: string;
  team_name: string;
  summary: string;
  minutes?: SharedMinutes | null;
}

/** A Manager meeting summary (the counterparty is a Manager). */
export interface MyManagerSync {
  id: number;
  occurred_on: string;
  with_name: string;
  summary: string;
}

export interface MyPip {
  id: number;
  status: "active" | "completed" | "cancelled";
  start_date: string;
  closed_on: string | null;
  shared_notes: string;
}

export interface MyEprCycle {
  id: number;
  year: number;
  goal_setting_completed_at: string | null;
  mid_year_completed_at: string | null;
  final_review_completed_at: string | null;
  goals: { id: number; description: string }[];
  /** Stage summaries the TL marked "Shared with employee". */
  stage_summaries: { stage: string; summary: string }[];
}

export interface MyNextOneOnOne {
  with_name: string;
  next_due_on: string;
  cadence_display: string;
}

export interface MyRecords {
  one_on_ones: MyOneOnOne[];
  /** Date of the next recurring 1-on-1 with the current leader; null without a schedule. */
  next_one_on_one: MyNextOneOnOne | null;
  pips: MyPip[];
  epr_cycles: MyEprCycle[];
  team_meetings?: MyTeamMeeting[];
  manager_syncs?: MyManagerSync[];
}
