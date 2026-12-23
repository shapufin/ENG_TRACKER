# Docs & root-file cleanup inventory — fix/pm-integrations, 2026-12-23

Read-only survey. Tree was clean; only this file is new. Sizes from `stat`/`ls`.
Method: `git ls-files`, `git check-ignore`, `git grep` for every candidate path
across code, tests, CI, Dockerfile, docker-compose, package files and docs.

## A. Tracked root files

| File | Size | Action | Evidence |
|---|---|---|---|
| AGENTS.md | 3.8 KB | keep, slim | Devin entry point; overlaps CLAUDE.md (see §D) |
| CLAUDE.md | 39.8 KB | keep, slim | Router + invariants; see §D dead links |
| DESIGN.md | 58.7 KB | keep | Tracked design source of truth (AGENTS.md); `Design System.md` already merged into it (DESIGN.md:360) |
| NEW_DESIGN.md | 14.9 KB | delete or archive | Self-declared "proposal, not an active design contract"; zero inbound refs (`git grep NEW_DESIGN` → none) |
| README.md | 21.6 KB | keep | Referenced by CLAUDE.md router (deploy row), production-runbook checks |
| refactor.md | 16.3 KB | delete with handoff | Only ref: `docs/CALENDAR-REFACTOR-AI-HANDOFF.md`; completed team-overview refactor plan |
| Dockerfile, docker-compose.yml, manage.py, pyproject.toml, requirements*.txt | — | keep | Build/deploy |
| .env.example, .gitignore, .dockerignore, .gitattributes, .gitleaks.toml, .graphifyignore, .fallowrc.json, .claudeignore | — | keep | Tooling config; `.gitignore`/`.dockerignore` entries asserted by `config/test_deployment.py:522-527` |
| package-lock.json (root) | 5.6 KB | delete | Orphaned: no root `package.json` exists; lock covers only stray clsx/fast-equals |
| skills-lock.json, opencode.json | 2.5 KB | keep | opencode agent config |
| frontend/README.md | Vite boilerplate | delete | Default template text, no project content, zero refs |
| scripts/test.ps1 | test runner | keep or delete | Only self-references; useful helper, low risk either way |
| scorecard/ (103 files) | ~229 MB | keep (flag) | AI Studio prototype; `docs/handover/PM-INTEGRATION-TRACKER.md:42` explicitly lists it "kept untouched". Biggest size win if owner reconsiders — confirm first |
| docs/ (56 files, ~1.3 MB) | — | see below | |

## B. Untracked / ignored clutter at repo root — all safe to delete except noted

Already covered by `.gitignore`/`.git/info/exclude`; none are referenced by code.

| Item | Size | Action | Evidence |
|---|---|---|---|
| `db.sqlite3.bak`, `db.sqlite3.before-orphan-cleanup-2026-12-23.bak` | ~29 MB | delete | `*.bak` ignored; superseded backups |
| `clients.csv`, `overtime_logs.csv` | ~191 KB | delete | `*.csv` ignored; only string matches are a download filename (`apps/overtime/viewsets.py:677`) and a test fixture name (`plugins/data_import/test_review_fixes.py:210`) — the files themselves are unreferenced |
| `Backup_download model.xlsx`, `Backup_needed.xlsx`, `NS Skill Matrix C&I - System Admin Updated 1.xlsx` | ~330 KB | delete | `*.xlsx` ignored; zero refs |
| `export_skills_plugin.py` | 11 KB | delete | Ignored; only appears inside ignore-pattern assertions (`config/test_deployment.py:524`, `.gitignore`, `.dockerignore`) — deleting the file does not break the test |
| `Design System.md` | 0.6 KB | delete | Ignored stub; DESIGN.md:360 says it was merged into DESIGN.md |
| `.devin-tmp-backend2.log` | 38 KB | delete | `*.log` ignored |
| `nul` (51 B), `%TEMP%` (dir), `:TEMP` (dir) | tiny | delete | Windows redirect accidents; `nul`/`/nul` in `.git/info/exclude`; dirs are empty junk |
| `db.sqlite3`, `db.e2e.sqlite3`, `media/`, `var/`, `logs/`, `migration/`, `design-audit/`, `graphify-out/` | — | keep | Live dev DBs, e2e DB (`config/settings_e2e.py`, CLAUDE.md e2e rules), media, and the graphify graph the workflow depends on |
| `.vapid_keys.json` | 167 B | keep | Dev VAPID keys used by `plugins/notifications/vapid_utils.py`; gitignored correctly |
| `PM_MOCKUP/` | dir | keep on disk | Read-only PM spec; referenced by `apps/users/viewsets_pm_workspace.py`, `plugins/tl_scorecard/viewsets_pm.py`, `frontend/scripts/visual-route-manifest.mjs`, workflow-invariants item 103, PM tracker. In `.git/info/exclude` |

