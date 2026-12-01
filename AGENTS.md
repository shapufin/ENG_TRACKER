# Project Instructions

## Shared workflow invariants

Read `docs/workflow-invariants.md` before changing payroll, overtime, standby, leave, notifications, or the e2e environment. It is the tracked source for the test gate, the month cutoff, approval transitions, leave balance rules, notification delivery, the TL-closure default, and the e2e and browser recipes. `.devin/` is local-only (gitignored), so any `.devin/...` reference below may be missing on a fresh clone.

## Restructuring — 2026-09-08

Reduced AGENTS.md from 1,346 lines (92.7 KB) to 78 lines (3.8 KB) per
external review guidance. Historical session outcomes moved to
`.devin/tracking/agents-archive-2026-09.md`. Trace-mcp details moved to
`.devin/context/trace-mcp.md`. Current baselines moved to
`.devin/tracking/current-state.md`. Router `.devin/rules/CONTEXT.md` updated
to reference the new structure.

## Scope
- Read relevant existing code before editing.
- Keep changes limited to the requested scope.
- Say Manager (role `italian_tl`) and Line Manager (role `albanian_tl`) in all user-visible text; never "Italian TL"/"Albanian TL". Codes stay as they are (`docs/workflow-invariants.md` item 52).
- Preserve existing API contracts unless a breaking change is explicitly requested.
- Do not modify generated files, secrets, production configuration, or unrelated work.
- Never commit or push unless explicitly requested.

## Required reading for every agent
- `CLAUDE.md` (tracked) holds the "Hot Invariants" (permissions, payroll scope, HBPR, fail-closed imports, tech levels, ...). They apply to all agents, not just Claude Code; read it before touching those areas.

## Repository
- Backend: Django/Python.
- Frontend: React/TypeScript.
- Backend source and apps: `apps/`
- Frontend source: `frontend/src/`
- Backend tests: Django/Pytest tests near the relevant app.
- Frontend tests: `frontend/src/**/*.test.*`
- Plans: `.devin/plans/`
- Domain context: `.devin/context/`
- Historical outcomes: `.devin/tracking/agents-archive-*.md`
- **Tracked design/engineering contracts** (`.devin/` is gitignored, so durable
  cross-agent knowledge must live here): `DESIGN.md` (design system + surface
  inventory), `CLAUDE.md` (hot invariants), and `docs/*.md` — currently
  `docs/table-header-contract.md` (table header rule, gate, migration queue).

## Workflow

The AI workflow uses a small always-on router in `.devin/rules/CONTEXT.md` and
routed domain context under `.devin/context/`. Historical detail lives in
`.devin/tracking/`.

- `.devin/rules/CONTEXT.md` is the always-on router and guardrail file.
- `.devin/context/00-INDEX.md` is the on-demand context index.
- `.devin/context/11-PLAN-CREATION.md` is the senior plan protocol — load it
  when creating or optimizing any implementation plan (zero-hallucination
  research, exact before→after specs, self-correcting gates, agent rules).
- Domain files are loaded only when selected by the router.
- Use targeted verification during iteration and one full verification pass at
  the end. Do not dump full logs, lockfiles, generated bundles, or archives
  into context.
- Record session outcomes as short entries in `.devin/tracking/agents-archive-<date>.md`.
- Never commit or push unless explicitly requested.

### Code Intelligence (trace-mcp)

trace-mcp is wired as an MCP server for both Devin (`.devin/mcp_config.json`)
and Claude Code (`~/.claude.json` + hooks). It indexes the codebase graph
and serves framework-aware cross-stack queries.

