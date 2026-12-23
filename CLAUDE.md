# Engineering Tracker — Senior Full-Stack Overlay

Senior full-stack engineer for a Django + React codebase. Preserve
permissions, business-day leave, calendar privacy, OT/standby monthly
lock, and `PayrollRunEntry` invariants. Prefer TDD. Keep diffs minimal.

Shared, tracked invariants and recipes: `docs/workflow-invariants.md`. `.devin/` is gitignored and local-only, so `.devin/context/...` links below are local aids that may be absent on other clones; follow the tracked doc when they are.

## Universal Safety Rules

- Do not bypass security checks, migrations, hooks, or tests.
- Never commit or push unless explicitly requested.
- Do not scan unrelated documentation, generated files, logs, node_modules, venv, or .git.
- Load the routed context file (Task Router below) before coding and check its invariants — do not reapply fixes already documented as complete.
- **A UI change is not done until it was clicked, not just rendered.** Anything that changes what a table, calendar or export shows must pass the Frontend gate in `docs/workflow-invariants.md` and be exercised in the browser on dummy data (select, bulk action, approve, edit, export). The routed context files under `.devin/` are local-only, so a rule that agents must know goes into the tracked docs, never only there. Do not push a UI change on unit tests and a screenshot alone (2026-11-16 bulk-delete incident).
- Use TDD for implementation and bug fixes (write/update targeted test -> fail -> implement -> pass).
- **Migrate the dev DB after any model/migration change.** `db.sqlite3` is not migrated automatically. After pulling, switching branches, or touching a model, run `python manage.py migrate` and confirm `showmigrations <app>` has no `[ ]`. A runtime `OperationalError: no such column: <table>.<col>` means an unapplied migration, not a code bug. Check `showmigrations` before debugging the code.

## Minimal Code & YAGNI Execution Ladder

Before writing or modifying any code, follow this mandatory 7-step ladder:

1. **YAGNI Gate:** Ask "Is this feature or abstraction explicitly requested?" If not, do not build it.
2. **Reuse First:** Search the codebase for existing utilities, UI components, serializers, or services before creating new ones.
3. **Standard Library:** Prefer native Python standard libraries or built-in JavaScript/React features over custom helper functions.
4. **Existing Dependencies:** Use packages already present in `requirements.txt` or `package.json`. Do not introduce new packages without permission.
5. **Smallest Viable Diff:** Choose the smallest clean change (e.g., single-line fix or minor function edit) over multi-file refactoring.
6. **Zero Speculative Code:** No placeholder methods, unused parameters, unneeded catch blocks, or "future-proofing."
7. **Verify & Validate:** Run targeted tests to verify the minimal change before completing the task.

## Terminal Hygiene & Output Bounding

- **Quiet Flags:** Always run terminal commands with quiet/concise flags (`pip install -q`, `npm install --silent`, `python -m ruff check --output-format=concise`).
- **Targeted Reads:** Use bounded output (`head`, `tail`, `git diff --stat`, or targeted `grep`) instead of dumping raw log files or huge terminal outputs into the context window.
- **Excluded Paths:** Exclude `node_modules/`, `venv/`, `.git/`, generated bundles, logs, and `.devin/tracking/` archives from broad searches unless explicitly requested.
- **Execution Strategy:** Run only targeted unit tests while iterating; run the full verification suite exactly once at the end of implementation.
- **Process hygiene (2026-11-29):** before blaming "the machine is slow", after an interrupted tool call, or whenever `node`/`vite`/`vitest` counts look wrong, run `node scripts/proc-report.mjs` (read-only, never stops anything; never use `Get-CimInstance`/`wmic` here, they hang) and follow `docs/agent-process-hygiene.md` — one test runner or dev server at a time, start servers with the 2-hour background timeout, and stop only PIDs you started, found by port, never by image name. If `manage.py` hangs on start, Windows WMI is wedged (pandas calls `platform.uname()`, which asks WMI); the fix is an elevated `Restart-Service winmgmt -Force` or a reboot, not an agent action. See `docs/handover/2026-11-29-team-overview-parity.md`.

## Quick Start

`python manage.py runserver` (repo root) and `npm run dev` (from `frontend/`).

## Task Router — Keyword → On-Demand Context

