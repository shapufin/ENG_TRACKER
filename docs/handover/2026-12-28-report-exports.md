# Report exports, 28 December 2026

Follows `2026-12-25-state.md`. PRs #451 to #453 are merged; #454 is open.

## What changed

- HR Reports and Team Overview share one export menu,
  `frontend/src/components/reports/ReportExportMenu.tsx`: work date, payroll
  period, pending, leave and PDF. The page no longer stays unclickable after an
  export. The old Team Overview export is deleted.
- Team Overview sends `team_only=true`: the Line Manager's team, plus overtime
  and standby they decided (invariant 82). Staff and superusers are not narrowed.
- Report balances follow the same people scope as the rows, and the overtime
  comparison with the previous period now has a value (invariant 46).
- A cancelled export no longer closes the dialog opened after it.
- A person in two picked teams is counted once; the leave-log PDF masks like the
  leave list (invariants 46, 54).
- The grouped Excel export no longer queries once per Manager, and the HR PDF
  has no Team column under Top Managers.

## Checking it

`frontend/e2e/report-export.spec.ts` and `e2e/dashboard-menu-dialogs.spec.ts`.
Start from a fresh e2e database (`workflow-invariants.md`, "E2E rules").