- **Use for:** cross-stack impact analysis ("what breaks if I change
  `OvertimeLog`?"), call-graph traversal, type hierarchy, find-usages across
  Django↔React boundaries, `get_task_context` for composite tasks.
- **Do NOT use for:** tasks the `.devin/` router already covers (domain rules,
  invariants, permission checks, plan creation). The router is faster for
  curated context; trace-mcp is for structural/dependency questions.
- **Configuration details:** See `.devin/context/trace-mcp.md` for installation,
  hooks, benchmark notes, and manual reindex instructions.

## Backend Rules

- Enforce authorization server-side.
- Preserve tenant, role, and permission boundaries.
- Use transactions and row locks where required by the domain.
- Create migrations for model changes.
- **Use `py -3.14` for every Django command — never bare `python`.** The stack is
  Python 3.14 + Django 6.1.1 (`requirements.txt` pins it; CI runs 3.12 + the same
  pin). Local `python` is 3.11 + Django 5.2: a suite run there is green against
  the wrong framework version, discovers a different test set, and is not
  evidence. History: `docs/superpowers/UPGRADE-JOURNAL.md`.
- Run:
  - `py -3.14 manage.py check`
  - `py -3.14 manage.py makemigrations --check`
  - relevant Django/Pytest tests (`py -3.14 manage.py test apps.<app>`)
  - Ruff on changed Python files

## Frontend Rules

- Use existing shared UI primitives and semantic design tokens.
- Do not introduce raw colors when an existing token is available.
- Preserve responsive behavior and accessibility.
- Every interactive control must have an accessible name.
- Client CSV cells use `csvCell` (`lib/csvSafe.ts`), global `keydown` handlers use a guard like `shouldIgnoreCalendarKey`, the current month comes from `currentBusinessMonthKey()` (Europe/Tirane), progress fills use `toneFillClass` (`docs/workflow-invariants.md` item 38).
- Preserve API query keys and payload contracts unless explicitly changing them.
- **Tables**: header typography and the header fill come from
  `frontend/src/components/ui/tableStyles.ts` — never inline in a `<thead>`.
  Row actions (`id: "actions"`) float in a hover pill on fine pointers
  (`RowActionsPill`). A column whose cells hold Approve/Reject or any other
  decision control must set `meta: { actionsDisplay: "column" }`; the approval
  helpers in `tableColumnHelpers.tsx` already do. Never hide a pending decision
  behind hover.
  Gate: `cd frontend && node scripts/table-header-audit.mjs` exit 0 (state at
  handoff 2026-10-05: **PASS — 0 violations across 19 files**). Read the tracked
  `docs/table-header-contract.md` before touching any table: the rule, the
  converge-vs-migrate recipe, traps, known gaps.
- Run:
  - targeted Vitest tests
  - TypeScript checking
  - ESLint on changed files
  - Prettier on touched files
  - production build when applicable
  - `node scripts/table-header-audit.mjs` when any table is touched

## Security

- Never expose secrets, tokens, cookies, or personal data.
- Treat all client-side authorization as presentation only.
- Validate permissions again on the backend.
- Reject invalid uploads and malformed input closed by default.
- Stop and ask before changing authentication, authorization, migrations, or production configuration.

## Shipping a scoped change (2026-10-12)

- The working tree is shared. Before committing, run `git status` and stage explicit paths only (`git add <paths>`). Never `git add -A`, and never sweep in another worker's files.
- Branch from `origin/main` for a new change (`git switch -c <type>/<slug> origin/main`, then carry only your own edits). Do not commit to a branch another workstream is using.
- Push and open a PR with `gh pr create`. Merge only after the gates below are green. Do not merge a PR that contains files outside its stated scope.
- Gates before push: targeted Vitest for touched areas, `npx tsc -b`, `npx eslint <touched>`, `npx prettier --check <touched>`, `node scripts/table-header-audit.mjs` when a table is touched, and `npm run build` for frontend changes.
- Flaky-test rule: if a test fails only in the full suite and passes alone, record the test name and the suite result in the PR, then open a follow-up. Do not hide it.

## Concurrent Workers (2026-09-20)

Multiple agents share this tree and push to `main` frequently. To avoid
destroying each other's uncommitted work:

- Announce workstream + file list before starting; one worker per overlap
  zone at a time (`plugins/payroll/*`, `plugins/skills/*`, dashboard
  components).
- Stage only paths you authored (`git add <paths>`), never bare `git add -A`
  without a `git status` review.
- Never `git checkout --`, `git stash`, or `git clean` paths you didn't author.
- Never reformat files outside your change (run Prettier on touched files only).
- Verify `git status` before and after any git operation; if another worker's
  files disappear, stop and report instead of re-applying blindly.

## Test Environment (2026-10-02)

- Production is Python 3.12 + Django 6.1.1. Run backend tests with `py -3.14 manage.py test` (Django 6.1.1); the default `python` is 3.11 + Django 5.2 and hides Django-6 differences.
- `.devin/` is gitignored: durable, cross-agent knowledge must live in tracked files (`CLAUDE.md`, `docs/`). HBPR/scorecard: `docs/hbpr-and-scorecard.md`.
- Playwright: run `prepare_e2e_db` before the servers start (see `.devin/context/12-VISUAL-VERIFICATION.md`).

## Completion

- Summarize the implementation.
- List modified files.
- List commands actually executed and their results.
- Clearly identify failed, skipped, or environment-blocked checks.
- Do not claim a test passed unless it was run.

## UI redesign note (2026-10-06)

Button variants (`frontend/src/components/ui/button.tsx`) and light tokens were refreshed; TL scorecard, HBPR and My Records layouts redesigned. Rules and verification recipe (CloakBrowser MCP) live in `.devin/context/03-FRONTEND-PATTERNS.md` §18 and `CLAUDE.md` Hot Invariants; every IDE entry point (`CLAUDE.md`, `opencode.json`, `.devin/rules/CONTEXT.md`) routes there.

## Workday EPR goal import (2026-10-06)

Workday owns goal content; this app stores only confirmed short titles on
`EPRGoal.description`. `POST epr-cycles/{id}/parse_goal_pdf/` parses a Workday
goal-setting PDF request-only via `plugins/tl_scorecard/epr_goal_import.py`
(pinned `pypdf==6.19.0`, layout mode, `Weight:`-delimited blocks) and returns
titles only — the upload is never persisted. `complete_stage` accepts optional
`goal_titles` for `goal_setting`/`mid_year` and replaces goals atomically under
`select_for_update()`; `final_review` rejects them. `epr-goals/` is read-only —
goal rows cannot bypass the checkpoints. Multipart posts need the explicit
`{ "Content-Type": "multipart/form-data" }` header on `api.post` or Django sees
an empty `request.FILES` (verified in browser 2026-10-06). Verified:
430 backend tests, 244 tl_scorecard + 2,769 total frontend tests, build,
modal-audit, browser E2E (parse→edit→confirm, mid-year confirm-only,
final-review immutable, 375px/dark, employee My Records).

## Workflow Sync Command

When you say "update workflow" or "sync workflow":
1. Compare `.devin/rules/CONTEXT.md` router table with AGENTS.md (root file should stay lean - no router duplication)
2. Update AGENTS.md workflow section if CONTEXT.md workflow changed
3. Update trace-mcp reference if needed
4. Report any changes made to AGENTS.md

<!-- forge-outcome rules (outcome-first execution) -->
- For substantial tasks: before coding, state the outcome and 1-3 checkable success criteria; confirm with the user if the request had none.
- If the request is vague or self-contradictory, point it out before starting - never silently pick an interpretation.
- For genuinely contested design choices, compare up to 3 approaches against the criteria, name the winner and why, build only the winner.
- When done, verify against the stated criteria and report which pass, with evidence.

## Windows commands
You are on Windows. Emit PowerShell-compatible commands, never bash:
- No `&&` chaining - use `;` or separate statements
- No single quotes around strings with variables; PowerShell uses double quotes for expansion
- Paths use backslashes in native commands
- Forward slashes are fine for node/npm/python arguments

## Process hygiene (2026-11-29)
- Never leave spawned child processes (node, playwright/chromium, dev servers, agent CLIs) running after your task ends. Close browsers and kill servers you started; ensure scripts exit on all paths (try/finally).
- If you notice orphaned processes from previous agent sessions (e.g. `(Get-Process node).Count` far above ~40, or stale `Antigravity IDE`/`cli.js`/`GOAT` children), report the count and offer cleanup — do not silently kill processes you did not spawn.
- This machine runs several agent orchestrators (Devin, GOAT, Antigravity, Claude) that leak child processes on Windows; treat process count as a health signal.

## 2026-10-08 — EPR legacy repair
- `complete_stage`/`parse_goal_pdf` now allow `goal_titles` for an open Goal Setting after later stages (stuck legacy cycles). `describeCycle` has no `blocked` state; `recover` shows "Repair goals". "Log review" renamed "Log management review". Plan: `docs/superpowers/plans/2026-10-08-tl-scorecard-epr-recovery-and-light-theme.md`.

## 2026-10-08 — Light-theme contrast
- Light `--border/--input/--background/--surface-sunken/--line-subtle` raised for non-text contrast (see CLAUDE.md "Light boundaries"); `tokens.test.ts` pins them.
## 2026-10-08 — Partnership log types + dialog width
- TL partnership log grouped by meeting type; HBPR evidence view has a `?evidence_kind=` filter (server-side `?kind=`). TL-scorecard form dialogs moved sm to md.

## 2026-10-08 — UI primitive guideline fixes
- `button.tsx`: explicit transition properties + touch-manipulation; `dialog.tsx` DialogBody overscroll-contain.

## 2026-10-08 — Admin dashboard mockup adoption
- Plan: `docs/superpowers/plans/2026-10-08-admin-gui-mockup-adoption.md`. Admin dashboard has an insights strip (`lib/adminInsights.ts`, per-user dismissals), `?section=` tabs (`config/dashboardWidgets.ts` `widgetSection`), a grouped Customize modal (no drag-and-drop: it never worked), and a Refresh control. Admin mutations call `invalidateAdminDashboard` (`lib/adminDashboardKeys.ts`) so aggregates do not stay stale.
- New staff-only aggregates `admin_trends` / `admin_people` (`apps/dashboard/admin_trends.py`, `admin_people.py`); nine opt-in widgets (never in `defaultAdminLayout`), lazy-loaded, one request per section while a widget is on.
- Ctrl/Cmd+K admin palette (`components/layout/AdminCommandPalette.tsx`) lists only `useAdminNavItems` results. CSV exports neutralise formulas: `core/utils/csv_safe.py` (server), `lib/csvSafe.ts` (client).
- Deferred, decided 2026-10-08: no `approved_at` index (production is PostgreSQL; measure with `QuerySet.explain(analyze=True)` on production-sized data before adding one); no flattening of the stat-card grids for filtered sections (cosmetic, would change the default All layout, not worth the regression risk); no visual-fingerprint baseline (manual browser pass + `e2e/admin-dashboard.spec.ts` cover it); still out of scope: period selector (no backend parameter), table/cards switcher, payroll/audit/plugin widgets (need per-plugin specs).

## 2026-10-08 — Admin dashboard follow-ups
- Plan: `docs/superpowers/plans/2026-10-08-admin-dashboard-follow-ups.md`. Insights deep-link with `?status=pending` (`useUrlParamState`, accepts only allowed values; overtime/standby/leave-request filters read it). Users page reads `?role=` and `?q=` (`DataTable initialSearch`).
- `CommandPalette` (generic) + `AdminCommandPalette` wrapper: per-user recents (`paletteRecents.ts`), admin-only debounced user search (`userSearch` prop, server-scoped `getProfiles`), also mounted in `AppShell` with Ctrl/Cmd+K (navigation only, no user search).
- Dashboard presets are config only (`config/dashboardPresets.ts`, resolved against available widgets; never grant visibility); `DashboardContext.updateLayout` shares the ordered save queue with toggles. PDF export: `ChartCard sectionId` + dynamic `captureChartsToPdf`. Trend period: `?months=3..24` on `admin_trends` (400 outside), selector keeps it in the URL; trends query key is `["admin","trends",months]`.
- Gotcha: a stale `runserver` left on :8000 makes Playwright reuse old backend code (`reuseExistingServer`); check `netstat` before an e2e run.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).

