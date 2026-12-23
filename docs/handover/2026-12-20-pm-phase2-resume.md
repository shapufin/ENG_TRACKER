# PM Phase 2: resume here (2026-12-20)

Start a NEW chat and read only this file. Do not reopen the old thread.

## State
- Branch `feat/PM-INTEGRATION`. Phase 2 frontend is UNCOMMITTED. Nothing pushed.
- Fixed after review: overlap load failure showed "0 overlaps"; 409 conflict read `error` instead of `detail`;
  PM with Control Room access could not open PM pages.
- Verified on current code: vitest 5136/5136, tsc, build, eslint (PM pages, permissions, login), table-header and surface audits.
- Browser: 7 checks passed before the fixes. Re-check: overlap-unavailable PASS, PM+Control Room PASS,
  stale-reject FAIL (backend sends `error`, code read only `detail`). Fixed afterwards in `PmDecisionTable.tsx`;
  unit tests cover both shapes, NOT re-clicked in the browser. Full vitest and build not rerun after this last fix.

## Left to do
1. Browser re-check of the stale-reject 409 only (row must disappear), then full vitest + build.
2. `full-audit` + Gemini Carbon review, then mark Phase 2 in `PM-INTEGRATION-TRACKER.md` section 3.
3. Commit only when asked.

## Lower priority (not fixed)
- PM who is also TL: team/leave counts not refreshed after a PM decision.
- "Away today": filter counts the Line Manager, column and badge count team members.
- Hand-built search/filter controls instead of the shared control kit (control-audit warns 11; not checked if PM).
- Duplicated landing logic and query keys; unused code in `pmWorkspaceService.ts`.
- Sidebar badge aria-label says "pending approvals" for the away count.
- cr_admin + PM still cannot reach PM pages (needs owner ruling).

## Keep costs low
Delegate heavy work to free models (Devin `swe-2-flash-medium`, OpenCode `subq-savant-1.4-free`), ask for 30 lines or fewer.
Backend tests were not run (no backend change in this round).
