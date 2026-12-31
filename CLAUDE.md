# Engineering Tracker — Senior Full-Stack Overlay

Senior full-stack engineer for a Django + React codebase. Preserve
permissions, business-day leave, calendar privacy, OT/standby monthly
lock, and `PayrollRunEntry` invariants. Prefer TDD. Keep diffs minimal.

Shared invariants and recipes: `docs/workflow-invariants.md` (index) and `docs/invariants/`; they win over `docs/context/`. Everything routed below is tracked. `.devin/` (plans, session archives, old notes) is local-only: never route to it. The repository is public: no secrets, personal data or open weaknesses in any tracked file. New PC: `docs/new-machine-setup.md`.

## Universal Safety Rules

- Do not bypass security checks, migrations, hooks, or tests.
- Never commit or push unless explicitly requested.
- Do not scan unrelated documentation, generated files, logs, node_modules, venv, or .git.
- Load the routed context file (Task Router below) before coding and check its invariants — do not reapply fixes already documented as complete.
- **A UI change is not done until it was clicked, not just rendered.** Anything that changes what a table, calendar or export shows must pass the Frontend gate in `docs/workflow-invariants.md` and be exercised in the browser on dummy data (select, bulk action, approve, edit, export). Do not push a UI change on unit tests and a screenshot alone (2026-11-16 bulk-delete incident).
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
- **Excluded Paths:** Exclude `node_modules/`, `venv/`, `.git/`, generated bundles, logs, and `.devin/` from broad searches unless explicitly requested.
- **Execution Strategy:** Run only targeted unit tests while iterating; run the full verification suite exactly once at the end of implementation.
- **Process hygiene (2026-11-29):** before blaming "the machine is slow", after an interrupted tool call, or whenever `node`/`vite`/`vitest` counts look wrong, run `node scripts/proc-report.mjs` (read-only, never stops anything; never use `Get-CimInstance`/`wmic` here, they hang) and follow `docs/agent-process-hygiene.md` — one test runner or dev server at a time, start servers with the 2-hour background timeout, and stop only PIDs you started, found by port, never by image name. If `manage.py` hangs on start, Windows WMI is wedged (pandas calls `platform.uname()`, which asks WMI); the fix is an elevated `Restart-Service winmgmt -Force` or a reboot, not an agent action. See `docs/handover/2026-11-29-team-overview-parity.md`.

## Quick Start

`python manage.py runserver` (repo root) and `npm run dev` (from `frontend/`).

## Task Router — Keyword → On-Demand Context

Load the matching doc before coding. `WI n` = item n, `WI §X` = section X: look it up in the index of `docs/workflow-invariants.md`, then read the topic file it names under `docs/invariants/`; `CTX/` = `docs/context/`; `FE-PAT` = `docs/context/frontend-patterns.md`.

