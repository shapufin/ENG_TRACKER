# LM meetings refactor: progress

**State (2026-12-25):** Phases 0 to 3 are committed on `feat/LM-MEETINGS-REFACTOR` (last 5b791a35). Phase 4 group A, the screens 4.4-4.13, and 4.15 and 4.16 are done, **uncommitted**.

**Next: senior review of the screens**, then 4.14 (admin wording) and Phase 5.

**Read to resume:** this file, the current row in `plan.md`, then only the `report.md` section it names. Skip `survey.md` and the inventories. Step numbers changed on 2026-12-24; `round-1.md` does not use them.

## Owner rulings (2026-12-24, final)

- **Q1:** the employee always gets their 1:1 minutes. PM or HBPR see a 1:1 only when the LM shares it with them by hand. Being invited or paired gives nothing.
- **Q2:** only the LM who wrote the confidential notes reads them.
- **Q3:** the squad sees general absence reasons and no escalation flag.
- **Q4:** the 24 hours skip weekends and public holidays. Exact rule: report g.
- **Q5:** "Start meeting" counts as held at once; discard allowed until minutes are shared.
- The template must look very modern and polished with the existing design system; no new dependency.
- Defaults A1-A13 stand. Earlier: unneeded code goes first; Squad, 1:1 and Manager meeting families; the LM can change every cadence; Manager template comes later.

## Open, not blocking the start

- **N3 (before 3.9), new; changed 2026-12-24: an item that a shared meeting lists is kept:** discarding a meeting also deletes the action items first added in it. Default: yes, and the dialog says so; otherwise they would stay in the next meeting without a source.
- **N4 (before 3.5), new:** names in the stored header and shared minutes stay after an employee is erased, until the yearly purge, like free-text notes today. Default: keep.

- **N1 (before 3.7; the default blocks nothing):** old free-text `notes` can be read by admins today. Default: unchanged for old rows; the new confidential block is closed to everyone but the LM. Should old notes close too?
- **N2 (before 3.3):** may an LM also share squad minutes with the PM by hand? Default: no. The 22 December ruling stands: the PM reads only the "Note for your Project Manager".
- 0.1 production counts; 4.1 mockup approval; low disk space before any test run.

NOT RUN: tests, builds, servers, browser checks, production queries.

## Phase 0 (2026-12-24)

Steps 0.2-0.8 done, committed (6d52ca70). 0.1 (production counts) still with the owner. Evidence in `checks.md`.

## Phase 1 (2026-12-24)

Steps 1.1-1.10 done, committed (37692bd0). Senior review: no blocking findings (`review-p1.md`). No full backend run is recorded in `checks.md` yet; record it before the PR. Still release 1.5-1.9 together.

1.8-1.10 (2026-12-24): whole vitest 787 files, 5385 tests passed; `tsc`, eslint and prettier on changed files, modal, control and surface audits, docs check and `npm run build` clean. After that run one pager noun in `SharedOneOnOnes.tsx` changed ("meetings"); its page tests (42), `tsc`, prettier and the build were rerun.

NOT RUN for 1.8-1.10: full backend suite, PostgreSQL, a real screen reader, the employee's own view.

`MeetingShare` needs no registration: Site Backup takes every model, both user keys are SET_NULL (so a share never blocks a user delete), and shares cascade with their meeting on the yearly purge and on erase. Shares are not written to the year archive.

NOT RUN for 1.1-1.3: full backend suite, mutation run of the access rule, a backup round trip of `MeetingShare` itself.

**API for 1.8 and 1.9**

- `GET meetings/{id}/readers/`: `{project_manager, hbpr}`, each null or `{name, shared_at}`. Null means nobody could read it in that role today: nobody paired, or the employee is not an active member of this LM's team. Call it only for the organizer's own 1:1 (403 for staff, 400 for other types).
- `POST meetings/{id}/share-with/` and `stop-sharing/`, body `{role}`: both answer with the new `readers/` payload. 409 has `detail` (minutes not given to the employee yet); 400 has the text under `role`.
- A share held by a former PM or HBPR stays active but opens nothing, and `readers/` does not show it. It would open again if the same person is paired again. Sharing with the successor ends it; `stop-sharing/` ends it too.
- `GET shared-one-on-ones/` (paginated, HBPR role only, superusers also 403): `id, occurred_on, line_manager_name, employee_name, minutes`.
- Alert links `/hbpr?view=shared` and `/pm/scorecard?tab=records`; the first view is built in 1.9.

