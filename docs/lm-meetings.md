# Meetings: Line Manager, Manager, Project Manager, HBPR

The one reference for every meeting, cadence and minute in the app, and for the roles that hold or read them. Read it
before changing any of these for a Line Manager (LM, `albanian_tl`), Manager (`italian_tl`), Project Manager (PM,
`project_manager`), HBPR (`hbpr`) or a new role. Other documents link here.

Plugin `tl_scorecard` (`TS/` = `plugins/tl_scorecard/`, `FE/` = `frontend/src/plugins/tl_scorecard/`), migrations
0014-0029 (stored PM share alert links: `notifications.0013`). History and evidence: `docs/audits/lm-meetings-2026-12-24/`.

**Find it:** [who does what](#who-does-what) · [rulings](#owner-rulings) · [cadences and KPIs](#cadences-and-kpis) ·
[code map](#code-map) · [doors](#doors) · [minutes and readers](#minutes-and-readers) ·
[add a type, field or cadence](#adding-or-changing-a-meeting-template-or-cadence) · [add a role](#adding-a-role) ·
[tests](#tests-and-gates) · [open items](#open-items)

## Who does what

| Meeting (code) | Held by | With | Who else attends | Who reads the minutes, and when |
| - | - | - | - | - |
| 1-on-1 (`one_on_one`) | LM; Manager with direct reports | One active direct report | Nobody | The employee (tasks only, also carried ones), on "Share". PM only while the LM shares that one by hand; the HBPR never |
| Squad (`team_meeting`) | LM; Manager with direct reports | All their direct reports, whatever team | The paired PM and HBPR, listed at the start with attendance not recorded | Listed members who still report to the leader, squad members on "Share"; the LM's HBPR and the paired PM at the 24-hour deadline (2026-12-29; older meetings: on "Share") |
| Manager meeting (`tl_sync`) | LM, old simple form (a Manager can log one with another Manager) | An active Manager | Nobody | That Manager, the LM's HBPR and PM, on "Share"; no hand share |
| Squad Meeting (earlier entry), old HBPR cadence rows | The assigned LM recorded it | Their HBPR | Nobody | That HBPR and staff, once recorded. **Not a `Meeting`:** `HbprGovernanceEvidence`, `docs/hbpr-and-scorecard.md` |

| Role | Holds | Reads | Never |
| - | - | - | - |
| LM | 1-on-1, squad, Manager meeting | Their own, all of it; as an employee, what their Manager shared | Another LM's |
| Manager | 1-on-1, squad | Their own; Manager meetings shared with them | An LM's 1-on-1s or private notes |
| PM | Nothing | "Note for your Project Manager" once sent; a released squad report they are eligible for, or an older shared one; 1-on-1 minutes shared by hand; shared Manager meetings of the paired LM | A 1-on-1 because they are paired or were invited |
| HBPR | Nothing | Released squad reports (older ones once shared) and shared Manager meetings of assigned LMs | Any 1-on-1, its figures or lists |
| Employee | Nothing | The tasks of their own 1-on-1s and the shared minutes (no absence reasons) of squad meetings they were listed in, on My Records | Allocation, escalations, that private notes exist |
| Staff | Nothing on the live page | Old-style text through `meetings/` | Private notes, the structured minutes, the PDF |
| HR | Nothing | Nothing by default (no plugin grant; My Records is closed) | |

## Owner rulings

Final unless the owner changes them. A change needs a new dated line here and the test that pins it.

- **Employee first (2026-12-24):** the employee always gets their 1-on-1 minutes; the PM only by hand share. (Its HBPR part
  was replaced on 2026-12-27, its squad part on 2026-12-28.)
- **Private notes (2026-12-24):** only the author reads them. No role, staff included, is an exception.
- **Squad (2026-12-24):** sees general absence reasons and no escalation flag.
- **24 hours (2026-12-24):** skips weekends and public holidays. A meeting is held only once shared or released (2026-12-29); discard until then.
- **Workload (2026-12-24):** 5 means "too much". The employee never reads the allocation.
- **Monthly (2026-12-25):** a meeting counts for its own month; one at most 3 days from a slot across a month change
  counts for that slot. A late one no longer skips the next month.
- **An LM who reports to a Manager** stays in that Manager's squad and reads its minutes (2026-12-25).
- **Wording (2026-12-25):** the question guide keeps "Line Manager".
- **HBPR cadence never held (2026-12-26):** a first meeting that was never held becomes due and then overdue, like any
  other. "Not started" is only for the days before the first slot.
- **No 1-on-1 for the HBPR (2026-12-27):** a 1-on-1 can be shared by hand with the Project Manager only. Active shares
  with an HBPR are stopped (migration 0022); the rows stay, and no such row opens anything. Squad and Manager meetings
  and HBPR cadence evidence are unchanged. Test: `HbprHasNoOneOnOneDoorTests` in `TS/test_meeting_visibility.py`.
- **One squad per leader (2026-12-27):** a squad meeting is the leader with all their direct reports; teams serve the
  calendar and play no part in meeting types, also in what the PM sees. The PM attends (how minutes reach them: ruling of
  2026-12-28). Managers with direct reports hold them as before. Tests: `TS/test_squad_meeting.py`,
  `TS/test_squad_migration.py`.

- **The partnership log is the squad meeting (2026-12-27):** one schedule (the LM's squad `MeetingPlan`) and one
  record. Held = a shared squad meeting, or an old held cadence entry; HBPR presence does not matter. Old entries are
  not converted. A squad plan wins over a differing assignment cadence; admins see the schedule read-only. Tests:
  `TS/test_squad_cadence.py`.
- **After the merge (2026-12-27):** one history (`squad-meetings/`); `cadence_meeting` entries are read-only in the
  API; the squad meeting has its own due and overdue alerts and left the weekly plan alert. A skipped slot shows
  everyone but its Line Manager the date only. Tests: `TS/test_squad_history.py`.

- **Word export (2026-12-27):** shared 1-on-1 and squad minutes download as `.docx` in the layout of the owner's two
  templates, to the same people, under the same rules and in the same version as the PDF; not before the share. No call
  count, no question guide, no "send to PM/HR" line. Tests: `TS/test_meeting_word.py`.
- **Private notes in Word (2026-12-27):** the only export that may hold them. Block 2 of a 1-on-1 is added only when its
  author ticks "Include my private notes" (off by default; `?private=1`); anyone else asking gets a plain 403, staff
  included. The file name says PRIVATE; the audit row and logs are the same with and without.

- **One Share for squad minutes (2026-12-28):** "Share" gives squad minutes to the squad, the HBPR and the PM paired at
  that moment, in one transaction; there is no separate button to share with the PM. Since 2026-12-29 this covers only older meetings, without `release_due_at`. It replaces "PM only by hand share" for squad meetings
  only. Only an explicit Share or Share again grants: opening, saving or a new pairing does not, and older minutes were
  not opened. No PM never blocks a share. While a PM is paired, the share must name them (`expected_reader_id`, also for
  an old squad summary); a missing or other person answers 409 and nothing is saved. Sharing again while nobody is
  paired ends an earlier PM grant: it was not given for the new text. While the PM can read them, the author has a
  quiet "Stop sharing with <name>" (`stop-sharing/`, confirmed first); after it only an explicit Share again opens them. A 1-on-1 still reaches the PM only by hand, and the note for the PM is still sent apart. Staff can read
  that note, so the screen never says only the PM does. Tests: `TS/test_squad_share.py`.

- **The employee reads tasks only (2026-12-29):** on My Records, the PDF and the Word file, a 1-on-1 gives the employee
  the done tasks and the next action points, with the date and the leader's name. No sections, pulses, load or
  attendance. The author's copy and the Project Manager's version do not change. An old free-text summary cannot be cut
  to tasks, so the employee sees no text for it. Tests: `TS/test_employee_minutes.py`.
- **Absence reasons (2026-12-29):** squad colleagues read present or absent, not why. This replaces the general reasons
  of 2026-12-24 for them only; the author and the HBPR still read them.

### The Project Manager's two pages (2026-12-29)

Meetings are on the PM Meetings page only (`/pm/meetings`, `?manager=<id>` opens it on one Line Manager). The PM
Scorecard's **Records & shared notes** tab keeps idle flags, absences, reviews, PIPs and promotions, its workbook and CSV
the same, and the overview's record counts leave meetings out. The tab asks `pm/records/` with `meetings=false`; without
it the endpoint still serves every kind, which the Meetings page and the latest shared note use. Meeting alerts to the PM
open `/pm/meetings`; share alerts stored before that page existed were moved to it (`notifications.0013`).

"Export Excel" on PM Meetings gives the filtered list (`pm/records/export/?type=meeting`, same scope and row ceiling),
with the notes written for the PM and the shared summaries. A pending leave request of a paired Line Manager that is
deleted sends the PM `line_manager_leave_withdrawn`, without leave type or reason; a decided one sends nothing.

### Deadline, carried tasks and counting (2026-12-29)

These replace "One Share for squad minutes" (2026-12-28) for squad meetings started from now on. Older squad rows keep
it. `release_due_at` is what marks the new ones.

- **Release and lock** (`TS/meeting_release.py`): at the deadline the last complete saved report goes to the HBPR and to
  the PM paired by then, and can no longer be edited. Complete = a bullet, a new task or a checked carried task, and no
  carried task left unchecked. Saved incomplete after an early share: the shared version goes. Otherwise nobody gets it.
  The squad still gets it only on "Share", also after the lock, and gets the released copy. There is no hand share to
  the PM; "Stop sharing" is final. Whoever reads or changes first releases it; the hourly job is the catch-up, and the
  year close releases what is due before it archives. The author of a released report reads that copy on the meeting
  page ("Report as released", `released` in the live answer), beside the tasks as they stand today. A closed year releases nothing and the report stays due until it
  is reopened. A report never shared and released after its first deadline reads "Released late", not overdue. `finalised_at` is the scheduled release time, also when the job runs later. The PM can download a released report before the squad has it; the author and the squad download only what was shared. A line typed under a rotating topic that is no longer chosen does not make a report complete. The
  HBPR history and the year archive read the released copy.
- **Carried tasks** (`MeetingActionReview`): every new template meeting lists the tasks still open and each is checked
  there: Done, Still open (reason required) or Dropped (reason required). Sharing waits for all of them. A later
  decision is never undone by an older meeting. A task added to an earlier meeting is added to the later ones already
  started and not yet held; one closed before a meeting's date is no longer asked there. Reasons are read by the author and the PM only; a dropped task is never
  "Done" and is left out of the employee's copy. The PM's page, Word and PDF also show the reasons.
- **Held = shared or released.** Drafts count for nothing (compliance, onboarding, Manager syncs, last 1-on-1, cadences).
  Records typed in the old form (`template_version` 0) count as before (the squad schedule needs a share or release
  for those too). Frozen months and closed years do not change. A report released at its first deadline
  (`minutes_due_at`) counts as on time.
- **Past meetings** can be entered up to 7 days back (`PAST_ENTRY_DAYS`). A squad report entered after its deadline gets
  one more working day to edit (`release_due_at`) but keeps its first deadline (`minutes_due_at`) for the KPI.

Tests: `TS/test_squad_release.py`, `test_meeting_action_reviews.py`, `test_meeting_counting.py`,
`test_meeting_followup_schema.py`, `test_release_review_fixes.py`, `test_release_race.py` (PostgreSQL only).
Every live write of meetings or tasks takes `lock_person(leader)` first, then the meeting and item locks, and release
uses the same order: one write changes several meetings. Legacy record endpoints lock on their own rules.

## When people or pairings change

Judged when the page is read where possible: a pairing can be dated ahead, so no event fires on its first day.

- **PM:** reads a note or shared minutes only if the pairing in effect today had started by then. A share counts by when it
  was made, a note by the meeting's date (it has no sending time). A pairing that ends and starts again reopens nothing:
  the author shares a 1-on-1 or an older squad meeting again. A squad report released by time cannot be granted again
  after "Stop sharing" or a new pairing; at release the PM's pairing must have started and been entered by the deadline
  and still be in effect. A share, by hand or of squad minutes, also counts only from when that pairing was
  entered, so pairing the same person again on the same day reopens nothing. Same rule in every PM
  door and the PDF (`pm_share_ids`,
  `meeting_access.py`; `_note_in_reach`, `viewsets_pm.py`). The text of a shared Manager meeting follows the current
  pairing only.
- **Link change (LM or Manager):** unless the old leader still leads the person directly, their 1-on-1 plan is removed
  and their hand shares of that person's 1-on-1s stop (`leader_moves.py`, after the save, so also when both links
  change at once). Meetings, skips and action items stay with their author, who can still close the items.
- **A note or a new share and the pairing:** a PM note on a meeting dated before the pairing is refused
  (`pm_note_error`); the page says so and still lets the author remove an earlier one. Sharing again stops the share of the earlier pairing and makes a new one.
- **Squad and Manager schedules:** only a Line Manager's are due, reminded or skippable.
- **HBPR:** squad minutes and skipped slots follow the assigned HBPR of today. The overdue alert adds that HBPR only
  while the assignment is in effect and the HBPR active; evidence alerts go only to the HBPR of the assignment in effect.
- **Assignment changes:** ending or reassigning copies the squad plan's schedule onto the closing row, which the
  year-end pack of that pairing reads; without a plan the row holds none. While the end date is still to come, every
  change or removal of the plan is copied too; after the last day the row no longer changes. An end or reassignment
  is refused while an entry of that pairing is dated after the new last day. Reassign needs no cadence and writes the plan only when there is none. A
  corrected start date moves a plan that started on the old one while nothing was held, and cannot pass an old entry
  or a shared or released squad meeting within the assignment's dates.

Tests: `TS/test_pairing_changes.py`, `TS/test_squad_review_fixes.py`.

## Cadences and KPIs

| Meeting | Schedule | Who sets it | Choices | KPI |
| - | - | - | - | - |
| 1-on-1 | `OneOnOnePlan`, `one-on-one-plans/` | LM, Manager | weekly, biweekly, monthly | 100% of eligible members per calendar month, whatever the schedule. A skip with a reason is not a miss |
| Onboarding 1-on-1 | None: a tick on a 1-on-1 | Holder | | 100% within 14 days of joining |
| Squad (one plan per leader) | `MeetingPlan`, `meeting-plans/` | LM only | same | No yearly target; shows minutes in time (first share or release by `minutes_due_at`) and HBPR present |
| Manager meeting | `MeetingPlan` | LM only | same | 26 a year is judged, 45 is only shown (`SCORECARD_TARGETS_BY_ROLE`) |
| HBPR | The squad plan above; `HbprAlbanianTlAssignment.cadence` keeps the original only | Assigned LM; staff set the first one with a new assignment | same, or not set | Held against expected in the year-end pack |

- The squad plan counts every shared or released squad meeting and every skip of the leader, old per-team ones included. It is paused while
  the leader has no direct report.
- One schedule maths for all: `core/utils/cadence.py`. A plan only computes the next slot and never creates a meeting.
- One state for the HBPR schedule: `states()` in `TS/squad_cadence.py`, called by the overview, the Line Manager's
  card, the banner, the admin list and the reminder job. Status codes: `cadence_not_set`, `paused` (no direct report),
  `not_started`, `on_track`, `due`, `overdue`; `ended` is the assignment's. A squad plan created for a paired LM starts
  on the assignment's start date, so a meeting never held is due and then overdue. A change keeps the start date.
- A squad plan counts only what was held, cancelled or skipped on or after its start date, so no slot falls before
  the start. "Last held" still shows earlier meetings.
- A skip from the app sends the date it shows (`due_on`); when another slot is due by then the answer is 409 and
  nothing is skipped. A caller without `due_on` skips the slot now due. "All overdue" starts at that date. The same
  holds for squad, Manager and 1-on-1 skips.
- A squad slot moves on only after a shared or released meeting, an old held or cancelled entry, or a skip. A meeting that is only
  started does not count. For one assignment (its "last held"): the LM's shared or released meetings
  and old held entries within its dates, both ends included.
- `sync_squad_schedules [--dry-run]` repeats the data step of migration 0026 (only adds missing plans), for restored
  backups. An ended assignment with a shared or released squad meeting within its dates is not purged.
- **Year-end pack and report export:** shared or released squad meetings and old held entries within the assignment's dates are
  held; skips and cancelled entries are listed, not held. "Held" counts distinct dates (an old entry and a squad meeting
  of one day are one), and every row is still listed. A current assignment is measured against the squad plan, an
  ended one against its stored cadence. Minutes text appears only for a viewer who may read that meeting.
- **Closed years:** every schedule (1-on-1, squad, Manager) moves past a closed year to its first slot in an open one.
  Nothing in a closed year is due, and no skip is recorded there (owner ruling 2026-12-28).
- The Line Manager can remove the squad schedule, with or without an HBPR (owner ruling 2026-12-28). Removing it
  also clears the stored cadence of their unfinished assignments, so `sync_squad_schedules` does not bring it back.
  Ended assignments keep theirs.
- Slots move past public holidays; 1-on-1, squad and Manager slots also past approved leave.
- **Off-plan meetings (2026-12-24):** with a planned weekday, a held meeting counts for the planned slot nearest to it
  and the next is one step after that slot, so a Tuesday meeting of a Monday plan is followed by the next Monday. A
  monthly plan counts it for the slot of its month, or for one at most 3 days away across a month change, so no month
  is skipped (2026-12-25). The dialogs preview the same date (`hbprAssignment.ts`). Without a weekday the next slot is
  +7 days, +14 days or the same day next month (clamped to month end) from the last handled slot or the plan's start.
- **Public holidays (2026-11-11):** `next_due_slot()` returns `(due, moved_from)`. A due date on a global public holiday
  moves to the following slot of the same cadence (up to six times); the UI says "Moved from <date> (public holiday)".
- **Skipped and cancelled slots:** a skip of the squad plan, or an earlier entry with status `cancelled`, moves the next
  due date on and is not held. The year-end pack returns `cadence_held`, `cadence_cancelled` and `cancelled_meetings`
  separately; `coverage_pct` stays held/expected. Only the Line Manager reads the reason of a skip.
- **Editing the schedule:** the assigned Line Manager and staff use
  `POST /api/plugins/tl_scorecard/partnership/cadence/` (`{cadence, cadence_day_of_week, cadence_nth_week}`, a full
  replacement; `cadence` is required, the other two accept `null`). It writes the squad plan. `GET partnership/` returns a
  server-decided `can_edit_cadence` (assigned TL or staff, never the HBPR). The history is one `audit_log` `update` row
  on the assignment (old and new values, best-effort). `CadenceScheduleFields` is core (`components/hbpr/`).
- **Admin paths:** creating an assignment or reassigning with a cadence sets the squad plan only when there is none;
  reassign needs no cadence. An edit of an existing assignment ignores the schedule fields (read-only there). The admin
  list shows the plan for assignments not yet over and the stored original for ended ones.
  `HbprAlbanianTlAssignment.cadence*` is otherwise written only when the assignment is ended or reassigned.
- **No plan:** `cadence_status` is `cadence_not_set`, `cadence_display` is "Not set", `next_due_on` is null, the reminder
  job skips the row and `cadence_missing` is true. Tests: `apps/users/tests_app/test_hbpr_assignments.py`
  (`OptionalCadenceTests`), `TS/test_tl_scorecard_actions.py` (`NoCadenceAssignmentTests`), `TS/test_squad_cadence.py`,
  `plugins/site_backup/tests/test_restore.py` (`HbprAssignmentNullCadenceRestoreTests`),
  `frontend/e2e/hbpr-optional-cadence.spec.ts`.
- **Recurring squad and Manager plans (2026-12-23):** `MeetingPlan` (`meeting-plans/`, `meeting_plans.py`) is one squad
  meeting per leader (all direct reports) or a Manager meeting per Manager. A plan never creates a `Meeting`: the leader
  logs it or skips a due slot with a reason (`MeetingPlanSkip`, kept when the plan, team or Manager goes). A template squad
  meeting moves the schedule only once shared or released. A skip is never held and changes no KPI or target. Plans are
  private to their leader. A leader with no direct report, or a departed Manager, makes a plan `inactive`: no due date, no
  reminder. Manager meetings: one reminder a week at most (`PlannedMeetingDue`); squad meetings have their own due and
  overdue alerts (`reminders.py`). Pinned by `TS/test_meeting_plans.py`.
- **Employee 1-on-1 plans (2026-11-16):** a leader's recurring schedule per employee (Team tab, `OneOnOnePlan`) shares the
  maths of `core/utils/cadence.py` but is a separate, leader-only record: it never creates a meeting, a skip is not a held
  meeting, and neither is ever visible to the HBPR. Details and tests: `docs/workflow-invariants.md` item 84.
- Reminders are hourly jobs in `TS/plugin.py` (`get_scheduled_jobs`); each re-checks the current leader link.
- Full KPI rules: `docs/line-manager-kpi-measurement.md` and `docs/workflow-invariants.md` items 84, 86 and 91.

### Held, counted, visible, on time

Four separate questions. Do not use one predicate for another.

| Question | Rule (`TS/models.py`) | Used by |
| - | - | - |
| Held | `MEETING_HELD`: shared or released (`shared_at` or `finalised_at`) | Squad schedule, its reminders and last held, year-end pack, assignment purge and start-date check |
| Counts in figures | `MEETING_COUNTS`: held, or an old-form row (`template_version` 0) | Scorecard metrics, 1-on-1 and Manager schedules, onboarding |
| Visible to PM and HBPR (squad, Manager) | `PARTNER_SHARED`: released (`finalised_at`); older rows without `release_due_at`: `shared_at`. Then the pairing, assignment and share rules above | `meetings/`, history, PM pages |
| Squad minutes on time | Template: `first_shared_at` or `finalised_at` on or before `minutes_due_at`. Old form: `notes_published_at` within 24 hours of logging | Scorecard minutes KPI |

| Case (squad) | Held | On time | PM and HBPR read it |
| - | - | - | - |
| Draft (never shared or released) | No; an old-form row still counts in figures | No; old form: by `notes_published_at` | No |
| Shared before its deadline | Yes | Yes | From the deadline |
| Released, never shared | Yes | Yes at the first deadline | Yes |
| Entered after its first deadline (`release_due_at` is later) | Once shared or released | No | From `release_due_at` |
| Old form | Once shared; counts in figures when logged | By `notes_published_at` | Once shared |

- The schedules move on the meeting's date (`occurred_on`), not on the day it was shared or released.
- A release is processed by the first read or write that needs it, else by the hourly job `release_squad_minutes`. The job
  list runs it before the scorecard freeze and the reminders.
- A meeting of a closed year is not released. It stays due and is released after the year is reopened.
- A scorecard month freezes on day 10 of the next month; later releases or shares do not change it.

## Code map

| Concern | Where |
| - | - |
| What a type is | `TS/meeting_types.py`; screens: `FE/components/meetings/meetingTypes.ts` |
| Start, save, share, discard | `TS/meeting_live.py`, `TS/viewsets_live.py`, `TS/serializers_live.py` |
| Minutes and who reads them | `TS/meeting_minutes.py`, `TS/meeting_access.py`, `TS/meeting_release.py`; My Records and PM doors: `TS/viewsets_my_records.py`, `TS/viewsets_pm.py` |
| Actions, deadline, wording | `TS/meeting_actions.py`, `TS/meeting_deadline.py`, `TS/meeting_template.py`, `TS/viewsets_templates.py` |
| Schedules and reminders | `TS/one_on_one.py`, `TS/meeting_plans.py`, `TS/squad_cadence.py`, `TS/squad_sync.py`, `TS/reminders.py`, `core/utils/cadence.py` |
| Old rows, HBPR evidence | `TS/viewsets/records.py`, `TS/viewsets/evidence.py` |
| Alerts, PDF, KPIs | `TS/signals.py`, `TS/notification_types.py`, `TS/export_kinds.py`, `TS/services.py` |
| Who is whose | `apps/users/services/`: `team_leaders.py`, `leader_ownership.py`, `pm_scope.py`, `hbpr_scope.py`; `TS/scope.py` |
| Pages | `frontend/src/components/meetings/meetingCells.tsx` (cells of both lists), `FE/pages/LiveMeetingPage.tsx`, `FE/pages/MyRecordsPage.tsx`, `FE/pages/HbprWorkspacePage.tsx`, `FE/pages/MeetingTemplatesPage.tsx`, `frontend/src/pages/pm/` |
| Shared minutes view | `frontend/src/components/meetings/` (core: PM pages may not import the plugin) |

## Details that bite

- **Squad:** the direct reports are active people, never the leader or a Project Manager (`squad_member_ids` in
  `meeting_plans.py`); at least one is needed. They are listed at the start, the paired PM and HBPR as guests with attendance
  not recorded. A report who joins later can be added on the page; they read that meeting only, never earlier ones.
  `Meeting.team` is empty.
- **Old per-team squad meetings** keep their team and their reading rule (members of that team who report to the
  leader, whether or not listed).
- **1-on-1 and squad:** held on a page of their own (`template_version` 1). **Manager meeting:** the simple form, until
  the owner designs a template. **Old rows** (version 0) stay readable, editable and shareable with the old dialog.
- **Managers (owner ruling, 2026-12-25):** the `italian_tl` role plus at least one direct report opens the same page
  for a 1-on-1 with a direct report and for a squad meeting with their direct reports; a link without the role, or a Project
  Manager, is refused. Everything below about "the LM who wrote it" holds for them. They plan 1-on-1s, not squad or
  Manager meetings, and have no PM or HBPR, so their minutes go to nobody else. The header names them as
  Manager, never as Line Manager. A Manager who leads nobody keeps the simple form. The squad is every direct report,
  so a Manager whose only direct reports are Line Managers holds squad meetings and no 1-on-1.
- **Who can be met:** active people only, for an LM too; older meetings stay readable. **A Project Manager is never a
  squad member:** not alerted, and no squad minutes on My Records, stored meetings included. They read only as
  the paired PM. A leader whose only direct report is a PM has no squad.
- **Spelling:** "1-on-1", plural "1-on-1s", in every text a user reads. Codes, URLs and stored wording keep theirs.

## Tables

| Model | Holds | Who may read |
| - | - | - |
| `Meeting` | One meeting | [Who does what](#who-does-what) |
| `MeetingAttendee` | Role, `attended` (empty = not recorded), general absence reason (sick leave is "Leave") | With the meeting |
| `MeetingShare` | Minutes the PM was given: a 1-on-1 by hand, a squad meeting at its deadline (older: at Share) | `meeting_access.py` decides |
| `MeetingActionReview` | What one meeting found about a carried task: outcome and reason | The LM who wrote it; reasons also the PM |
| `Meeting` release fields | `release_due_at`, `release_minutes`, `release_processed_at`, `finalised_at`, `final_summary`, `final_partner_summary`: the released copy, apart from the published one (`published_minutes`, `shared_summary`, `partner_summary`) | As the minutes |
| `OneOnOneDetail`, `TeamMeetingDetail` | Typed fields: allocation, pulses, load; topic, team pulse, next rotation | The author; readers through the minutes |
| `MeetingConfidential` | Attrition risk, key signals, escalation | **Only the LM who wrote it**: not staff, HBPR, PM, Manager or a new LM |
| `MeetingActionItem` | One row per item, however many meetings list it; `for_squad` marks squad items | The LM who wrote it; readers through the minutes |
| `MeetingTemplateText` | One published wording per row | Admins; LMs through their meeting |

Apart from the author's own Word file (ruling of 2026-12-27), never put `MeetingConfidential` in a meeting serializer, export, alert, audit log or the Django admin, and never tell
a reader that private notes exist.

## Doors

| Door | For | Rule |
| - | - | - |
| `squad-meetings/` | History: shared or released squad meetings (the HBPR: new ones only once released), earlier entries, skips | Paged, `?leader=`, `?year=` (2000-2100). No rule of its own: meetings as `meetings/`, earlier entries as `hbpr-evidence/`, skips as meetings. Never notes, `pm_note`, links, `partner_summary` or `published_minutes` |
| `meetings/` | Old rows | Creates no squad meeting. On a template row PATCH, PUT, `share/` and DELETE answer 409; reading, `readers/`, `share-with/`, `stop-sharing/` work |
| `live-meetings/` | Template rows | `start/`: an LM, or a Manager with direct reports. The rest: **only the organizer**, no staff bypass: `start-options/`, `start/`, GET, PATCH, `reviews/{item_id}/` (PATCH: task `revision`, `outcome`, `reason` for Still open or Dropped), `confidential/`, `share/`, `minutes/`, `discard-preview/`, DELETE |
| `action-items/` | Items | Only `leader`: list, create, PATCH, `close/`, `reopen/`, DELETE, `unfinished/` |
| `live-meetings/overview/` | Figures of the Meetings tab, deadlines on the Squad Meeting tab | The author's own meetings only; never private notes |
| `meeting-word/{id}/` | The Word file of shared minutes | Readers and version as the PDF, export throttle, no-store. `?private=1`: the organizer only |
| `pm/records/`, `pm/records/export/?type=meeting`, `pm/meeting-totals/` | PM Meetings page; `meetings=false` leaves meetings out (PM Records tab) | `facts` and totals come from the shared copy only, and only where this PM may read the minutes. `subtype` filters by meeting type. Carried items count once, in the latest minutes of each person or squad |
| `meeting-templates/` | Wording | `IsAdminUser`: GET, POST. Not HR. Never the plugin action `configure`: it is public |

What a type is: `meeting_types.py`. Rules live in `meeting_live.py`, `meeting_actions.py` and `meeting_template.py`; the viewsets only parse and answer.
Every write is one transaction with the leader locked first, then the meeting and its items. One admission time
(`write_lock`) serves the deadline check and the release snapshot of a write.

- **Revision:** a save sends the `revision` it last read; a stale one answers 409 `{detail, current}` and saves nothing.
- **Closed year** (of `occurred_on`): meeting edits and new sharing are blocked. Organizers can still revoke a PM's share, including a suspended grant (a squad meeting: the button shows only while the PM can read it). An open item stays editable.
- **One per day** from version 1: one 1-on-1 per LM, employee and day; one squad meeting per LM and day.
  A second start opens the first.
- **`start-options/`** gives the dialogs whether there is a squad (`has_squad_members`) and
  the final months: a meeting may be entered there, but never deleted, so the dialog says it first.
- **`action-items/unfinished/?on=`** counts the caller's unfinished items a meeting on that date (default today) would
  list, per employee and for the squad: the hint in the start dialogs. Same date rule as `items_for`.
- **Deadline:** `minutes_due_at` is set once at the start: same clock time on the next working day, or the end of it
  when started on a weekend or holiday (Europe/Tirane). `first_shared_at` never moves; it or `finalised_at` by
  `minutes_due_at` is what counts. `release_due_at` (squad only) controls editing and release.

## Wording

Section keys, their order, typed fields, scales, the confidential panel and its label are fixed in the code. Admins
change only headings (80), hints (200) and the question guide (8 per group, 300) at `/admin/meeting-templates`.
- Publishing adds a row; none is edited or deleted. A newer version published meanwhile: 409. "Restore the
  original" publishes the built-in texts of `meeting_types.py` (item 52 words).
- A meeting keeps the wording it started with (`Meeting.template_text`, PROTECT; empty = built-in), and shared
  minutes carry their headings. Hints and questions never enter the minutes.

## Minutes and readers

- `share/` takes no text. It stores `build_minutes()` in `published_minutes` and its text in `shared_summary`
  (employee or squad) and `partner_summary` (PM). An edit is unseen by the employee or squad until shared again. A
  squad report released by time keeps its own copy (`release_minutes`, `final_summary`, `final_partner_summary`): edits
  before the deadline reach the PM and HBPR without another Share. The HBPR reads attendance and text from that copy.
- **Text is made at read time** for a template meeting, from the stored copy (`shared_text`), so a field retired
  since the share is in no page, search or export of the minutes. Migration 0027 wrote the two stored columns again
  from the saved copy (owner ruling 2026-12-28), for what reads them directly: the `meetings/?q=` search and the year
  archive. Retiring another field needs the same rewrite. Frozen archives are never rewritten.
- **Frequency** is kept in the stored copy: a change shows as unshared and reaches readers with the next share. A
  copy shared without it says "Not recorded" in the Word file.
- **Two versions.** Only the partner version has the allocation and what is escalated: an employee never reads
  "IDLE risk" about themselves. The HBPR of a squad meeting reads the squad text.
- **Attendance** of a template meeting is live only for its organizer. Everyone else, staff included, gets it as last
  shared through `meetings/` (list, detail, CSV) and `squad-meetings/`; before the first share it is empty. The stored
  copy keeps each person's id for those rows (`for_reader` leaves it out; a copy without ids answers `user: null`,
  never a match by name). Test: `PublishedAttendanceTests` in `TS/test_squad_history.py`.
- **Never return `published_minutes`**: it holds the escalations. Every page, copy and PDF uses
  `shared_view(meeting, audience)`: the shared copy in words, so the browser has no labels and never builds
  minutes from live text. Doors answer it as `minutes` beside the text; null for an old row.
- A hand share to the PM and a Share of an older squad meeting confirm the displayed recipient (`expected_reader_id`). If the pairing changes, the organizer must review the updated recipient before sharing again.
- **Nothing reaches the PM by itself:** the note waits for "Send note", squad minutes for their deadline (older rows: "Share"), a 1-on-1 for "Share with Project Manager".

**Text rules** (rulings of 2026-12-22 and later, tests `TS/test_meeting_pm_note.py`, `TS/test_meeting_visibility.py`):

- `notes` and `reference_url`: the organizer and staff only; attending does not open them. No downloaded file carries
  `notes`: the meetings server CSV drops the column (`csv_exclude`) and the browser Records CSV uses `csvFocus`, the
  shared summary only (2026-12-24).
- `pm_note` ("Note for your Project Manager"): the organizer, staff and the currently paired PM (on a 1-on-1 only while it
  is shared with them). On a squad or Manager meeting saving it shares it; on a 1-on-1 saving shares nothing. It is refused
  while no PM is paired, blank in `MeetingSerializer` for everyone else (HBPR, attendees, CSV) and only privately
  searchable. A note-only edit alerts nobody.
- The PM sees a squad meeting when it has a `pm_note` (also after its team was deleted) or once its minutes reached them
  (released while eligible; older meetings: shared while paired). The note alone never opens the minutes (rulings
  2026-12-22, 2026-12-28 and 2026-12-29).
- `summary_open_to_participants` is set by the share action only. Squad and Manager summaries shared before 2026-12-22
  stay closed until shared again, because nobody on the other side could read them then.
- A PM reads notes and shared minutes from the start of the pairing in effect only; a former PM reads none
  (§When people or pairings change).
- A meeting cannot be dated after the business day. An older future-dated row stays editable while its date is unchanged.
- **Hand-shared 1-on-1s (2026-12-24):** the organizer shares one meeting with the PM only, never the HBPR (2026-12-27)
  (`MeetingShare`, `meetings/{id}/share-with/` and `stop-sharing/`), after the employee has the summary. Access holds while
  the share is active, that person is still the Line Manager's PM and the employee is still in that Line Manager's team.
  Stopping removes it from their list, search, detail and export; downloads and sent alerts cannot be recalled. The rule:
  `TS/meeting_access.py`, pinned by `TS/test_meeting_visibility.py`.
- **Release note (2026-12-22):** PMs stop seeing earlier 1-on-1s, and the notes written for them on those, until the Line
  Manager shares each one. Nothing is deleted.

| Reader | Page | Version |
| - | - | - |
| Employee of a 1-on-1 | My Records, PDF, Word | Tasks only |
| Squad member listed in the meeting and still the leader's report | My Records, PDF, Word | Own, without absence reasons |
| Author | `live-meetings/{id}/minutes/` (copy), PDF, Word; **Report as released** on the meeting page | Copy, PDF, Word: the shared copy without partner fields. Released panel: partner, with task reasons |
| PM, while the share is active and they are paired, shared since the pairing began | PM record detail, PDF, Word | Partner, with task reasons |
| PM, the same rows | PM Meetings page (`/pm/meetings`): list signals, open and escalated actions, totals | Partner |
| HBPR of the assigned LM, after release (older: once shared) | HBPR history; no download | Released squad summary, without private fields |

- **Never return raw release JSON** (`release_minutes`) either; readers get `shared_view` or text made from it.
- **PDF:** kind `tl_scorecard.meeting`, route `meeting-minutes` (item 101). `minutes_audience()` applies the rules of the
  table again when the data is read; everybody else, staff included, gets 403. No PDF for an old row.
- **Copy:** formatted text with a plain version, only from the author's menu. No `.md` or `.txt`.
- **Word:** `meeting-word/{id}/` (`TS/viewsets_word.py`, `TS/meeting_docx.py`, standard library only), "Download Word"
  beside each PDF action. It prints `shared_view`, plus the meeting's deadline. The "Escalate to PM/HR?"
  column is filled only in the partner version. A person whose attendance is not recorded is listed as "Not recorded",
  never among those present.
- **Download messages:** the menu closes on the click, so PDF and Word both say "Preparing", then "downloaded" or the
  reason it failed (`components/meetings/useMinutesDownload.ts`, one hook for both).

HBPRs can open the full published summary of a squad or Manager meeting for an assigned Line Manager from **HBPR Records → Meetings → View**. The HBPR has no door to a 1-on-1.

## Action items and discarding

- A meeting lists what was open for the same employee or squad on its date, plus what was closed in it or later.
  A Done or Dropped review closes a carried task. Still open reopens only a task that this same meeting had closed,
  and never one a later meeting has decided.
- A squad meeting lists all the leader's `for_squad` items, those of the old per-team squads too; an old per-team
  meeting lists only its team's. **Never select squad items by an empty `team` or `employee`:** an empty employee can
  be a 1-on-1 whose person was erased, and its items must not enter squad minutes.
- The owner of a squad item: the leader or a current direct report.
- `closed` is set by `close/`, naming a meeting that lists the item (or null when the person or squad is gone), or by
  a Done or Dropped review.
- DELETE is for an open item nobody has read; 409 when a meeting that lists it was shared or released. Close it instead.
- Discarding is refused (409, staff too) once shared or released, in a frozen scorecard month or a closed year. Items it closed
  reopen; items added in it go, unless a shared or released meeting lists them or another meeting closed them.

## Screens (`FE/components/meetings/`)

- `MeetingEditor` owns saving, sharing and leaving. Nothing is chosen at the start. 5 is bad only for workload.
- **Autosave** (`useMeetingAutosave`): 0.8 s after the last key, one request at a time, only changed fields. A 409 merges
  other fields and asks about the same one. Too long text is reported and held back, never cut. `flush()` false =
  do not share.
- Unsaved public text has a copy in session storage, cleared on save, discard and sign-out. **Private notes, an
  unsent PM note and action texts never do:** every way out saves first and asks when that failed (`useLeaveGuard`).
- `lib/leaveGuard.ts` must load before the router (`main.tsx`): Chrome runs `popstate` listeners in the order they were
  added. jsdom does not show this; test it in a browser.
- **Closed year:** text boxes are `readOnly`, not disabled (disabled text is too pale); choices sit in `Choices`.
- A dialog opened from state returns the keyboard with `useDialogFocus`; Radix does it only for its own trigger.
- **Words on screen:** Tasks, To do, In progress, Done, "Flag for PM", "Next squad meeting". Stored keys, server labels, Word, PDF
  and copied text keep Action items, Open, Ongoing, Closed, Escalated, Next topic and Next presenter: Word finds facts by label.
- **Task rows** are memoized (`ItemRow`): give them `state.rowActions` and kept `owners`, never a new function or
  array per render, or every key in the minutes draws them all. The text has its
  own line at every width.
- **Next squad meeting:** a topic; "Add presenter" opens the optional presenter.
- **Share again** is also on when the PM of today has no access to shared squad minutes (`useMeetingReaders`); older
  squad meetings only, without `release_due_at`.
- **Who to pick** in a dialog about a team member comes from `team-members/` (`useTeamMemberOptions`), as the API checks.
- After a meeting is held, logged or discarded call `refreshAfterMeeting()`: the due dates come from held meetings.
- **Meetings tab** (`/tl-scorecard?tab=meetings`): 1-on-1 and Manager meetings only: "Start meeting" (a 1-on-1), what
  is due, the list and the Manager schedule. A 1-on-1 schedule also opens from the Team tab. Its "Meetings held" and
  "Minutes shared" leave squad meetings out; unfinished and flagged tasks count every item.
- **Squad Meeting tab** (`?tab=evidence`, `FE/components/squad/`): for a Line Manager, a Manager with direct reports
  and staff; not a PM who is no Line Manager. In order: the HBPR and schedule card (with an assigned HBPR), or "Squad
  schedule" (a Line Manager without one sets and changes it there, through `meeting-plans/`; Managers do not plan);
  "Start squad meeting", "Enter a past meeting" and, for a Line Manager with a due slot, "Skip with a reason"; drafts
  ("Minutes not shared yet": not yet shared with the squad, released or not) and the one history from `squad-meetings/`; "EPR participation" (only with an HBPR). The
  reporting year filters drafts and history.
- **HBPR workspace** (`/hbpr?view=evidence`, "Squad Meeting"): the same history (all assigned LMs or one, by year),
  then EPR participation only (`hbpr-evidence/?kind=` takes several kinds). No PDF or Word there: an HBPR may not
  print minutes. Admin HBPR assignments show the schedule read-only.
- The number of calls left every 1-on-1 screen (owner ruling); the column `call_count` stays. A field removed from
  `meeting_types.py` never counts as an edit of a shared meeting (`without_retired()`).
- Core PM pages use `components/meetings/`, never the plugin.

- Old meeting form (`meetings/` POST): a closed year is refused, as for a live meeting.
- Seven-day entry window (`PAST_ENTRY_DAYS`): live starts, old-form creation and a changed date. An older date left
  unchanged does not block other edits.

## Alerts (no name, no text)

First share: the employee, or the squad members who may read it (the same set as My Records). The HBPR: at the release of a new squad meeting, at the first share of an older one. The PM: when
a 1-on-1 or squad minutes are newly granted to them. Manager meeting: the Manager when shared, the HBPR when logged or changed.
Start, autosave, share again to the same people: nobody.
Squad meeting due: the LM. Overdue: the LM and today's HBPR. One per leader and slot (`reminders.py`).

## Archive, purge, backup

- The year archive has the released text (`final_summary`), else the shared text, the team and skipped slots (reason given: Yes or No), never notes, private
  notes or unshared items. A draft is listed with an empty text. Text longer than a cell goes on in the next row ("continued"), never cut. The purge removes meetings and items **closed** that year; open items stay (item 77).
- Attendance, meetings and items make a user deactivated, not deleted (item 83). Erasing the LM deletes their items.
- A Site Backup holds the private notes: as sensitive as the database. Take one before and after a release.
- **Release of one squad per leader (0023-0025): take a Site Backup first.** 0024 deletes all but one squad schedule
  per leader (an active team first, then the most frequent, then the oldest) and cannot be undone. Meetings, skips and
  published minutes are not changed.
- **0027 rewrites the stored text of shared template minutes** and cannot be undone. The saved copies are not changed.

## Adding or changing a meeting template or cadence

First pick the smallest class. Only A needs no developer. Get the owner's ruling on fields, readers and KPI before B-D.

**One definition per type:** `MEETING_TYPES` in `TS/meeting_types.py` (sections, hints, guide, detail table and fields,
who it is held with, hand share, private notes) and its screen side in `FE/components/meetings/meetingTypes.ts`. Look a
type up with `definition_of()` or `meetingType()`: both raise on an unknown one. Never write "1-on-1, else squad".

**A. Wording** (heading, hint, 1-on-1 questions): an admin publishes at `/admin/meeting-templates`. Do not edit the
original words in `meeting_types.py` for this: meetings without a `template_text` read them live, so their headings
change, and shared ones say "Changed since you shared it".

**Releases 0028-0029** add task reviews and the release fields. A squad meeting without `release_due_at` keeps the
older rules.

**B. A field or a section in an existing type**
1. Section: add the key to `sections` and `hints` of the type. Screen, admin page, autosave and minutes list it by
   themselves. A meeting keeps the sections it started with (the keys of `Meeting.sections`), so older ones do not change.
   Published wording that lacks the key uses the original words for it (`texts_in_use()`); the stored row never changes.
2. Typed field: `OneOnOneDetail` or `TeamMeetingDetail` (nullable or `db_default`) and a migration; its serializer in
   `serializers_live.py`; a `DetailField` in `details` of the type; `types/meetings.ts`; `OneOnOneFields.tsx` or
   `TeamFields.tsx`; `DETAIL_LABELS` and any options in `meetingMeta.ts`. Autosave needs nothing.
3. **Who reads it:** without a `DetailField` nobody; with one, only the PM; with `public=True` the author's copy and
   the squad too (the employee of a 1-on-1 still gets tasks only). What only the author may read goes in `MeetingConfidential` and nowhere else.
4. A new `DetailField` makes `edited_since_share` true on every shared meeting of that type. Handle it.

**C. A new template type** (next: Manager meeting, stored as `tl_sync`; the type, its schedule and its KPI exist)
1. Rulings: sections, fields, private notes or not, who reads (today the Manager, HBPR and PM read a shared one
   without a hand share), and who may start it.
2. `models.py`: detail table, `MeetingTemplateText.MEETING_TYPE_CHOICES`, a unique limit per day on `Meeting`; migration.
3. A `MeetingType` in `MEETING_TYPES` (no field has a default) and its serializer in `DETAIL_SERIALIZERS`. A new
   `held_with` also needs an entry in `AUDIENCES`, in `_TARGET_CHECKS` (`meeting_live.py`) and in `covers_meeting()`,
   and `_planned_frequency()` must read its schedule. `test_meeting_types.py` uses `tl_sync` as its unknown type.
4. Readers, which name the types because they also serve old rows: `minutes_audience()` in `meeting_access.py`,
   `viewsets_my_records.py` (`_manager_syncs` has no `minutes`), `viewsets_pm.py`, `signals.py`, the subject in
   `export_kinds.py`. `share()` always fills `partner_summary`, and the PM list prefers it: check what it would show.
   Check the release path too (`meeting_release.py`: its own stored copy and texts).
5. Screens: `LiveMeetingType` in `types/meetings.ts` and `types/meetingMinutes.ts` (core); TypeScript then asks for the
   entries in `meetingTypes.ts`, `FIELDS` (`MeetingEditor.tsx`) and `StartMeetingDialog.tsx`. By hand: the picker in
   that dialog, the "Log" button in `DueMeetings.tsx`, the toast in `MeetingSharing.tsx`.
6. Keep the old form for old rows, and remove it for new ones only after the live page is released.

**D. A new cadence** (say quarterly; choosing weekly, biweekly or monthly needs no code)
1. `raw_next_due()` and `schedule_errors()` in `core/utils/cadence.py`. An unknown value is counted as monthly.
2. `FREQUENCY_CHOICES` (10 characters at most), `OneOnOnePlan.CADENCE_CHOICES`, and `CADENCE_CHOICES` in
   `apps/users/models/hbpr.py`, which the 1-on-1 plan API reads too; migrations in both apps.
3. `cadence_label()` in `one_on_one.py` ("else Biweekly") and the expected HBPR meetings in `services.py` ("else monthly").
4. Frontend: `HbprCadence`, `CADENCE_LABELS` and `calculateNextCadenceOccurrence()` in `src/types/hbprAssignment.ts`,
   `CadenceScheduleFields.tsx`, `FREQUENCIES`, `expectedAnnualFromCadence`, the unions in `types/tlScorecard.ts`. The
   HBPR dialog shares this list, so it offers the new value too.
5. **KPI:** 1-on-1 compliance is per calendar month and Manager meetings have yearly targets
   (`SCORECARD_TARGETS_BY_ROLE`), whatever the schedule says. A quarterly 1-on-1 reads as missed: ask the owner first.

**Order for B-D:** ruling, failing test, model and migration (`migrate`, `makemigrations --check`), rules, readers, screens,
this file. Never edit or backfill `published_minutes`, `MeetingTemplateText` rows or frozen snapshots; never rename a stored key.
**Gates:** the files under "Tests and gates", plus `test_meeting_visibility.py` cases for every reader and refused role;
`core/utils/test_cadence.py`, `TS/test_{cadence_reminders,meeting_plans,one_on_one_plans}.py` and `hbprAssignment.test.ts`
for D; then the Test and Frontend gates of `docs/workflow-invariants.md`, with a click through start, autosave,
share, reader, PDF and discard. Take a Site Backup before a release with a migration.

## Adding a role

Ask the owner first: does the role **hold** meetings, **attend** them, or **read** them, and which; from which day; by
itself or by hand share; does it have a scorecard, a KPI, a cadence? Then `docs/role-movement-checklist.md` (3 and 4),
`docs/team-lifecycle.md` section 8, and `docs/workflow-invariants.md` item 103 for how the PM was added.

| Place | What to decide |
| - | - |
| `apps/permissions/migrations/` | Seed the `Role` row. Copy `0009_seed_project_manager_role.py`: its reverse refuses while grants exist. No code containing `hr` |
| `MANAGED_ROLE_CODES` in `apps/users/services/user_creation.py` | Without it the admin form cannot give it. Every saved `roles` list must carry it, or it is revoked |
| `TL_ROLE_CODES` in `leader_ownership.py`, `SIDES` in `team_leaders.py` | Only for a real leader with a link on `UserProfile`. The PM and HBPR are not in it |
| `NON_TEAM_ROLES` in `non_team_roles.py`, `TS/scope.py` | Is it outside every team? May it be scored or met 1-on-1? |
| A pairing | Dated and with one reader, like `pm_scope.py` or `hbpr_scope.py`. Never a second copy of the rule |
| `core/mixins/permissions.py` | An "only this role" predicate if it must be blocked somewhere (`is_hbpr_only`) |
| `apps/permissions/services/permission_service.py` | `can_approve`: nothing by default |
| `get_permission_manifest()` of every plugin | `TS/plugin.py` lists who may `view` and `manage`. Never `configure`: it is public there |
| Holding: `_is_line_manager`, `_is_manager_with_reports`, `_header`, `_TARGET_CHECKS` in `TS/meeting_live.py`; `set_plan` in `TS/meeting_plans.py` | Who may start and schedule, with whom, and the name in the header |
| Attending: `MeetingAttendee.ROLE_CHOICES`, `current_partner_ids`, `squad_members` | Guest or member. The code of the HBPR here is `hrbp` |
| Reading: `hand_share_roles` in `TS/meeting_types.py`, `MeetingShare` roles, `covers_meeting`, `minutes_audience`, `for_reader` | Which version. The partner version has allocation and escalations |
| Other doors to the same text | `TS/viewsets_my_records.py`, `TS/viewsets_pm.py`, `TS/viewsets_shared.py`, `TS/viewsets/records.py`, `TS/export_kinds.py`, year archive (`plugins/year_close/services/archive_sets.py`) |
| `TS/notification_types.py`, `TS/signals.py`, `plugins/notifications/viewsets.py` | Who is told, without name or text |
| `SCORECARD_TARGETS_BY_ROLE` in `TS/services.py` | A role without an entry gets the LM's targets |
| Names on screen | `ROLE_DISPLAY_NAMES` in `apps/permissions/display_names.py`; `docs/workflow-invariants.md` item 52 |
| `frontend/src/context/computePermissions.ts` | The flag, `isEmployee`, the dashboards |
| Routes and menus | A guard like `components/auth/PMRoute.tsx`, `HomeRedirect.tsx`, `useVisibleNavItems.ts`, `paletteItems.ts`, `AppShell.tsx` |
| Admin forms | `UserFormCore.tsx`, `UserFilterTabs.tsx`, `UserBulkCommandDrawer.tsx`, `useUserColumns.tsx` |
| Screens | `shareRoles` in `meetingTypes.ts`, `MeetingSharing.tsx`, `minutesFacts.ts` |
| Org chart, payroll, control room, skills, Ticket KPI, engagement, importer | Search for `project_manager`: each decided it on purpose |
| Leaving | Revoking and deactivating while a pairing is open (`role_service.py`, `user_deactivation.py`) |

Tests to extend: `apps/permissions/test_row_ownership_matrix.py`, `TS/test_meeting_visibility.py` (every type, as a reader and as
a refused role), a role test like `apps/permissions/test_project_manager_role.py`, `seed_e2e_data.py` with
`frontend/e2e/role-workflows.spec.ts`. Then add the role to the two tables at the top.

## Tests and gates

`TS/test_meeting_{live,types,templates,minutes_doors,visibility,template_models}.py`, `TS/test_squad_{meeting,migration}.py`; `components/meetings/*.test.*` in core
and plugin; browser: `frontend/e2e/live-meetings.spec.ts` (all roles, light and dark, desktop and 390 px).

```powershell
py -3.14 manage.py test plugins.tl_scorecard core.utils.test_cadence apps.permissions
cd frontend; npx vitest run src/plugins/tl_scorecard src/components/meetings src/pages/pm
```

Release, review, counting and race tests: `TS/test_squad_release.py`, `test_meeting_action_reviews.py`,
`test_meeting_counting.py`, `test_meeting_followup_schema.py`, `test_release_review_fixes.py`,
`test_release_race.py` (runs on PostgreSQL only; SQLite skips it, so record that run apart).

Then the Test and Frontend gates of `docs/workflow-invariants.md`: a UI change is done when it was clicked.

## Open items

**Manager meeting template (Phase 6): waits for the owner's design.** Until then the simple form stays. To answer:
1. Which sections, in which order, and a question guide or not?
2. Typed fields (pulse, risk, topic)? Private notes?
3. Who starts it: the LM only, or the Manager too? Who owns its actions?
4. Readers: today the Manager, HBPR and PM read it once shared. Keep that, or hand share as for a 1-on-1?
5. Weekly or biweekly by default, against the 26 / 45 target?
6. Length and minutes per section; does the 24-hour deadline count for it?

**In the two Word templates, not on the screen** (the owner decides if they are missed): the total length (15 and 30
minutes) and the time for the action points; "pick 2-3 questions per cycle"; "cover only changes, blockers, standby
backup and one rotating topic", no round of "what I did yesterday".

**Deferred from the reviews** (`progress.md` and `review-p4b.md` in the audit folder):

| Item | Where |
| - | - |
| The Meetings tab loads the whole list, not a page | `TS/viewsets/records.py`, `MeetingsTab.tsx` |
| A shared meeting is sent with its minutes twice (`summary` and `minutes`) | The reader doors |
| Leaving with refused public text does not ask; the copy stays in that tab only | `MeetingEditor.tsx` |
| Staff and HBPR see absent people as "attendee" in the detail dialog | `MeetingAttendeeSerializer`, `recordDetails.tsx` |
| A second "past meeting" on a day opens the first and drops the typed time | `start()`, `useStartMeeting.ts` |
| A guest added by mistake can only be marked absent | `AttendanceField.tsx` |
| Dropping `MeetingAttendee.notes` and the role `observer` needs production counts (plan 0.1, 5.7) | `TS/models.py` |
| Race tests run on PostgreSQL only and cover only some pairs of writes | `TS/test_release_race.py` |
| The author's locked page shows tasks as they are now; the released copy is in the "Report as released" panel | `MeetingEditor.tsx` |
| Outside the plan: sending mail, a "request access" button, one schedule engine | |
