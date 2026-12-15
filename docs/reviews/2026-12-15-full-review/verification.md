# Verification report — 2026-12-15 fix pass

- **Branch:** `docs/full-review-2026-12-15` (worktree `Engineering_tracker-review`), based on `origin/main` @ `6733463d`. One commit per finding group. **Not pushed, no PR.**
- **Machine:** Windows 11, Node 24 / npm, `py -3.14` = Python 3.14 + Django 6.1.4, SQLite. The machine is on Europe/Berlin (same offsets as Tirane).
- **Detail per check:** `checks.md` (Fix pass table). Status: `progress.md`.

## Commits

| Commit | Findings |
|---|---|
| `de9dd118` | F-7-01, F-7-03, F-7-04: business-month defaults |
| `ba43c334` | F-7-02: HR panel keydown guard |
| `c991091e` | F-9-01: Vitest worker cap |
| `8c0c4f5f` | F-10-01, F-10-03: backlog, dead links, Django 6.1.4 |
| `a37b5222` | F-0-01, F-0-02: Skills OpenAPI, grid lint warnings |
| `a402f758` | F-7-05, F-10-02: reduced motion, one `plural` |
| `a2d3cb52` | F-9-02: clock pinned in date-dependent backend tests |

## Fixed (each test failed before its fix and passes after)

| Finding | Fix | Evidence |
|---|---|---|
| F-7-01 | `LogReviewDeliveryDialog` uses `currentBusinessMonthKey` / `currentBusinessDateISO` | Vitest red then green (fails in any TZ). Browser: dialog showed `period=2026-12`, `delivered_on=2026-12-15` |
| F-7-03 | `buildCurrentMonthDateParams` uses the new `currentBusinessMonthRange` | Vitest red under `TZ=UTC`, then green in UTC and local. Browser: Overtime requested `date_from=2026-12-01&date_to=2026-12-31` |
| F-7-04 | Payroll runs/calendar month and Control Room range from the business clock | Vitest (calendar) red under `TZ=UTC`, then green. Browser: calendar month "December"; CR summary requested `2026-12-01..2026-12-31` |
| F-7-02 | `shouldIgnoreNavigationKey` (`lib/keyboard.ts`) at the start of the panel's window listener | Vitest red then green. Browser: Ctrl+ArrowDown kept "E2E EmployeeA"; ArrowDown moved to "E2E EmployeeB" |
| F-9-01 | `maxWorkers: '50%'` in `vite.config.ts`; no assertion or timeout changed | before: 9 timeouts / 5078; after: 2 full runs 5078/5078 (≈85 s), final run 5080/5080 (81 s) |
| F-9-02 | `pin_clock(day)` in `core/utils/clock_testing.py`, pinned in 15 classes/fixtures | all clocks moved with time-machine. Before: 2027-06-01 31 failures, 2028-01-15 98. After: real / 2027-06-01 / 2028-01-15 all `Ran 5767 OK (skipped=2)` |
| F-0-01 | `@extend_schema(responses=dict)` on 5 actions, return hints on 2 getters | new schema test red (4 offenders) then green; deploy check drf_spectacular warnings 88 → 84, none for the 4 symbols |
| F-0-02 | `scrollRef` in deps; one reasoned `eslint-disable-next-line` | `eslint --max-warnings 0` on the file and on the whole frontend: exit 0 |
| F-7-05 | `useReducedMotion()` → `initial={false}` | Vitest red then green. Browser with `reducedMotion: 'reduce'`: 3 rows at opacity 1 on first read |
| F-10-02 | 3 local copies replaced by `@/lib/plural` | Vitest 90 files / 569 tests; tsc, eslint, build |
| F-10-01 | backlog items closed or annotated with commits; README links retargeted to `c7b471d5` | link check on README.md and docs/backlog.md: no dead relative links |
| F-10-03 | current-state docs say Django 6.1.4 | matches `requirements.txt` and `py -3.14` |

## Final gates (run once, at the end)