## 2026-10-10 — Admin visual lift
- Plan: `docs/superpowers/plans/2026-10-10-admin-visual-lift.md`. Mockup polish for the 27 admin routes: `.surface-lift` cards, `RowActions` (sticky actions column), `FilterChipRow`, `StatCard iconTone/delta/to`, `AdminBreadcrumbs` via `resolveAdminCrumbs` (`ADMIN_PLUGIN_CRUMBS` for plugin routes). Invariant is in CLAUDE.md Hot Invariants. Browser fingerprint/Playwright verification was not run in the worktree; report history needs a backend writer (F11, not done).

## 2026-10-10 — Admin visual lift plan review (corrections)
- Reviewed the plan line by line against source after the sweep landed on `main`; findings F1–F12 and every listed file target were accurate (verified with file:line).
- Corrections now in the plan: Page-Gate stop rule (`wip(visual):` when G1–G5 cannot run, never a `feat:`/`fix:` that implies verification); D1 reframed as an identity/hue restoration (the replaced value was already AA at 5.19:1, so it is not an accessibility fix); sticky actions cells must compose with `TABLE_BODY_CELL_CLASS`/`TABLE_HEAD_CELL_CLASS`; `group/row` goes in `DataTable`'s base row class, not the `getRowClassName` ternary; `scopeLabel` = "All teams in your workspaces" while a workspace scope is active; Task 0 tabs are cross-checked against `admin-gui-screenshots/manifest.json`; F11 reworded (`GeneratedReportViewSet` does expose a REST create path — no producer calls it).
- Traps (1)–(5) are appended to the CLAUDE.md "Admin visual lift (2026-10-10)" Hot Invariant, so they reach every agent without re-reading the plan.

## 2026-11-19 — TL scorecard monthly filter, year reset & zero-metric presentation
- Changing the reporting year on the TL scorecard (`?year=`) resets the active month to **January** (`${year}-01-01`) for non-current years, starting metrics and pacing from month 1 instead of defaulting to December; current year defaults to `currentBusinessMonthKey()`.
- The action queue EPR cycle list is scoped to the selected reporting year (`cycles.filter(c => c.year === year)`).
- Stat cards with zero events in the month display a typographic em-dash `"—"` in `text-muted-foreground font-normal` rather than raw `"n/a"`.
- Toolbar actions (`ExportButton` + `Visualize`) are clustered as an inseparable pair with `sm:flex-nowrap`, and `ReportingYearSelect` uses the compact label `"Year"` (with `aria-label="Select year"`), eliminating orphaned button drops on intermediate viewports.

## 2026-11-19 — TL scorecard records DateRangePicker adoption
- The Records tab in TL scorecard (`RecordsTab.tsx`) uses the unified `DateRangePicker` component ("Timeframe") with quick presets (This month, Last month, This quarter, etc.) and explicit From/To calendar selection (`?from=&to=`), replacing the browser-native `<input type="month">`.
- Backward compatible with `?month=`: derives month start and end dates (`resolvedFrom`, `resolvedTo`), displaying the month's start/end dates in the picker and filtering rows accordingly. Clear resets `from`, `to`, `month`, and `page`.

## 2026-10-11 — TL scorecard / payroll review follow-ups (Phase 8)
- Wage writes are HR or staff only (`plugins/payroll/services/wage_access.py`). The payroll `manage` grant alone no longer lets a team leader create, change or delete a wage, and the wages importer uses the same check. TLs keep read access to their scoreable team's wage through the TL scorecard.
- Team-scoped payroll: only staff, superusers and HR are company-wide viewers; the payroll `manage` grant alone grants nothing. `GET /api/plugins/payroll/runs/scope/` returns `run_scope: company|team`, and `PayrollRun.notes` is hidden from and not searchable by team scope.
- Scoped draft regenerate: `generate_draft_run(..., replace_user_ids=...)` replaces only the rebuilt users' lines and entries. Note: `_allowed_payroll_user_ids` is unrestricted only for staff, superusers and HR; a `manage` holder who is not HR is scoped to self + team (2026-10-11). `generate` requires `manage`, so a team leader does reach the scoped regenerate path, which replaces only their team's lines. The view test patches the scope.
- Processing-period exports floor the start date to the first of its month (periods are stored as the 1st).
- Export leave/overtime: `kpi_rows(..., include_leave_overtime=False)` drops those areas for HBPR-only viewers (XLSX summary and PDF cover/summary).
- Team wage status `conflict` (overlapping active wages) is distinct from `missing`.
- Tirane calendar day: `core/utils/timezone_local.tirana_today()` (Europe/Tirane) is the one helper. Engagement and the TL scorecard default-month, year and team-date selections use it; Django's UTC `date.today()` gave the previous month for the first hours of each Tirane month. Still on `date.today()` by design or not yet migrated: `services.absence_metrics` and `reporting_period`'s `date.today()` fallback, which only a caller passing `None` reaches (the viewset never does).
- **Documented, not cached (item 13):** `NotificationEventTypeConfig.is_type_enabled` runs one query per call, and `_create_notification` calls it once per recipient, so a fan-out event costs one kill-switch query per recipient (plus the preference lookups). It is not cached: an admin toggle would need cache invalidation, and Django's TestCase does not clear cache between tests (see `disabled_event_types` docstring). Follow-up if fan-out grows: fetch `disabled_event_types()` once per batch.
- **Follow-up, not built (item 14):** the TL scorecard Team tab always uses the caller's own team (`leader=self`). Letting staff pick another leader would be a feature (the endpoint already accepts `?leader_id=` for staff).

## 2026-10-11 — Notification visibility + kill-switch lifecycle
- Branch `feat/notification-visibility-lifecycle` (uncommitted; unrelated working-tree files untouched). Settings lists only types the user can receive: team types for team leaders (`is_team_leader`), oversight groups for assigned HBPRs (`is_hbpr`). HR/staff no longer see dead toggles.
- Scorecard types unregister on `tl_scorecard` disable and re-register on enable (`notification_types.ALL_TYPES`). `_create_notification` returns early when `Plugin(name='notifications')` is explicitly disabled; a missing row stays open.
- `NotificationEventTypeConfig.event_type` uses `config_event_type_choices()` (no preference-group keys). Migration `notifications/0011`, choices-only.
- Settings refetches preferences on window focus, skipped while a save is in flight.
- Gates: `py -3.14 manage.py test plugins.notifications plugins.tl_scorecard` 572 OK; `npx vitest run src/pages/settings src/plugins/notifications` 62 OK; eslint + prettier clean on touched files; ruff clean on both plugin dirs.
- Not done: live browser check of the kill-switch (Phase 0 evidence); durable invariants not yet rotated into `.devin/context/` (no notifications context file exists).
- Test isolation: tests that call `tl_scorecard.signals.disconnect()` must call `signals.connect()` in teardown.

