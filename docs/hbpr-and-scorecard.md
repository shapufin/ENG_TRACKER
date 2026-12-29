# HBPR ↔ Line Manager governance and TL Scorecard

Current design as of 2026-10-02 (all ten phases of the HBPR megaplan landed). This
file is **git-tracked** and is the durable source of truth for operators and for every
AI/agent working here. This is the HBPR governance and scorecard reference. For any meeting, minutes or cadence rule
read `docs/lm-meetings.md` first. The one-paragraph rule summary lives in `CLAUDE.md`
(HBPR hot invariant). Read this before touching anything HBPR, scorecard, evidence,
cadence, or the governance notifications.

## What HBPR is

`hbpr` is the role of the HR Business Partner for Italy. It is a **read-only governance
observer** of the Line Managers (Line Managers) an admin explicitly assigns to them. It
is not a team leader and not HR, and has no overtime, standby, payroll or reports.

| Area                 | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Scope                | **Stored, not computed.** `HbprAlbanianTlAssignment` (`apps/users/models/hbpr.py`): one open row per Line Manager (partial-unique on `effective_to IS NULL`), dated history kept; evidence holds a PROTECT FK, so evidence-bearing rows are never deleted — ended rows older than 6 months with no evidence and no shared or released squad meeting within their dates are purged by `purge_ended_assignments` (the scheduler does not own this: the staff-only admin list sweeps on read, and `purge_hbpr_archive` runs in the entrypoint reconcile chain). `hbpr_scope.py` returns the assigned Line Managers plus their `get_team_member_ids()` union (active only, viewer excluded); an unassigned HBPR gets an empty scope, not `None`. Scope resolution is batched via `managed_member_ids_bulk(active_only=True)` so query count does not scale with the number of assignments (`HbprScopeQueryBudgetTests`, 2026-11-21). Superusers have full access across all open assignments via `full_scope()`, so `/hbpr` workspace overview, people, and records do not 403 them. |
| Writes               | All through `apps/users/services/hbpr_assignments.py` (overlap rejected under `select_for_update`; `reassign` is end+create atomically). Admin API `/api/users/hbpr-assignments/` is staff-only: `end` and `reassign` actions, no delete (the retention purge is a service, not an API action), identity/range immutable via PATCH.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Reads                | Line Manager governance records via `HbprReadScopeMixin`: **safe methods only**, owner Line Manager in scope (ruling 2026-11-13: the subject's CURRENT membership is not re-checked, so a Line Manager's records about an employee who later moved, was deactivated or promoted stay visible to their HBPR; `tl_sync` meetings with the Manager are visible; one-on-ones stay excluded from every record read; a model with no owner field keeps the population check). HBPR never approves a PIP or decides a promotion (HR/staff do). Private TL `notes` stay redacted.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Employee one-on-ones | Never reachable through **any** door (owner ruling 2026-12-27; the hand share with the HBPR is gone): the meeting list/detail, the scorecard aggregate (`_mask_one_on_one` nulls `one_on_one_compliance_pct`, `one_on_one_compliant` and `one_on_one_eligible` for anyone who is neither the leader nor staff), exports, and notifications. A guessed id must 404.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Denied surfaces      | For an HBPR-**only** user: Calendar, Leave, Skills, Ticket KPI, Engagement, My Records, overtime, standby, reports. Plugins use manifest `denied_roles`/`denial_override_roles` on `PluginPermission` (denial beats `is_public`; overrides list only elevated roles, never `employee`); static views use `HbprBlockedMixin`. Multi-role HBPR+HR/TL/CR-admin keeps the other role's access (`is_hbpr_only`, mirrored by the frontend `isHBPROnly`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Roles                | `hbpr` is a managed role: every `roles` list sent to the admin user APIs must include it or it is revoked. Revoking `hbpr`/`albanian_tl` while an open assignment exists is a structured 400.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

## Governance evidence and cadence

