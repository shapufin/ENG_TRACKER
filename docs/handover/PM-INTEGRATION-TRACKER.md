# PM-INTEGRATION Tracker (Authoritative Handover)

Self-contained tracker for resuming the Project Manager rebuild cleanly across chats. Update this file at the end of every phase after its `$full-audit` pass.

## 1. Current State & Phase 0 Baseline

- **Branch:** `feat/PM-INTEGRATION` (sole PM branch; no upstream set so pushes cannot accidentally hit `origin/main`)
- **Base commit:** `origin/main` at `9e5041f6` (includes PR #425 standby 24h button)
- **Phase 0 commits:**
  - `968d7786` — `feat(pm): Project Manager role, pairing model, admin assignments, and org chart`
  - `8ec75a91` — `feat(pm): backend Line Manager leave approval, PM queue, notifications, and pairing date guards`
  - `5245c7b8` — `style(admin): format userFormFields class order with Prettier`
- **Phase 1 commit:**
  - `e42b97b5` — `feat(pm): Phase 1 backend PM workspace, governance explorer, and read-only ticket/skills scope`
  - `3e31ae68` — `docs(pm): record Phase 1 commit and trim AGENTS.md under 60 lines`
- **Phases 2–4 & UI Sweeps 1–6 / Visual Parity commits:**
  - `5a4c9ad1` — `feat(pm): Phases 2-4 PM workspace, detail/drawers, scorecard, and leave-note privacy`
  - `3a8823ca` — `feat(ui): Sweeps 1-2 additive primitives, PM adoption, and OT/Standby polish`
  - `139a4809` — `feat(ui): Sweep 3 mono subtitles and bulk selected CSV export`
  - `f361f212` — `feat(export): Option A POST selected-rows CSV parity with frozen columns`
  - `79e58ee3` — `feat(ui): Sweeps 4-6 drawer width contract, SegmentedSwitch, and TLApprovalTabs underline`
  - `c3632823` — `feat(pm,ui): mockup parity rebuild, real SLA & read-only OT/Standby, unified sidebars` (Opus 5.5 `APPROVE`)
  - `4fcb64ad` — `Harden PM locking, replaces history, and PM page guards` (Opus 5.6 blocking Medium fixed)
- **Migrations added:** `permissions.0009_seed_project_manager_role` `[X]`, `permissions.0010` rolled back and deleted, `users.0033_pm_line_manager_assignment` `[X]`, `users.0034_pmlinemanagerassignment_replaces` `[X]` (`replaces` FK `RESTRICT` + `replacement_history_known`).
- **Pre-0034 deploy check:** before applying `users.0034` on production, check for pre-0034 future-dated `PmLineManagerAssignment` rows (`effective_from > today`, `replacement_history_known = False`) that have an adjacent ended pairing (`effective_to = effective_from - 1 day`); resolve those manually before cancelling.
- **Verified Phase 0 gates (2026-12-20):**
  - `py -3.14 manage.py check` — 0 issues (0 silenced)
  - `py -3.14 manage.py makemigrations --check --dry-run` — `No changes detected`
  - `py -3.14 manage.py migrate --check` — exit 0
  - `py -3.14 -m ruff check` (changed Python files) — `All checks passed!`
  - Backend (16 PM/impacted suites) — `Ran 237 tests in 35.546s — OK`
  - Frontend `tsc -b` — exit 0; ESLint — exit 0; Prettier — pass (after `5245c7b8`)
  - Frontend Vitest (7 suites) — `7 passed (7)`, `104 passed (104)`
  - `node scripts/table-header-audit.mjs` — `PASS: 0 violations across 1095 files`
  - `npm run build` — `built in 4.65s`, exit 0
- **Intentionally removed (2026-12-20):**
  - Old PM UI (`frontend/src/pages/pm/`, `PmScorecardPage.tsx`, `PMRoute.tsx`, `HbprWorkspacePage` `workspaceMode="pm"`)
  - `apps/permissions/migrations/0010_grant_pm_tl_scorecard_view.py`
  - HR Leader Assignment redesign (PR1, to be rebuilt later with proper design)
  - Worktrees `.worktrees/pm-integration` and `feat-pm-governance-and--8a5e193fb2967eb1`
  - 11 obsolete local branches (`pm-test`, `pm-int/1..4`, `feat/pm-*`, `docs/hr-page-and-pm-role-spec`, `feat/hr-leader-assignment-redesign`)
- **Kept untouched:** `PM_MOCKUP/` (read-only spec), `scorecard/`, `main-local` (`9e5041f6`), and unrelated branches/worktrees

## 2. Binding Owner Rulings

- **R1:** One PM leads many Line Managers; a Line Manager has at most one open PM pairing at a time.
- **R2:** The PM is a payroll subject (Albania); Managers (`italian_tl`) are not.
- **R3:** Only admins grant `project_manager` and manage PM pairings (`/admin/pm-assignments`).
- **R4:** The PM never approves overtime or standby (approval SLA figures and counts only where verified).
- **R5:** The PM approves/rejects pending leave of their own paired Line Managers only (409 under row lock if already decided).
- **R7 (kept 2026-12-20):** Org chart shows `"PM: name"` on Line Manager nodes plus `"Project Manager"` badge; not a tree level. A paired PM's chart shows their paired Line Managers' teams; an unpaired PM sees their own chain (2026-12-29).
- **`PM_MOCKUP/` is not in the repository.** It was a local folder; a later version, `PM_MOCKUp-UPDATED/`, is in the owner's private backup. The rules that came from it are in `docs/workflow-invariants.md` item 103 and in the code.
- **2026-12-18 ruling (supersedes old R6):** `PM_MOCKUP/DESIGN.md` is authoritative for PM UI and permissions; PM sees paired Line Managers' team data as shown in the mockup (never wages, payroll, private 1-on-1 notes, HBPR partnership data, or employee leave reasons).
- **2026-12-20 leave visibility clarification:** While a Line Manager is currently paired, the PM may see their full leave history, including requests predating the pairing. The PM may see annual leave balances for employees on paired Line Managers' teams, read-only.
- **2026-12-21 leave-note clarification:** For a currently paired Line Manager, hide historical leave notes and rejection reasons from PM access, and hide all sick-leave notes, including pending requests.
  PM-specific queue and workspace reads apply this restriction even for mixed-role accounts; existing non-PM access remains governed by the caller's independent authority. A pending non-sick request ending today or later can retain its request note.
- **2026-12-20 Manager sync clarification:** For a meeting organized by a paired Line Manager with a Manager outside the PM's team scope, the PM may see the Manager's name and the published shared summary, read-only.
- **2026-12-20 governance clarification:** Hide team-specific meetings from the PM (superseded for meeting access by `docs/lm-meetings.md`). The mockup's PIP `In progress` filter maps to the backend's `active` state.
- **2026-12-20 ruling:** Option B backend kept; UI rebuilt cleanly from `PM_MOCKUP/` using `$ui-mimic`; `$full-audit` runs after each implementation phase and records results under `.devin/audits/` (or linked here).
- **2026-12-20 token & delegation policy:** Use Graphify + `.devin/` context first; keep `AGENTS.md` strictly under 60 lines; delegate heavy read-only discovery to Devin SWE-2 (`swe-2-flash-medium`, `mode: plan`); implement in the main chat; review each finished phase with Gemini Carbon (`gemini-4-carbon`, `thought_level: medium`).
- **Phase 1 verification complete (`PM_MOCKUP/DESIGN.md` §14):** Scoped governance kinds, `EPR` exclusion, 1-on-1/skill-notes privacy, tickets/skills read scope, and leave history/balance visibility are implemented and Carbon-approved (see scorecard `.devin/audits/pm-phase1-2026-12-20/round-1.md`). Only live PostgreSQL MVCC test execution (CI) and frontend PDF/CSV export UX (Phase 4) remain.

- **2026-12-22 rulings:** (a) A Line Manager with a paired PM may still approve their own leave (may change later). (b) The PM workspace follows the mockup fully, backend included. (c) Open overtime/standby months stay visible and exportable, marked Provisional (senior review agreed; the mockup's lock is not used). (d) Line Managers are measured by the engagement deadlines, the PM's own leave decisions by 3 working days. (e) A Line Manager writes a separate note for the PM, shared on save; for squad meetings the PM reads only that note (replaced 2026-12-28: squad minutes reach the paired PM with the squad's Share; replaced again 2026-12-29: new squad reports reach the PM at their deadline, `docs/lm-meetings.md`).
- **Current plan:** `docs/superpowers/plans/2026-12-22-pm-full-mockup-parity.md` (10 phases, tick boxes show progress); all done 2026-12-23 and merged to `main` (#430-#434); audits `docs/audits/pm-final-2026-12-22/round-1.md` and `round-2.md`.
- **2026-12-23 rulings:** (1) The PM sees only `Leave` for employee leave, never its type; the Line Manager's own type stays, because the PM decides it. (2) The PM never receives a promotion `decision_note`. Both are enforced by the server (screen, search and exports).
- **2026-12-23 audit fixes (branch `fix/pm-integrations`):** A1-A3, B1-B7, C1 and C5 of `docs/audits/pm-integrations-2026-12-23/round-1.md`. SLA status, filter and CSV come from `/engagement/pm/sla/` (Breached = a missed deadline in 30 days, Near SLA = a deadline today, no data = Unavailable); the queue count is named Queue. Open: C2, C3, C4.

## 2a. Verified Data and Export Boundaries

- Plugin endpoints for the PM pages (all bounded by `get_pm_scope`, `PluginEnabledMixin` only, gate `apps/users/pm_permissions.py`):
  - `/api/plugins/engagement/pm/sla/`: deadlines, breaches and waiting per Line Manager, the PM's own decisions, due date per pending request.
  - `/api/plugins/ticket_kpi/pm/tickets/`: closed tickets and SLA breaches over 30 days; no upload is `null`, `missing_months` names the gap, closed tickets without a closing time are counted in `closed_without_date`, closed tickets without SLA information in `closed_without_sla` (always show it beside the breaches). `previous_resolved` is `null` unless every month of the earlier 30 days was uploaded.
  - `/api/plugins/payroll/pm/line-managers/{id}/overtime-bands/?month=`: approved overtime hours by day, evening, night, Sunday/holiday and untimed; `available: false` with a reason when the month has no banded rules or work calendar; never a wage, rate or amount.
- The workspace ledger and the band split share one row filter, `apps/users/services/pm_hours.py`; do not copy it.
- Overtime and standby hours are reported as approved and pending apart (screen, CSV, workbook); the average decision time counts only the paired Line Manager's own decisions; Team availability counts requests and people apart.
- Team availability (2026-12-28, replaces the timeline of 2026-12-27) is one list: Today / Next 14 days / This month or a from-to range (400 days at most), search, and filters by Line Manager, client and status. One row per leave request, by start date, with its dates, days in range and who still has to decide; the CSV holds exactly those rows in that order. It has no figures, groups or day grid; the timeline is on the Line Manager's Leave tab. Day counts are working days.

- The PM detail overtime/standby tab calls `/users/pm-workspace/line-managers/{id}/overtime-standby/?month=YYYY-MM`; it is read-only and scoped to the current paired Line Manager's active team. CSVs are assembled in the browser. `?export=xlsx` returns an `.xlsx` workbook with `Summary`, `Team` and `Entries` sheets; adding `user_id` produces a single paired employee's workbook and returns 404 for an out-of-scope user. Workbook text is formula-safe. Neither export includes wages, descriptions, evidence, reference codes or rejection reasons. There is no finalization control in the PM workspace.
- The overtime table supports employee search, category and client filters. Table totals and the team and individual CSVs follow those filters; the KPI strip and individual ledger cover the full selected month. The carried filter excludes rejected entries, matching the backend rollup. Closing a ledger resets its filter and returns focus to its View button.
- The hours month can be selected directly or stepped month by month; the open/closed badge comes from per-user closure snapshots for every employee in the selected Line Manager's current scoped team. The owner confirmed that today's paired team also determines the status of past periods: a later joiner without a snapshot keeps the team period open. A partial close remains open; a complete close identifies its date and the closer, `System`, `Multiple scopes`, or `Unknown` as appropriate. Displayed close dates use `Europe/Tirane`. Exports remain disabled until the response matches the selected month. The workbook is a full-month export; table filters affect the CSV, not the workbook.
- The detail header's balance opens the Line Manager leave drawer and identifies the balance year. The latest shared note checks each page until it finds a published meeting or PIP summary; a failed lookup is shown as unavailable with Retry rather than treated as no note. A meeting note links to `/pm/meetings?manager=<id>`, a PIP to the Records tab. Governance totals count visible records, including restricted records whose private content remains hidden.
- The PM Scorecard shows paired Line Managers whose team approval queues exceed or approach the existing threshold, using the workspace response and per-manager counts. Near-threshold status can also mean an aging request. This is a queue signal, not an on-time percentage; failed or incomplete status data is identified as unavailable.
- PM Meetings (`/pm/meetings`) has its own list and Excel export (`pm/records/export/?type=meeting`, up to 20,000 matching records, refused above that). The Records tab holds the other five kinds (`meetings=false`).
- Governance records are server-paginated across the selected kinds (all kinds by default). The Records CSV helper fetches at most 20 pages of 100 rows; when the match count is above 2,000, its button names the 2,000-row cap and the download reports the partial export.
- PM Scorecard SLA history is reconstructed from submission and decision timestamps. Historical queue snapshots are not stored, so historical daily counts are derived values.
- Mockup fixture balances, computed metrics, simulated payroll close, `Year pack (PDF)`, and its proposed export contracts are illustrative only. They are not verified real-data behavior. Current PM data is bounded by active dated pairings and existing source data; a mockup empty state does not establish that production data is unavailable.
- Phase 4 browser audit recorded all-layout and console/network checks passing at 1280, 1440, and 320 px for Scorecard Overview and Records. It did not run the live PostgreSQL MVCC test or route-level disabled-plugin guard test; see `.devin/audits/pm-phase4-2026-12-21/round-1.md`.
- **2026-12-22 PM follow-up batch:** adds bounded direct month selection, full-month and employee XLSX workbooks, per-user close attribution, queue threshold/near/unknown states, retryable latest-note errors, and explicit scorecard export-cap wording. Focused PM frontend tests pass (74/74); TypeScript, ESLint, Prettier, table audit (0 violations/1,116 files), frontend build, Django check/migration check, Ruff, agent-doc check, and the 14-test PM workspace API class have passed. Full Vitest passed 5,203/5,203 after updating two stale assertions for the shared design-token/sidebar sweep; the latest close-attribution regression also passed. A later Graphify refresh completed. The fresh independent source review found no actionable issues. The isolated synthetic-data browser rerun passed the reported PM workflows, exports, privacy checks and 375px overflow check; evidence is in `%TEMP%/pm-e2e-sim/evidence/REPORT.md`. It did not cover a dark-mode visual pass, pixel comparison or PostgreSQL concurrency.

## 3. Phase Status Ledger

| Phase | Scope | Gates Required | Status | Evidence / Notes |
| --- | --- | --- | --- | --- |
| Phase 0 | Clean reset onto `feat/PM-INTEGRATION`, Option B backend, OrgChart R7, delete old PM/PR1 branches & worktrees | Django check/migrations/Ruff, 16 backend suites, tsc, 7 Vitest suites, ESLint, Prettier, table audit, build | `DONE` | `968d7786`, `8ec75a91`, `5245c7b8`; 237/237 backend, 104/104 frontend |
| Phase 1 | Backend PM workspace contract (`PM_MOCKUP/DESIGN.md` §14 audit + scoped read endpoints: paired LMs, team roster, team availability, LM leave history/balance, tickets/skills scope, permitted governance records with 1-on-1 privacy) + seed fixture for PM browser tests | Backend tests (allow/deny/privacy/row-ownership matrix), Ruff, `makemigrations --check`, `$full-audit` round 1, Carbon review | `DONE` | Committed `e42b97b5`; `188` tests OK (`1` PG-only MVCC skip on SQLite), Ruff/check/migrations clean, Carbon `APPROVE` (zero blocking findings); scorecard `.devin/audits/pm-phase1-2026-12-20/round-1.md` |
| Phase 2 | PM sidebar (`Management` group) + `Line Managers` home (`Waiting for your decision` queue + `Paired Line Managers` table) + `Team availability` (presets, `By Line Manager`/`By Client`, CSV, unavailable state) | Vitest, tsc, ESLint, Prettier, table audit, build, `$ui-mimic` (`run_edit.mjs` + `layout_gate.mjs` 1280/1440px + 320px), `$full-audit`, Carbon review | `DONE` | Committed `5a4c9ad1`; audit `.devin/audits/pm-phase2-2026-12-20/round-1.md`; `control-audit` cleaned up in Phase 4 |
| Phase 3 | `Line Manager Detail` (`Team`, `Leave`, `Skills` tabs, manager switcher, `LineManagerLeaveSection`, `LineManagerLeaveDrawer`, `TeamLeaveTimeline` with 4 patterns & cross-month clipping, list parity) + `EmployeeDrawer` | Vitest, tsc, ESLint, Prettier, table audit, build, `$ui-mimic`, `$full-audit` | `DONE` | Committed `5a4c9ad1`; backend privacy `36/36` + Ruff clean; Playwright `1280/1440/320px` PASS; Opus 5.5 findings fixed — scorecard `.devin/audits/pm-phase3-2026-12-21/round-1.md` |
| Phase 4 | Dedicated standalone `PM Scorecard` (as built then; meetings have since moved to `/pm/meetings`; 2 tabs: `Overview` + `Records & shared notes`, 5-control filter bar, `RecordDetailDrawer`, single context-aware export; do NOT hack `HbprWorkspacePage`) | Vitest, tsc, ESLint, Prettier, table audit, build, `$ui-mimic`, `$full-audit` | `DONE` | Committed `5a4c9ad1` (+ UI Sweeps 1–2 `3a8823ca`, Sweep 3 `139a4809`); Opus 5.5 final sign-off `APPROVE` — scorecard `.devin/audits/pm-phase4-2026-12-21/round-1.md` |

## 4. Resume Instructions (New Chat)

1. Read `AGENTS.md`, `CLAUDE.md`, `docs/workflow-invariants.md` item 103, this tracker, and `PM_MOCKUP/DESIGN.md`.
2. The PM workspace is merged to `main`; audit follow-ups are on `fix/pm-integrations`. Verify with `git branch --show-current`, `git status --short`, `git log --oneline origin/main..HEAD`.
3. Verify DB state: `py -3.14 manage.py showmigrations permissions users` (`0009`, `0033`, and `0034` `[X]`), `py -3.14 manage.py migrate --check`.
4. Postgres-only race checks (`PmLeaveConcurrencyTests`, `PmRevocationConcurrencyTests`) run in CI `backend-postgres`.
5. Never use `git add -A`, never commit to `main-local`, never push unless requested, and use `py -3.14` for all Django commands.