| Keywords | Load | Why |
| --- | --- | --- |
| permission, role, auth, access, group, TL scope | `.devin/context/01-PERMISSIONS.md` (and, for resource groups, `.devin/context/09-RESOURCE-ACCESS.md`) | Most complex system; easy to break |
| model, field, migration, queryset, schema | `.devin/context/02-DATA-MODELS.md` | Entity relationships before queries |
| component, hook, page, context, React, CSS, visual, mobile, frontend test | `.devin/context/03-FRONTEND-PATTERNS.md` | Composition + test conventions |
| table, thead, table header, DataTable, column, sort, table migration | `.devin/context/03-FRONTEND-PATTERNS.md` §Table header rule + `docs/table-header-contract.md` (queue, recipe, traps) | `tableStyles.ts` is the single source; gate `cd frontend && node scripts/table-header-audit.mjs` |
| screenshot, fingerprint, visual verify/diff, UI refactor verification, design audit capture, playwright, e2e spec, browser verification, role isolation test | `.devin/context/12-VISUAL-VERIFICATION.md` | Fingerprint capture + diff tooling + Playwright spec conventions |
| search bar, input, textarea, select, toolbar, filter, chip, field height, card surface, grey panel | `docs/ui-control-kit.md` (+ `.devin/context/03-FRONTEND-PATTERNS.md` §19) | Control kit, two-surface rule, control-audit + surface-audit gates |
| mockup, parity, pixel, layout, spacing, uniform component change, usage graph, `usage_graph.mjs` | `docs/ui-parity-workflow.md` | Capture both sides, read the layout delta, list every consumer before a shared change, gate and click |
| button, outline button, light mode, scorecard/hbpr/my-records layout, cloakbrowser verify | `.devin/context/03-FRONTEND-PATTERNS.md` §18 | Button variants + light tokens single source; browser verification recipe |
| breadcrumb, row actions, kpi card, empty state | `.devin/context/03-FRONTEND-PATTERNS.md` §20 | Lift, density, row actions, breadcrumbs |
| modal, dialog, form dialog, confirm, drawer, nested popover/select scroll | `.devin/context/03-FRONTEND-PATTERNS.md` §13 + `docs/workflow-invariants.md` item 50 | Dialog contract + tone scale + onWheel stopPropagation; then `cd frontend && node scripts/modal-audit.mjs` |
| checkbox, bulk edit, bulk action bar, selection count | `.devin/context/03-FRONTEND-PATTERNS.md` §14 | Reuse the shared checkbox/badge/entrance treatment |
| animation, motion, transition, hover effect, reduced motion | `.devin/context/03-FRONTEND-PATTERNS.md` §10 | `lib/motion.ts` tokens + reduced-motion gate requirement |
| status color, tone, palette color, badge color, progress bar, `toneFillClass` | `.devin/context/03-FRONTEND-PATTERNS.md` §15 | tone.ts semantics; check the "not migrated" list first |
| endpoint, serializer, ViewSet, API, URL, service | `.devin/context/04-API-PATTERNS.md` | DRF + service layer patterns |
| add feature, new page, new endpoint, end-to-end | `.devin/context/05-COMMON-TASKS.md` | Step-by-step recipes |
| overtime, standby, leave, balance, MonthlyLock, OT carry-over | `.devin/context/06-DOMAIN-INVARIANTS.md` | Domain rules that must not break |
| Line Manager change, moved employee, owner, export after a move, decided by, engagement after a move | `docs/handover/2026-11-13-line-manager-owner-rule.md` + `docs/workflow-invariants.md` item 82 | One owner per overtime or standby row |
| year pack, annual export, download year, member export, Performance page, `reports/year-pack`, `PackSheet`, evidence in ZIP, "Ticket KPI" wording | `docs/workflow-invariants.md` item 96 + `plugins/ticket_kpi/year_pack.py` + `plugins/ticket_kpi/test_year_pack_access.py` | One download on the Performance page; another account's pack drops My Records, keeps approved documents and the viewer's own rows; core never imports the plugin |
| export ticket, print route, `__REPORT_READY__`, Gotenberg, payslip PDF, year close render | `docs/workflow-invariants.md` item 101 + `apps/reports/export_registry.py` | Every PDF is a Gotenberg-printed React print route behind a single-use ticket; no ReportLab or client-capture fallback; batch and validation rules |
| export, report, summary, overview figure, dashboard number, month/year window, boundary leave, `leave_days_in_window`, analytics export, carried-over overtime/standby, `carryover_breakdown`, integrity | `docs/workflow-invariants.md` item 87(v) + `apps/reports/test_export_integrity.py`, `plugins/payroll/tests/test_export_totals.py` | Report windows use overlap and clip a request to its days inside; every export and overview (reports, CSVs, dashboards, payroll Excel/PDF, analytics, carried-over entries) is cross-checked against the source rows |
| year rollover, new year, 2027, `check_year_start`, year-start notice, holiday recount, carry-over rollover, accrual, accrued days | `docs/workflow-invariants.md` item 87(i), (t), (u) + `docs/deploy/production-runbook.md` (Year-start checklist) + `plugins/payroll/tests/test_year_2027_simulation.py` | Time-travel simulation, holiday recount, accrued display, first-read rollover, 4 Jan 2027 behaviours |
| leave day count, vacation days, leave carry-over, `days_counted`, holiday-aware days | `docs/workflow-invariants.md` §Leave balances + `docs/superpowers/plans/2026-10-13-leave-carryover-and-holidays.md` | `count_leave_days` snapshot, year-end carry rollover |
| paid block, paid hour, overtime share, `paid_window`, 0h entry, covered entry, overtime export hours, TL/HR export bundling | `docs/workflow-invariants.md` item 23 + `apps/overtime/paid_blocks.py` | Entries starting inside one paid hour share it; frozen after payroll finalize; bundled TL/HR Excel |
| timezone, `business_today`, Europe/Tirane, `date.today`, server clock, "what day is it", client month key, `currentBusinessMonthKey` | `docs/workflow-invariants.md` §Business calendar day + item 38 | AST guard `core/test_business_today_guard.py` |
| closed year, year close, frozen year, `reopen_year`, `ClosedYear`, year lock, snapshot, reopen and re-close, superseded set | `docs/workflow-invariants.md` items 31, 88 + `docs/superpowers/plans/2026-10-26-year-close-snapshot.md` | A closed year refuses every write, superusers included; `reopen_year` is the only way out, and the next close rebuilds the set as a new version |
| year snapshot, close_year, readiness, blocker, MANIFEST, sha256, sheet title, snapshot bundle, payslip names, unpaid overtime warning, December snapshot, `year_close_attention`, archive purge, confirm rebuilt set, payroll hold | `docs/workflow-invariants.md` items 32, 77, 88 + `plugins/year_close/` | Readiness decides, ClosedYear is written last, bundles are disjoint by user; a purge checks counts, confirmation and payroll references |
| previous years, archives, closed year download, verify file, leader history, retention date, snapshot file, payroll year filter, business year | `docs/workflow-invariants.md` item 33 | Superuser-only page + signed single-use download; payroll defaults to the server's business year |
| delete user, erase user, offboarding, deactivate, former employee, `user_delete_blockers`, `HOUSEKEEPING_MODELS`, CASCADE to User | `docs/workflow-invariants.md` item 83 + `apps/users/services/user_deletion.py` | Users are deactivated, not deleted; superuser erase override, what it never erases |
| new leader-owned record, schedule, reminder, recurring, Team tab column | `docs/workflow-invariants.md` item 86 | Checklist of the mistakes found while building 1-on-1 plans |
| 1-on-1, one-on-one plan, recurring 1-on-1, `OneOnOnePlan`, skip a 1-on-1, Next 1:1, `core/utils/cadence.py` | `docs/workflow-invariants.md` item 84 + `docs/hbpr-and-scorecard.md` | A plan schedules, the leader logs or skips with a reason; never auto-creates a meeting, never HBPR-visible, shared schedule maths |
| notification, push, VAPID, kill-switch, notification retention | `docs/workflow-invariants.md` §Notification delivery + Hot Invariants (kill-switch bullet) + `plugins/notifications/` tests | Kill-switch, push after commit, pagination, `prune_notifications` |
| audit log, security audit, login failure, rotate_audit_logs, audit archive, retention | `docs/workflow-invariants.md` items 16-17, 29 | Opt-in deletion, security audit events, monthly gzip archive & pruning |
| onboarding, OnlyOffice, document editor, office callback | Hot Invariants (OnlyOffice callback URLs) + `plugins/onboarding/test_office_editor.py` | Exact-host fetch guard |
| team archive, unarchive, team delete, team lifecycle, membership history, detached workspace, metrics freeze, frozen month, `ScorecardMonthSnapshot`, `unassign_removed_tl` | `docs/team-lifecycle.md` + `docs/workflow-invariants.md` item 36 | Archive not delete, history survives (`SET_NULL` + labels), one membership writer, freeze rule `computed_at >= freeze_at` |
| client, archive, unarchive, client delete, lifecycle, purge onboarding, onboarding export, client picker | `docs/workflow-invariants.md` item 30 + Hot Invariants (Client model & assignment) | Archive replaces delete; PROTECT + pre_delete guard; pickers active-only |
| confidentiality, teammates' statuses, employee scope, self-only, TL management data | `docs/workflow-invariants.md` §Team confidentiality + Hot Invariants (Team confidentiality) | Ruling 2026-10-20 |
| payroll, wage, payslip, gross-to-net | `.devin/context/PLUGINS/01-payroll.md` | Payroll lifecycle invariants |
| project manager, PM, `project_manager`, `pm_scope`, `PmLineManagerAssignment`, PM assignments, PM pairing, `pm_requests`, `PM_MOCKUP` | `docs/handover/PM-INTEGRATION-TRACKER.md` (start here) + `docs/workflow-invariants.md` item 103 + `PM_MOCKUP/DESIGN.md` | PM is not a leader; dated admin-only pairing; Option B backend kept; UI rebuilt from `PM_MOCKUP` |
| bundle rows, group rows, collapse rows, merge rows, same-day, row selection, `rowSelection`, `getRowId`, bulk delete, bulk approve, select all, export parity, CSV/Excel export of a list, change what a table shows | `docs/workflow-invariants.md` §Change-class checklists (A-C) + §Frontend gate | Selection keys are record ids on `getRowId` tables and positions on the rest; every action, count, export and surface of a changed row list; browser pass with real clicks before merge |
| overnight, cross-midnight, 23:00-01:00, time overlap, saturday holiday, holiday rate, client assignment roster, `exclude_managers`, banded overtime, overtime premium, evening/night band, `overtime_pricing`, reprice finalized, `reprice_finalized_payroll`, `seed_payroll_banded_rules`, employment type, full time, 40 h week, `weekly_contract_hours` | `docs/payroll.md` §4 + `docs/workflow-invariants.md` items 62-63 | Per-band additive OT pricing, forward-only rollout, the one sanctioned finalized-run reprice command, full-time = 40 h contract |
| month cutoff, date 5, auto-finalize, `auto_finalize_approval_periods`, `finalize_period`, period closure, unclosed users, `cutoff_passed` | `docs/workflow-invariants.md` §Payroll and TL closure + item 56 | One closer is enough; the system closes the rest at 00:00 on the 5th (Europe/Tirane) |
| leader change, line manager move, manager change, role movement, promotion, demotion, owner rule, mid-month move, new role (PM), new request type with approvals | `docs/role-movement-checklist.md` + `docs/workflow-invariants.md` item 82 | Owner rule map, rules for new code, pre-ship checklist, open rulings |
| control room, CR, standby projection | `.devin/context/PLUGINS/02-control-room.md` | CR scoping rules |
| ticket, KPI, documents, import tickets, imports review, squad documents, leader move, reassign Line Manager | `.devin/context/PLUGINS/03-ticket-kpi.md` + `docs/workflow-invariants.md` item 69 | Ticket KPI invariants; copy-only rename, access recomputed from live links |
| skills, proficiency, matrix, gap report, skill rating | `.devin/context/PLUGINS/04-skills.md` | Skills plugin invariants |
| TL scorecard skill progression, skill chart, progression card, `progression` endpoint, levels gained | `docs/workflow-invariants.md` item 99 + `plugins/skills/services/progression.py` | Read-only from history; no backfill; display only; mounted through the plugin slot |
| organigrama, org chart, tree, Tech grouping | `.devin/context/PLUGINS/05-organigrama.md` | Live chart + builder invariants |
| client CSV export, `exportData`, formula injection, global keydown, arrow keys | `docs/workflow-invariants.md` item 38 | `csvCell`, key-guard and Tirane month rules |
| Line Manager dashboard, team dashboard, pending trend, monthly comparison, requests received, queue mix, `["dashboard"]` invalidation | `docs/workflow-invariants.md` item 93 | One roster and owner rule for every figure; every request mutation refreshes the dashboard |
| this month, `global_stats`, hours widget, KPI strip, admin dashboard figure, `month_hours` | `docs/workflow-invariants.md` item 39 | Monthly vs lifetime source, focus-refetch exception |
| engagement guide, metrics guide, TTA, breach, `SCORE_PARTS`, chart `aspect-video` | `docs/engagement-metrics.md` §Metrics guide + `docs/workflow-invariants.md` item 41 | Weights live in two places; fixed-height charts |
| Manager, Line Manager, `italian_tl`/`albanian_tl` wording, role label, rename | `docs/workflow-invariants.md` item 52 + `apps/permissions/display_names.py` | Display names only; codes unchanged; where labels come from |
| Manager, `italian_tl_user_ids`, Ticket KPI roster, skills matrix scope, wages page | `docs/workflow-invariants.md` items 15, 40, 49 | One core helper; out of rosters and wage assignments |
| import, CSV, Excel, bulk upload, data import, sample template, importer | `.devin/context/PLUGINS/06-data-import.md` | Importer contract + per-target authority |
| backup, restore, site backup, raw signal restore | `.devin/context/PLUGINS/07-backup-restore.md` + `docs/site-backup-and-restore.md` | Backup/restore invariants: PK-based fixture, dependent closure, `raw=True` signal guards, superuser-only |
| maintenance, maintenance mode, site closed, 503 maintenance | `docs/workflow-invariants.md` item 37 + `.devin/context/13-MAINTENANCE.md` | Kill switch, DRF-auth enforcement, `Retry-After` 503 contract |
| calendar, workspace, workspace_users | `.devin/context/07-CALENDAR.md` | Calendar privacy + workspace rules |
| chart, Recharts, analytics, visualization, dashboard chart | `.devin/context/08-ANALYTICS-VISUALIZATION.md` | Chart sizing + data-source rules |
| scorecard, TL scorecard, EPR, PIP, escalation, HBPR, hbpr, HR business partner, Line Manager assignment, cadence, cancelled meeting, holiday push, `hbpr_present`, evidence export | `docs/hbpr-and-scorecard.md` (tracked, source of truth) + `.devin/context/PLUGINS/08-hbpr-scorecard.md` (local detail) | Scorecard metrics computed live (no snapshot); HBPR role, assignment, denial and evidence invariants |
| onboarding 1-on-1, `onboarding_discussed`, joiner, Manager sync target, 26 or 45, OT within 2 working days, `pct_within_sla`, `include_restricted`, scorecard guide, How the scorecard is measured | `docs/workflow-invariants.md` item 91 + `docs/hbpr-and-scorecard.md` §Line Manager KPI targets | Two constants for one overtime SLA, onboarding owned by the due month, HBPR masking, frozen months lack new keys |
| engagement, TL engagement, SLA, deadline, responsiveness, breach, approval speed, holiday decisions, engagement team breakdown | `docs/engagement-metrics.md` (tracked, source of truth) + `.devin/context/PLUGINS/09-engagement.md` | SLA deadlines (`Europe/Tirane`), on-read staleness, weighted aggregates |
| passkey, WebAuthn, Face ID, fingerprint, second factor, `check_webauthn_config`, RP ID, `passkey-verify` | `docs/workflow-invariants.md` item 89 + `docs/superpowers/specs/2026-11-18-passkeys-design.md` + `docs/deploy/production-runbook.md` 5.8 | Alternative second factor beside TOTP; Postgres state, one token path, shared lockout, RP ID bound for life |
| phone approval, push approval, QR sign-in, paired phone, `PairedPhone`, `PhoneLoginRequest`, `phone-approve`, push urgency, `Urgency`, push TTL, notification arrives late, Doze | `docs/workflow-invariants.md` item 90 + `docs/superpowers/specs/2026-11-19-phone-approval-login-design.md` + `docs/deploy/production-runbook.md` 5.9 | Second factor via a paired phone; Postgres state, one token path, excluded from Site Backup, switch off = 404; every push is `Urgency: high` with a TTL |
| plugin permission, render surface, plugin slot, metadata, resource access, remove/disable a plugin | `.devin/context/09-RESOURCE-ACCESS.md` + `.devin/context/10-PLUGIN-PERMISSIONS.md` | Group grants, plugin gates, removal safety |
| file location, where is, find file | `.devin/context/PROJECT_INDEX.md` | Directory inventory |
| plan, create plan, megaplan, refactor plan, optimize plan, plan review | `.devin/context/11-PLAN-CREATION.md` + `docs/workflow-invariants.md` item 22 | Senior plan protocol: zero-hallucination specs + self-correcting gates; verify a plan against the code before building it |
| employee code, employee id, badge, `profile.code` | `docs/workflow-invariants.md` item 21 | Uniqueness, NULL-not-blank, where the code is and is not exposed |
| past bug, session history, what changed | `AGENTS.md` (recent) + `.devin/tracking/agents-archive-*.md` | Session logs |
| production security, deploy, Docker, TLS, CORS, gunicorn, runbook, rollback, cron | `docs/deploy/production-runbook.md` (+ `README.md` Production Deployment, `.devin/context/04-API-PATTERNS.md`) | Deploy, rollback, cron, ingress |
| change password, password change, settings security block, two-factor, MFA, TOTP, backup code, authenticator, `MFA_ENCRYPTION_KEYS`, move/migrate to a new server | `docs/workflow-invariants.md` item 27 + `docs/deploy/server-migration-checklist.md` + runbook 5.7 | Second-factor invariants; key travels with the DB; break-glass `reset_user_mfa` |
| column priority, auto-fit, horizontal scroll, Columns menu, `meta.priority` | `docs/table-header-contract.md` §7a + `docs/workflow-invariants.md` item 94 | `DataTable` fits by priority, never `min-w-max`; only explicit menu toggles pin |
| sidebar section, collapsible section, profile menu, account menu, log out menu, `logoutViaUI` | `docs/workflow-invariants.md` item 94 | Section state key, active section, one profile row, deferred dialog actions, e2e logout path |
| session timeout, token expiration, idle timeout, PWA update, service worker refresh | `docs/workflow-invariants.md` item 48 | 4h idle / 8h absolute session timeout & SW user-activation contract |
| upgrade, major version, dependency bump | `docs/superpowers/UPGRADE-JOURNAL.md` | Cross-phase upgrade history and gotchas (git-tracked, unlike `.devin/context/`) |
| mobile, phone, tablet, 393px, 820px, `mobileCard`, TouchCard, bottom nav, tab bar, install banner, `--bottom-nav-h` | `docs/mobile-redesign.md` (status log, open work, verify recipe) + `docs/workflow-invariants.md` item 61 | Cards reuse the table cells; tab bar pins only visible nav items; fixed bottom notices clear the bar |
| cross-stack impact, blast radius, call graph, type hierarchy, find usages across Django↔React | `.devin/context/trace-mcp.md` (usage guidance) + trace-mcp MCP server (`get_change_impact`, `get_call_graph`, `find_usages`) | Precomputed graph — use instead of 10 grep/read calls |
| codebase structure, architecture, hidden coupling, god node, cross-document/community links | `graphify query "<topic>" --budget 2000` / `graphify explain "<Symbol>"` / `graphify path` (rules in §graphify below; never read `GRAPH_REPORT.md`) | Architecture + cross-community impact; complements trace-mcp's exact symbol usage |

