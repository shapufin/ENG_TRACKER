# Checks — 2026-12-15 full review

Environment: Linux, Python 3.12.16, Django 6.1.4, Node 22.24.0, SQLite, at `6733463d`.

| Phase | Requirement | Verdict | Evidence |
|---|---|---|---|
| 0 | `ruff check apps core config plugins` | pass | "All checks passed!" |
| 0 | `manage.py check` | pass | 0 issues |
| 0 | `makemigrations --check --dry-run` | pass | "No changes detected" |
| 0 | `check --deploy --settings=config.settings_production` | pass (warnings) | exit 0; 88 drf_spectacular warnings → F-0-01 |
| 0 | Backend suite `manage.py test --parallel 4` | pass | `Ran 5766 tests in 225s OK (skipped=2)`; the skips are vendor-gated (`skipUnless postgresql/sqlite`) |
| 0 | `npm run lint` | pass (warnings) | 0 errors, 2 warnings → F-0-02 |
| 0 | `npx tsc -b --noEmit` | pass | exit 0 |
| 0 | table-header audit | pass | 0 violations / 1092 files |
| 0 | control / surface / modal / modal-visual / dashboard audits | pass | all PASS |
| 0 | `scripts/check_agent_docs.mjs` | pass | AGENTS.md 12391 B / 207 lines |
| 0 | visual tooling node tests | pass | 46 pass, 1 skipped |
| 0 | `npm audit --omit=dev --audit-level=high` | pass | 0 vulnerabilities |
| 0 | `npm run build` and entry-chunk audit | pass | built in 5.16s; 26 entry chunks OK |
| 9 | Full Vitest `npx vitest run` | fail (flaky) | 16 failed / 5051 passed (752 files, 193.9s); 9 timeouts → F-9-01 |
| 9 | Re-run the 6 failing Vitest files in isolation | pass | 6 files, 102 tests passed |
| 9 | E2E Playwright | unresolved (env-blocked) | needs `prepare_e2e_db` and both servers; not run |
| 9 | Backend on PostgreSQL (row locks, concurrent leave) | unresolved (env-blocked) | no PostgreSQL available; `test_concurrent_create` skipped |
| 1a | Skills permissions match plan §7 | pass | `viewsets.py` `_require_standards_author`, `confirm` → `rating_evidence.confirm_rating` checks |
| 1a | Migrations 0009/0010 additive | pass | read; PROTECT/SET_NULL FKs and check constraints |
| 1b | Readiness panel gated, 403 hidden | pass | `tlScorecardRoute.tsx`, `ScorecardSkillsPanel.tsx` |
| 1c | Tech deletion guarded | pass | `tech_deletion.py`; `test_tech_deletion_guard.py` (403 for non-admin) |
| 1d | #423 helper consistency | unresolved (info) | F-1d-01 |
| 7 | Item 38(c) business month | fail | F-7-01, F-7-03, F-7-04 |
| 7 | Item 38(b) keydown guard | fail | F-7-02 |
| 7 | Motion rule | fail | F-7-05 |
| 7 | Item 52 role labels | pass | grep shows no UI strings |
| 7 | No native dialogs | pass | grep |
| 8 | Production security settings | pass | `config/settings_production.py` |
| 8 | `AllowAny` endpoints guarded | pass | every one is token- or capability-guarded |
| 8 | CSV injection | pass | `csv_safe` / `_cell` on every writer |
| 8 | Raw SQL | pass | only a quoted DROP TABLE and `sequence_reset_sql` |
| 9 | Date-dependent tests pinned | unresolved (risk) | F-9-02 |
| 10 | Backlog is current | fail | F-10-01 |

## Fix pass (2026-12-15, Windows 11, Node 22, `py -3.14` = Django 6.1.4)

