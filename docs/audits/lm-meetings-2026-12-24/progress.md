# LM meetings refactor: progress

**State (2026-12-24):** Phases 0 and 1 are committed on `feat/LM-MEETINGS-REFACTOR` (6d52ca70, 37692bd0, 8fca6a82), not pushed. Phase 2 is done, **uncommitted**, and passed the senior review with no blocking finding (`review-p2.md`). Phase 3 is planned in detail and not started.

**First step to implement: 3.1**, then 3.2 and 3.3. Before that the owner decides whether to commit Phase 2. No open question blocks Phase 3; the defaults below apply. **Stop at 4.1** for the mockup approval.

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
