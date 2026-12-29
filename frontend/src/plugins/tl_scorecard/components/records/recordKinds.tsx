import {
  Ban,
  CalendarDays,
  CheckCircle2,
  CircleDot,
  Clock,
  ShieldCheck,
  TrendingUp,
  TriangleAlert,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Tone } from "@/components/ui/tone";
import { tlScorecardService, type RecordResource } from "../../services/tlScorecardService";
import type {
  Absence,
  IdleFlag,
  Meeting,
  PIPRecord,
  PromotionFlag,
  ReviewDelivery,
} from "../../types/tlScorecard";

const RECORD_KINDS = ["meetings", "idle", "absences", "reviews", "promotions", "pips"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];
const DEFAULT_KIND: RecordKind = "meetings";

export const parseKind = (raw: string | null): RecordKind =>
  RECORD_KINDS.find((kind) => kind === raw) ?? DEFAULT_KIND;

export type RecordActionId =
  | "edit"
  | "delete"
  | "share"
  | "resolve"
  | "address"
  | "approve"
  | "reject"
  | "complete"
  | "cancel"
  | "promote"
  | "decline"
  | "log-update";

export const ACTION_LABELS: Record<RecordActionId, string> = {
  edit: "Edit",
  delete: "Delete",
  share: "Share summary",
  resolve: "Mark resolved",
  address: "Mark addressed",
  approve: "Approve",
  reject: "Return to Line Manager",
  complete: "Complete",
  cancel: "Cancel plan",
  promote: "Promote",
  decline: "Decline",
  "log-update": "Log weekly update",
};

export interface RecordRow {
  id: number;
}

export interface Viewer {
  userId: number | null;
  isStaff: boolean;
  /** HBPR or staff: may approve/return PIPs and decide promotions (the server re-checks). */
  /** Staff/superuser only — the API gates approve/reject/decide on that. */
  canReview: boolean;
}

interface RecordState {
  label: string;
  tone: Tone;
  icon: LucideIcon;
}

export interface KindConfig<T extends RecordRow> {
  key: RecordKind;
  label: string;
  noun: string;
  resource: RecordResource;
  fetch: () => Promise<T[]>;
  ownerId: (r: T) => number | null;
  /** The person the record is about, by user id; null when the API names them in text only. */
  memberId: (r: T) => number | null;
  date: (r: T) => string;
  title: (r: T) => string;
  /** Person shown in the "With" column (avatar + name); roles are not in the API. */
  person: (r: T) => string;
  /** "Focus / notes preview" text, or null when the row carries none. */
  focus: (r: T) => string | null;
  /** The downloaded file's focus text, when it must carry less than the screen. */
  csvFocus?: (r: T) => string | null;
  /** Small type chip ("1-on-1", "Absence", the review period, ...). */
  typeChip: (r: T) => string;
  state: (r: T) => RecordState;
  /** A second filter beside the state, for a category that holds several types. */
  types?: { label: string; options: { value: string; label: string }[]; of: (r: T) => string };
  /** The state chips in the category's own words. */
  stateLabels?: { attention: string; done: string };
  actions: (r: T, viewer: Viewer) => RecordActionId[];
}

/** Sidebar icon + tone per record category (mirrors the reference mockup). */
export const KIND_ICONS: Record<RecordKind, { icon: LucideIcon; tone: Tone }> = {
  meetings: { icon: Users, tone: "success" },
  idle: { icon: Clock, tone: "warning" },
  absences: { icon: CalendarDays, tone: "info" },
  reviews: { icon: ShieldCheck, tone: "accent" },
  promotions: { icon: TrendingUp, tone: "success" },
  pips: { icon: TriangleAlert, tone: "danger" },
};

const define = <T extends RecordRow>(config: KindConfig<T>) =>
  config as unknown as KindConfig<RecordRow>;

const name = (value: string | null) => value ?? "Unknown";
const MEETING_LABELS = {
  one_on_one: "1-on-1 (Individual meeting)",
  tl_sync: "Manager meeting",
  team_meeting: "Squad meeting",
} as const;

const owns = (viewer: Viewer, ownerId: number | null) =>
  viewer.userId !== null && viewer.userId === ownerId;
