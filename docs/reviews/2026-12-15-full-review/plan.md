# Review plan — 2026-12-15 full review (read-only)

**Task:** Phased, read-only review of ENG_TRACKER. Start with the latest pulled commits (#421–#423), then cover the whole app.
**Output:** `docs/reviews/2026-12-15-full-review/` (`findings.md`, `plan.md`, `checks.md`, `progress.md`, `claude-md-proposals.md`)
**Scope:** read the source and run the gates. Write only this folder. No commit or push.
**Limit:** one session. Test suites run one at a time.
**Approval:** the user's message "do the review here" approved this plan.

| Phase | Step | Reads | Output | Check | Parallel |
|---|---|---|---|---|---|
| 0 | Baseline gates | `.github/workflows/ci.yml`, requirements, `package.json` | gate results | each CI gate exits 0 | backend ∥ frontend static |
| 1a | #421 Skills progression | `plugins/skills/{viewsets,serializers,services/*,migrations/0009-0010}`, `docs/skill-matrix-progression-plan.md` | findings F-1a-* | permissions match plan §7; migrations additive | ∥ 1b, 1c |
| 1b | #422 TL scorecard readiness | `frontend/src/plugins/tlScorecardRoute.tsx`, `TLScorecardPage.tsx`, `skills/components/*Readiness*` | F-1b-* | panel gated; 403 hidden | ∥ |
| 1c | Tech deletion guard | `apps/users/services/tech_deletion.py`, `apps/users/viewsets.py` | F-1c-* | signed confirm, 409, admin-only, tests exist | ∥ |
| 1d | #423 CI fix | `plugins/ticket_kpi/viewsets.py`, changed tests | F-1d-* | clock pinning is legitimate; helper is consistent | ∥ |
| 2–6 | Domain spot checks (payroll, overtime/standby, leave, notifications, imports) | `CLAUDE.md` Hot Invariants, `docs/workflow-invariants.md` | F-x | fail-closed imports, monthly lock, SEC-09 | ∥ |
| 7 | Frontend invariants (item 38, 52, motion, tables, dialogs) | `frontend/src/**` | F-7-* | grep plus a read of every hit | — |
| 8 | Security | `config/settings*`, `AllowAny`, CSV, raw SQL | F-8-* | no fail-open, no unguarded public endpoint | — |
| 9 | Test health | full Vitest, backend suite, date literals | F-9-* | suites green; flakes isolated | sequential |
| 10 | Synthesis and backlog cross-check | `docs/backlog.md`, README | F-10-*, deliverables | every finding has evidence | — |
