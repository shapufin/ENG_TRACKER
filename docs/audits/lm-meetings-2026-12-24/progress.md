# LM meetings refactor: progress

**State (2026-12-24):** Phases 0 to 2 are committed on `feat/LM-MEETINGS-REFACTOR` (6d52ca70, 37692bd0, 8fca6a82, 1594fe3e), not pushed. Phase 3: steps 3.1-3.16 done, **uncommitted**, not reviewed.

**Next: senior review of Phase 3, then the owner decides on commit and PR.** After that 4.1; **stop there** for the mockup approval.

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

- **N3 (before 3.9), new:** discarding a meeting also deletes the action items first added in it. Default: yes, and the dialog says so; otherwise they would stay in the next meeting without a source.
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