/** Staff or the record's owner — same rule as the per-kind `actions` lists. */
export const canManage = (viewer: Viewer, ownerId: number | null) =>
  viewer.isStaff || owns(viewer, ownerId);

// Same rule as the backend SLA (`count_business_days(start, today) - 1`): Mon-Fri
// inclusive, minus the day it started, so a weekend never counts as time open.
export const workingDaysOpen = (isoDate: string, now = new Date()) => {
  const day = new Date(`${isoDate}T00:00:00`);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let weekdays = 0;
  for (; day <= end; day.setDate(day.getDate() + 1)) {
    if (day.getDay() % 6 !== 0) weekdays += 1;
  }
  return Math.max(0, weekdays - 1);
};
const ABSENCE_SLA_DAYS = 5;

/** "Task — detail" preview; null when the row carries no focus text at all. */
const joinFocus = (...parts: (string | null | undefined)[]): string | null => {
  const text = parts
    .map((p) => p?.trim())
    .filter(Boolean)
    .join(" — ");
  return text || null;
};

const PIP_STATES: Record<PIPRecord["status"], RecordState> = {
  draft: { label: "Pending approval", tone: "warning", icon: Clock },
  active: { label: "Active", tone: "info", icon: CircleDot },
  completed: { label: "Completed", tone: "success", icon: CheckCircle2 },
  cancelled: { label: "Cancelled", tone: "neutral", icon: Ban },
};