| Gate | Result |
|---|---|
| Full Vitest | 754 files / 5080 tests passed, 81 s. The first final attempt died without a summary (exit 127) while other sessions loaded the machine; the immediate rerun was green |
| `npx tsc -b` | exit 0 |
| `npx eslint .` (`--max-warnings 0`) | exit 0 (the review had 2 warnings) |
| `npm run build` | built in 3.17 s |
| table-header audit | 0 violations / 1093 files |
| Backend full suite | `Ran 5767 tests OK (skipped=2)` at real time, 2027-06-01 and 2028-01-15; after the Info fixes `Ran 5769 OK (skipped=2)` |
| ruff (changed .py) / `check` / `makemigrations --check` | all clean |
| `check --deploy --settings=config.settings_production` | exit 0 with throwaway env values; 84 drf_spectacular warnings, all from views outside this pass |

## Owner-delegated rulings (applied after "all of them", 2026-12-15)

| Item | Ruling | Commit |
|---|---|---|
| CLAUDE.md | the five confirmed rules, condensed into four Hot Invariants bullets | `8cfa1f1c` |
| F-1d-01 | ticket_kpi uses `has_team_leader_role` everywhere; no behaviour change (both helpers resolve the same way), AST guard added | `e5576a74` |
| F-1a-01 | the team Field picker lists active Fields only (pickers are active-only, item 30); direct `tech_id` and person readiness unchanged | `1fa3d45d` |
| F-1a-02 | the two cohorts stay different on purpose; labels now say "Everyone in the matrix, you included (not Managers)" and "Your team only: not you, Managers or Line Managers" | `798f548d` |

## Still open

| Item | Why |
|---|---|
| Older Skills schema warnings (`SkillExportViewSet`, `SkillGapReportViewSet`, `SkillMatrixViewSet`, `get_skill_count`) and the other ~80 drf_spectacular warnings | outside F-0-01; a follow-up if API docs matter |
| `TeamManagementPage.tsx` keeps its own `pluralize` | different name and signature; not in F-10-02 |
| `ticket_kpi` still reads `profile.is_hr` (legacy flag) next to the TL checks | not in F-1d-01; `core.mixins.permissions` has an HR-grant helper for a follow-up |

## CI on PR #424 (`b6b30bdd`)

- Pass: Backend, Backend (PostgreSQL 16), Frontend (Vitest with coverage), e2e shards 2/4 and 4/4, Docker build, image smoke, deploy config, Trivy, security scan.
- The first push (`2a6babbb`) failed Frontend because of this pass: `maxWorkers: '50%'` gave the 4-vCPU runner 2 workers and one crashed. Fixed by capping at 8 (`b6b30bdd`).
- Fail, pre-existing on `main`: e2e shard 1/4 `admin-dashboard.spec.ts:134` and shard 3/4 `role-workflows.spec.ts:613`. Both are PDF downloads that get 503 because the e2e job runs no PDF renderer (since `4ba02ca8`). The PR comments list the follow-up options.

## Checks that could not run, or ran differently

- **Playwright e2e suite: NOT RUN.** A targeted browser pass ran instead. A local, uncommitted script drove the real app (Vite + Django on a fresh `db.e2e.sqlite3` seeded with `seed_e2e_data`, `prepare_e2e_db`, `seed_payroll_calendar` and two dummy overtime rows) and clicked each changed path (6/6 PASS, see above). The machine sits in CET, so the browser shows correct wiring; the timezone bug itself is proven by the `TZ=UTC` unit tests.
- **PostgreSQL: NOT RUN.** None available here; the suite ran on SQLite (the two vendor-gated skips remain).
- **CI coverage command (`npm test -- --run --coverage`): NOT RUN to completion.** V8 ran out of memory on this 15 GB machine with the fix and also on the old 15-worker baseline. This is a local limit; CI (Linux runner) was not run.
- **Windows WMI is wedged:** `platform.machine()` hangs, so `manage.py` hung. Every Django command ran with a local `sitecustomize` (agent scratchpad, never committed) that pre-fills `platform._uname_cache`. Fix the machine with an elevated `Restart-Service winmgmt -Force` or a reboot.
- **time-machine** (F-9-02 audit only) was installed with `pip --target` into the agent scratchpad: not in the repo, `requirements.txt` or the global Python.