NOT RUN for 1.4-1.7: full backend suite, PostgreSQL, two real requests at once, browser.

2026-12-24: review-p1 findings 1-7 fixed (details in `checks.md`). Finding 8 (delete `frontend/e2e/zz-p0-click.spec.ts`) is still open.

## Phase 2 (2026-12-24)

Steps 2.1-2.7 done, **uncommitted**. Migrations 0015-0017 (additive), dev DB migrated. Evidence in `checks.md`. Full backend `manage.py test --parallel 4`: 6137 tests OK, 5 skipped (this also covers Phase 1). Ruff on changed files and `check_agent_docs.mjs` pass; `makemigrations --check` clean.

- `Meeting.frequency` uses a new module constant `FREQUENCY_CHOICES`; the other field names and values are report d.
- A dump and load keeps timestamps to the millisecond only (Django JSON serializer, all tables).

NOT RUN: PostgreSQL, frontend suites (no frontend change), a real Site Backup restore of an old archive.

## Phase 3, steps 3.1-3.7 (2026-12-24)

Done, **uncommitted**; no migration. Next: 3.8. Evidence in `checks.md`. New: `meeting_template.py`, `meeting_deadline.py`, `meeting_minutes.py`, `meeting_live.py`, `serializers_live.py`, `viewsets_live.py`, `test_meeting_live.py`. `plugins.tl_scorecard`: 932 tests OK, 1 skipped; permissions, year close, notifications and the mid-month move simulation: 512 OK, 1 skipped; ruff and `makemigrations --check` clean.

**API for the screens** (`live-meetings/`, author only; everybody else 403 or 404)

- `POST start/`: `meeting_type`, `counterparty` or `team`, optional `started_at` (send an offset; leave it out for "now") and `frequency`. 201 new, 200 already started that day; same body as `GET {id}/`.
- `GET {id}/`: `id, meeting_type, template_version, revision, counterparty, team, occurred_on, started_at, minutes_due_at, first_shared_at, shared_at, frequency, header, sections, details, attendees, pm_note, onboarding_discussed`. `header`: `employee, team, clients[], manager, line_manager, hbpr, project_manager`, null when none. `attendees`: `user, name, role, attended, absence_reason`.
- `PATCH {id}/`: `revision` plus only the changed `sections`, `details`, `frequency`, `attendance` (adds or changes the people sent, removes nobody), `pm_note` (squad), `onboarding_discussed` (1:1). A field it does not know is 400.
- `GET`, `PATCH {id}/confidential/`: 1:1 only, own `revision`, 0 until the first save; `Cache-Control: no-store`.
- Stale revision: 409 `{detail, current}`, nothing saved. Closed year: 400 with `detail`.
- `meetings/` rows carry `template_version`; PATCH, PUT and `share/` there answer 409 when it is 1 or more.

**Choices to confirm**

- `start/` answers 403 to anybody who is not a Line Manager, a Manager with direct reports included (shared rule). They keep the old form until 5.6.
- The typed part is called `details`, because `detail` is the error text in every answer.
- A squad's `clients` are those of its members. The Manager is the employee's own, or the Line Manager's for a squad.

**For the next steps**

- 3.8: the rule of `items_for(meeting)` already exists as `_items()` in `meeting_minutes.py`; move it, do not copy it.
- 3.9: until it is built, `DELETE meetings/{id}/` still deletes a template row without a check. Do not release before 3.9.
- 3.12: until it is built, the squad figures treat a template row like an old one.
- 3.16: `docs/lm-meetings.md` still says no endpoint writes the new tables.

NOT RUN: browser click of 3.4, full backend suite, PostgreSQL, two real requests at once, frontend.