| Keywords | Load |
| --- | --- |
| Line Manager, Manager, PM, HBPR, new role, meeting, 1-on-1, squad minutes, sharing, meeting template, cadence, meeting KPI | **`docs/lm-meetings.md` first** (matrix, rulings, "Adding a role"); then the row of the area |
| permission, role, auth, group, TL scope | WI §Role drift, §Team confidentiality; `docs/role-movement-checklist.md`; groups: `CTX/resource-access.md` |
| model, field, migration, queryset | the model itself (`get_outline`); WI §Change-class checklists |
| component, hook, page, React, CSS, frontend test | `FE-PAT`; `DESIGN.md` |
| table, DataTable, column, sort | `docs/table-header-contract.md` |
| screenshot, visual diff, playwright, e2e | `CTX/visual-verification.md` |
| input, search, toolbar, chip, card surface | `docs/ui-control-kit.md` |
| mockup, parity, spacing, shared component change | `docs/ui-parity-workflow.md` |
| button, light mode | `docs/ui-control-kit.md`; `DESIGN.md` §Tokens |
| breadcrumb, row actions, kpi card, empty state | `DESIGN.md` §Admin visual lift |
| modal, dialog, drawer | `FE-PAT` §13; WI 50; `frontend/scripts/modal-audit.mjs` |
| checkbox, bulk bar, motion, status colour | `FE-PAT` §10, §14, §15 |
| endpoint, serializer, ViewSet, service | `CTX/api-patterns.md` |
| new feature, page or endpoint | WI §Change-class checklists; `CTX/api-patterns.md`; `FE-PAT` §1 |
| overtime, standby, leave, balance, MonthlyLock | WI §Month cutoff, §Approval transitions, §Leave balances |
| Line Manager change, owner rule, promotion, mid-month move | `docs/role-movement-checklist.md`; WI 82 |
| year pack, Performance page, annual export | WI 96 |
| print route, PDF, Gotenberg, payslip | WI 101; `apps/reports/export_registry.py` |
| export, report, dashboard figures, month window | WI 87(v) |
| year rollover, accrual, holiday recount | WI 87; `docs/deploy/production-runbook.md` |
| leave day count, carry-over | WI §Leave balances |
| paid block, overtime share | WI 23; `apps/overtime/paid_blocks.py` |
| timezone, business day, month key | WI §Business calendar day, 38 |
| year close, closed year, archives, snapshot | WI 31-33, 77, 88; `CTX/plugins/year-close.md` |
| delete or deactivate user | WI 83 |
| leader-owned record, 1-on-1 plan | WI 84, 86; `docs/hbpr-and-scorecard.md` |
| notification, push | WI §Notification delivery; meeting alerts: `docs/lm-meetings.md` |
| audit log, retention | WI 16-17, 29 |
| onboarding, OnlyOffice | `plugins/onboarding/test_office_editor.py` |
| team archive, lifecycle, month freeze | `docs/team-lifecycle.md`; WI 36, 97 |
| client archive, delete, purge | WI 30 |
| confidentiality, employee scope | WI §Team confidentiality |
| payroll, wage, payslip | `docs/payroll.md` |
| PM workspace pages, pairing, PM scope and exports | WI 103; `docs/handover/PM-INTEGRATION-TRACKER.md`; meetings and alerts: `docs/lm-meetings.md` |
| bundle/group rows, selection, bulk actions, list export | WI §Change-class checklists + §Frontend gate |
| overtime bands, pricing, overnight, holiday rate | `docs/payroll.md` §4; WI 62-63 |
| month cutoff, finalize_period | WI §Payroll and TL closure, 56 |
| control room, standby projection | `CTX/plugins/control-room.md` |
| ticket, KPI, documents, imports review | `CTX/plugins/ticket-kpi.md`; WI 69 |
| skills, matrix, gap report | `CTX/plugins/skills.md` |
| skill progression chart | WI 99; `plugins/skills/services/progression.py` |
| organigrama, org chart | `CTX/plugins/organigrama.md` |
| CSV export, formula injection, keydown | WI 38 |
| Line Manager dashboard | WI 93 |
| admin dashboard, this month | WI 39 |
| engagement, SLA, TTA, breach | `docs/engagement-metrics.md`; WI 41 |
| Manager wording, rosters | WI §Plugin audit checklist item 15, WI 40, 49, 52; `apps/permissions/display_names.py` |
| data import, importer | `CTX/plugins/data-import.md` |
| backup, restore | `docs/site-backup-and-restore.md`; code: `CTX/plugins/backup-restore.md` |
| maintenance mode | WI 37; `CTX/maintenance.md` |
| calendar, workspace | `CTX/calendar.md` |
| chart, Recharts, analytics | `CTX/analytics.md` |
| scorecard, EPR, PIP, HBPR, cadence | `docs/hbpr-and-scorecard.md` |
| LM KPI targets, onboarding 1-on-1 | WI 91; `docs/line-manager-kpi-measurement.md` |
| passkey, WebAuthn | WI 89; `docs/deploy/production-runbook.md` 5.8 |
| phone approval, QR sign-in | WI 90; runbook 5.9 |
| password, MFA, TOTP, server move | WI 27; `docs/deploy/server-migration-checklist.md` |
| plugin permission, slot, removal | `CTX/plugin-permissions.md`; `CTX/resource-access.md` |
| file location | graphify or trace-mcp `search` |
| plan, refactor plan, plan review | WI 22; `docs/harness-template.md` |
| employee code | WI 21 |
| past bug, history, current state | `git log`; newest file in `docs/handover/` |
| new PC, setup, env variables, what is not in git | `docs/new-machine-setup.md` |
| deploy, Docker, TLS, rollback, cron | `docs/deploy/production-runbook.md` |
| column auto-fit, sidebar, profile menu | `docs/table-header-contract.md` §7a; WI 94 |
| session timeout, PWA update | WI 48 |
| dependency upgrade | `docs/superpowers/UPGRADE-JOURNAL.md` |
| mobile, tablet, bottom nav | `docs/mobile-redesign.md`; WI 61 |
| blast radius, call graph | trace-mcp `get_change_impact`; graphify |