`HbprGovernanceEvidence` (`plugins/tl_scorecard/models.py`): `cadence_meeting`
(entries logged before squad meetings; `reporting_year` NULL; **read-only in the API**, create and edit answer 400) and `epr_mid_year`/`epr_year_end` (year required,
unique per assignment/kind/year). Authored by the **assigned Line Manager only**; read and
exported by the assigned HBPR and staff. **Staff are read-only auditors.** No destroy:
corrections are audited updates (`updated_by`). An HBPR sees/exports only evidence of
assignments **they** own (a successor never receives a predecessor's evidence). API:
`/api/plugins/tl_scorecard/hbpr-evidence/`.

**Year-end evidence pack** — `GET .../hbpr-evidence/year-end-pack/?assignment=&year=`
returns the packaged summary the Line Manager hands to their manager at year-end review:
squad meetings held (shared or released meetings and earlier held entries within the assignment's dates) vs **expected** (computed from the assignment's active window
inside the year — `max(effective_from, Jan 1)` → `min(effective_to, Dec 31, today)`;
weekly→⌈days/7⌉, biweekly→⌈days/14⌉, monthly→months touched; held counts distinct dates; the squad plan for a current assignment, the stored
cadence for an ended one, copied from the plan when it was ended), coverage %, the meeting rows (each with `source`), skipped or cancelled slots, and both EPR participations. Readable by the assigned Line Manager, the owning HBPR and
staff; for an HBPR viewer, both `year-end-pack` and scorecard exports require
`effective_from <= today()`, an active Line Manager, and `is_hbpr(user)` still true
(matching `_scoped_queryset`, so former HBPRs whose role was removed and future-dated
assignments do not have read access). The action consumes the viewset's scoped queryset
**without** the `?year=` row filter (it collides with `reporting_year` and would drop
every cadence row — `_scoped_queryset` exists for exactly this).

**Employee EPR stage evidence** — `EPRStageRecord` (one per cycle+stage, `summary`
required, `reference_url` for the review artifact e.g. Workday, `recorded_by`,
`shared_with_employee`). `POST .../epr-cycles/{id}/complete_stage/` is the **only**
writer of `*_completed_at` — it stamps the stage and creates the record atomically
(the three timestamp fields are read-only on PATCH, same rule as
`Absence.addressed_on`); a bare click is not evidence. Corrections go through
`epr-stage-records/` PATCH/DELETE (owner TL/staff; no create). The employee sees
`stage_summaries` on My Records only where `shared_with_employee`; an HBPR sees
evidence-**existence** metadata (`has_reference`, `recorded_by_name`) on embedded
`stage_records`, never summary text or the URL — mirrors notes redaction. The
standalone `epr-stage-records/` endpoint serves the **full** serializer, so it is
`hbpr_no_access` (the embed is the HBPR's only read path); `complete_stage` also
guards the URL (length + format — `objects.create` skips `full_clean`), turns the
unique-constraint race into 409, and re-fetches the cycle before serializing so the
200 response carries the record it just created (the prefetch cache predates it).

**Employee EPR goals** — Workday remains authoritative. `EPRGoal` stores only the
operational titles the TL confirms; goal details, reviews and ratings stay outside
this app. `POST .../epr-cycles/{id}/parse_goal_pdf/` is preview-only: it accepts a
bounded `.pdf` upload, extracts titles from the Workday `Goals`/`Weight:` layout,
and returns `goal_titles` without creating goals, stage records, timestamps or any
file persistence. Goal Setting and Mid-year can send `goal_titles` to
`complete_stage`; the title replacement, evidence row and stage timestamp commit
atomically. Mid-year without `goal_titles` confirms the existing ≥5 set. Final
Review rejects `goal_titles`, and standalone `epr-goals/` is read-only so goals can
never bypass checkpoint locks.

**The partnership meeting is the squad meeting (owner ruling 2026-12-27).** The schedule (`weekly`/`biweekly`/`monthly`)
is the Line Manager's squad `MeetingPlan`; state and held rules are in `docs/lm-meetings.md` (a held meeting is a shared or released one; a template draft moves neither cadence nor compliance) and
`plugins/tl_scorecard/squad_cadence.py`. `HbprAlbanianTlAssignment.cadence*` is written only when the assignment is
ended or reassigned: it keeps the squad plan's schedule of that moment. The next slot is +7d / +14d / same day next month clamped to month end, from the last handled slot or the plan's start.
**Off-plan meetings (2026-12-24):** with a planned weekday, a held meeting counts for the
planned slot nearest to it and the next is one step after that slot, so a Tuesday meeting of a Monday
plan is followed by the next Monday. A monthly plan counts it for the slot of its month, or for one at
most 3 days away across a month change, so no month is skipped (2026-12-25); the dialogs preview the same date (`hbprAssignment.ts`).
**Holidays (2026-11-11):** `next_due_slot()` returns `(due, moved_from)`; a due date on
a global public holiday moves to the following slot of the same cadence (up to six times) and the
UI says "Moved from <date> (public holiday)".

**Cancelled slots.** A skip of the squad plan, or an earlier entry with status `cancelled`, moves the next due date on
and is NOT counted as held: the year-end pack returns `cadence_held`, `cadence_cancelled` and `cancelled_meetings`
separately and `coverage_pct` stays held/expected. Only the Line Manager reads the reason of a skip.

**Employee EPR attendance (2026-11-11).** `EPRStageRecord.hbpr_present` is set by ticking "HR
business partner attended" when completing Mid-year or Final Review. That also creates the
Line Manager's `epr_mid_year` / `epr_year_end` partnership row (once per assignment and year,
recorded by whoever completed the stage), so those rows are not entered by hand any more.
The year-end pack's `employee_epr` lists each scoreable employee's stage dates and attendance
(no review text). Existing stages completed before the flag existed are not backfilled.
**TL-editable schedule.** The assigned Line Manager (and staff) change the schedule with
`POST /api/plugins/tl_scorecard/partnership/cadence/` (`{cadence, cadence_day_of_week, cadence_nth_week}`, a full
replacement; `cadence` is required, the other two accept `null`). It writes the squad plan; `GET partnership/`
returns a server-decided `can_edit_cadence` (assigned TL or staff, never the HBPR). The history is one `audit_log`
`update` row on the assignment (old/new triple, best-effort). `CadenceScheduleFields` is core (`components/hbpr/`).

**Admin paths.** Creating an assignment or reassigning with a cadence sets the squad plan only when there is none;
reassign needs no cadence. An edit of an existing assignment ignores the
schedule fields: it is read-only there. The admin list shows the plan for assignments not yet over and the stored
original for ended ones.

**Optional cadence.** Without a plan: `cadence_status` is `cadence_not_set`, `cadence_display` is "Not set",
`next_due_on` is null, the reminder job skips the row and `cadence_missing` is true. Tests:
`apps/users/tests_app/test_hbpr_assignments.py` (`OptionalCadenceTests`),
`plugins/tl_scorecard/test_tl_scorecard_actions.py` (`NoCadenceAssignmentTests`),
`plugins/tl_scorecard/test_squad_cadence.py`, `plugins/site_backup/tests/test_restore.py`
(`HbprAssignmentNullCadenceRestoreTests`), `frontend/e2e/hbpr-optional-cadence.spec.ts`.

**Employee 1-on-1 plans (2026-11-16).** A Line Manager's recurring 1-on-1 schedule per employee (Team tab, `OneOnOnePlan`) shares its schedule maths with the HBPR cadence (`core/utils/cadence.py`) but is a separate, leader-only record: it never creates a meeting, a skip is not a held meeting, and neither is ever visible to the HBPR (employee one-on-ones stay hidden through every door). Details and tests: `docs/workflow-invariants.md` item 84.

## Architecture guardrails (added by the 2026-10-02 hardening pass)

- **Fail-closed scoping.** HBPR-readable scorecard viewsets subclass
  `core.mixins.viewer_scope.HbprScopedQuerysetMixin` and DECLARE their policy
  (`hbpr_leader_field`/`hbpr_member_field`/`hbpr_member_nullable`/`hbpr_exclude`, or
  `hbpr_no_access = True`) plus `base_queryset()`/`own_q()`. A concrete class without a
  declaration raises `TypeError` at import, and `test_hbpr_invariants.py` fails if a
  hand-rolled `HbprReadScopeMixin` viewset reappears. The staff bypass lives in one place
  (`get_queryset`, `core.mixins.permissions.is_staff_user`).
- **Route-walking invariant.** `test_hbpr_invariants.py` plants a one-on-one, its
  attendee and private notes, then hits every registered route as an HBPR; a new door that
  leaks fails there without anyone writing a test for it.
- **Zero-query change tracking.** `core.models.abstract.TrackedFieldsMixin` snapshots
  `tracked_fields` in `from_db`/`save()`; signal handlers use `_changed()`. Never add a
  pre_save `SELECT`. Tracked models: Meeting, IdleFlag, Absence, PIPRecord, PromotionFlag,
  EPRCycle, HbprGovernanceEvidence, HbprAlbanianTlAssignment.
- **Boot reconciliation.** `docker/entrypoint.sh` runs `sync_plugins` ->
  `seed_plugin_permissions` -> `grant_hbpr_plugin_access` on every start;
  `apps/plugins/test_hbpr_boot_path.py` reads the entrypoint itself and asserts the end
  state (HBPR denied on Engagement/Skills/Ticket KPI, granted `tl_scorecard`).
  Owners: manifest sync = source of truth, the command = reconciler, `plugins.0010` =
  one-time backfill.
- **Module layout.** `plugins/tl_scorecard/viewsets/` is a package (`scorecard`, `records`,
  `decisions`, `epr`, `evidence`) that re-exports every name; import from `.viewsets`.
  Shared test helper: `plugins/tl_scorecard/testing.py` (`make_user`).

## Notifications

Registry types share one user-facing key via `preference_group` (resolved in
`__init_subclass__`; `REGISTRY` holds classes). Five HBPR groups, independent in-app and
push switches each: `hbpr_meetings`, `hbpr_epr`, `hbpr_pip_promotion`, `hbpr_team_risks`,
`hbpr_record_updates`. Triggers (all after commit; recipients = the owner Line Manager's open
assignment, never a global fan-out; generic copy; one-on-ones never notify, except when the Line Manager shares one, which alerts the named reader once per share):

- meetings: cadence evidence recorded **or edited**; assignment created/ended;
- epr: EPR participation recorded/edited; a team member's EPR stage completed;
- pip/promotion: PIP awaiting approval, PIP closed, promotion nominated;
- team risks: idle/absence raised **or resolved/addressed**;
- record updates: review delivered; meetings: a new squad meeting at its release, an older template meeting at its first share, an old-form Manager meeting when created or its date or shared summary changes.
- a 1-on-1 shared by hand: the Project Manager only (link `/pm/meetings`); no name or text. The HBPR is never told of a 1-on-1.

"Edited" means a meaningful field changed (`signals._tracker`/`_changed`); an
`updated_by`-only re-save never notifies, and an edit's dedupe key carries `updated_at`.

## Frontend

- `/hbpr` workspace (`HbprWorkspacePage`, `app` layout) — the HBPR-only user's
  home: `/dashboard`, login, and `HbprRestrictedRoute` all redirect straight to
  it (there is no HBPR dashboard — `primaryDashboard` keeps `"hbpr"` as a
  routing token only, and the DashboardPage redirect is guarded on the route
  being registered so a disabled plugin can't loop). With URL-backed view, year,
  leader, kind (`pips|promotions|idle|absences|meetings|reviews` — shared with the
  notification deep links), status, period and page. Desktop table, mobile cards.
  Records and evidence are paged **server-side** (one kind / one page per request):
  `GET .../hbpr/records/?kind=&leader=&status=&period=&limit=&offset=` returns
  `{count, results}` and delegates to the resource viewsets, so scope and redaction are
  reused, never copied (`plugins/tl_scorecard/hbpr_records.py`); evidence uses the
  evidence viewset's DRF `page` plus `period_year` and `leader` filters. `kind` is
  required (the mixed "all types" view was dropped).
- `/tl-scorecard` is the Line Manager authoring workspace (`components/scorecard/*`); an
  HBPR-only viewer is redirected to `/hbpr` before any query fires. The page renders a
  single `TLScorecardHeader` shell across four URL-backed tabs — `?tab=` `overview`
  (default: 4 `SectionBand`s of `MetricTile`, `ProgressRing`, and `DonutBreakdown`
  primitives in `components/scorecard/primitives/*`) / `team` / `records` / `evidence`
  (labeled `"Squad Meeting"`) — inside `AppShell`'s sole `<main>` landmark. Month
  pickers render only on `overview`, year pickers only on `overview` and `evidence`, and
  each tab's queries are `enabled`-gated on it so no fetch fires for a surface that isn't
  rendered. `MetricTile` renders HBPR-masked (`null`) values as `"—"` and omits
  `ProgressRing` when `null`.
  The scorecard header has a 'How the scorecard is measured' guide that renders its
  numbers from the scorecard payload's targets, so editing a target needs no copy
  change; HBPR-only viewers never reach the page.
  The **Squad Meeting** (`evidence`) tab is described in `docs/lm-meetings.md` §Screens: the
  "HBPR and schedule" card reads `GET /api/plugins/tl_scorecard/partnership/` (schedule control on
  `can_edit_cadence`), then start and skip, one history, and EPR participation (`canAuthor`). Its
  **Year-end summary** button opens
  `EvidencePackDialog`, which fetches `year-end-pack` on open. In the EPR section a stage button opens
  `CompleteEprStageDialog` (summary required, optional reference link and
  "Share with employee"). Goal Setting and Mid-year additionally expose a
  Workday PDF preview plus editable goal rows; Final Review exposes neither.
  Completing a stage can no longer be a bare click, and each completed stage
  renders its recorded evidence inline. Stages complete strictly in order
  (Goal Setting → Mid-year → Final Review): `complete_stage` returns 400 while an
  earlier stage is open, and the UI disables the later buttons. One repair exception: a legacy cycle with Goal Setting still open after a later stage was completed may confirm its goals through `complete_stage`/`parse_goal_pdf` with `goal_titles` (UI: "Repair goals"); Mid-year/Final keep the order guard.
- **HBPR workspace look (2026-12-27):** header with underline tabs `?view=` `overview` / `leaders` / `records` / `shared` / `evidence`, flat cards and tables as on the PM pages. Overview signals are `components/ui/AttentionCard` tiles (also used by the PM Scorecard); the whole tile is the action. Presentation only: who reads what did not change.
- The HBPR `/hbpr?view=evidence` view ("Squad Meeting") lists the squad meeting history (`squad-meetings/?leader=&year=`: new meetings once released, older ones once shared, earlier entries, skips; attendance and text come from the same released or shared copy), then EPR participation, server-paged, filtered through `?evidence_kind=` (sent to the API as `?kind=`, which takes a comma list; resets to page 1).
- `/tl-scorecard?tab=records` — the TL's record table (`components/records/*`). Row
  click / Enter / the row's eye button opens `RecordDetailDialog` (`DialogContent
size="lg"`): every serialized field of that record, full untruncated text, and a
  privacy chip per free-text block ("Private — only you and staff" vs "Shared with …").
  It also surfaces what the table never showed and **no extra request is needed** — the
  list serializers already embed it: `attendees` on meetings (from the released or shared copy for anyone but the author; `MeetingAttendee.notes` aside:
  name + Member/HRBP/Observer
  role only; `MeetingAttendee.notes` is never serialized) and `status_updates` on idle flags (the weekly log). Open idle flags the viewer
  manages offer **Log weekly update** → `LogIdleStatusUpdateDialog` →
  `POST .../idle-status-updates/` (one entry per flag per week, server-enforced; the 400
  is surfaced verbatim). Meeting attendees are **read-only**: the `meeting-attendees/`
  route was removed (2026-12-24), so the nested list is the only way to see them.
- `?tab=team` (`components/team/TeamTab`, `TeamMemberDetailPanel`): Team Snapshot
  strip plus `DataTable` with one row per scoreable team member from
  `GET /api/plugins/tl_scorecard/team-members/` (`team_member_summaries`): read-only
  `seniority_level` badge, current wage (masked as `••••••` by default with an unsaved
  `Show wages` `aria-pressed` toggle), leave, EPR and governance figures. Opening a
  row uses the loaded data and fires no request. **Wage visibility (decision D1,
  2026-10-11):** a TL sees the current wage of their own scoreable team through this
  endpoint only. Payroll `view` stays HR-only, and an HBPR-only account is refused with 403. Non-staff callers read only their own team; staff may name a leader with
  `leader_id`. One-on-one dates are shown only to the leader and staff.
- `/admin/hbpr-assignments` (`SuperuserRoute`): create and end assignments.
  The table splits into **Active** (`is_current` — no end date or end date not
  yet passed, the same split as `?current=`/`unfinished_q`) and **Archive**
  (ended, read-only) tabs with counts; an Evidence column shows each row's
  `evidence_count`, which (like a shared or released squad meeting within its dates) is also why an archived row can
  outlive the 6-month purge. The viewset annotates `last_meeting_on`/`evidence_count` from the
  plugin's `governance_evidence` table, guarded on `apps.is_installed` (a
  removed plugin leaves no reverse accessor; the serializer falls back to
  `None`/`0`).
- `HbprRestrictedRoute` guards Calendar and Leave; `isHBPROnly` is computed once in
  `computePermissions.ts`. Settings shows an "HBPR Governance" group with in-app and
  push switches per group.

## Exports, visualize and EPR progress

- **Scorecard export:** `GET /api/plugins/tl_scorecard/export/?leader_id=&month=YYYY-MM-DD&file_format=xlsx|pdf&scope=month|year`.
  `xlsx` is the default; any other value is a 400 (`throttle_scope='export'`). `scope=month`
  (default) trends the last 6 months; `scope=year` (2026-11-26) trends January through the
  selected month and names the file `tl_scorecard_year_<user>_<year>`; any other scope is a 400. The
  workbook has the sheets Summary, Trend, Governance and Squad Meetings and EPR. The PDF has
  Summary, Meetings & reviews, EPR progress, Team risks & seniority, Governance records,
  and Squad Meetings and EPR participation (only when there are entries). Both formats are
  built from the same `build_scorecard` and `governance_records` data. A caller who is
  neither the leader nor staff gets only the governance, squad meeting and EPR rows of their own
  assignments (HBPR scope), and one-on-one compliance stays masked. Only held meetings count, and minutes text is the
  copy that viewer may read.
- **Visualize** (`/tl-scorecard/visualize`, `TLScorecardVisualizationPage`): governance
  charts for the last six months: "This month at a glance" KPIs, Meeting cadence,
  1:1 compliance, Meeting notes within 24h, Review deliveries vs target, Team risk
  snapshot (now), and Seniority mix.
- **EPR progress:** `GET /api/plugins/tl_scorecard/epr-progress/?year=` (2000–2100,
  default current year) returns `stages`, `cycles_started`, `cycles_with_5plus_goals`,
  `stages_completed` and `stages_with_evidence` for `scoreable_member_ids(leader)`.
  Line Managers are excluded, as everywhere in the scorecard.

## Month windows are Europe/Tirane months (2026-11-17)

Every scorecard metric that buckets a request by `submitted_at` (leave SLA, overtime turnaround, pending at month end, the trend window) uses Tirane midnight as the month edge (`tl_scorecard.services._starts`), and business days elapsed are counted on Tirane dates (`_local_date`). Engagement already did (`month_bounds`). Before this a request submitted at 00:30 on the 1st counted in the previous month. Forward-only: frozen month snapshots are read, never recomputed. Owner decision D2, workflow-invariants item 88 (h).

## Year rollover and the closed-year archive (2026-11-12)

- The TL scorecard has a **Reporting year** selector (`?year=`, default the Europe/Tirane business year), so a cycle or
  partnership log of last year stays reachable in January. The HBPR workspace already had one.
- One partnership row per Line Manager, kind and year is unchanged; the row now lists `attended_employees` (the
  employees whose EPR review the HBPR attended). Names only, never review text.
- A closed year's EPR progress and a past month's export use the roster frozen in the final scorecard snapshot, not
  today's team (`epr_roster`, `frozen_member_ids` in `snapshots.py`).
- The year-close company ZIP carries `scorecard/epr.xlsx` and `scorecard/leaders.xlsx`; a missing final December
  snapshot blocks the close. The close first releases squad reports that are due, then builds the archive. Rules: `docs/workflow-invariants.md` items 74-75. Planned next (not built):
  `docs/superpowers/plans/2026-11-12-closed-year-archive-and-retention.md`.

## Export evidence and labels (2026-11-13)

Open PIP `shared_notes` appear in the Excel and PDF Governance sections for every viewer (private `notes` and `reference_url` never). The leader PDF shows the full EPR stage summary (leader and staff only, never the HBPR). The HBPR cadence field reads "Last meeting held" ("None yet" when empty). Year pickers use `reportingYearOptions`, floored at 2026. See `docs/workflow-invariants.md` item 81.

## Reminders and backfill (2026-11-11)

The hourly job `release_squad_minutes` is listed before the reminders and the freeze. The hourly job `cadence_reminders` (`reminders.py`) notifies the Line Manager on the day the next
Squad Meeting is due, and the Line Manager and today's HBPR once it is overdue, once per leader and
due date. The EPR cycles card
shows each stage's due date and an overdue count over the whole scoreable team, for the current year
only. `manage.py backfill_hbpr_epr_evidence [--dry-run]` creates the partnership rows for stages the
HBPR attended before the rows were automatic.

## Evidence exports (2026-11-11)

The scorecard export (`export?file_format=xlsx|pdf`) is the evidence handed over (fourth sheet: **Squad Meetings and EPR**), so it carries the
dates, not only Done/Pending: the Governance sheet lists each employee's Goal setting, Mid-year
and Final review **completion dates**, HBPR attendance at Mid-year and Final, the goal count and
titles, plus an "EPR stage evidence" table (stage, completed on, recorded by, HBPR present,
shared with employee, reference, summary). The summary and reference link are included only for
the leader and staff (`include_review_content`); an HBPR export shows dates, recorder and
attendance but never review content. The Squad Meetings and EPR sheet adds status, cancel reason and
recorded by. Tested by `EprEvidenceExportTests`.

## Operations

**Deploy:** `docker/entrypoint.sh` runs `migrate`, `sync_plugins`, then
`seed_plugin_permissions` (reconciles every manifest incl. `denied_roles`), then
`grant_hbpr_plugin_access` (a reconciler: grants `hbpr` view on `tl_scorecard`, removes
it from `engagement`), then `purge_hbpr_archive` (deletes ended, evidence-free
assignments older than 6 months); all run on every start. Migrations in this
release: `users` 0019, `plugins` 0009/0010, `permissions` 0007 (dependency pinned to
`plugins.0007_plugin_permission_system`), `tl_scorecard` 0004, `notifications` 0010. Later meeting releases add
`tl_scorecard` 0028-0029 and `notifications` 0013.

**Assigning:** Admin → Users → HBPR switch, then Admin → HBPR assignments.

**Seed / e2e:** `e2e_hbpr` ↔ `e2e_tl_b` (`seed_e2e_data.py`).

## Verification

Run backend tests on **Python 3.14 / Django 6.1.4** (`py -3.14 manage.py test`): that is
the production stack (Dockerfile is py3.12 + Django 6.1.4). The default `python` is 3.11 +
Django 5.2 and hides Django-6 differences (e.g. `Signal.receivers` tuples are 4-wide).

```bash
py -3.14 manage.py check && py -3.14 manage.py makemigrations --check
python -m ruff check --output-format=concise apps core plugins
py -3.14 manage.py test plugins.tl_scorecard plugins.notifications plugins.engagement apps.users apps.plugins apps.leave_management apps.dashboard
cd frontend && npx tsc -b --noEmit && npx vitest run && npm run build && node scripts/modal-audit.mjs
# browser evidence (prepare_e2e_db BEFORE the servers; see docs/context/visual-verification.md)
DJANGO_SETTINGS_MODULE=config.settings_e2e py -3.14 manage.py prepare_e2e_db
npx playwright test e2e/hbpr-governance.spec.ts --project=chromium
```

Known pre-existing baseline (not caused by this work): ESLint reports 2
`set-state-in-effect` errors in `AdminSidebar.tsx`/`Sidebar.tsx`; Prettier is unformatted
across ~535 files; `node --test scripts/visual-route-manifest.test.mjs` fails on routes
other workstreams added without manifest rows (`/hr/team-leaders`, `/hr/calendars`,
`/engagement/*`, `/onboarding`); `remove_plugin skills|organigrama --dry-run` lists
`data_import` importers that import those plugins.

## Review log

- **2026-10-02, phases 1–5 (backend):** attendee rows of a one-on-one leaked to an HBPR;
  scorecard exposed the one-on-one compliance %; an HBPR export included the
  predecessor's evidence; staff could author evidence; notifications fired only on
  creation. All fixed test-first (`HbprOneOnOneLeakTests`, `EvidenceStaffReadOnlyTests`,
  `EvidenceExportTenureTests`, `test_tl_scorecard_notifications_coverage.py`).
  Deliberate deviation: no `hbpr_policy.py` module (policy lives in each viewset's
  `hbpr_exclude` + serializer redaction; every new related viewset must repeat it).
- **2026-10-02, phases 6–10 (frontend/E2E/docs):** admin page uses native date inputs and
  local dates; notification preference saves merge only the saved row (no stale-response
  clobbering); E2E gained the one-on-one "every door" test and the staff-cannot-author
  test; the lifecycle test skips with a reseed instruction instead of corrupting the
  fixture. `Signal.receivers` unpack in `plugins/notifications/test_push.py` made
  Django 5/6 agnostic; OpenAPI type hints added to the assignment serializer.

- **2026-10-02, hardening pass (branch `refactor/hbpr-hardening`):** fail-closed
  declarative scoping + route-walking invariant test; `viewsets.py` (803 lines) split
  into a package; 35 duplicated staff-bypass checks -> 1; seven per-save `SELECT`
  trackers -> zero (`TrackedFieldsMixin`); server-side paged `hbpr/records/` and evidence
  (previously every page of 7 resources was fetched and filtered in the browser); HBPR
  revocation guard extracted from `update_user`; **entrypoint now reconciles plugin
  permissions** (a fresh/upgraded DB could previously keep HBPR un-denied on
  Skills/Ticket KPI until a plugin was enabled); `CLAUDE.md` HBPR/scorecard bullets
  trimmed (42 KB -> 34 KB); future-date validator uses the app calendar day
  (`timezone.localdate()`), not the host's.

- **2026-10-03, follow-up review (PRs #2–#6):** paged records now break date ties on pk
  and reject an out-of-range `?offset=` (400, not 500); the EPR-stage notification finds
  the covering HBPR through shared-team membership, not only the direct FK
  (`hbpr_user_ids_covering`); the Records tab counts an open absence in working days like
  the backend SLA; `services_hbpr` uses the app day helper.

- **2026-10-03, admin Users/HBPR UX (PRs #11–#13) + review follow-ups:** the Users page role
  tabs are now Employees (default) | Manager | Line Manager | HBPR | HR | CR Admin (CR
  gated on the control_room plugin) — no All/No TL tab. `Employees` means "no elevated
  **role**" (no Manager/Line Manager, HR, HBPR or CR admin) and deliberately still lists Django
  staff/superusers and users who only lead a `Team` row: neither holds an elevated role and
  no other tab can classify them, so excluding them would make them unreachable
  (`viewsets._apply_role_filter`, pinned by
  `test_role_filter_employee_includes_team_leader_without_role`). The HBPR user form hides
  team/tech/TL controls and the TL/CR switches, warns which hidden roles will be revoked,
  and omits hidden assignment keys so stored values survive while the `roles` array drops
  incompatible roles (shared `buildRolePayload`); the bulk drawer mirrors this and gained a
  tri-state `is_hbpr` toggle. `bulk_update` accepts `is_hbpr` behind a batched
  `find_blocked_hbpr_revocations_bulk` pre-check inside the transaction. `/admin/hbpr-assignments`
  uses the shared `DataTable` (sort/search/pagination, effective from/to columns), and
  `DataTable.searchColumn` accepts a path array so a search matches either person. Follow-up
  fixes after review: the single-user HBPR refusal returns the canonical `blocked_revocations`
  key with dialog-shaped entries (`user_id`/`username`/`dependents: []`/`assignment_count`),
  so the edit form opens the same `TlRevokeBlockedDialog` as bulk; `update_user` translates
  `_sync_roles`' unseeded-role `ValueError` into a 400 like `create_user`; and
  `bulk_update`'s in-loop `TechAssignmentError` return calls `transaction.set_rollback(True)`
  so a mid-batch failure writes nothing (the old `return` committed earlier profiles' writes).

- **2026-10-04, HBPR dashboard 403s + assignment archive UX:** `useDashboardData`
  fired the two leave queries (`getRequests`, `getUserBalanceSummary`) gated only
  on `!!userId` while overtime/standby already used `selectedDashboard !==
"hbpr"` — an HBPR-only viewer got console 403s from `HbprBlockedMixin` (the
  denial itself is correct). All self-service queries now share
  `canLoadSelfService`. `/admin/hbpr-assignments` gained Active/Archive tabs
  (split on `is_current` ≡ `unfinished_q`), an Evidence column, and a 6-month
  retention purge for ended **evidence-free** rows
  (`hbpr_assignments.purge_ended_assignments` + `purge_hbpr_archive` command in
  the entrypoint + lazy sweep in `HbprAssignmentViewSet.list`); the PROTECTed
  evidence FK is honoured by filtering, never weakened. Latent bug fixed
  alongside: the admin serializer's `last_meeting_on`/`evidence_count` were never
  annotated (Status showed "Not started" for every open row) — the viewset now
  annotates them, guarded on `plugins.tl_scorecard` being installed.

- **2026-10-04, TL records detail + note capture:** the TL Records tab was a flat table
  whose only preview was one truncated `focus` line, so the notes the models already
  store were effectively invisible. Added `RecordDetailDialog` (read-only, privacy
  chips per block), the idle-flag weekly log UI over the pre-existing
  `idle-status-updates/` endpoint (`LogIdleStatusUpdateDialog`, also reachable from the
  row menu), and closed the capture gaps that made some fields unreachable: review
  deliveries could not store `notes`/`reference_url` at all (the dialog never sent
  them), and meetings / idle flags / absences had no `reference_url` field while PIPs
  had no `shared_notes` field. TypeScript types gained the fields the API already
  returned (`attendees`, `status_updates`, `reference_url`, `recorded_at`,
  `shared_notes`) as **optional**, so existing test fixtures stay valid. Zero backend
  change — every field was already serialized and writable. Backend authorization,
  HBPR redaction and the `_OwnerOnlyNotesMixin` redaction are untouched.

- **2026-10-04, EPR evidence parity + year-end pack:** `EPRCycle` was the only
  record type without evidence fields — a stage completed with one bare PATCH
  click, so the "100% timely EPR" KPI measured clicks, not reviews. Now
  `EPRStageRecord` (unique per cycle+stage) carries the required summary,
  `reference_url`, `recorded_by` and a per-stage `shared_with_employee` flag;
  `complete_stage` writes timestamp+evidence atomically and `*_completed_at`
  is read-only on PATCH (the `addressed_on` rule). My Records returns
  `stage_summaries` for shared rows only; the HBPR embed on `EPRCycleSerializer`
  shows existence metadata, never content. `year-end-pack` packages
  held-vs-expected cadence + both EPR participations per assignment+year —
  its `?year=` had to bypass the viewset's `reporting_year` row filter or it
  dropped every `NULL`-year cadence meeting (`_scoped_queryset` split out for
  it). `epr_metrics` gained `stages_completed`/`stages_with_evidence` so
  pre-change bare completions stay visible. Frontend: `CompleteEprStageDialog`,
  inline stage evidence in `EPRSection`, `EvidencePackDialog` on the
  partnership section, shared summaries in `EprReview`.

- **2026-10-04, audit of the last 21 commits (PRs #9–#25):** two defects in the records
  search/CSV work (#24), fixed test-first. (1) `?q=` matched the private `notes` column, so an HBPR
  could probe a TL's hidden notes by hit/miss — reproduced for idle/absence/PIP/promotion/meeting
  before the fix; `private_search_fields` now restricts `notes` to the owner (staff: all).
  (2) CSV cells were written verbatim, so free text such as `=HYPERLINK(...)` ran as a formula in
  Excel; the server and client writers now prefix `'`. (3) record lists ran one query per meeting attendee / idle update (`attendees__user`,
  `status_updates__recorded_by` now prefetched), which the 2000-row CSV multiplied. Cleared on inspection: `is_current` vs
  `unfinished_q` (both UTC), `reference_url` rendering (`rel=noopener`, `URLField`). Open, not
  changed: the assignment-archive purge deletes on a GET (documented, no audit entry);
  `role_codes__icontains='hr'` in the Users role filters is substring-based.

- **2026-10-05, scorecard tabs + KPI-coverage removal:** `/tl-scorecard` gained a
  third, URL-backed **Evidence** tab (`?tab=evidence`) that owns
  `HbprPartnershipSection` + `EvidenceExportSection`; every page query is now
  `enabled`-gated on its tab (records/evidence no longer fire scorecard/EPR/
  partnership fetches). The static `KPI_COVERAGE` catalog was removed end to
  end — `kpi-coverage` action, `KpiCoverageEntrySerializer`, `KpiCoveragePanel`,
  `KpiCoverageEntry`/`KpiStatus`, `getKpiCoverage`, and the "KPI Coverage"
  workbook sheet — because it shipped developer-facing build status ("Phase 3 /
  planned / needs HR taxonomy") inside what is supposed to be an evidence
  artifact; the workbook is now Summary + Governance + HBPR evidence. The
  hardcoded `Last synced: Just now` header text was removed (it was literal
  fiction). The engagement plugin's `sidebar-nav` slot now declares
  `section: "leadership"` — without a `section` a slot item falls into the
  generic "Plugins" bucket, which is where the engagement link sat.

- **2026-10-06, HBPR dashboard removed (plan
  `.devin/plans/plan-hbpr-tables-buttons-dashboard-removal-2026-10-04.md` §3):**
  the `hbpr-dashboard` injection slot + `HbprDashboardPage` widget are deleted —
  `/hbpr` (the management workspace) IS the HBPR home. `DashboardPage` redirects
  `isHBPROnly` → `/hbpr` guarded on the `/hbpr` route being registered (an
  unconditional Navigate would loop through the catch-all when the plugin is
  off); `LoginPage` sends HBPR-only logins there (after the CR checks — an
  HBPR+CR user keeps the CR home); `HbprRestrictedRoute` and the nav's core
  "Dashboard" item point at/hide it accordingly. `"hbpr"` survives as a
  `DashboardType` member only as a routing token: it is never pushed into
  `availableDashboards`, but `primaryDashboard = "hbpr"` for HBPR-only feeds
  the redirect and keeps `useDashboardData`'s `!== "hbpr"` self-service fetch
  guard working (their overtime/standby/leave must never be requested — the
  API refuses via `HbprBlockedMixin`).

- **2026-10-06, Line Manager is not scored by a Manager; "Evidence" → "Partnership log":** every
  record write/read and scorecard metric used `get_team_member_ids()`, which includes an
  Line Manager who sits in a Manager's team (direct `italian_tl` FK or shared team), so
  a Manager could open PIPs, EPR cycles, flags and nominations on them and count them in team
  metrics. All of it now goes through `plugins/tl_scorecard/scope.scoreable_member_ids()`
  (team ids minus `albanian_tl` role holders; since 2026-10-30 also Managers, since 2026-11-24
  also Project Managers, item 93); a Line Manager is governed only through the HBPR
  partnership. The `My records` sidebar link is hidden for Line Managers (they are never a subject
  of those records). User-facing copy no longer says "evidence" for the HBPR↔Line Manager surface:
  tab/section = **Partnership log**, entries = _log entries_, the year-end deliverable =
  **Year-end summary**, workbook sheet = "HBPR partnership log". Code identifiers, API
  routes and `?view=evidence` deep links are unchanged on purpose. Pinned by
  `test_al_tl_not_scoreable.py`.

- **2026-10-06, audit follow-ups:** the pulse-survey `team-average` withholds the average
  (`average_score: null`, count still returned) below `MIN_SURVEY_RESPONSES = 3` — with one
  respondent the "aggregate" is that person's score; `period` must be `YYYY-MM`. The trend
  computes the month-independent metrics (`idle`, `seniority`, `absences`, `pip`,
  `escalation_count`) once via `_current_state_metrics` instead of per month. **Accepted,
  not changed:** (1) the TL Records tab loads every kind client-side because the side-tab
  counts and the completion summary need all of them — the real fix is a server-side
  counts endpoint plus per-kind paging (`hbpr/records/` is the model); revisit when a TL
  holds thousands of rows. (2) `?tab=evidence` / `?view=evidence` URL values stay: they are
  baked into stored notification links, and the visible wording is "Squad Meeting".
  (3) HBPR scope (~3 queries per assigned TL per request) is correct and per-request
  memoised; batching it touches the security boundary for a gain that only shows with
  dozens of assignments.

**Assignment dates (2026-10-03).** `effective_to` is the **last day in effect**, not a
switch. An assignment covers a day `d` when `effective_from <= d` and (`effective_to` is
null or `>= d`) — one definition, `in_effect_q()` / `unfinished_q()` in
`apps/users/services/hbpr_assignments.py`, used by scope, notifications, role-revocation
and user-deletion guards, the admin `current` filter and `is_current`. So a future end date
keeps access until that day, and `reassign` with a future `effective_from` hands over
without a gap (old ends the day before). The DB unique constraint and `end`/`reassign`
targeting still key on `effective_to IS NULL` (one _unended_ row per Line Manager). Notifications
still fire when the end date is set, not on the day it passes (no scheduler job watches that date).

**Accepted, not changed:** the assignment model and `/admin/hbpr-assignments` live in
core (`apps/users`) while evidence lives in the plugin (moving a deployed model is the
riskiest option for no user-visible gain); `UserViewSet.bulk_update` (complexity 37) and
`update_user` (25) remain large; repo-wide ESLint/Prettier baseline.

## For AI agents

1. Load this file (router row: scorecard/HBPR/EPR/PIP/cadence) before coding.
2. TDD; never claim a phase done without the test names and counts.
3. Test on py3.14 (production Django), not just the default interpreter.
4. Durable knowledge goes in this file or `CLAUDE.md`; `.devin/` is gitignored.
5. Do not write real credentials into source, tests, plans or logs.

## Organigrama for HBPR (2026-10-30)

HBPR is no longer denied Organigrama. `tree_builder.build_hbpr_tree` prunes the company tree to `get_hbpr_scope().user_ids` plus the Manager above each (so the chart keeps its root); the lazy `subtree` check uses the same set (`hbpr_visible_user_ids`). A multi-role TL/HR/staff keeps their own higher scope. The page shows a "Filter by team leader" select when the tree holds more than one Line Manager. Pinned by `plugins/organigrama/tests/test_hbpr_scope.py`. Skills matrix pages (matrix, coverage, gaps, exports) omit Managers via `matrix_user_ids`.

**Moving a member between Line Managers (2026-11-11):** nothing is deleted or re-owned. Leader-authored records (idle flags, absences, PIPs, nominations, meetings, review deliveries) stay with the author; the EPR cycle follows the employee; frozen months never change. Table and the open-item handover gap: `docs/team-lifecycle.md`, test `plugins/tl_scorecard/test_leader_moves.py`.

## Line Manager KPI targets (2026-11-21)

Owner rulings, implemented on `feat/line-manager-kpi-measurement` (rules: `docs/workflow-invariants.md` item 91; spec: `docs/line-manager-kpi-measurement.md`).

| KPI                               | Target                              | How it is counted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OT decided within 2 working days  | 100%                                | Share of decided overtime rows at or under 2 business days, public holidays excluded. The average turnaround stays as context, not judged. Engagement's overtime deadline is 2 too; standby stays 5.                                                                                                                                                                                                                                                                                                                                                                              |
| Manager syncs                     | 26 a year (biweekly) or 45 (weekly) | Year-to-date pace uses 26; 45 is shown, never paced.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Onboarding 1-on-1s within 14 days | 100%                                | Tick **Onboarding conversation** on a 1-on-1 (a template meeting counts only once held, by the due date). A joiner is due 14 calendar days after `hire_date` (or `date_joined`), counted in the month the due date falls in, from `ONBOARDING_TRACKING_START` (2026-01-01, owner ruling 2026-11-26: one Line Manager until the November split, so 2026 joiners count; it relies on real `hire_date` values, a profile backfilled with `hire_date = date_joined` in 2026 counts as a joiner). Any onboarding 1-on-1 with that person on or before the due date counts, whoever logged it. A leaver still counts. No joiners shows the em dash. |
| Promotion rate                    | 3% a year                           | Members promoted this year (`PromotionFlag` `status='promoted'`, `decided_on` in the year) over team size. Owner ruling 2026-11-26: a person the leader **nominated** who was promoted and then left the team (the November split) still counts for that leader, once, and is added to the team size (`promotion_ratio(team_member_ids, year, leader)`); another leader's nominee outside the team does not.                                                                                                                                                                      |

HBPR: one-on-ones stay invisible, so the onboarding values are nulled in the API and absent from the HBPR Excel and PDF (row, Trend column, Governance section, cover sentence); the HBPR export also never names the overtime target. Exports for the Line Manager and staff carry the Summary rows, the Trend column, a Governance section listing each joiner (onboarding date, held by), the PDF Meetings series and column, and the "Onboarding discussed" column in both CSVs.

The scorecard header's **How the scorecard is measured** guide (`ScorecardGuideDialog`) explains every target from the payload's `targets`, the one colour scale shared by the cards and the reports (on track at the target, watch from 80% of it), working days, the freeze on the 10th, and that the HBPR never sees 1-on-1s or onboarding.

## Visual export & trend redesign (2026-11-25)

- **Cumulative YTD reviews (`plugins/tl_scorecard/services.py`):** `build_scorecard` caches `ReviewDelivery.delivered_on` dates once per year in `year_metrics` (preserving the 26-query trend budget) and computes `review_deliveries_ytd` via `bisect_left(review_dates, month_end)` so historical trend months reflect month-by-month progress instead of repeating the full-year total. `review_delivery_count(..., before=)` adds an optional cutoff parameter.
- **PDF:** rendered in the browser from a React print route and Gotenberg (`docs/workflow-invariants.md` item 101, `apps/reports/export_registry.py`); the former ReportLab builder `plugins/tl_scorecard/pdf_export.py` was removed.
- **Excel (`plugins/tl_scorecard/excel_export.py`):** Preserves the 4 sheet names (`Summary`, `Trend`, `Governance`, `HBPR partnership log`, since renamed `Squad Meetings and EPR`), appends the optional `EPR progress` table below `Summary` KPI rows, unifies title/subtitle banners and `freeze_panes(4, 0)` on `Trend` and `HBPR partnership log`, adds `Team meetings held` + `Pro-rata target` columns and two linear (`smooth: False`) charts on `Trend`, and widens `Governance` columns `H`/`I`.
- **Visualization UI (`TLScorecardVisualizationPage.tsx`, `ChartSection.tsx`):** Switched compliance and review splines to `type="linear"` with `80%` Watch / `100%` Target lines, replaced the mixed bar+spline `Meeting notes within 24h` chart with stacked bars (`Notes within 24h` + `Late / missing notes`), added bar-end value labels on `Team risk snapshot`, and added `pdfSpan="half"` layout hints.

## Year pack (2026-12-04)

The year pack is downloaded from the Performance page (`GET /api/plugins/ticket_kpi/reports/year-pack/`) and is independent of the scorecard export and the year-close archive. Its My Records sheet uses the employee-facing whitelist only: approved PIP status/dates/shared notes for plans overlapping the selected year, EPR goal descriptions and only EPR summaries marked `shared_with_employee`. One-on-one content, next-meeting previews, plans, private notes, skip data/reasons, unshared summaries and third-party details are excluded. My Records appears **only in the account's own pack**: when a Line Manager, Manager, HR or administrator exports someone else, the sheet is marked `excluded`. Scorecard, EPR private content and HBPR data are never in either pack. See workflow invariant 96 for access, documents, limits and layering.

## TL Scorecard UI layout & parity contracts (2026-12-11)

- **Standalone `ProgressionCard` placement (`TLScorecardPage.tsx`, `tlScorecardRoute.tsx`, `ProgressionCard.tsx`):** `ScorecardOverview` does not accept or embed `progression` inside the **Approval engagement** card (embedding it stretched that card vertically and crushed member sparklines). The former `Seniority mix` card is gone: `UserProfile.seniority_level` has no application writer. `renderProgression` renders as a standalone sibling card immediately below Overview; `ProgressionCard` and `ProgressionBoundary` own their card border/shadow so 403/Suspense states leave no empty wrapper, and member sparkline `<svg>` elements use fixed `w-[120px] shrink-0`.
- **Skills readiness panel (`ReadinessBoundary`, `ScorecardSkillsPanel`):** slot `tl-scorecard-skills-readiness`, below the progression card. It shows live figures for the current business month only; any other month reads "Not recorded for this month" and fetches nothing. The cohort excludes Managers and Line Managers, unlike the progression cohort. It is never part of report rows, exports, trends, print or monthly snapshots.
- **KPI labels & neutral captions (`MetricTile.tsx`, `TeamGovernanceSection.tsx`):** KPI labels wrap cleanly (`min-w-0 flex-1 leading-snug break-words`) rather than truncating with ellipses. Use `caption` (`text-muted-foreground`) for neutral explanatory footers (such as Onboarding tracking notes and Manager sync targets); reserve `secondaryLine` for tone-coloured status/warning lines.
- **Band 4 Action Queues & EPR rows (`TeamGovernanceSection.tsx`, `EPRSection.tsx`):** Escalations and PIPs stack in `lg:col-span-4` paired with `EPRSection` in `lg:col-span-8` (with 12-column fallbacks when either side has no data). `CycleRow` uses `@container` (`@[600px]:flex-nowrap`) and `size="control-sm"` buttons.
- **Records category rail & table column fit (`RecordsTab.tsx`, `RecordListPanel.tsx`):** Desktop uses a `lg:grid-cols-[216px_minmax(0,1fr)]` sticky rail with the **Resolved rate** ring in the footer (`All {RECORD_CONFIGS.length} categories`) and the filter toolbar inside the right column. `RecordListPanel` allocates `size: 215` for `type` so `whitespace-nowrap` badges like `"1-on-1 (Individual meeting)"` do not bleed onto `With` in fixed `<td>` cells (`size: 96` on `actions`).
- **Visualize KPI container grid (`TLScorecardVisualizationPage.tsx`):** **This month at a glance** uses `<div className="@container">` with `@sm:grid-cols-2 @3xl:grid-cols-4` (both on the named `rem` scale — do not mix `@sm:` with arbitrary `@[px]:` variants) so the 700px Visualize dialog stays 2-column without `ProgressRing`/label overlap while wider mounts expand to 4 columns.
- **Header & HBPR Well 3 (`TLScorecardHeader.tsx`, `HbprPartnershipSection.tsx`):** Header side padding relies on `AppShell` (`px-*` not duplicated), `Visualize` carries explicit `no-underline`, and Well 3 renders milestone `Badge`s without duplicate outer text labels.

## Who reads what a Line Manager writes about a meeting (2026-12-22)

| Text | Readers |
| --- | --- |
| `notes`, `reference_url` | organizer, staff (attending does not open them) |
| `pm_note` ("Note for your Project Manager") | organizer, staff, the currently paired Project Manager (on a 1-on-1 only while it is shared with them) |
| `shared_summary`, 1-on-1 | the employee (tasks only); the paired PM **only while the Line Manager shares it with them** |
| `shared_summary`, Manager meeting (`tl_sync`) | the Manager (My Records), the assigned HBPR, the paired PM |
| `shared_summary`, squad meeting (`team_meeting`) | those listed as members of the meeting who still report to that leader (old per-team meetings: members of that team led by them) on My Records (no absence reasons); the assigned HBPR and paired PM read the released copy from the deadline (`docs/lm-meetings.md`). Older meetings: the HBPR once shared, the PM paired at that Share (ruling 2026-12-28) |

- `pm_note` on a squad or Manager meeting is shared by saving it; on a 1-on-1 saving shares nothing. It is refused while no PM is paired, blank in `MeetingSerializer` for everyone else (HBPR, attendees, CSV), and only privately searchable. A note-only edit alerts nobody.
- No downloaded file carries `notes`: the meetings server CSV drops the column (`csv_exclude`) and the browser Records CSV uses `csvFocus`, the shared summary only (2026-12-24).
- A meeting cannot be dated after the business day. An older future-dated row stays editable while its date is unchanged.
- **Hand-shared 1-on-1s (2026-12-24).** The organizer shares one meeting with the PM only, never the HBPR (owner ruling 2026-12-27) (`MeetingShare`, `meetings/{id}/share-with/` and `stop-sharing/`), after the employee has the summary. Access holds while the share is active, that person is still the Line Manager's PM, and the employee is still in that Line Manager's team. Stopping removes it from their list, search, detail and export; downloads and sent alerts cannot be recalled. The rule: `plugins/tl_scorecard/meeting_access.py`, pinned by `test_meeting_visibility.py`.
- **Release note:** Project Managers stop seeing earlier 1-on-1s, and the notes written for them on those, until the Line Manager shares each one. Nothing is deleted.
- The PM sees a squad meeting when it has a `pm_note` (also after its team was deleted) or once its minutes reached them (released while eligible; older meetings: shared while paired); the note alone never opens the minutes (rulings 2026-12-22, 2026-12-28 and 2026-12-29).
- `summary_open_to_participants` is set by the share action only. Squad and Manager summaries shared before 2026-12-22 stay closed until shared again, because nobody on the other side could read them then.
- A Project Manager reads notes and shared minutes from the start of the pairing in effect only; a former one reads none (`docs/lm-meetings.md`, "When people or pairings change").

## Recurring squad and Manager meetings (2026-12-23)

`MeetingPlan` (`/api/plugins/tl_scorecard/meeting-plans/`, `meeting_plans.py`) schedules one squad meeting per leader (all direct reports; teams play no part, owner ruling 2026-12-27) or a Manager meeting per Manager: weekly, biweekly or monthly, with the shared maths of `core/utils/cadence.py`. The 1-on-1 plans are separate and unchanged.

- A plan never creates a `Meeting`. The leader logs the meeting or skips a due slot with a reason (`MeetingPlanSkip`, kept when the plan, team or Manager goes). A template squad meeting moves the schedule only once shared or released. A skip is never a held meeting and changes no KPI or target (Manager syncs stay 26 / 45 a year).
- The next slot moves past public holidays and the leader's own approved whole-day leave.
- Plans are private to their leader. A leader with no direct report, or a departed Manager, makes a plan `inactive`: no due date, no reminder. Manager meetings: one reminder a week at most (`PlannedMeetingDue`). Squad meetings have their own due and overdue alerts, one per leader and slot (`reminders.py`). Pinned by `test_meeting_plans.py`.
