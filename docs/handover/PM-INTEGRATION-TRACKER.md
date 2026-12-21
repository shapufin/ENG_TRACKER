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
- **Local DB (`db.sqlite3`) migrations:** `permissions.0009_seed_project_manager_role` `[X]`, `permissions.0010` rolled back and deleted, `users.0033_pm_line_manager_assignment` `[X]` (`1` existing pairing row preserved)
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
- **R7 (kept 2026-12-20):** Org chart shows `"PM: name"` on Line Manager nodes plus `"Project Manager"` badge; not a tree level.
- **2026-12-18 ruling (supersedes old R6):** `PM_MOCKUP/DESIGN.md` is authoritative for PM UI and permissions; PM sees paired Line Managers' team data as shown in the mockup (never wages, payroll, private 1-on-1 notes, HBPR partnership data, or employee leave reasons).
- **2026-12-20 leave visibility clarification:** While a Line Manager is currently paired, the PM may see their full leave history, including requests predating the pairing. The PM may see annual leave balances for employees on paired Line Managers' teams, read-only.
- **2026-12-21 leave-note clarification:** For a currently paired Line Manager, hide historical leave notes and rejection reasons from PM access, and hide all sick-leave notes, including pending requests.
  PM-specific queue and workspace reads apply this restriction even for mixed-role accounts; existing non-PM access remains governed by the caller's independent authority. A pending non-sick request ending today or later can retain its request note.
- **2026-12-20 Manager sync clarification:** For a meeting organized by a paired Line Manager with a Manager outside the PM's team scope, the PM may see the Manager's name and the published shared summary, read-only.
- **2026-12-20 governance clarification:** Hide team-specific meetings from the PM. The mockup's PIP `In progress` filter maps to the backend's `active` state.
- **2026-12-20 ruling:** Option B backend kept; UI rebuilt cleanly from `PM_MOCKUP/` using `$ui-mimic`; `$full-audit` runs after each implementation phase and records results under `.devin/audits/` (or linked here).
- **2026-12-20 token & delegation policy:** Use Graphify + `.devin/` context first; keep `AGENTS.md` strictly under 60 lines; delegate heavy read-only discovery to Devin SWE-2 (`swe-2-flash-medium`, `mode: plan`); implement in the main chat; review each finished phase with Gemini Carbon (`gemini-4-carbon`, `thought_level: medium`).
- **Phase 1 verification complete (`PM_MOCKUP/DESIGN.md` §14):** Scoped governance kinds, `EPR` exclusion, 1-on-1/skill-notes privacy, tickets/skills read scope, and leave history/balance visibility are implemented and Carbon-approved (see scorecard `.devin/audits/pm-phase1-2026-12-20/round-1.md`). Only live PostgreSQL MVCC test execution (CI) and frontend PDF/CSV export UX (Phase 4) remain.

## 3. Phase Status Ledger

| Phase | Scope | Gates Required | Status | Evidence / Notes |
| --- | --- | --- | --- | --- |
| Phase 0 | Clean reset onto `feat/PM-INTEGRATION`, Option B backend, OrgChart R7, delete old PM/PR1 branches & worktrees | Django check/migrations/Ruff, 16 backend suites, tsc, 7 Vitest suites, ESLint, Prettier, table audit, build | `DONE` | `968d7786`, `8ec75a91`, `5245c7b8`; 237/237 backend, 104/104 frontend |
| Phase 1 | Backend PM workspace contract (`PM_MOCKUP/DESIGN.md` §14 audit + scoped read endpoints: paired LMs, team roster, team availability, LM leave history/balance, tickets/skills scope, permitted governance records with 1-on-1 privacy) + seed fixture for PM browser tests | Backend tests (allow/deny/privacy/row-ownership matrix), Ruff, `makemigrations --check`, `$full-audit` round 1, Carbon review | `DONE` | Committed `e42b97b5`; `188` tests OK (`1` PG-only MVCC skip on SQLite), Ruff/check/migrations clean, Carbon `APPROVE` (zero blocking findings); scorecard `.devin/audits/pm-phase1-2026-12-20/round-1.md` |
| Phase 2 | PM sidebar (`Management` group) + `Line Managers` home (`Waiting for your decision` queue + `Paired Line Managers` table) + `Team availability` (presets, `By Line Manager`/`By Client`, CSV, unavailable state) | Vitest, tsc, ESLint, Prettier, table audit, build, `$ui-mimic` (`run_edit.mjs` + `layout_gate.mjs` 1280/1440px + 320px), `$full-audit`, Carbon review | `DONE` | Committed `5a4c9ad1`; audit `.devin/audits/pm-phase2-2026-12-20/round-1.md`; `control-audit` cleaned up in Phase 4 |
| Phase 3 | `Line Manager Detail` (`Team`, `Leave`, `Skills` tabs, manager switcher, `LineManagerLeaveSection`, `LineManagerLeaveDrawer`, `TeamLeaveTimeline` with 4 patterns & cross-month clipping, list parity) + `EmployeeDrawer` | Vitest, tsc, ESLint, Prettier, table audit, build, `$ui-mimic`, `$full-audit` | `DONE` | Committed `5a4c9ad1`; backend privacy `36/36` + Ruff clean; Playwright `1280/1440/320px` PASS; Opus 5.5 findings fixed — scorecard `.devin/audits/pm-phase3-2026-12-21/round-1.md` |
| Phase 4 | Dedicated standalone `PM Scorecard` (2 tabs: `Overview` + `Records & shared notes`, 5-control filter bar, `RecordDetailDrawer`, single context-aware export; do NOT hack `HbprWorkspacePage`) | Vitest, tsc, ESLint, Prettier, table audit, build, `$ui-mimic`, `$full-audit` | `DONE` | Committed `5a4c9ad1` (+ UI Sweeps 1–2 `3a8823ca`, Sweep 3 `139a4809`); Opus 5.5 final sign-off `APPROVE` — scorecard `.devin/audits/pm-phase4-2026-12-21/round-1.md` |

## 4. Resume Instructions (New Chat)

1. Read `AGENTS.md`, `CLAUDE.md`, `docs/workflow-invariants.md` item 103, this tracker, and `PM_MOCKUP/DESIGN.md`.
2. Verify repo state in PowerShell: `git branch --show-current` (`feat/PM-INTEGRATION`), `git status --short`, `git log --oneline origin/main..HEAD`.
3. Verify DB state: `py -3.14 manage.py showmigrations permissions users` (`0009` and `0033` `[X]`), `py -3.14 manage.py migrate --check`.
4. Read `.agents/skills/full-audit/SKILL.md` and `ui-mimic` `SKILL.md` before starting the next phase.
5. Phases 0–4, UI Sweeps 1–6, and the mockup parity / unified sidebars pass are committed on `feat/PM-INTEGRATION` (`c3632823`). Remaining non-blocking notes are tracked in `.devin/audits/pm-phase4-2026-12-21/round-1.md`.
6. Never use `git add -A`, never commit to `main-local`, never push unless requested, and use `py -3.14` for all Django commands.
