import type { Tone } from "@/components/ui/tone";
import type {
  AbsenceReason,
  Attendance,
  AttendeeRole,
  LiveMeeting,
  MeetingFrequency,
  OneOnOneDetails,
  TopicType,
} from "../../types/meetings";
import type { MeetingKind } from "../../types/tlScorecard";
import { errorMessage } from "../records/errorMessage";

export const meetingKey = (id: number) => ["tl-scorecard", "live-meeting", id] as const;
/** Not under `meetingKey`: refreshing the meeting must not touch the private notes. */
export const confidentialKey = (id: number) =>
  ["tl-scorecard", "meeting-confidential", id] as const;
export const meetingPath = (id: number) => `/tl-scorecard/meetings/${id}`;
export const MEETINGS_PATH = "/tl-scorecard?tab=meetings";

/** The spelling in a sentence or a title. */
export const MEETING_NOUN: Record<MeetingKind, string> = {
  one_on_one: "1-on-1",
  team_meeting: "Squad meeting",
  tl_sync: "Manager meeting",
};
/** The short one, for a filter or a column. */
export const MEETING_SHORT: Record<MeetingKind, string> = {
  one_on_one: "1-on-1",
  team_meeting: "Squad",
  tl_sync: "Manager",
};

type Options<T extends string> = { value: T; label: string }[];

export const ALLOCATIONS: Options<Exclude<OneOnOneDetails["allocation_status"], "">> = [
  { value: "active", label: "Active" },
  { value: "idle_risk", label: "IDLE risk" },
];
export const LOADS: Options<Exclude<OneOnOneDetails["standby_load"], "">> = [
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
  { value: "critical", label: "Critical" },
];
export const RISKS: Options<"low" | "medium" | "high"> = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];
const FREQUENCIES: Options<MeetingFrequency> = [
  { value: "weekly", label: "Weekly" },
  { value: "biweekly", label: "Biweekly" },
  { value: "monthly", label: "Monthly" },
];
export const TOPICS: Options<TopicType> = [
  { value: "knowledge", label: "Knowledge sharing" },
  { value: "improvement", label: "Improvement" },
];
/** General on purpose: the squad reads them, so never which kind of leave. */
export const ABSENCE_REASONS: Options<AbsenceReason> = [
  { value: "leave", label: "Leave" },
  { value: "shift", label: "Shift or standby" },
  { value: "client_work", label: "Client work" },
  { value: "other", label: "Other" },
];
export const ROLE_LABELS: Record<AttendeeRole, string | null> = {
  member: null,
  hrbp: "HBPR",
  project_manager: "Project Manager",
  observer: "Observer",
};

const WORDS: Record<string, string> = Object.fromEntries(
  [ALLOCATIONS, LOADS, RISKS, FREQUENCIES, TOPICS, ABSENCE_REASONS]
    .flat()
    .map(({ value, label }) => [value, label])
);

export const attendanceText = ({ attended, absence_reason }: Attendance) => {
  if (attended === null) return "not recorded";
  if (attended) return "present";
  return absence_reason ? `absent, ${WORDS[absence_reason]}` : "absent";
};

/** One value of a field in words, for the choice between two versions. */
export function valueText(value: unknown): string {
  if (value === null || value === "") return "Empty";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") {
    const text = attendanceText(value as Attendance);
    return text[0].toUpperCase() + text.slice(1);
  }
  return WORDS[String(value)] ?? String(value);
}

const DETAIL_LABELS: Record<string, string> = {
  allocation_status: "Allocation",
  pulse_workload: "Workload",
  pulse_autonomy: "Autonomy",
  pulse_motivation: "Motivation",
  standby_load: "Standby and overtime load",
  topic_type: "Format",
  topic_title: "Topic and presenter",
  team_pulse: "How is the team feeling today?",
  next_topic_type: "Next squad meeting: format",
  next_presenter: "Next squad meeting: presenter",
  next_topic: "Next squad meeting: topic",
};

/** The name of an autosave field ("sections.workload") as the page shows it. */
export function fieldLabel(meeting: LiveMeeting, field: string): string {
  const [group, key] = field.split(".", 2);
  if (group === "sections")
    return meeting.template.sections.find((section) => section.key === key)?.heading ?? key;
  if (group === "details") return DETAIL_LABELS[key] ?? key;
  if (group === "attendance")
    return meeting.attendees.find((person) => person.user === Number(key))?.name ?? "Attendance";
  if (group === "frequency") return "Frequency";
  if (group === "pm_note") return "Note for your Project Manager";
  return "Onboarding meeting";
}

/** The words beside a field whose value the server did not take. */
export const refusedText = (refused: Record<string, unknown>, field: string): string | null =>
  field in refused
    ? `Not saved. ${errorMessage(refused[field], "The server did not take this text.")}`
    : null;

const TIRANE = "Europe/Tirane";
const whenFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIRANE,
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const clockFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIRANE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const offsetFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIRANE,
  timeZoneName: "longOffset",
});

/** "Wed 9 Dec 14:00", in Tirane time whatever the browser's zone is. */
const formatWhen = (iso: string) => whenFormat.format(new Date(iso)).replaceAll(",", "");
export const formatClock = (date: Date) => clockFormat.format(date);

/** A clock time in Tirane as the API wants it: with the offset of that day. */
export function tiraneISO(date: string, time: string): string {
  const wall = new Date(`${date}T${time}:00Z`);
  const zone = offsetFormat.formatToParts(new Date(wall.getTime() - 3_600_000));
  const offset = zone.find((part) => part.type === "timeZoneName")!.value.replace("GMT", "");
  return `${date}T${time}:00${offset}`;
}

const SOON_MS = 4 * 3_600_000;

/** The first share decides whether the minutes were on time; until then, the clock does. */
export function deadlineOf(
  meeting: Pick<LiveMeeting, "minutes_due_at" | "first_shared_at"> & {
    finalised_at?: string | null;
  },
  now: Date
): { tone: Tone; label: string } {
  const due = new Date(meeting.minutes_due_at).getTime();
  // A report released at its deadline was in time, whether or not the squad has it yet.
  if (meeting.finalised_at && new Date(meeting.finalised_at).getTime() <= due) {
    return { tone: "success", label: "Released on time" };
  }
  if (meeting.first_shared_at) {
    return new Date(meeting.first_shared_at).getTime() <= due
      ? { tone: "success", label: "Shared on time" }
      : { tone: "warning", label: "Shared late" };
  }
  // The automatic release ran after the deadline: nothing is owed any more.
  if (meeting.finalised_at) return { tone: "warning", label: "Released late" };
  const when = formatWhen(meeting.minutes_due_at);
  if (now.getTime() > due) return { tone: "danger", label: `Minutes overdue since ${when}` };
  const soon = due - now.getTime() < SOON_MS;
  return { tone: soon ? "warning" : "neutral", label: `Minutes due ${when}` };
}
