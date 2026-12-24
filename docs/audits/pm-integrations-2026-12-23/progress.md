# Progress

- **State (2026-12-24):** all steps done and committed locally on `fix/pm-integrations`; nothing pushed. See `checks.md` for the unresolved rows.
- **Security fix:** peer edit/delete of leave is PR #435 (checks green, not merged).
- **Owner rulings:** keep the border contrast floor; dark mode cobalt; PM and calendar colleagues see "Leave" only; a PM inferring type from day counts is accepted; hide promotion decision note from PM; keep `scorecard/`; local commits; review by Opus 5.6 medium.
- **Owner rulings (2026-12-24, all yes):** export leave reasons redacted for non-staff grant holders (A-05, now applied; `a05-export-redaction.patch` is the old saved copy); calendar colleagues see no standby notes; colleagues see no rejected or cancelled leave. Built test-first; 433 tests in standby, leave and analytics pass.
- **Lessons:** run the whole `vitest` after changing shared components or table classes (S3 and S4 left stale assertions in folders they did not run).
- **Blockers:** Windows WMI hung (use the `sitecustomize.py` shim); junk-file move denied; disk under 40 GiB free.
- **Shared checkout:** the LM meetings session works here too; commit by path after checking the branch.
- **Next action:** review, then push, open the PR and merge (approved 2026-12-24). Reusable template: `docs/harness-template.md`.
- **Resume:** read CLAUDE.md, `plan.md`, this file.
