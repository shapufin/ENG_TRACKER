# Checks

Completion needs every row at `pass`, or reported as `fail` / `unresolved` with the reason.

| Step | Requirement | Verdict | Evidence |
| --- | --- | --- | --- |
| Audit | Phases 0-2 report saved | pass | `round-1.md`: 0 critical, 3 high, 7 medium, 5 low; 158 narrow backend tests OK |
| Comparison | All components compared | unresolved | `component-comparison.md`: 285 files; many classified from code, not seen on screen |
| Inventory | Bloat list saved | pass | `docs-cleanup.md` |
| S0 | Full baseline recorded | pass (suites) | CI run 51369520939 on 40cd9a5c: backend 6058 tests OK, Vitest 779 files passed, E2E 4/4 shards green; screenshots move to before S2 |
| S7b | Untracked junk removed | unresolved | move command denied by a permission rule; files untouched |
| S1 | A1-A3, B1-B7, C1, C5 fixed with tests | pass | `72a79ca9`, `deff16ce`; 281 backend and 437 frontend targeted tests; PM screens clicked at 1440/393; Opus review approved |
| S2 | Tokens applied, contrast measured | pass | `dcc80809`; theme tests; tint contrast and print shadows rechecked by the final Opus review |
| S3 | Table headers match, actions work | pass | `625d9c2f`; header audit 0; Overtime, Team, Admin Users, PM tables clicked; Opus review approved |
| Privacy | Colleagues see only "Leave" | pass | `7ab034fb`; 1738 backend tests; clicked as colleague and Line Manager; Opus review approved |
| S4 | Primitives restyled, audits pass | pass | `849b3826`, `1abfeb19`, `bf385429`; control, modal, header audits pass; surface audit 1 warning (`calendarSidebarUtils.ts`); vitest 1379 (components, theme, team), 9 files of last fixes 50; review findings fixed and clicked |
| S5 | Labels and colours swept | pass | `eecb27d5`, `0f41425c`, `ad0f37be`; audits pass; calendar clicked dark and light; Opus review findings fixed. Left below 4.5: dark holiday title 4.45, bell count 4.38, Admin Users Delete 3.99 |
| S6 | Shared elements added | pass | `d6ba49a0`; four shared elements; clicked 1440/393; final Opus review approved |
| S7 | Docs slimmed, 0 dead links | pass | `afb8c406`, `f20a3d2c`; CLAUDE.md 39.8 to 15.5 KB at the trim; 7 link-check hits that are not real links |
| S8 | Full suites, e2e, review, CLAUDE.md updated | unresolved | Backend 6076 OK (5 skipped); Vitest 787 files / 5368 passed; tsc, eslint, prettier, ruff, audits, build pass; final review APPROVE; e2e 371 passed, 2 failed, 17 skipped: one old-look assertion fixed and rerun alone, one phone spec collides on a random date and passes alone. PWA and PDF Playwright configs not run; reject hover and status dot fixes have no contrast test |