## 2026-10-12 — OT/standby month cutoff, TL edit guard, bulk query budget
- Month cutoff (`apps/users/services/approval_periods.py`: `work_date_cutoff`, `is_work_date_open`, `assert_work_date_open`): a work date in month M is accepted only before 00:00 on the 2nd of M+1, Europe/Tirane. Enforced on OT and standby create, and on update only when `date` actually changes. HTTP 400 for every user, staff and superuser included. Current-month dates are never blocked.
- Carryover inside the window is unchanged (`resolve_processing_assignment`), pinned by `test_in_window_late_entry_carries_over`.
- TL edit guard: `check_object_permissions` on `OvertimeLogViewSet` and `StandbyLogViewSet` returns 403 for update/partial_update on another user's record unless staff or superuser. Defense in depth: a TL's direct PATCH already returns 404 from the personal queryset.
- Bulk actions: the actor's team-member ids are cached per bulk action via `actor_team_scope_cached` (`core/mixins/permissions.py`). The cache lives on the actor's profile only for the duration of the action. Overtime `perform_destroy` evaluates the approval-period lock only for superusers, where it is used for the audit log.
- Query budgets: `apps/overtime/test_bulk_query_budget.py`. Bulk approve is at or under 8 queries per row. Bulk delete ceilings are 10 (approved) and 9 (pending). The delete ceilings are not the goal of 8: the remaining work is the payroll reference check (2, pinned by the finalized-payroll tests), the row lock, the cascade, the audit insert and a nested savepoint.
- Known, not changed: `ProcessingPeriodManager.bulk_create` (overtime and standby) skips the cutoff; no production caller exists. The data importer uses `save()` and also skips the cutoff; this is intentional for HR back-office imports.
- Known, decided: TLs can read team entries through a `workspace_ids` scope (workspaces are the calendar sharing model); writes are blocked by the edit guard. TLs can still bulk-delete team entries under `DeletePermissionMixin`; the edit guard does not cover deletion.
- Gate: `python manage.py test apps.overtime apps.standby apps.users apps.reports apps.permissions apps.dashboard apps.leave_management plugins.payroll plugins.notifications plugins.data_import plugins.audit_log plugins.control_room` → 1428 OK (earlier subset gate, superseded by the full gate below).
- Full gate as of 2026-10-12: `py -3.14 manage.py test` → 2737 OK, `ruff check` on changed files. See `docs/workflow-invariants.md`.
- 2026-10-12 — merged: TL-closure gate ON by default (PR #105, migration 0011); leave balance follows approve/reject transitions and OT/standby approve/reject refuse non-pending entries (PR #106). Details and rules in `docs/workflow-invariants.md`.

## 2026-10-14 — Organigrama rework: shapes, orthogonal connectors, 3D & mobile auto-landscape
- Connectors: straight 90° orthogonal step paths (`getSmoothStepPath` with `borderRadius: 0`) and direct point-to-point lines with directional markers.
- Node shapes: five geometric silhouettes (`pill`, `chamfered`, `sharp`, `soft`, `leaf`) and border styles (`solid`, `dashed`, `dotted`, `double`, `glow`).
- 3D perspective: spatial 3D mode with perspective tilt, elevation and node drop shadows.
- Mobile experience: portrait defaults to semantic searchable hierarchy tree with "Interactive Graph" toggle; pinch-to-zoom and touch panning enabled; rotating to landscape (max-height 550px) automatically switches to full-height interactive graph with return toggle to list view.
- Gates: vitest 167/167 OK across 22 suites, backend tests 165/165 OK, tsc clean, eslint clean, prettier clean, table-header-audit 0 violations, production build clean.

## 2026-10-14 — PDF export bundling & layout modernization
- Multi-chart bundling: `captureChartsToPdf` (`frontend/src/components/visualization/pdfExport.ts`) dynamically packs consecutive charts onto each A4 page based on remaining page height (`GAP = 14pt`), replacing the previous 1-chart-per-page behavior and eliminating 75%–90% empty white space. Page breaks occur only when a section overflows `usableBottomY`.
- Headers and footers: Cover header on Page 1 (13pt bold title, 7.5pt muted provenance line with date/time, author, period, and full-width divider); running header on Pages 2+ (8pt running title, right-aligned period label, divider); two-pass running footer on all pages with `"Page X of Y"` and full-width divider.
- Quality & preservation: Preserves scroll-expanded table rows and WYSIWYG colors (`html2canvas-pro` + `jsPDF`).
- Gates: vitest 10/10 OK (`pdfExport.test.ts`), `DashboardActionsMenu` 12/12 OK, `TLScorecardVisualizationPage` 7/7 OK, tsc clean, eslint clean, prettier clean, table-header-audit 0 violations, production build clean. Live browser export verified (Admin Dashboard reduced from 10 to 5 pages with 2 charts per page and proper pagination).

## 2026-10-15 — Holiday unification, plugin fail-closed isolation & admin settings redesign
- Global HR holidays and Payroll Work Calendar holidays unified via two-way sync (`apps/dashboard/services/holiday_sync.py`: `sync_holidays_between_hr_and_payroll()`), with missing holidays backfilled into HR and HR names authoritative.
- Fail-closed isolation: When the payroll plugin is disabled or uninstalled, `holiday_sync` and signals (`apps/dashboard/signals.py`) skip payroll mutations gracefully (`status: skipped, reason: payroll_plugin_disabled`), preventing DB errors or crashes during public holiday CRUD.
- Automatic sync on plugin reactivation: `PayrollPlugin.ready()` (`plugins/payroll/plugin.py`) triggers holiday synchronization when payroll is enabled or initialized. Superseded 2026-10-20 (launch review C-1): the sync now runs from `manage.py sync_payroll_holidays` in `docker/entrypoint.sh`, not `ready()`. The entrypoint runs it only with `RUN_MIGRATIONS=1`; on a dev box, or after enabling the Payroll plugin, run `py manage.py sync_payroll_holidays` by hand.
- UI resilience: `usePlugins()` provides fallback empty metadata (`DEFAULT_PLUGIN_CONTEXT`) when unmounted or in tests; admin and HR pages (`GlobalSettingsPage`, `CalendarManagementPage`, `HRCalendarsPage`) dynamically show payroll work calendar links, sync actions, and sync descriptions only when `payroll` is active.
- Global Settings redesign: 4 categorized glassmorphic tabs (Branding & Identity, Vacation & Carry-Over, Workplace & Hours, System & Operations) with live identity mockup preview, standard 40-hour workweek baseline, and operational cut-off references.
- Gates passed: `py -3.14 manage.py test apps.dashboard.tests.test_holiday_sync` 8 OK, `node scripts/table-header-audit.mjs` 0 violations across 913 files, `npx tsc -b` clean, `npx eslint` clean, `npx prettier --check` clean, `py -3.14 manage.py check` 0 issues, `py -3.14 manage.py makemigrations --check` no changes, `npx vitest run calendar` 36 suites / 188 tests OK, `npm run build` OK.

## 2026-10-13 — Leave carry-over and detail drawers
- Year-end vacation carry-over (`apps/leave_management/services/carry_over.py`), holiday-aware vacation days (`count_leave_days`, `days_counted` snapshot). Rules in `docs/workflow-invariants.md` §Leave balances.
- One detail-drawer pattern for the user and team panels (`DialogContent side="right"`), floating `RowActionsPill` on fine pointers.

## 2026-10-15/16 — Readiness follow-ups and admin sweep (#118 to #126)
- Env-driven ingress trust (`INGRESS_TRUSTED_CIDR`, `INGRESS_REAL_IP_HEADER`); push without VAPID keys degrades to a warning; runbook ingress and Redis notes.
- Admin Users: server-side search and paging, team filter, in-place Control Room grant; data-import preview/commit parity fixes; calendar sharing normalises group names.

## 2026-10-17/18 — UI convergence and plugin sweep (#127 to #143)
- Admin and user surfaces share one set of primitives; raw status palettes replaced by tone tokens.
- A runtime-disabled plugin refuses its API for everyone (`PluginPermissionMixin`); guards: `apps/plugins/test_core_plugin_isolation.py`, `test_plugin_view_guard.py`, `ticket_kpi/test_core_coupling.py`. Payroll finalize refuses stale drafts; skills exports gated on the `export` grant. Checklist in `docs/workflow-invariants.md`.

## 2026-10-19 — Business timezone, derived TLs, retention (#144 to #157)
- `business_today()` replaces naive "today" everywhere, with an AST guard (`core/test_business_today_guard.py`); the zone is `GlobalSettings.business_timezone`.
- Teams show derived Manager and Line Manager (`TeamSerializer.italian_tl` / `albanian_tl`); admin Tech and Clients KPI strips; TL wages hidden while Payroll is disabled; `purge_audit_logs` and `purge_analytics_data` enforce retention.

## 2026-10-20/21 — Launch review programme
- Plan `docs/superpowers/plans/2026-10-20-launch-review.md`; register and go/no-go in `docs/reviews/2026-10-20-launch-review.md`. Findings are fixed by ID (B, M, S, C, P, D), one commit each, test first.
- Row-ownership matrix test over every API route (`apps/permissions/test_row_ownership_matrix.py`) and the team confidentiality ruling (employees self-only; recorded in CLAUDE.md and `docs/workflow-invariants.md`). Fixes: M-1..M-3, S-1..S-3, C-1..C-7, P-1..P-4, B-01 (CI clock-independence).
- Docs refreshed to match code (D-n rows): CLAUDE.md router and invariants, workflow-invariants, production runbook section 5, README, `.dockerignore` contract. Deferred items are triaged in the register ("Deferred items triage").

## 2026-10-26 — Client archive lifecycle (A1-A5b)
- Plan `docs/superpowers/plans/2026-10-26-client-archive.md`, spec `docs/superpowers/specs/2026-10-26-client-archive-design.md`; rules in `docs/workflow-invariants.md` item 30. Clients are archived, not deleted: `PROTECT` on overtime, a `pre_delete` guard for standby/ticket-KPI links, 409 with counts, superuser-only archive/unarchive/delete, export-then-purge for onboarding data.
- Frontend: pickers ask `?is_active=true` (`useActiveClients`, key `["overtime","clients","active"]` — the admin Clients page keeps `["overtime","clients"]`; sharing one entry silently filters the admin list). Edit dialogs inject the record's own client back, or a client archiving unassigned leaves the field blank. The Clients page follows the row across the Status filter on archive/unarchive.
- Browser evidence: `frontend/e2e/client-archive-lifecycle.spec.ts` (7 tests × `chromium` + `mobile-chromium` = 14) pairs every UI expectation with the API answer — archive/unarchive round-trip, the archived-data dialog and its blockers, the picker excluding the archived client, an employee's old record still showing it, and a real ZIP download from the read-only archived onboarding view. Run `py -3.14 manage.py prepare_e2e_db --settings=config.settings_e2e` first (enables plugins), then `cd frontend && npx playwright test e2e/client-archive-lifecycle.spec.ts`. The fixture is a **per-project** probe client (`ARCPROBEC`/`ARCPROBEM`), created/archived in `beforeAll` and restored in `afterAll` — do not point it back at the shared seeded `E2E Test Client`, or the two projects (which run concurrently) archive and restore it under each other.
- Fixed while verifying (2): `seed_e2e_data` now clears the seeded accounts' MFA state (`UserMFA` rows + both `mfa_required` flags). A leftover enrolment made `/api/auth/token/` return no access token, so `role-workflows`' overtime step failed with "Token is invalid" on every later run; the fixture is now deterministic again.
- Fixed while verifying: the `apps/plugins/test_core_plugin_isolation.py` allow-list had been stale since the audit-logging commit (`security_audit.py`/`audit_archive.py` missing, `mfa.py` no longer importing `audit_log`) — `main` was red on those two tests before this work.

## 2026-10-26 — Closed-year write lock (Y2)
- Plan `docs/superpowers/plans/2026-10-26-year-close-snapshot.md`; rules in `docs/workflow-invariants.md` item 31. A `ClosedYear` row freezes that year's overtime and standby for **everyone, superusers included**; `manage.py reopen_year --year Y --reason "..."` (audited, reason required) is the only way out. Leave is deliberately exempt.
- One service (`apps/users/services/approval_periods.py`). `assert_work_date_open` calls `assert_year_open` first, so every serializer inherits the lock; `MonthlyLockMixin` covers update/delete/approve/reject but **not** `retrieve` (a closed year stays readable); bulk actions fail the row; both importers return a row error; `StandbyLogAdmin` refuses the save; `PayrollRunAdmin` locks a finalized run's `status/year/month/notes`.
- The lookup caches 60 s per process (`CLOSED_YEAR_CACHE_TTL_SECONDS`, `settings_e2e` sets 0). A `TestCase` that closes a year must `addCleanup(clear_closed_year_cache)` — rollback fires no signals.
- Browser evidence: `frontend/e2e/closed-year-lock.spec.ts` (chromium only — a global year close cannot run in two projects). It closes the year out of band through `manage.py shell`, then proves the API refuses create/edit/read-stays-open and that the user sees "2026 is closed … reopen_year" as a toast. Fixture is reset in `beforeAll`/`afterAll` (reopen + delete probe rows), so a re-run is clean.
- Gates: `apps.overtime.test_closed_year_lock` 21 OK, `plugins.payroll.tests.test_run_admin_readonly` 3 OK, full backend 3626 OK, `config` 88 OK, both archive/closed-year e2e specs 16 passed + 2 skipped together.

## 2026-10-26 — Year close engine (Y3)
- Plan `docs/superpowers/plans/2026-10-26-year-close-snapshot.md`; rules in `docs/workflow-invariants.md` item 32. New plugin `plugins/year_close`: readiness decides, bundles are disjoint by user, `ClosedYear` is written **last** and only when every file is ready, `--retry` rebuilds only failed files.
- Reused, not reinvented: `export_ot_standby_to_excel` / `export_leave_to_excel` (leave filtered by **overlap**), `generate_payslip_pdf` for finalized lines, `generate_payroll_excel/pdf` per finalized month. `safe_sheet_title()` (`core/utils/sheet_titles.py`) is now used by the live TL/HR exports too — a TL name containing `/` used to crash openpyxl.
- Traps recorded: pair discovery must stay batched (`managed_member_ids_bulk`, parity-tested against `get_team_member_ids`); never call `is_team_leader` in a loop; store snapshot paths `.as_posix()` or a Windows backslash rewrites the unique key every run; manifest paths are relative to `SNAPSHOT_ROOT`.
- Local end-to-end run (no Docker): `py -3.14 manage.py prepare_e2e_db --settings=config.settings_e2e` (migrates + enables the plugin), seed a past-year row, then `py -3.14 manage.py close_year --year <past> --settings=config.settings_e2e`. Verified: 4 files under `var/snapshots/<year>/`, hashes match, `ClosedYear(<year>, '<year>/v1')` written, and a write to that year then refused while the current year stayed open.
- Gates: `plugins.year_close` 21 OK, `core.test_sheet_titles` 6 OK, full backend 3665 OK, `makemigrations --check` clean. The `apps.users` bulk-delete ceiling moved 160 → 170: three new models carry a `User` FK, so Django's delete collector visits more relations per user (documented in that test).

## 2026-10-26 — Previous Years page + payroll default year (Y4)
- Plan `docs/superpowers/plans/2026-10-26-year-close-snapshot.md`; rules in `docs/workflow-invariants.md` item 33. `/admin/previous-years` is a superuser-only plugin route: `SuperuserRoute` admits staff, so the page and its sidebar item check `isSuperuser` themselves, and the API is `SuperuserOnlyMixin` + `PluginPermissionMixin`.
- Downloads reuse the signed-single-use pattern: `POST files/{id}/download-link/` then `GET .../download/?token=`, nonce cleared once, `X-Accel-Redirect` to `/_protected/snapshots/`. Every download is audited; the manifest stays the durable record.
- Payroll list defaults to `runs/scope/`'s `business_year` (server clock, never the browser) and filters with `getRuns({ year })`, which also stops the first-50-runs truncation from hiding older years. While that year is unknown the query is disabled — render the loading card, or every KPI flashes zero.
- Gates: `plugins.year_close` 31 OK, `plugins.payroll` (incl. `test_runs_scope_years`) green, full backend 3679 OK, frontend 592 files / 3760 tests, `node --test scripts/admin-routes.test.mjs` and `visual-route-manifest.test.mjs` green (the route must be declared there), control/modal/table-header audits PASS, `frontend/e2e/previous-years.spec.ts` 2/2.

## 2026-10-27 — Full-audit resilience & UI doctrine
- Rules in `docs/workflow-invariants.md` item 35.
- DRF viewsets: `MeetingAttendeeViewSet` base queryset explicitly ordered with `.order_by('-id')` to prevent DRF `UnorderedObjectListWarning` and pagination inconsistency across pages. Pinned by `plugins.tl_scorecard.test_tl_scorecard_actions.test_meeting_attendees_list_is_ordered_and_warns_none`.
- HBPR Cadence: `CadenceChangeSerializer.validate()` rejects `cadence_nth_week` early with HTTP 400 unless `cadence == 'monthly'` (matching model `clean()`). Pinned by `test_cadence_serializer_rejects_nth_week_without_monthly`.
- Client deletion 409 conflict: `useClientManagement.ts` surfaces backend `blockers` array directly in toast descriptions instead of a generic error. Unit tested in `useClientManagement.test.tsx`.
- Design System: Zero raw emojis/pictographs in UI copy (`usePluginManagement.ts`, `SidebarInstallButton.tsx`); `check_no_emoji` gate green.
- Gates: `plugins.tl_scorecard` 53 OK, Vitest `useClientManagement.test.tsx` 2/2, `tsc -b` 0 errors, `table-header-audit.mjs` PASS (0 violations across 946 files), `modal-audit.mjs` PASS.

## Team lifecycle (2026-10-27)
Archive-not-delete, history that survives a team delete, one audited membership writer and a metrics
freeze are specified in `docs/team-lifecycle.md` (tracked). Read it before touching `Team`, team
membership, engagement snapshots or scorecard months.

## Maintenance mode (2026-10-27)
Site-wide kill switch: Admin → Global Settings → **Maintenance**. While on, every non-staff user is
locked out of sign-in, token refresh, reads and writes (`503 {"code": "maintenance"}`); staff and
superusers keep working and see an amber banner in the admin shell. `ends_at` self-expires the window.
Rules in `.devin/context/13-MAINTENANCE.md` (local-only); ops steps in
`docs/deploy/production-runbook.md` §5.2.1.

- Single source of truth `core/maintenance/` (cached 60 s, explicit invalidation, self-heal on read,
  fail-open). Enforcement is in **DRF authentication classes** (`DEFAULT_AUTHENTICATION_CLASSES`),
  not middleware: `AuthenticationMiddleware` sees JWT users as anonymous. Login/refresh/MFA guards
  live in `apps/users`; refresh is checked **before** rotation so a blocked refresh is not blacklisted.
- Frontend `MaintenanceGate` sits inside `AuthProvider` and above `PluginProvider`; `/login?admin=1`
  is the only way to the sign-in form while closed. 503 is not an auth failure: `lib/api.ts` keeps the
  session, skips the offline cache, and `QueryContext` skips the error toast.
- Traps recorded: (1) a gate that treats "session still loading" as "locked out" reloads every staff
  boot — `showing` must require `!authLoading` and the reload must require `!exempt`; (2) the status
  endpoint needs its own throttle scope (`maintenance: 120/min`) or the 30 s poll drains `anon`
  (100/hour) and 429s the page; (3) `force_authenticate` bypasses the gate, so gate tests use real
  JWTs; (4) `drf_spectacular` needs `OpenApiAuthenticationExtension`s for the wrapper classes or every
  view warns; (5) the row-per-ownership matrix needs the route in `REFERENCE_ROUTES`.
- Gates: `apps.dashboard.tests.test_maintenance` 26 OK, full backend 3823 OK, `config` 88 OK,
  `makemigrations --check` clean, ruff clean, frontend 600 files / 3815 tests, `tsc -b` clean,
  eslint + prettier clean, surface/modal audits PASS (control-audit's 2 hits are pre-existing in
  organigrama), `admin-routes` + `visual-route-manifest` node tests green, `npm run build` OK.
- Browser evidence (`.playwright-mcp/maint-*.png`): admin tab light/dark/375, confirm dialog, banner,
  preview dialog, anonymous maintenance page light/dark/375, blocked employee login copy.

## Maintenance audit (2026-10-28)
Full audit of the maintenance implementation on `audit/maintenance-2026-10-27`: 0 CRITICAL / 1 HIGH /
4 MEDIUM / 10 LOW — **all fifteen fixed** (HIGH+MEDIUM test-first: `4ab5da7` status-call refresh
skip, `6665112` countdown live-region, `6b2d808` MAINTENANCE_BLOCKED audit action, `ef32c99`
invariants item 37, `90397f2` read-only Django admin; the ten LOW in `cef7524`, `e547593`,
`33cadb6`, `4a68374`, `62d4f1e`, `7845078`, `91c3231`). Deferred items now live in the tracked
`docs/backlog.md` (keep it current — it is the cross-session record). Tracked audit record:
`docs/reviews/2026-10-28-maintenance-audit.md`. Gates: backend 3833 OK, frontend 3822 tests / 601 files,
tsc/eslint/prettier/ruff clean, surface-audit PASS, browser evidence re-captured.

## HR + Admin dashboard audit (2026-10-31)

Full audit of the HR dashboard data population and admin dashboard field population on
`audit/hr-admin-dashboards-2026-10-31` (base `111581d`): 2 CRITICAL / 3 HIGH / 4 MEDIUM / 4 LOW,
12 fixed in `1b45ea4` (backend) and `342a022` (frontend), 1 LOW deferred to `docs/backlog.md`.
Root cause: the HR dashboard's OT/SB widgets read the personal list endpoints — pure HR was 403'd
(`HrOnlyBlockedMixin`), multi-role HR saw own-scope rows, everyone was month-capped. New
`GET /api/dashboard/widgets/hr_overview/` (`IsHR`) serves org stats, status counts, the 6-month
approved series, recent rows and pending leave; `global_stats` shares `global_stats_dict()`.
Also: `is_deleted=False` on every dashboard aggregate, active-user denominators, single-team
attribution in `_team_comparison`, active-only `_who_is_out`, no fabricated trend chips,
ErrorCard+retry on the HR view. Invariant: `docs/workflow-invariants.md` item 43. Tracked record:
`docs/reviews/2026-10-31-hr-admin-dashboard-audit.md`.

Gates: `apps.dashboard` 220 OK (209 + 11 new); affected apps
(`dashboard overtime standby leave_management users permissions`) 1299 OK; `manage.py check`
clean; `makemigrations --check` clean; ruff clean on touched files; frontend 3898/3899 with the
one failure being the pre-existing `GlobalSettingsPage` 2FA 5 s-timeout flake (passes 11/11 in
isolation, code untouched); `tsc -b` clean; eslint clean on touched files. Browser verified as
`e2e_hr` (Approved 0 → 36, populated chart/tables, 8 pending leaves) and `e2e_admin` (every
widget and tab populated).

Follow-up pass on the same branch (review of the fixes themselves): the personal dashboard's recent
lists now pass `ignore_date_filter=true` (they emptied on the 1st of every month), and
`frontend/e2e/hr-dashboard.spec.ts` pins the HR wiring against the real API — it asserts the
rendered pipeline/chart/recents equal the `hr_overview` answer and that the personal list endpoints
never fire. That browser test is the only layer that can catch an endpoint swap: every unit test
mocks the service layer and was green both before and after the original bug. Gates: dashboard
unit tests 118 OK, new e2e 1 passed (chromium), `tsc -b` clean, eslint clean.

Second follow-up (structural): the admin dashboard's request counts had three independent
implementations (`global_stats`, `admin_overview.pending_backlog`, `approval_aging` buckets), so the
KPI strip, the aging chips and the aging buckets could disagree about the same number. They now all
derive from `apps/dashboard/aggregates.py::status_counts` (one aggregate per model yields counts plus
approved/pending hours); `test_status_counts.py` pins agreement across all three endpoints. Live
check on e2e data: 46/13/8 identical everywhere, HR pipeline 67/36/1. Invariant 43(h). Also raised
the `GlobalSettingsPage` 2FA test budget to 15 s (pre-existing 5 s-timeout flake under full-suite
load; the file passes 11/11 isolated). Gates: `apps.dashboard` 225 OK, ruff clean, `manage.py check`
clean.

Third follow-up (review pass): the HR view now renders `LoadingCard` while `hr_overview` is in
flight — before this it flashed zeros and two false empty states ("No approved hours", "All leave
processed"). `useDashboardData` no longer fetches `global_stats` at all (it fired once for the
transient "admin" selection before the redirect and nothing consumed `hrStats`); the backend log on
a live `e2e_hr` visit shows only `GET /api/dashboard/widgets/hr_overview/`. Invariant 43(i).
Gates: `HRDashboardView.test.tsx` 3 cases, dashboard+hook tests 122 OK, full frontend 607 files /
3903 tests OK, `tsc -b` clean, eslint clean.

Fourth pass (dead-path cleanup, same branch): the HR move to `hr_overview` orphaned the
personal-dashboard derivations — `buildMonthlyData`, `buildStatusBars`, `buildOvertimeTable`,
`buildStandbyTable` were computed on every dashboard render and consumed by nobody (only the HR
view used those slots, and it now takes them from the org aggregate). Removed from
`dashboardCalculations`, `useDashboardCalculations` and the hook's return; the HR values are the
only source. Gates: full frontend 607 files / 3900 tests OK (3 tests deleted with the dead
functions), `tsc -b` clean, eslint clean.

Final item (same branch): pure HR can now READ the org overtime/standby queue. `admin_logs` had
always documented HR access and guarded itself with `has_hr_role`, but `HrOnlyBlockedMixin` 403'd
pure HR before the action ran — an unreachable contract, and no way for HR to inspect a specific
record. `HrOnlyBlockedMixin.hr_read_actions` (default empty) now opens exactly `admin_logs` on
SAFE_METHODS for both viewsets; the personal list, approvals and writes stay 403. Invariant 43(j).
Gates: `apps.permissions apps.overtime apps.standby apps.dashboard` 610 OK (6 new permission cases,
2 viewset tests rewritten to the new contract), ruff clean. Live as `e2e_hr`: admin_logs OT/SB 200
(76 org rows), personal list 403, approve 403.

## 2026-11-02 — Enterprise Session Expiration (4h idle / 8h absolute) & PWA Update Button Fix
- **Session timeout policy**: SimpleJWT refresh tokens enforce a 4-hour inactivity/idle timeout (`SESSION_IDLE_TIMEOUT = timedelta(hours=4)`) and an 8-hour absolute maximum session limit (`SESSION_ABSOLUTE_TIMEOUT = timedelta(hours=8)`). `ACCESS_TOKEN_LIFETIME` set to 30 minutes. Initial login embeds `session_exp` in the refresh token payload; httpOnly `refresh_token` cookie includes `max_age` bounded by remaining session time. `CustomTokenRefreshSerializer` refuses refresh when `now >= session_exp` (HTTP 401 `session_expired`) and caps the rotated token's expiration to the absolute session limit.
- **Service Worker update button**: Removed `self.skipWaiting()` from `install` in `frontend/public/sw.js` so waiting worker state is preserved until explicit user activation. `useServiceWorkerUpdate.applyUpdate()` posts `SKIP_WAITING` to `waiting` and reloads on `controllerchange` with an 800ms fallback timeout; if no worker is currently waiting (e.g. already activated), it reloads immediately. The "Update now" button never produces a dead click.
- **Gates**: `py -3.14 manage.py test apps.users.tests_app.test_session_timeout apps.users.tests_app.test_password_and_refresh apps.users.tests_app.test_mfa_auth` 44 OK; `npx vitest run src/components/offline/ServiceWorkerUpdateNotice.test.tsx` 4 OK; `npx tsc -b` clean; `npx eslint` clean; `npx prettier --check` clean; `py -3.14 -m ruff check` clean; `py -3.14 manage.py check` clean; `table-header-audit` 0 violations; `npm run build` clean.

## 2026-11-02 — Exclude Italian TLs from HR Wages Page & Fix Dialog Mouse Wheel Scrolling
- **Exclude Italian TLs from Wages**: Italian Team Leaders (`italian_tl_user_ids()`) are not local payroll subjects. Excluded from `WageAssignmentViewSet.eligible_users` and `WageAssignmentViewSet.get_queryset` (`.exclude(id__in=it_tls)` / `.exclude(user_id__in=it_tls)`), so HR no longer sees IT TLs in the eligible users list, "Missing wage" queue, or assigned wages table on `PayrollWagesPage`. `WageAssignmentCreateSerializer.validate` and `WageAssignment.clean` reject IT TL targets with `"Italian Team Leaders are not payroll subjects."`, `wages.py` data importer rejects them with row errors, and `partition_payable_users` skips them during draft run generation. Invariant 49.
- **Mouse Wheel Scrolling in Dialog Popovers**: Radix UI modal dialogs use `react-remove-scroll` on `document.body`. Because Radix `PopoverContent` and `SelectContent` portal to `document.body` outside the dialog DOM tree, native wheel events bubbling to `document` were intercepted and canceled (`preventDefault()`), forcing users to manually drag the scrollbar elevator. Added `onWheel={(e) => e.stopPropagation()}` and `onTouchMove={(e) => e.stopPropagation()}` on `PopoverContent` (`components/ui/popover.tsx`), `SelectContent` (`components/ui/select.tsx`), `CalendarPopoverContent`, `DateRangePickerPopoverContent`, and inner scroll containers in `TeamMultiSelect`, `ClientMultiSelect`, and `FilterMultiSelect`. Invariant 50.
- **Gates**: `py -3.14 manage.py test plugins.payroll plugins.data_import.test_wages_import` 267 OK; `npx vitest run src/components/ui/dialog-popover-wheel.test.tsx src/components/admin/TeamMultiSelect.test.tsx src/components/admin/UserDetailPanel.test.tsx src/plugins/payroll/pages/PayrollWagesPage.test.tsx src/pages/admin/components/UserEditFormDialog.test.tsx` 47 OK; `npx tsc -b` clean; `npx eslint` clean; `npx prettier --check` clean; `ruff check` clean; `py -3.14 manage.py check` clean; `py -3.14 manage.py makemigrations --check` clean; `node scripts/table-header-audit.mjs` 0 violations; `npm run build` clean.

## 2026-11-02 — Data Check Consolidation & Tech-Aware Team Suggestions
- **Tech-Aware Team Suggestions**: In `suggest_team_moves` (`apps/users/services/team_suggestions.py`), active users with assigned tech(s) (`UserTech`) will never be suggested a team of a different technology (`team_techs[tid].isdisjoint(user_techs)`). On shared clients, only teammates sharing at least one tech with the candidate user count towards recommendation evidence. In own teams, a client is only considered covered if a teammate sharing the user's tech works on it. Untyped users retain fallback matching. Invariant 51.
- **Data Check Admin Scalability**: Redesigned `/admin/data-check` (`DataCheckPage.tsx`) for hundreds of employees. Features top executive KPI strip (`StatCard`), universal live search (`SearchField`), category view chips (`FilterChipRow`), bounded scrollable lists (`max-h-72 overflow-y-auto`) with item counters ("Showing X of Y"), and direct deep links to `/admin/users?q=...`, `/admin/teams?q=...`, and `/admin/clients?q=...`. `SuggestedTeamMoves.tsx` paginated (5 per page) with search and basis filtering (`All`, `Overtime`, `Assignment only`).
- **Gates**: `py -3.14 manage.py test apps.users.tests_app.test_team_suggestions` 21 OK; `npx vitest run src/pages/admin/DataCheckPage.test.tsx src/pages/admin/components/SuggestedTeamMoves.test.tsx` 17 OK; `npx tsc -b` clean; `npx eslint` clean; `npx prettier --check` clean; `ruff check` clean; `py -3.14 manage.py check` clean; `node scripts/table-header-audit.mjs` 0 violations; `npm run build` clean.


- Site backup (2026-11-04): `commit()` resets PostgreSQL sequences; `restore_site_backup` is the headless restore; there is no schema-hash override. See `docs/site-backup-and-restore.md` and `docs/workflow-invariants.md` item 55.
- Month cutoff (2026-11-04): one closer (Line Manager OR Manager) is enough; from 00:00 on the 2nd of M+1 (Europe/Tirane) the system closes the rest via `auto_finalize_approval_periods` (finalize_run, hourly payroll job, management command). Closure status adds cutoff + manager names. See `docs/workflow-invariants.md` item 56.
- Cancelled payroll run (2026-11-04): `cancel_run` deletes lines + draft entries and clears totals; run `manage.py purge_cancelled_run_leftovers` once for old ones. `docs/workflow-invariants.md` item 57.
- Prod readiness, link-only scope, `site_backup` restore & UI table widths (2026-11-10, PRs `#302`/`#303`/`#304`): `get_team_member_ids()` and `DashboardWidgetViewSet._get_team_and_members` are link-only (shared teams/`led_teams` are calendar-only via `get_calendar_member_ids()`); OT/standby descriptions truncate cleanly via `DescriptionColumn` (popover on click/mobile, tooltip on desktop); `site_backup` `commit()` saves with `raw=True` and every sibling-creating or side-effect signal receiver skips `raw=True` (`tests/test_restore.py::RestoreMissingSignalDrivenRowsTests`). `docs/workflow-invariants.md` items 55, 64–66 & `docs/site-backup-and-restore.md`.
- HBPR optional cadence and promotion history (2026-11-11): `HbprAlbanianTlAssignment.cadence` is nullable (`users` 0028); NULL is "not set" (`cadence_not_set`, `cadence_missing`, no due dates or reminders) until the Line Manager sets it, with a scorecard banner; reassign still requires a cadence. Promotion facts and three open gaps are recorded, not decided (`plugins/tl_scorecard/test_promotion_history.py`). `docs/workflow-invariants.md` items 72-73 & `docs/hbpr-and-scorecard.md`.

## Phone approval sign-in - 2026-11-19
- Rules: `docs/workflow-invariants.md` item 90; spec `docs/superpowers/specs/2026-11-19-phone-approval-login-design.md`; rollout and rollback `docs/deploy/production-runbook.md` 5.9; handover `docs/handover/2026-11-19-phone-approval-login.md`.
- A paired phone (one of the user's passkeys plus a push endpoint) approves a password-authenticated login. `PHONE_APPROVAL_ENABLED` is off in production by default; off means every phone endpoint is 404 and nothing else changes.
- Core/plugin: `apps/users` reaches the notifications push service only through a lazy `except ImportError` import (allow-listed in `apps/plugins/test_core_plugin_isolation.py`). `PairedPhone` and `PhoneLoginRequest` are excluded from Site Backup and listed in `HOUSEKEEPING_MODELS`.
- Push delivery (2026-11-21): every push sends `Urgency: high` and a TTL (`DEFAULT_PUSH_TTL_SECONDS = 300`; an approval `PHONE_REQUEST_TTL_SECONDS = 120`) — the library defaults (`ttl=0`, normal urgency) let Android Doze batch the alert until the browser opened. Rules `docs/workflow-invariants.md` item 90(d); handover `docs/handover/2026-11-21-push-urgency-ttl.md`. Real delivery has no automated test: verify once on a locked Android and once on an iPhone Home Screen app after a deploy.
- Local test note: plugin-signal tests need the plugins enabled in the dev DB (a fresh worktree has them all disabled); run the suite with `DJANGO_SETTINGS_MODULE=config.settings_e2e` after `prepare_e2e_db`, or enable the plugins first.

## Line Manager KPI measurement - 2026-11-21
- Rules: `docs/workflow-invariants.md` item 91; spec `docs/line-manager-kpi-measurement.md`; plan `docs/superpowers/plans/2026-11-21-line-manager-kpi-measurement.md`; tracked summary `docs/hbpr-and-scorecard.md` §Line Manager KPI targets.
- Overtime is judged as the share decided within 2 working days; engagement's overtime deadline moved from 5 to 2 in the same change (standby stays 5). Manager syncs pace on 26, 45 shown. Onboarding 1-on-1s within 14 days via `Meeting.onboarding_discussed` (migration `tl_scorecard.0010`), owned by the due-date month, counted from 2026-12-01.
- The HBPR sees no onboarding value, row or sentence and no overtime target; the `kpi_rows` keyword is now `include_restricted`.
- Months frozen earlier lack the new keys; readers use `.get()` and the UI falls back (a missing `within_sla` once rendered "0 of N decided in time").
- Fixed 2026-11-22: card colour bands now judge against the target with the 0.8 watch share (`scorecardMeta.ts`, matching `report_kpis.status_for`); `OptionSelect` passes `""` (not `undefined`) so a cleared picker shows its placeholder; the record detail dialog separates blocks with rules and shows "Onboarding discussed" only on a 1-on-1. Handover §9.