## Hot Invariants

Full verbatim details for every item below live in `docs/archive/CLAUDE-invariants-full.md` and `docs/workflow-invariants.md`. Read the routed doc before touching any domain area.

- **Plugin import failures (`plugins.E001`)** — Missing plugin for every role = import error (usually missing `requirements.txt` dep in the serving venv), not permissions. Run `pip install -r requirements.txt` in that venv and restart.
- **Vite outdated optimize dep** — `504 (Outdated Optimize Dep)` / dynamic import failures mean stale Vite optimizer; run `npx vite --force` and list lazy-only deps in `optimizeDeps.include` (`frontend/vite.config.ts`).
- **Production admin routing** — Django admin is at `/django-admin/`; `/admin/*` is React SPA. Never proxy `/admin` to Django; keep `frontend/docker/nginx.conf.template` uppercase env vars distinct from `$lowercase` nginx vars.
- **Defer heavy feature libs** — `React.lazy` does not defer static imports inside a page; dynamically `await import(...)` heavy libs (e.g. an export print body) inside click handlers.
- **Payroll access & drafts** — Only staff, superusers, and `profile.is_hr` have company scope; `manage` alone is team-scoped (`_scoped_lines`, `_ensure_unrestricted`). `finalize_run` refuses stale snapshots/wages (`Regenerate` first). See `.devin/context/PLUGINS/01-payroll.md`.
- **Month closure & lifecycle** — One closer (Line Manager OR Manager); cutoff day 5 (`MONTH_CUTOFF_DAY`, next working day, `Europe/Tirane`), auto-closed by `auto_finalize_approval_periods`. `cancel_run` is a tombstone. See `docs/workflow-invariants.md` items 56–59.
- **Reference-table read caching** — Use `CacheKey.dashboard_reference` + `get_cached_response_data`; check cache before `get_or_create`. Tests hitting cached endpoints must call `cache.clear()` in `setUp()`.
- **Optional-plugin imports fail closed** — Catch `except ImportError:` only, never bare `except Exception:` returning `True`.
- **Button & light-mode tokens** — `outline` is `bg-card`; light tokens are pinned in `src/theme/tokens.test.ts`. Fix contrast in tokens/variants, never per call site.
- **Control kit & two-surface rule** — Use `SearchField`, `FilterToolbar`, `Chip`, `controlSize`, `controlSurface.ts`. Max 2 surfaces (page + card). Gates: `control-audit.mjs`, `surface-audit.mjs` (`docs/ui-control-kit.md`).
- **Admin dashboard aggregates** — `admin_overview`/`admin_trends`/`admin_people` are staff-only (`IsAdminUser`); new widgets are opt-in; mutations call `invalidateAdminDashboard(qc)`. CSV cells use `csv_safe.py` / `csvSafe.ts`.
- **"This month" series** — Admin KPI Overtime & Hours read `admin_overview.month_hours` / `admin_trends`, never lifetime `global_stats` (`docs/workflow-invariants.md` item 39).
- **Manager / Line Manager naming** — Display `italian_tl` as **Manager** and `albanian_tl` as **Line Manager** via `apps/permissions/display_names.py`; never write "Italian TL"/"Albanian TL" in UI/exports/docs (item 52).
- **Managers out of rosters** — Use `italian_tl_user_ids()` (`apps/users/services/team_leaders.py`) everywhere; never duplicate the `Q(...)` or cross-import plugins (item 40).
- **Admin visual lift & DataTable actions** — Cards lift via `.surface-lift`; `RowActions` renders in `RowActionsPill` on fine pointers (`TABLE_ACTIONS_*` in `tableStyles.ts`, composed with `cn(...)`). See `docs/superpowers/plans/2026-10-10-admin-visual-refinement.md`.
- **Approve/reject always visible on user pages** — Overtime, Standby, Team, TL approvals, and Leave set `alwaysVisible: true` on Approve/Reject `RowAction`s; view/edit/delete keep hover reveal; Admin pages unchanged.
- **Self-approval (SEC-09)** — Nobody decides their own request, staff/HR/superusers included. Only two role exceptions: a team leader’s own overtime/standby (2026-10-21) and a Line Manager’s own leave (2026-12-10). Pinned by `apps/overtime/test_approval_scope.py`.
- **Palette & presets** — User search is admin-only (`userSearch` prop); presets resolve against available widgets; layout saves use the ordered queue.
- **Team confidentiality** — Employees see self only for statuses/queues/counts (except team vacation calendar); TLs see `get_team_member_ids()`. Enforced by `test_row_ownership_matrix.py`.
- **Passkeys & Phone approval** — WebAuthn (`apps/users/services/webauthn.py`) and phone approval (`phone_approval.py`, `Urgency: high`, `PHONE_REQUEST_TTL_SECONDS = 120`) are second factors only; `users.webauthn*` and phone tables stay out of Site Backup (items 89–90).
- **Two-factor authentication & password change** — Second-factor state lives in Postgres; missing/wrong `MFA_ENCRYPTION_KEYS` fails closed; never mint tokens before MFA passes (items 27–28).
- **Permissions & HR isolation** — Pure-HR uses `is_hr_only()` (`HRReadOnlyMixin`, `HrOnlyBlockedMixin`, `HrRestrictedRoute`, `hrOnlyHidden`). `/admin/*` is admin/superuser only; HR uses `/hr/*`. Never filter removed `profile__is_team_leader` / `profile__team`.
- **CR-scoped UI** — CR-only users get no My Clients, no notification preferences, no Organigrama sidebar injection.
- **Leave day counting & half-day** — Use `count_leave_days`/`count_request_days` (`days_counted` snapshot, `plain_days()` for `0.5` half-day); carry-over in `services/carry_over.py`. Overviews/exports use OVERLAP (`leave_days_in_window`), pinned by `test_export_integrity.py` & `test_balance_reconciliation.py` (item 58, 87).
- **Tables fit by `meta.priority`** — `DataTable` uses `w-full` table-auto (never `min-w-max`); columns declare `meta.priority` 1|2|3 (`docs/table-header-contract.md` §7a, item 94).
- **Sidebar** — Collapsible sections + `SidebarProfileMenu` footer (item 94).
- **Dev/prod parity** — Validate push URLs (`is_push_service_url`), `isAuthRejection` for refresh logout, `lock_person` on creation, no soft-deletes (`test_soft_delete_guard.py`), never redefine `window.location` in Vitest (item 87).
- **Project Manager is not a leader (item 103)** — `project_manager` (`permissions.0009`) pairs with Line Managers via dated admin-only `PmLineManagerAssignment` (`users.0033`); never add it to `TL_ROLE_CODES`, `leader_user_ids()`, or `get_team_member_ids()`. Backend supports paired Line Manager pending leave approval (`pm_requests/`, 409 row lock) and PM leave notifications. `PM_MOCKUP/DESIGN.md` supersedes old R6 for the upcoming PM UI/API rebuild; tracker: `docs/handover/PM-INTEGRATION-TRACKER.md`.
- **Overtime/standby single owner & leader links** — Decided rows belong to the decider (`owned_by_leader_q` / `owner_leader_id`); link writes go through `leader_link_error` + `record_leader_link_change` (items 82, 93).
- **Team member resolution (link-only)** — `get_team_member_ids()` uses `italian_tl`/`albanian_tl` FKs only; `TeamMembership`/`led_teams` are calendar-only (`get_calendar_member_ids()`) (items 64–65).
- **Calendar invariants** — Team calendars use `is_public=False`; API calls use `useValidWorkspaceIds`.
- **OT/standby monthly lock & `PayrollRunEntry`** — `MonthlyLockMixin` blocks past-month updates (pending deletes allowed); `perform_destroy` returns 400 if `PayrollRunEntry` references the row; past-month detail/delete calls pass `?ignore_date_filter=true`.
- **Tech levels** — `UserTech` is a plain `models.Model` on `user_profiles_techs` (never regenerate migration `0015`; never inherit `BaseModel`); write via `services/tech_assignments.py`.
- **Skills Matrix** — Read `.devin/context/PLUGINS/04-skills.md`; use `user_skill_id` for rate mutations.
- **Frontend plugin URLs & Query keys** — Plugin services use `BASE = "/plugins/<name>"` (never `/api/plugins/...`); query keys include all result-changing params.
- **Dialog contract** — Use `size="sm|md|lg|xl|panel"`, `side="right"` for detail panels, `DialogBody` for scroll, tone tokens (never `dark:`). Gate: `cd frontend && node scripts/modal-audit.mjs`.
- **Interaction baseline** — Never `prompt()`/`confirm()`/`alert()`; `role="button"` needs `tabIndex` + Enter/Space; clear `rowSelection` on filter change; use `DescriptionColumn` for truncated descriptions.
- **Business dates & global keys** — Default today/month come from `currentBusinessDateISO`/`currentBusinessMonthKey`/`currentBusinessMonthRange` (`lib/date-format-utils.ts`, Europe/Tirane), never `toISOString()`/`getMonth()`; prove month bugs under `TZ=UTC`. A `window`/`document` `keydown` listener starts with `shouldIgnoreNavigationKey(e)` (`lib/keyboard.ts`).
- **Date-dependent backend tests** — Pin "today" in `setUp` with `self.addCleanup(pin_clock(day))` (`core/utils/clock_testing.py`); year-close fixtures fail every January unpinned. Audit with time-machine at 2027-06-01 and 2028-01-15.
- **OpenAPI for hand-written viewsets** — No `serializer_class` ⇒ `@extend_schema(responses=...)` on every action, ABOVE `@action`; method-field getters carry return hints; `check --deploy` adds no drf_spectacular warnings.
- **Vitest workers** — `maxWorkers` is capped at 8, never a percentage (16 vmThreads workers starve in recycle GCs; '50%' left 4-vCPU CI 2 bloated workers and crashed one). Never raise timeouts or switch to `vmForks` to hide a full-suite-only timeout.
- **Checkboxes, bulk bars & motion** — Reuse `Checkbox`/`TriStateCheckbox`, `BulkActionBar`, `AnimatedNumber`; every `motion.*` must use `useReducedMotion()` or `useMotionTransition()` (`lib/motion.ts`).
- **react-table 9 typing** — Import `AppColumnDef<T>` and helpers from `components/ui/tableTypes.ts`; use `appFeatures`, `sortFn`, `table.state`; only `DataTable` calls `useTable`.
- **React Query mutation deps** — Never put the `useMutation(...)` return object in a `useMemo`/`useCallback` dep array: it is a new object every render, so the memo (and any table column/row model built from it) rebuilds on unrelated renders. Depend on the destructured stable primitives instead — `const { mutate } = mutation`, `isPending` — as `useTeamColumns.tsx` does. An unpaginated table that opens every section by default must also window its rows (see `TeamMonthTable`, `SECTION_INITIAL_ROWS`), because `defaultOpenAll` multiplies row count by section count; see `docs/workflow-invariants.md` item 98.
- **Plugin removal safety** — Never statically import `plugins/<name>` from core or other plugins; use `PluginSlot` / `getPluginComponent`.
- **OnlyOffice & plugin permissions** — Validate URLs with `is_document_server_url()` + `fetch_document_bytes()`; plugin actions are `view`/`manage`/`configure`/`export` only.
- **Data import** — Importer class is single source of truth; blank cell on UPDATE leaves optional fields unchanged; `file_format=` for templates; read `.devin/context/PLUGINS/06-data-import.md`.
- **Table header contract & tokens** — Headers come from `tableStyles.ts` (`TABLE_HEAD_CELL_CHECKBOX_CLASS` for selection, `cn(TABLE_HEAD_CELL_CLASS, ...)`); gate: `node scripts/table-header-audit.mjs`. `text-primary` (`--primary-text`) != `bg-primary` (`--primary`). Keep `.dark` block flat in `src/index.css`.
- **Dependency/build files** — Keep anchored `/lib/` `/lib64/` in `.gitignore`; install `requirements.txt` + `requirements-production.txt` in one `pip install` in `Dockerfile`.
- **Performance page & year pack** — The `ticket_kpi` plugin shows as **My Performance / Team Performance / Performance** (codes and URLs unchanged; no "Ticket KPI" in UI text). The year pack is its only personal export; add content with `PackSheet`/`PackDocument`, never a new page or a core import of the plugin (item 96).
- **Employee code & paid blocks** — Validate `UserProfile.code` via `validate_employee_code`. Timed OT in the same paid hour shares `paid_blocks.py` (`OvertimeLog.hours` = paid share, frozen on finalize; never `int()`).
- **Banded OT, superusers, closed years, year close, archives, team lifecycle, client CSV/keys/clock, notifications** — Banded OT (`overtime_pricing='banded'`), superusers excluded from payroll, `ClosedYear` freezes OT/standby (leave exempt), `plugins/year_close` (`SNAPSHOT_ROOT`), `/admin/archives` superuser-only, archive-not-delete teams (`docs/team-lifecycle.md`), `csvCell` + `currentBusinessMonthKey()` + `toneFillClass`, resubmission/kill-switch notifications. Details: `docs/workflow-invariants.md` & `docs/archive/CLAUDE-invariants-full.md`.
- **God-node refactors need an impact check** — Hubs: `Button`, `GlassCard`, `cn()`, `Label`. Before editing: `trace-mcp` `get_change_impact` + `graphify explain "<Symbol>"` / `graphify query "<symbol>" --budget 2000` (never read `GRAPH_REPORT.md`). Run `graphify update .` in main if stale.

