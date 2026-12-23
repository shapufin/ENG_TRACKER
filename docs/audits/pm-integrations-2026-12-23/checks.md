# Checks

Completion needs every row at `pass`, or reported as `fail` / `unresolved` with the reason.

| Step | Requirement | Verdict | Evidence |
| --- | --- | --- | --- |
| Audit | Phases 0-2 report saved | pass | `round-1.md`: 0 critical, 3 high, 7 medium, 5 low; 158 narrow backend tests OK |
| Comparison | All components compared | unresolved | `component-comparison.md`: 285 files; many classified from code, not seen on screen |
| Inventory | Bloat list saved | pass | `docs-cleanup.md` |
| S0 | Full baseline recorded | pass (suites) | CI run 51369520939 on 40cd9a5c: backend 6058 tests OK, Vitest 779 files passed, E2E 4/4 shards green; screenshots move to before S2 |
| S7b | Untracked junk removed | unresolved | move command denied by a permission rule; files untouched |
| S1 | A1-A3, B1-B7, C1, C5 fixed with tests | unresolved | not run |
| S2 | Tokens applied, contrast measured | unresolved | not run |
| S3 | Table headers match, actions work | unresolved | not run |
| S4 | Primitives restyled, audits pass | unresolved | not run |
| S5 | Labels and colours swept | unresolved | not run |
| S6 | Shared elements added | unresolved | not run |
| S7 | Docs slimmed, 0 dead links | unresolved | not run |
| S8 | Full suites, e2e, review, CLAUDE.md updated | unresolved | not run |
