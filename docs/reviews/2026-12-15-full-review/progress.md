# Progress — 2026-12-15 full review

**Plan:** Phases 0–10 are done. The run is read-only, so nothing is running or blocked inside scope.

**Outputs:**
- `docs/reviews/2026-12-15-full-review/findings.md`
- `docs/reviews/2026-12-15-full-review/plan.md`
- `docs/reviews/2026-12-15-full-review/checks.md`
- `docs/reviews/2026-12-15-full-review/progress.md`
- `docs/reviews/2026-12-15-full-review/claude-md-proposals.md`

**Decisions:**
- Used Python 3.12 + Django 6.1.4 (the CI configuration) instead of the `py -3.14` Windows instruction, because the environment is Linux.
- Ran test suites one at a time after the first full Vitest run was interrupted.
- Proposed CLAUDE.md rules in a separate file instead of editing CLAUDE.md, because the run is read-only.

**Open issues:**
- E2E and PostgreSQL checks are environment-blocked.
- Full-suite Vitest flakes (F-9-01).
- Product decisions are needed for F-1a-01, F-1a-02 and F-1d-01.

**Next action:** Hand `findings.md` to the fixing agent and follow its fix order. After the fixes, re-run the gates listed in `checks.md`, plus E2E on a machine with servers.