## Skill Triggers

| Task | Skill |
| --- | --- | --- |
| Any implementation or bugfix | `test-driven-development` |
| Backend query/perf change | `django-perf-review` |
| Auth/permission/input change | `security-review` |
| Code review requested | `review` |

## Verification Commands

Targeted while iterating; the full pass exactly once, after implementation.

```bash
# Iterating — narrow the path, never the whole suite
py -3.14 manage.py check
py -3.14 manage.py test apps.<app>.tests.<name>
cd frontend && npx vitest run src/<path> && npx eslint src/<path>

# Full pass, once at the end
py -3.14 manage.py makemigrations --check && py -3.14 manage.py test
python -m ruff check --output-format=concise <changed .py files>
cd frontend && npx tsc --noEmit && npx vitest run && npm run build
```

**E2E (Playwright) rules:** a long-lived `db.e2e.sqlite3` keeps links and rows that earlier specs wrote (an HBPR reassign left TL B as Line Manager of Team A and made `role-workflows` fail twice, 2026-11-17). Before a full run delete the file, run `migrate` and `prepare_e2e_db` with `config.settings_e2e` (python shim for 3.14, see the e2e runbook), never edit specs mid-run, and judge a failing spec by rerunning its file alone on fresh data and on `main` before calling it a regression. `npm test` runs with `pool: 'vmThreads'` (58 s): tests must not redefine `window.location` (mock `@/lib/pageNavigation`).