Branch `docs/full-review-2026-12-15` in worktree `Engineering_tracker-review`, one commit per finding group. The dev machine is Europe/Berlin (same offsets as Tirane), so browser-local defects only show under `TZ=UTC` (the CI runner's zone); red runs below use `TZ=UTC`.

| Finding | Requirement | Verdict | Evidence |
|---|---|---|---|
| F-7-01 | Dialog defaults period/date to the Tirane day | pass | red (`TZ=UTC`): `defaults the period and date to the Tirane day, not UTC` failed; green after fix in UTC and local TZ |
| F-7-03 | `buildCurrentMonthDateParams` uses the Tirane month | pass | new `query-date-utils.test.ts`: red under `TZ=UTC` (`date_from: '2026-10-01'`), green after; new `currentBusinessMonthRange` helper red (not a function) then green, incl. leap-year Feb 29 |
| F-7-04 | Payroll runs/calendar month + CR month range from the business clock | pass | `PayrollCalendarPage.test.tsx` `defaults the month to the Tirane month` red under `TZ=UTC`, green after; `PayrollRunsPage` and `ControlRoomDashboardPage` use the same tested helpers |
| Group 1 gates | targeted Vitest, `tsc -b`, eslint, prettier, build | pass | 8 files / 73 tests pass in `TZ=UTC` and local; `tsc -b` exit 0; eslint exit 0; prettier clean (ControlRoom was already unformatted at HEAD, one class-order line reformatted); `npm run build` built in 3.40s |
| F-7-02 | HR panel arrows skip form controls, widgets and modified presses; body still navigates | pass | red: `leaves arrow keys to form controls, menus and modified presses` failed (`expected false to be true`, the input's ArrowDown was preventDefault-ed); `ArrowDown on the panel body moves to the next person` passes before and after. New shared guard `lib/keyboard.ts` `shouldIgnoreNavigationKey` + `keyboard.test.ts` |
| Group 2 gates | Vitest, `tsc -b`, eslint, prettier, table-header audit, build | pass | `src/lib/keyboard.test.ts` + `src/pages/hr`: 15 files / 77 tests pass; `tsc -b` 0; eslint 0; prettier clean; table-header audit 0 violations / 1093 files; build 3.88s |
| F-9-01 | Full Vitest suite green twice in a row without weakening assertions | pass | baseline (default workers = 15 on 16 cores): `9 failed / 5069 passed`, 9× "Test timed out in 5000ms", incl. fully synchronous tests (`FieldsPopulatedBadges`), i.e. worker starvation, not slow tests. Root cause per Vitest 5 docs: `vmThreads` recycles workers with a full GC that competes with siblings. Fix: `maxWorkers: '50%'` in `vite.config.ts`. After: run 1 `754 files / 5078 tests passed, 84.95s`; run 2 `754 / 5078 passed, 84.83s`. No assertion or timeout changed |
| F-9-01 (rejected option) | `pool: 'vmForks'` | fail | `Worker exited unexpectedly with exit code 3221226505` (Windows fail-fast, one file lost) and `TimelineView` TZ leakage across files (4 failures) |
| F-9-01 (CI command) | `npm test -- --run --coverage` | unresolved (env) | V8 `Out of memory: HashMap::Initialize` on this 15 GB machine with the fix (8 workers); the baseline (15 workers) also died mid-run (exit 127). Pre-existing local memory limit; CI (Linux runner) not run here |
| Group 3a gates | prettier, eslint, `tsc -b`, build | pass | `vite.config.ts` reformatted (was unformatted at HEAD; CI policy reformats a file when touched); eslint 0; `tsc -b` 0; build 3.78s |
| F-10-01 | Backlog current; no dead README/backlog links | pass | backlog: round-3 maintenance items closed with evidence (#189 `02fd1237`: `SiteBranding.save()` → `clear_maintenance_cache()`, toast "Maintenance message saved"); login-throttle row annotated as partly fixed (refresh #246 `cf1fff69` and phone approval use `ScopedRateThrottle` only; login keeps anon+auth by design; 429 copy `edae9cac`); `plural` row deleted (fixed by F-10-02). Dead links: the `docs/reviews/2026-10-*` and two `docs/superpowers/plans/2026-10-*` targets were removed in `c7b471d5`; README now names that commit and links the 2026-12-15 review. Link check over README.md and docs/backlog.md: no dead relative links |
| F-10-03 | Docs state the pinned Django version | pass | `requirements.txt` pins `Django==6.1.4`; `py -3.14` runs 6.1.4. Updated AGENTS.md (2), CLAUDE.md, CALENDAR-REFACTOR-AI-HANDOFF.md, hbpr-and-scorecard.md (2), payroll.md. Left the historical upgrade records (UPGRADE-JOURNAL, 2026-09-28 spec) as written. `scripts/check_agent_docs.mjs` PASS |
| F-0-01 | Skills progression/readiness in the OpenAPI schema; the 4 symbols off the deploy-check warnings | pass | new `plugins/skills/tests/test_openapi_schema.py` red (4 offenders, e.g. `unable to resolve type hint for function "get_categories"`), green after `@extend_schema(responses={200: dict})` on the 5 actions (above `@action`, per drf-spectacular) and `-> list[dict]` / `-> str \| None` hints; schema lists all 5 paths. `check --deploy --settings=config.settings_production` (throwaway env values) exit 0, drf_spectacular warnings 88 → 84 (W001 66, W002 18), none for the 4 symbols. Older Skills views (`SkillExportViewSet`, `SkillGapReportViewSet`, `SkillMatrixViewSet`, `get_skill_count`) still warn, outside F-0-01 |
| F-0-02 | 0 ESLint warnings in `useSkillsGridVirtualizer.ts` | pass | before: `2 problems (0 errors, 2 warnings)`; after: `eslint --max-warnings 0` exit 0. `scrollRef` added to the deps; `incompatible-library` disabled on one line with the reason (no React Compiler in the build) |
| Group 4 gates | ruff, check, makemigrations, Skills tests, Vitest, tsc, build | pass | ruff "All checks passed!"; check 0 issues; "No changes detected"; `test plugins.skills` 252 OK; `vitest src/plugins/skills` 46 files / 502 tests; `tsc -b` 0; build 3.19s |
| F-7-05 | ActivityTimeline honours reduced motion | pass | red: `renders rows in place when the user prefers reduced motion` failed (`expected '0' not to be '0'`, rows started at opacity 0); green after `initial={reduceMotion ? false : …}` with `useReducedMotion()`. `slides rows in by default` pins the normal path |
| F-10-02 | One `plural` helper | pass | copies removed from `lib/adminInsights.ts`, `TeamMemberDetailPanel.tsx`, `hbprMeta.ts`; `HbprAttentionSummary.tsx` and `AssignedLeadersTable.tsx` import `@/lib/plural` (same output: the canonical helper only adds a default plural). `TeamManagementPage.tsx` keeps a differently named `pluralize`, not in scope |
| Group 5 gates | Vitest, tsc, eslint, prettier, build | pass | `src/components/dashboard src/plugins/tl_scorecard src/pages/dashboard …`: 90 files / 569 tests; `tsc -b` 0; eslint 0; prettier clean; build 3.56s |
| F-9-02 | Backend suite passes with the clock moved forward | pass | Method: time-machine 3.6.0 installed with `pip --target` into the agent scratchpad (not the repo, not requirements), started from a local `sitecustomize` so every clock (`time.time`, `date.today`, `datetime.now`, `timezone.now`) moves, `--parallel 4` children included. Before: 2027-06-01 `FAILED (failures=29, errors=2)` in 14 files (closed-year 2026, December cutoff, first-read rollover, rolling trend windows); 2028-01-15 `FAILED (failures=95, errors=3)`, the extra 69 all in `plugins/year_close`: the fixture closes "last year", which may only close from 1 February, so it failed every January. Fix: new `core/utils/clock_testing.pin_clock(day)` (pins `business_today()` and a ticking `timezone.now()`), pinned in `setUp` of the 15 affected classes/fixtures, and `CarryOverTestBase.set_today` now moves `timezone.now` too. After: real clock `Ran 5767 OK (skipped=2)`, 2027-06-01 `Ran 5767 OK (skipped=2)`, 2028-01-15 `Ran 5767 OK (skipped=2)` |
| F-9-02 (first attempt, discarded) | App-clock-only shift | n/a | shifting only `timezone.now`/`business_today` gave 107/166 failures, many artefacts of test data built on the real clock; replaced by the all-clocks run above |
| Group 3b gates | ruff, check, makemigrations, full suite | pass | ruff on 16 changed files "All checks passed!"; check 0 issues; "No changes detected"; full suite as above |
| Env | Windows WMI wedged | workaround | `platform.machine()` hangs (timeout 25 s, exit 124), so `manage.py` hung; every Django command ran with a local, uncommitted `sitecustomize` that pre-fills `platform._uname_cache`. Real fix: elevated `Restart-Service winmgmt -Force` or a reboot |
| Final frontend pass | full Vitest, tsc, eslint, build, table-header audit | pass | 754 files / 5080 tests (81 s; one earlier attempt died with exit 127 and no summary under machine load, rerun green); `tsc -b` 0; `eslint . --max-warnings 0` 0; build 3.17s; audit 0 / 1093 |
| Browser pass (CLAUDE.md Frontend gate) | changed UI clicked on dummy data | pass | local Playwright script on a fresh `db.e2e.sqlite3` (seed_e2e_data, prepare_e2e_db, seed_payroll_calendar, 2 dummy OT rows): F-7-03 OT request `2026-12-01..2026-12-31`; F-7-01 dialog `2026-12` / `2026-12-15`; F-7-02 Ctrl+ArrowDown stays, ArrowDown → next person; F-7-04 payroll month "December", CR request `2026-12-01..2026-12-31`; F-7-05 reduced motion: 3 rows at opacity 1. Playwright e2e suite itself NOT RUN |
| PostgreSQL | row locks / concurrency on Postgres | NOT RUN | no PostgreSQL on this machine |
| CLAUDE.md rules | proposals 1–5 applied after owner OK | pass | four condensed Hot Invariants bullets (`8cfa1f1c`); CLAUDE.md 38,831 B (cap 40,000); `check_agent_docs.mjs` PASS |
| F-1d-01 | one team-leader helper in ticket_kpi (owner delegated the ruling) | pass | `has_team_leader_role` and `profile.is_team_leader` resolve the same way (both read the `role_codes` cache, then live links), so no behaviour change. AST guard `plugins/ticket_kpi/test_tl_helper_consistency.py` red (`[1971, 1903, 1913, 2157, 2394]`), green after; `test plugins.ticket_kpi` 431 OK |
| F-1a-01 | team readiness Field picker active-only (owner delegated the ruling) | pass | `test_field_picker_leaves_out_inactive_fields` red (`[1, 2] != [1]`), green after `Tech.objects.filter(is_active=True)`; a direct `tech_id` request still answers 200; `test plugins.skills` 253 OK |
| F-1a-02 | cohort semantics kept, labels explicit (owner delegated the ruling) | pass | label tests red in `TeamReadinessPanel.test.tsx` and `ScorecardSkillsPanel.test.tsx`, green after the copy change; `src/plugins/skills` + `src/plugins/tl_scorecard`: 98 files / 910 tests; eslint, prettier, tsc clean |
| Final gates after the Info fixes | full backend + full Vitest + build | pass | ruff clean; check 0 issues; "No changes detected"; `Ran 5769 tests OK (skipped=2)`; Vitest 754 files / 5081 tests (79 s); build OK |
| F-9-01 follow-up (CI) | PR #424 Frontend job green | pass (CI run 49542556245 on `b6b30bdd`) | With `'50%'` the 4-vCPU CI runner got 2 workers (run mode defaults to all cores, so main ran 4), each allowed half the RAM before recycling; CI crashed a worker (`Worker exited unexpectedly with exit code 1` on `UploadDropzone.test.tsx`) after two GC-stall timeouts (`PushSetupGuide`, `ApprovalActionsWithView`). Fix: `maxWorkers: Math.min(8, availableParallelism())` (CI back to 4, as on green `main`; this machine keeps 8). Local full run at 8 workers after the change: `1 failed / 5080 passed` (`columnPriorityRules` 5 s timeout, passes alone): residual local flake, 1 timeout in 5 full runs at 8 workers vs 9–16 per run before |
| E2E shards 1/4 and 3/4 | `admin-dashboard.spec.ts:134` Export PDF; `role-workflows.spec.ts:613` payslip/run PDF | pass locally (CI pending) | `playwright.config.ts` now starts `scripts/dev_pdf_renderer.mjs` and sets `PDF_RENDERER_URL`/`PDF_RENDER_ORIGIN` (plus `py -3.14` on `win32` in `playwright.config.ts` and `e2e/global-setup.ts`); `core/utils/pdf_render.py` normalizes `\u2212` to `-` for Plus Jakarta Sans `PrintCover` markers (`test_expected_marker_accepts_unicode_minus` red before, green after). Local run on fresh `db.e2e.sqlite3`: `e2e/admin-dashboard.spec.ts` + `e2e/role-workflows.spec.ts` (`--project=chromium`) 46 passed; `test_pdf_render` + `test_export_render` 27 passed; `ruff`, `check`, `makemigrations --check`, `prettier`, `eslint`, `tsc -b`, `npm run build` all pass |
| PR #424 CI on `b6b30bdd` | all jobs | pass except 2 pre-existing PDF e2e specs | Backend, Backend (PostgreSQL 16), Frontend (Vitest with coverage), e2e shards 2/4 and 4/4, Docker build, image smoke, deploy config, Trivy, security scan: pass. e2e shards 1/4 and 3/4 failed only on the PDF specs fixed above |