## C. docs/ candidates

Keep (router- or code-referenced): workflow-invariants.md, payroll.md,
hbpr-and-scorecard.md, engagement-metrics.md, team-lifecycle.md,
mobile-redesign.md, table-header-contract.md, ui-control-kit.md,
ui-parity-workflow.md, site-backup-and-restore.md, agent-process-hygiene.md,
ci-playwright-sharding.md, calendar-hub-workflow-and-contracts.md,
role-movement-checklist.md, line-manager-kpi-measurement.md,
skill-matrix-progression-plan.md, backlog.md (linked from production-runbook
and the 2026-12-15 review), deploy/*, handover/PM-INTEGRATION-TRACKER.md,
handover/2026-12-20-pm-phase2-resume.md, superpowers/UPGRADE-JOURNAL.md,
superpowers/specs+plans (history; see dead-link note below),
archive/CLAUDE-invariants-full.md (verbatim store cited by CLAUDE.md:127).

| Candidate | Action | Evidence |
|---|---|---|
| docs/reviews/2026-12-15-full-review/ (6 files, ~50 KB) | delete or move to archive | Completed one-off review; nothing references it except itself |
| docs/handover/NEXT-SESSION.md | delete or rewrite | Stale: describes PR #380 / `fix/team-overview-density` (2026-12-01); current branch is fix/pm-integrations |
| docs/CALENDAR-REFACTOR-AI-HANDOFF.md + root refactor.md | delete together | Completed refactor; sole cross-ref is each other |
| docs/ticket-kpi-review-and-layout-fix.md, docs/scorecard-records-refactor.md, docs/leave-requests-mockup-design.md | delete or archive | Zero inbound refs outside themselves |
| docs/superpowers/plans/* & specs/* (~20 files) | keep or consolidate under docs/archive | Many are already dead-link targets from workflow-invariants.md; they are historical record — archive, don't delete |

## D. CLAUDE.md / AGENTS.md

CLAUDE.md (222 lines) structure: header+router pointer (1-7), Universal Safety
(9-17), YAGNI ladder (19-29), Terminal Hygiene (31-37), Quick Start (39-41),
Task Router table (43-123), Hot Invariants (125-181), Skill Triggers (183-190),
Verification Commands (192-212), graphify (214-222).

Can become one-line pointers (content already lives in tracked docs):
- Hot Invariants bullets that are pure summaries of `docs/workflow-invariants.md`
  items — e.g. lines 134, 141-142, 152, 156-160, 166-168, 173-180. Line 127
  already says full details live there; the bullets could shrink to the
  invariant name + item number.
- E2E rules + standing simulation gates (208-210) → workflow-invariants.md.
- graphify section (214-222) → could move to AGENTS.md §graphify or a tracked doc;
  currently duplicated in spirit with AGENTS.md.

Must stay: Universal Safety, YAGNI ladder, Terminal Hygiene, Quick Start,
Task Router (mirrors gitignored `.devin/rules/CONTEXT.md` — keep both in sync or
make CLAUDE.md the tracked copy), Skill Triggers, Verification Commands,
py-3.14 note (212).

AGENTS.md (3.8 KB): "Sources of truth", git safety, backend/frontend verify
commands, Windows/PowerShell, graphify, delegation. Duplicates CLAUDE.md's
py-3.14 rule, graphify rules, and verification commands. Slim option: keep git
safety + verify commands + delegation, replace duplicated prose with pointers
to CLAUDE.md sections.

Dead links found (verified missing on disk and untracked):
- CLAUDE.md:63 → `docs/handover/2026-11-13-line-manager-owner-rule.md`
- CLAUDE.md:68 → `docs/superpowers/plans/2026-10-13-leave-carryover-and-holidays.md`
- CLAUDE.md:71 → `docs/superpowers/plans/2026-10-26-year-close-snapshot.md`
- CLAUDE.md:143 → `docs/superpowers/plans/2026-10-10-admin-visual-refinement.md`
- CLAUDE.md:53 → `usage_graph.mjs` — exists only under `.devin/skills/`,
  `.agents/skills/`, `.claude/skills/ui-style-graph/scripts/`; path as written is dead
- workflow-invariants.md: ~20 dead `docs/superpowers/plans/2026-10/11-*` and
  `docs/audits/*` / `docs/reviews/2026-10-31-*` targets (full list available;
  many plans were never committed or were deleted)

Fix: retarget to the surviving `specs/` design docs where one exists, or drop
the parenthetical.
