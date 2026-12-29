/** Template meetings: the bodies of `live-meetings/` and `action-items/` (docs/lm-meetings.md). */

import type { SharedMinutes } from "@/types/meetingMinutes";

export type LiveMeetingType = "one_on_one" | "team_meeting";
export type MeetingFrequency = "weekly" | "biweekly" | "monthly";
export type AbsenceReason = "leave" | "shift" | "client_work" | "other";
export type AttendeeRole = "member" | "hrbp" | "project_manager" | "observer";
export type TopicType = "knowledge" | "improvement";
export type ActionItemStatus = "open" | "ongoing" | "closed";

/** Names as they were at the start; null when there was none. */
interface MeetingHeader {
  employee: string | null;
  team: string | null;
  clients: string[];
  manager: string | null;
  line_manager: string | null;
  hbpr: string | null;
  project_manager: string | null;
}

/** Help for the writer. Hints and questions are never part of the minutes. */
export interface MeetingTemplate {
  sections: { key: string; heading: string; hint: string }[];
  /** Only for a one-on-one: `core` every month, `odd` or `even` by the month of the meeting. */
  guide: { core: string[]; odd: string[]; even: string[] } | null;
}

/** The wording an admin published for one type of meeting. Version 0 = the original wording. */
export interface MeetingTemplateVersion {
  meeting_type: LiveMeetingType;
  version: number;
  published_at: string | null;
  published_by: string | null;
  texts: MeetingTemplate;
  original: MeetingTemplate;
}

/** Always a new version; `version` is the one these words were edited from. */
export type PublishTemplatePayload = MeetingTemplate &
  Pick<MeetingTemplateVersion, "meeting_type" | "version">;

export interface OneOnOneDetails {
  allocation_status: "active" | "idle_risk" | "";
  pulse_workload: number | null;
  pulse_autonomy: number | null;
  pulse_motivation: number | null;
  standby_load: "normal" | "high" | "critical" | "";
}

export interface TeamMeetingDetails {
  topic_type: TopicType | "";
  topic_title: string;
  team_pulse: number | null;
  next_topic_type: TopicType | "";
  next_presenter: string;
  next_topic: string;
}

export interface Attendance {
  /** Null = not recorded. */
  attended: boolean | null;
  absence_reason: AbsenceReason | "";
}

interface LiveAttendee extends Attendance {
  user: number;
  name: string;
  role: AttendeeRole;
}

export interface ActionItem {
  id: number;
  revision: number;
  employee: number | null;
  team: number | null;
  opened_in: number | null;
  /** The date of `opened_in`. */
  opened_on: string | null;
  closed_in: number | null;
  closed_on: string | null;
  owner: number | null;
  owner_name: string | null;
  text: string;
  due_date: string | null;
  status: ActionItemStatus;
  escalate: boolean;
  /** Only on a task carried into the meeting shown: what that meeting found. */
  review?: { outcome: ReviewOutcome | "pending"; reason: string };
  /** What earlier meetings found, oldest first. */
  history?: { date: string; outcome: ReviewOutcome; reason: string }[];
}

export type ReviewOutcome = "done" | "still_open" | "dropped";

interface LiveMeetingBase {
  id: number;
  template_version: number;
  revision: number;
  counterparty: number | null;
  team: number | null;
  occurred_on: string;
  started_at: string;
  minutes_due_at: string;
  first_shared_at: string | null;
  shared_at: string | null;
  /** Squad meetings only: when the report locks, and when it was released. */
  release_due_at: string | null;
  finalised_at: string | null;
  /** False in a closed year, and for a locked report that was never released. */
  can_share: boolean;
  edited_since_share: boolean;
  frequency: MeetingFrequency | "";
  header: MeetingHeader;
  template: MeetingTemplate;
  sections: Record<string, string[]>;
  attendees: LiveAttendee[];
  /** Squad meeting: the HBPR, Project Manager and unlisted direct reports who may be added. */
  guests: { user: number; name: string; role: AttendeeRole }[];
  action_items: ActionItem[];
  pm_note: string;
  onboarding_discussed: boolean;
  /** Why nothing can be changed any more (closed year), or null. */
  read_only: string | null;
  /** Squad meetings once released: what went out, whatever the tasks did since. */
  released: SharedMinutes | null;
}

/** What the employee or the squad reads. `minutes` is null and `summary` empty before the first share. */
export interface SharedMinutesAnswer {
  summary: string;
  minutes: SharedMinutes | null;
}

/** What discarding would do now, by the text of the action items. */
export interface DiscardPreview {
  /** Why it is not possible, or null. */
  reason: string | null;
  deleted: string[];
  kept: string[];
  reopened: string[];
}

export type LiveMeeting = LiveMeetingBase &
  (
    | { meeting_type: "one_on_one"; details: OneOnOneDetails }
    | { meeting_type: "team_meeting"; details: TeamMeetingDetails }
  );

export type StartMeetingPayload = {
  /** With its offset; leave it out for "now". */
  started_at?: string;
  frequency?: MeetingFrequency;
} & ({ meeting_type: "one_on_one"; counterparty: number } | { meeting_type: "team_meeting" });

export interface StartMeetingOptions {
  /** Whether there is a direct report to hold a squad meeting with. */
  has_squad_members: boolean;
  /** First days of the months whose scorecard is final: a meeting entered there stays for good. */
  final_months: string[];
}

/** How many unfinished tasks a new meeting would list. */
export interface UnfinishedTasks {
  /** Per employee id; who has none is left out. */
  people: Record<string, number>;
  squad: number;
}

/** `revision` is the one last read; send only what changed. */
export interface SaveMeetingPayload {
  revision: number;
  sections?: Record<string, string[]>;
  details?: Partial<OneOnOneDetails> | Partial<TeamMeetingDetails>;
  frequency?: MeetingFrequency | "";
  attendance?: ({ user: number } & Partial<Attendance>)[];
  pm_note?: string;
  onboarding_discussed?: boolean;
}

/** Only its author reads this. Never keep it in browser storage. */
export interface ConfidentialBlock {
  attrition_risk: "low" | "medium" | "high" | "";
  key_signals: string;
  escalation_needed: boolean;
  escalation_topic: string;
  escalation_date: string | null;
  revision: number;
}

export type SaveConfidentialPayload = Partial<ConfidentialBlock> & { revision: number };

interface ActionItemFields {
  text: string;
  owner?: number | null;
  due_date?: string | null;
  /** `closed` only through `closeItem`. */
  status?: Exclude<ActionItemStatus, "closed">;
  escalate?: boolean;
}

export type CreateActionItemPayload = ActionItemFields & { meeting: number };
export type UpdateActionItemPayload = Partial<ActionItemFields> & { revision: number };

/** The author's meetings in figures; `meetings` is keyed by meeting id. */
export interface MeetingOverview {
  totals: { meetings: number; shared: number; open_actions: number; escalations: number };
  meetings: Record<
    string,
    {
      signals: { label: string; value: string }[];
      open_actions: number;
      escalations: number;
      minutes_due_at: string | null;
      first_shared_at: string | null;
      finalised_at?: string | null;
    }
  >;
}