export const RECORD_CONFIGS: KindConfig<RecordRow>[] = [
  define<Meeting>({
    key: "meetings",
    label: "Meetings",
    noun: "meeting",
    resource: "meetings",
    fetch: () => tlScorecardService.listMeetings(),
    ownerId: (r) => r.organizer,
    memberId: (r) => r.counterparty,
    types: {
      label: "Meeting type",
      options: [
        { value: "one_on_one", label: "1-on-1" },
        { value: "team_meeting", label: "Squad meeting" },
        { value: "tl_sync", label: "Manager meeting" },
      ],
      of: (r) => r.meeting_type,
    },
    stateLabels: { attention: "Not shared", done: "Shared" },
    date: (r) => r.occurred_on,
    title: (r) => `${MEETING_LABELS[r.meeting_type]} on ${r.occurred_on}`,
    person: (r) => r.counterparty_name ?? r.team_name ?? "Whole team",
    focus: (r) => r.shared_summary || r.notes || null,
    csvFocus: (r) => r.shared_summary || null,
    typeChip: (r) =>
      r.meeting_type === "one_on_one" && r.onboarding_discussed
        ? "1-on-1 · Onboarding"
        : MEETING_LABELS[r.meeting_type],
    state: (r) =>
      r.shared_at
        ? { label: "Summary shared", tone: "success", icon: CheckCircle2 }
        : // An unshared summary is pending work, not a neutral fact: it belongs
          // in Needs attention until the TL shares it.
          { label: "Not shared", tone: "warning", icon: Clock },
    // A template meeting is written, shared and discarded on its own page.
    actions: (r, v) =>
      canManage(v, r.organizer) && !r.template_version ? ["edit", "share", "delete"] : [],
  }),
  define<IdleFlag>({
    key: "idle",
    label: "Idle flags",
    noun: "idle flag",
    resource: "idle-flags",
    fetch: () => tlScorecardService.listIdleFlags(),
    ownerId: (r) => r.flagged_by,
    memberId: (r) => r.employee,
    date: (r) => r.flagged_on,
    title: (r) => `Idle flag for ${name(r.employee_name)}`,
    person: (r) => name(r.employee_name),
    focus: (r) => joinFocus(r.productivity_task, r.notes),
    typeChip: () => "Idle flag",
    state: (r) =>
      r.status === "resolved"
        ? { label: "Resolved", tone: "success", icon: CheckCircle2 }
        : { label: "Open", tone: "warning", icon: Clock },
    actions: (r, v) =>
      canManage(v, r.flagged_by)
        ? r.status === "open"
          ? ["edit", "log-update", "resolve", "delete"]
          : ["edit", "delete"]
        : [],
  }),
  define<Absence>({
    key: "absences",
    label: "Absences",
    noun: "absence",
    resource: "absences",
    fetch: () => tlScorecardService.listAbsences(),
    ownerId: (r) => r.flagged_by,
    memberId: (r) => r.employee,
    date: (r) => r.absence_date,
    title: (r) => `Absence of ${name(r.employee_name)} on ${r.absence_date}`,
    person: (r) => name(r.employee_name),
    focus: (r) => joinFocus(r.reason, r.notes),
    typeChip: () => "Absence",
    state: (r) => {
      if (r.addressed_on) return { label: "Addressed", tone: "success", icon: CheckCircle2 };
      const days = workingDaysOpen(r.absence_date);
      return days > ABSENCE_SLA_DAYS
        ? { label: "Over 5 working days open", tone: "danger", icon: Clock }
        : {
            label: `${days} working day${days === 1 ? "" : "s"} open`,
            tone: "warning",
            icon: Clock,
          };
    },
    actions: (r, v) =>
      canManage(v, r.flagged_by)
        ? r.addressed_on
          ? ["edit", "delete"]
          : ["edit", "address", "delete"]
        : [],
  }),
  define<ReviewDelivery>({
    key: "reviews",
    label: "Reviews",
    noun: "review delivery",
    resource: "review-deliveries",
    fetch: () => tlScorecardService.listReviewDeliveries(),
    ownerId: (r) => r.leader,
    memberId: () => null,
    date: (r) => r.delivered_on,
    title: (r) => `Review for ${r.recipient} (${r.period})`,
    person: (r) => name(r.recipient),
    focus: (r) => joinFocus(`Period ${r.period}`, r.notes),
    typeChip: (r) => r.period,
    state: () => ({ label: "Delivered", tone: "success", icon: CheckCircle2 }),
    actions: (r, v) => (canManage(v, r.leader) ? ["edit", "delete"] : []),
  }),
  define<PromotionFlag>({
    key: "promotions",
    label: "Promotions",
    noun: "promotion nomination",
    resource: "promotion-flags",
    fetch: () => tlScorecardService.listPromotionFlags(),
    ownerId: (r) => r.nominated_by,
    memberId: (r) => r.employee,
    date: (r) => r.nominated_on,
    title: (r) => `Promotion nomination for ${name(r.employee_name)}`,
    person: (r) => name(r.employee_name),
    focus: (r) => r.decision_note || r.notes || null,
    typeChip: () => "Nomination",
    state: (r) => {
      if (r.status === "promoted")
        return { label: "Promoted", tone: "success", icon: CheckCircle2 };
      if (r.status === "declined") return { label: "Declined", tone: "neutral", icon: Ban };
      return { label: "Awaiting decision", tone: "warning", icon: Clock };
    },
    actions: (r, v) => {
      const own: RecordActionId[] = canManage(v, r.nominated_by)
        ? r.status === "nominated"
          ? ["edit", "delete"]
          : ["edit"]
        : [];
      const decide =
        v.canReview && !owns(v, r.nominated_by) && r.status === "nominated"
          ? (["promote", "decline"] as RecordActionId[])
          : [];
      return [...decide, ...own];
    },
  }),
  define<PIPRecord>({
    key: "pips",
    label: "PIPs",
    noun: "PIP",
    resource: "pip-records",
    fetch: () => tlScorecardService.listPIPRecords(),
    ownerId: (r) => r.tl,
    memberId: (r) => r.employee,
    date: (r) => r.start_date,
    title: (r) => `PIP for ${name(r.employee_name)}`,
    person: (r) => name(r.employee_name),
    focus: (r) => r.status_note || r.notes || null,
    typeChip: () => "PIP",
    state: (r) => PIP_STATES[r.status === "active" && !r.approved_at ? "draft" : r.status],
    actions: (r, v) => {
      const manage = canManage(v, r.tl);
      const review =
        v.canReview &&
        !owns(v, r.tl) &&
        !r.approved_at &&
        (r.status === "draft" || r.status === "active")
          ? (["approve", "reject"] as RecordActionId[])
          : [];
      const close =
        manage && r.status === "active" && !!r.approved_at
          ? (["complete", "cancel"] as RecordActionId[])
          : [];
      return [...review, ...close, ...(manage ? (["edit", "delete"] as RecordActionId[]) : [])];
    },
  }),
];