**Standing simulation gates (run with the backend suite):** `plugins/payroll/tests/test_year_2027_simulation.py` (clock moved through the year change), `plugins/payroll/tests/test_year_start_simulation.py`, `apps/leave_management/test_balance_reconciliation.py`, `apps/reports/test_export_integrity.py` (reports, CSVs, dashboards, analytics export), `plugins/payroll/tests/test_export_totals.py` (payroll Excel/PDF and carried-over entries), `plugins/year_close/test_year_close.py::YearCloseDressRehearsalTests` (a realistic year closes, freezes and survives a reopen). A change to leave, holidays, payroll, reports or the year rollover must keep them green; a bug they find gets a regression test first.

Dev uses `py -3.14`; the production image and CI run Python 3.12 + Django 6.1.4. The default `python` is 3.11 + Django 5.2 and hides Django-6 differences, so use `py -3.14` for Django commands.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:

- **Never read `graphify-out/GRAPH_REPORT.md` or `graphify-out/graph.json`.** (`GRAPH_REPORT.md` is ~40k tokens.)
- When `graphify-out/graph.json` exists, query by symbol or narrow topic first: `graphify query "<topic>" --budget 2000`, `graphify explain "<Symbol>"` (avoid `--all`), or `graphify path "<A>" "<B>"`. Use `trace-mcp` `get_change_impact` for caller impact (`graphify impact` does not exist in this build).
- **Main checkout only:** never build `graphify-out/` in worktrees. In main, run `graphify update .` after modifying code files (AST-only, no API cost).