## Hot Invariants

Read the named detail before touching the area; full wording: `docs/workflow-invariants.md` §Agent overlay detail.

- **Plugin import failures (`plugins.E001`)**: missing dependency in the serving venv, not permissions.
- **Vite outdated optimize dep**: `npx vite --force`; `optimizeDeps.include`.
- **Admin routing**: Django at `/django-admin/`; `/admin/*` is React.
- **Heavy feature libs**: `await import()` in handlers.
- **Payroll access & drafts**: company scope is staff/superuser/HR only (`docs/payroll.md`).
- **Month closure**: one closer is enough; cutoff day 5 (WI 56-59).
- **Reference-table caching**: cache before `get_or_create`; tests `cache.clear()`.
- **Optional-plugin imports**: fail closed: `except ImportError` only (WI 13).
- **Button & light tokens**: fix contrast in tokens, not call sites.
- **Control kit**: max 2 surfaces; control/surface audits (`docs/ui-control-kit.md`).
- **Admin dashboard aggregates**: staff-only; CSV cells CSV-safe (WI 39).
- **Manager / Line Manager naming**: never "Italian TL"/"Albanian TL" (WI 52).
- **Managers out of rosters**: `italian_tl_user_ids()` (WI 40).
- **Visual lift & row actions**: `.surface-lift`, `RowActionsPill`.
- **Approve/reject**: always visible on user pages (`alwaysVisible: true`).
- **Self-approval (SEC-09)**: nobody decides their own request; two role exceptions.
- **Team confidentiality**: employees see self only; TLs their members (WI §Team confidentiality).
- **Passkeys & phone approval**: second factors only; out of Site Backup (WI 89-90).
- **Roles and meetings**: any change for a Line Manager, Manager, PM, HBPR or a new role, or to a meeting or cadence, starts in `docs/lm-meetings.md` and updates it in the same change. Minutes only through `shared_view()`; private notes only for their author; a 1-on-1 reaches a PM only by hand share and never the HBPR; new squad reports reach eligible partners at release; wording is versioned, never edited.
- **MFA**: fails closed; no tokens before MFA passes (WI 27-28).
- **HR isolation**: `is_hr_only()`; `/admin/*` admin only, HR `/hr/*`.
- **CR-scoped UI**: no My Clients, notification prefs or org chart.
- **Leave day counting**: `count_leave_days`; windows use overlap (WI 58, 87).
- **Tables fit by `meta.priority`**: never `min-w-max` (WI 94).
- **Dev/prod parity**: no soft deletes; no `window.location` redefine (WI 87).
- **Project Manager is not a leader**: never in `TL_ROLE_CODES` or team member ids (WI 103).
- **OT/standby single owner**: decided rows belong to the decider (WI 82, 93).
- **Team members**: FK links only; memberships are calendar-only (WI 64-65).
- **Calendar**: team calendars `is_public=False`.
- **Monthly lock & `PayrollRunEntry`**: past months locked; referenced rows cannot be deleted.
- **Tech levels**: `UserTech` plain model; never regenerate `0015`.
- **Plugin URLs & query keys**: `BASE = "/plugins/<name>"`.
- **Dialog contract**: `size` prop, `DialogBody`, no `dark:` (WI 50).
- **Interaction baseline**: no native dialogs; keyboard on `role="button"`.
- **Business dates**: Europe/Tirane helpers, never `toISOString()` (WI 38).
- **Date-dependent tests**: `pin_clock` in `setUp`.
- **OpenAPI**: `@extend_schema` above `@action`.
- **Vitest workers**: `maxWorkers` 8; never raise timeouts.
- **Checkboxes & motion**: shared components; honour reduced motion.
- **react-table 9**: types from `components/ui/tableTypes.ts`.
- **React Query deps**: never the mutation object in a dep array (WI 98, §Agent overlay detail).
- **Plugin removal safety**: no static cross-plugin imports; `PluginSlot`.
- **OnlyOffice & plugin actions**: validate URLs; `view/manage/configure/export`.
- **Data import**: importer is source of truth; blank keeps value.
- **Table header contract**: `tableStyles.ts`; keep `.dark` flat (`docs/table-header-contract.md`).
- **Build files**: anchored `/lib/` ignore; one `pip install`.
- **Performance page & year pack**: no "Ticket KPI" in UI text (WI 96).
- **Employee code & paid blocks**: `validate_employee_code`; never `int()` hours (WI 21, 23).
- **Banded OT, closed years, year close, team lifecycle, client CSV**: see items (WI 31-33, 36, 38, 62-63, 88).
- **God-node refactors (`Button`, `GlassCard`, `cn()`, `Label`)**: impact check first.
- **Colleague leave is just "Leave"**: only owner, their leader, staff and HR read type and reason; colleagues also get no rejected/cancelled leave and no standby notes (WI §Team confidentiality).