## Phase 3, steps 3.8-3.16 (2026-12-24)

Done, **uncommitted**; no migration. New: `meeting_actions.py`, `hbprAssignment.test.ts`. The 3.4 click is done too. Full backend `--parallel 4`: 6223 tests, 5 skipped, **7 failures, all in `plugins/ticket_kpi/test_sla_evidence.py`**; that file run alone fails the same way on a clean export of HEAD (1594fe3e), so it is an older test defect: `SimpleTestCase` classes whose code queries the database, green only when an earlier test in the same process hides it. Not fixed here. The first full run also caught two guard tests: `squad_members` (3.5) now uses `managed_member_ids_bulk`, and `action-items/` is listed in `test_row_ownership_matrix.py`. Frontend: vitest 788 files, 5410 tests passed; `tsc`, eslint, prettier, ruff, `makemigrations --check`, `check_agent_docs` clean.

**API added for the screens**

- `GET live-meetings/{id}/` (and every answer with that body) also has `action_items` and `edited_since_share`.
- `action-items/`: list (paged, all of the caller's), create `{meeting, text, owner?, due_date?, status?, escalate?}`, PATCH, `close/` `{revision, meeting}`, `reopen/` `{revision}`. Fields: `id, revision, employee, team, opened_in, closed_in, closed_on, owner, owner_name, text, due_date, status, escalate`.
- `live-meetings/{id}/share/` `{revision}`: 400 when empty, 409 when stale. It does not raise the revision. `DELETE live-meetings/{id}/`: 204, or 409 with `detail`.

**Choices to confirm**

- `close/` accepts `meeting: null` (it must be sent). Without it an item whose employee has left, or whose meetings are in a closed or purged year, could never be closed (A1, A7).
- An item closed in a meeting of a closed year can be neither edited nor reopened; open ones stay editable.
- An item closed outside any meeting is deleted with the meeting that opened it (N3 names only "closed in another meeting").
- The rule text is one constant in `types/tlScorecard.ts`, a file the plan did not list for 3.13.
- 3.14: when two monthly slots are equally near, the earlier one counts.

**For the reviewer**

- An item closed in a later meeting leaves the live list of the earlier meeting (the rule of 3.8). So `edited_since_share` turns true on an earlier shared meeting, and sharing that one again drops the item from its minutes. The stored minutes do not change by themselves.
- Squad and Manager alerts are always on, like the existing "shared with me" type.

NOT RUN: PostgreSQL (row locks and two real requests at once), Site Backup restore of an old archive, the rest of the Playwright suite.

## Phase 4, group A (2026-12-24)

Steps 4.0a-4.0d, 4.2, 4.3 done, **uncommitted**. Migration 0018 (additive), dev DB migrated. Evidence in `checks.md`. New: `types/meetings.ts`, `services/meetingsService.ts`, `hooks/useMeetingAutosave.ts`, `hooks/meetingBullets.ts` (all in `FE/`), `frontend/src/lib/sessionDrafts.ts`.

**For the screens**

- `live-meetings/{id}/` has `template`: `sections` (`key`, `heading`, `hint`) and `guide` (null for a squad). The minutes per topic, "(4 min)", are at the end of the hint, because the heading goes into the minutes.
- `useMeetingAutosave<LiveMeeting, MeetingFields>({ row, fields: meetingFields, save, storageKey })`; for the confidential panel `confidentialFields` and **no** `storageKey`. Field names: `sections.workload` (the text of the box), `details.team_pulse`, `attendance.12`, `pm_note`. Call `leave(field)` on blur, `flush()` before a share (false = do not share), `discard()` after a successful delete.
- Show `bulletError(text)` at the field; the hook holds such a section back and saves the rest.

**Files the plan did not list**

- `lib/sessionDrafts.ts` and one line in `lib/offline/offlineQueue.ts`: both kinds of sign-out clear there, and core code may not import the plugin.
- `listAllPages` in `tlScorecardService.ts` is now exported.

**Choices to confirm**

- The session copy is off unless `storageKey` is given (the plan said a flag that turns it off): forgetting it is then safe.
- A session refused by the server counts as a sign-out, like the offline queue: unsaved text in the session copy goes too.
- DELETE of an item answers 409 for a closed year too, like discarding a meeting. It is also refused when the first meeting, person or squad is gone, because nobody can check who read it.
- A meeting shared before the item was added also blocks the delete (plan wording: "no meeting that lists it was shared").

**For the reviewer**

- `edited_since_share` compares headings too: a release that changes a heading makes earlier shared meetings look edited. Readers keep the old text. With 4.14 the wording comes from the meeting's own row, which ends this.
- `docs/lm-meetings.md` has 140 lines; 5.8 wants at most 120.

NOT RUN: browser (no screen uses this yet), full backend and frontend suites, PostgreSQL (row locks, two real requests at once), `npm run build`.

## Phase 4, screens (2026-12-25)

Steps 4.4-4.13, 4.15, 4.16 done, **uncommitted**. Migration 0019 (additive), dev DB migrated. Not built: 4.14, Phase 5, a Manager template.

**API added:** `live-meetings/{id}/` has `guests` and `read_only`, items have `opened_on`; `discard-preview/`; `meeting-plans/{id}/skip/` takes `all_due`; `share-with/`, `stop-sharing/` and `readers/` accept a squad meeting (PM only); `meetings/` rows have `team_name`.

**Choices to confirm**

- The note for the PM is not autosaved: the PM would read half a sentence. It waits for "Send note".
- PM and HBPR read a version with the allocation and the escalations, for 1:1s too (`partner_summary`). The HBPR of a squad meeting still reads the squad text.
- Copy and PDF are not in the menu yet: they are steps 5.1 and 5.2.
- Schedules are on the Team tab and on the Meetings tab.
- An action listed in a later shared meeting cannot be deleted, only closed (4.0d); this also holds for a past meeting entered late.

**Corrected (review-p4b.md B1, B2):** an earlier version said that only the Back button leaves without asking and that only an offline private note could be lost. That was wrong: the command palette, header search, profile menu, alerts and log out also went round the question, and an unsent note for the PM or the text of an action was lost, online too. Fixed: every way out saves first and asks when that failed; an action still being created counts as unsaved. See `checks.md`.

**Known limits:** public text that cannot be saved is kept in this tab only, without a question (N3), except at a log out. When a session ends by itself, unsaved words go with it. On a squad action the button says "Escalate to PM"; that the HBPR does not get it is unchanged (N5). Open from the review: N3, N4, N7, N8, N9. Backend row locks and two real requests at once are still untested on PostgreSQL.

## Admin wording and Phase 5 (2026-12-25)

Steps 4.14, 5.0-5.6 and 5.8 done, **uncommitted**. Migration 0020 (additive: one table, one empty link), dev DB migrated. Rules: `docs/lm-meetings.md`; note for users: `release-note.md`; evidence: `checks.md`.

**Choices to confirm**

- `shared-one-on-ones/` calls the text `summary`; `minutes` is now the structured version, as on My Records. The route was never released.
- The structured version comes in words (labels included), so page, copy, PDF and text have one source.
- The author copies and prints the version of the employee or squad, never the one with allocation and escalations.
- Staff, and the HBPR of a squad meeting, have no structured page, so no PDF. They read the text as before.
- The API still accepts old 1-on-1 and squad rows (`POST meetings/`); only the forms of a Line Manager are gone.
- Squad and Manager schedules are now only on the Meetings tab (report, section c).

**Owner input**

- **Managers with direct reports** can plan 1-on-1s, but `start/` refuses them. Taking their old form away would leave overdue slots nobody can log, so they keep it. Decide: may they use the live page, or keep the form? Until then the 1-on-1 and squad parts of `LogMeetingDialog` stay.
- 5.7 (drop `MeetingAttendee.notes`, role `observer`) waits for the production counts of 0.1.
- 5.8, `CLAUDE.md`: not edited, it needs approval. Proposed router row: `LM meetings, 1-on-1, squad minutes, meeting templates | docs/lm-meetings.md`. Proposed line (the owner picks which older line it replaces): "**LM meetings**: minutes only through `shared_view()`; private notes only for their author; the PM and HBPR read by hand share; wording is versioned, never edited."
- Phase 6 (Manager template) waits for the owner's design.

**Found, not touched:** `plugins/year_close/plugin.py` declares its admin menu item with `section`, and `PluginSlot` in the admin sidebar leaves such items out. The Archives link is probably missing there for superusers. In the admin menu on a phone, tapping any plugin item (Notifications, Meeting templates) does not close the menu.

## Fix pass on the full audit and the design review (2026-12-25)

Done, **uncommitted**; no migration. Status per finding: end of `full-audit.md` and `design-dry-review.md`; evidence: `checks.md`.

**API added:** `GET live-meetings/start-options/`: `{teams, final_months}` of the caller.

**Owner input**

- M1: may a late monthly meeting skip the next month?
- Wording (P3): one of "1:1", "1-on-1" and "One-on-one"; page labels that differ from the minutes.
- Dialogs elsewhere in the app that open from state lose the keyboard focus when cancelled. One fix in `components/ui/dialog.tsx` would reach all of them, so it needs its own change and check.

## Four owner rulings (2026-12-25)

Done, **uncommitted**. They close, above: "Managers with direct reports", 5.8, M1 and the "1-on-1" part of P3.

- **M1, monthly:** a meeting counts for its own month; only one at most 3 days from a slot across a month change counts for that slot. Same in the preview. Weekly, biweekly, holidays and leave unchanged. Due dates are computed, so nothing stored changes, but a date shown before may move.
- **Managers:** `start/` accepts the `italian_tl` role with direct reports. Types, the narrowest reading: 1-on-1, and the squad meeting they could already log, now only with a direct report in the squad. No squad or Manager schedule, no PM or HBPR share. No route changed. `POST meetings/` still accepts their old rows.
- **Spelling:** "1-on-1". Migration 0021 only changes the choice label. Old archives, frozen minutes and published wording untouched.
- **`CLAUDE.md`:** the router row and the line of 5.8 were added; no older line was removed.

**For the owner:** a meeting held up to 3 days before a month change for the next month's slot (30 October for Monday 2 November) counts for November, so the next is in December and the monthly figure, which goes by calendar date, shows none in November. Step 3.14 decided this; main gave 2 November.

**Fix pass after the senior review (2026-12-25), uncommitted, no migration**

- B1: a Project Manager in a squad read its minutes on My Records and in the PDF without a hand share. Closed in `squad_members` and `own_squad_meetings`, so meetings stored earlier are covered. Their own older 1-on-1s, held with them as an employee, stay theirs.
- #4: `start/` refuses an inactive person, for an LM and a Manager; history stays readable.
- #5: a Manager who is also a Project Manager sees no Start buttons and keeps the whole form.
- Owner, 2026-12-25: an LM who reports to a Manager keeps reading that Manager's squad minutes (#2); the template wording stays (#3).

Owner rulings 2026-12-25: a Line Manager who reports to a Manager stays in that squad; the question guide keeps "Line Manager" (company role name); 1-on-1s reach the PM and HBPR only when shared by hand.

**Final review of `25b41336` (2026-12-25), fixes uncommitted, no migration**

- 1: the pickers of the scorecard dialogs (meeting, idle, absence, PIP, promotion, EPR) list what `team-members/` returns: no Project Manager and nobody inactive. Sorted by last name now.
- 2: typing in the minutes draws no action row again. Median per key, dev build, 0/5/10/20 rows: 22/26/40/64 ms before, 9/10/21/22 ms after.
- 4: the meetings list no longer reads `header`, `sections`, `published_minutes` and `partner_summary`.
- 6: one line per action where the list is at least 56rem wide (1920 px; not 1280 or 1440 px with the sidebar open), so the text keeps over 300 px. Below that the text has its own line and the controls follow it, in the order of the keyboard.
- 7: allocation, standby load and calls share a line.
- **Later:** 3, the Meetings tab loads the whole list instead of a page; 5, a shared meeting is sent with its minutes twice (`summary` text and `minutes`). Both change what the server sends.
