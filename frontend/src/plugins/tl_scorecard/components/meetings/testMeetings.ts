import type { ActionItem, LiveMeeting } from "../../types/meetings";

/** Rows as `live-meetings/` answers them, for the tests of the screens. */

export const actionItem = (extra: Partial<ActionItem> = {}): ActionItem => ({
  id: 1,
  revision: 0,
  employee: 5,
  team: null,
  opened_in: 7,
  opened_on: "2026-12-08",
  closed_in: null,
  closed_on: null,
  owner: null,
  owner_name: null,
  text: "Order laptop",
  due_date: null,
  status: "open",
  escalate: false,
  ...extra,
});

const base = {
  id: 7,
  template_version: 1,
  revision: 0,
  occurred_on: "2026-12-08",
  started_at: "2026-12-08T09:00:00Z",
  minutes_due_at: "2099-12-09T09:00:00Z",
  first_shared_at: null,
  shared_at: null,
  release_due_at: null,
  finalised_at: null,
  can_share: true,
  edited_since_share: false,
  read_only: null,
  released: null,
  frequency: "" as const,
  guests: [],
  action_items: [],
  pm_note: "",
  onboarding_discussed: false,
};
const names = { clients: ["Acme"], manager: "Marco", line_manager: "Lira", hbpr: null };

export const oneOnOne = (extra: Partial<LiveMeeting> = {}) =>
  ({
    ...base,
    meeting_type: "one_on_one",
    counterparty: 5,
    team: null,
    header: { ...names, employee: "Ana Hoxha", team: null, project_manager: "Piro" },
    template: {
      sections: [
        { key: "workload", heading: "Workload", hint: "Hint for workload" },
        { key: "blockers", heading: "Blockers", hint: "Hint for blockers" },
      ],
      guide: { core: ["Core question?"], odd: ["Odd question?"], even: ["Even question?"] },
    },
    sections: { workload: [], blockers: [] },
    details: {
      allocation_status: "",
      pulse_workload: null,
      pulse_autonomy: null,
      pulse_motivation: null,
      standby_load: "",
    },
    attendees: [],
    ...extra,
  }) as LiveMeeting;

export const squad = (extra: Partial<LiveMeeting> = {}) =>
  ({
    ...base,
    meeting_type: "team_meeting",
    counterparty: null,
    team: 3,
    header: { ...names, employee: null, team: "Squad V", project_manager: "Piro" },
    template: {
      sections: [
        { key: "priorities", heading: "Priorities", hint: "Hint" },
        { key: "topic_knowledge", heading: "Rotating Topic", hint: "Share one lesson" },
        { key: "topic_improvement", heading: "Rotating Topic", hint: "Improve one runbook" },
      ],
      guide: null,
    },
    sections: { priorities: [], topic_knowledge: ["Lesson"], topic_improvement: ["Runbook"] },
    details: {
      topic_type: "knowledge",
      topic_title: "",
      team_pulse: null,
      next_topic_type: "",
      next_presenter: "",
      next_topic: "",
    },
    attendees: [{ user: 5, name: "Ana Hoxha", role: "member", attended: null, absence_reason: "" }],
    guests: [{ user: 9, name: "Piro", role: "project_manager" }],
    ...extra,
  }) as LiveMeeting;