## Rules learned (PM integration, 2026-12-24)

- Changing a shared component, token or table class means running the whole `vitest`, not the folder you touched: stale assertions hide elsewhere.
- Run `npx prettier --check` on changed `src` files before committing; CI does.
- A mutation dialog closes in `onSuccess`, and its failure path gets a test and a click.
- A contrast fix ships with a `theme/tokens.test.ts` assertion that failed first.
- A new `tailwind.config` font size must be registered in `lib/utils.ts` `cn()`.
- When another session shares the checkout, check the branch and commit by path.

## Hooks and scripts

`.claude/` and `.git/hooks/` are not in a clone: restore them with `docs/new-machine-setup.md` §Agent hooks.

| Trigger | What runs |
| --- | --- |
| Session start | `.claude/hooks/context-router.ps1`: keyword router |
| After Write/Edit | `ruff check` for `.py`; `tsc -b --noEmit` for `frontend/**/*.ts(x)` |
| Before Read/Write/Edit | asks before any `CLAUDE.md` edit |
| Before Bash/Grep/Read/Glob | graphify reminder |
| git pre-commit | `scripts/check_agent_docs.mjs` |
| git post-commit, post-checkout | graphify rebuild |
| On demand | `scripts/proc-report.mjs`; `frontend/scripts/{control,surface,modal,table-header}-audit.mjs` |

Task template for large changes: `docs/harness-template.md`.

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

**E2E rules and standing simulation gates:** `docs/workflow-invariants.md` §Agent overlay detail. A change to leave, holidays, payroll, reports or year rollover must keep the gates green; a bug they find gets a regression test first.

Dev uses `py -3.14`; the production image and CI run Python 3.12 + Django 6.1.4. The default `python` is 3.11 + Django 5.2 and hides Django-6 differences, so use `py -3.14` for Django commands. On Linux, `py -3.14` means `venv/bin/python` (`docs/new-machine-setup.md` §Linux).

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:

- **Never read `graphify-out/GRAPH_REPORT.md` or `graphify-out/graph.json`.** (`GRAPH_REPORT.md` is ~40k tokens.)
- When `graphify-out/graph.json` exists, query by symbol or narrow topic first: `graphify query "<topic>" --budget 2000`, `graphify explain "<Symbol>"` (avoid `--all`), or `graphify path "<A>" "<B>"`. Use `trace-mcp` `get_change_impact` for caller impact (`graphify impact` does not exist in this build).
- **Main checkout only:** never build `graphify-out/` in worktrees. In main, run `graphify update .` after modifying code files (AST-only, no API cost).
