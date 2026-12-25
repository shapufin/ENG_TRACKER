# Audit Round 1: LM Meetings, PM Workspace, and LM-PM-HBPR Integration

Date: 2026-12-25
Branch: `audit/lm-pm-hbpr-2026-12-25` (base `origin/main` `ffa35c86`, `docs/handover` `86ac3e3b`)
References: `PM_MOCKUp-UPDATED/`, `docs/lm-meetings.md`, `DESIGN.md`, `docs/handover/PM-INTEGRATION-TRACKER.md`

## Round 1 vs Round 2 Scorecard

| Metric | Round 1 Baseline | Round 2 After Fixes | Status |
| --- | --- | --- | --- |
| CRITICAL findings | 0 | 0 | PASS |
| HIGH findings | 0 | 0 | PASS |
| MEDIUM findings | 4 | 1 deferred (`MeetingsTab` pagination) | PASS |
| LOW findings | 9 | 2 deferred (guest remove, `tl_sync` template) | PASS |
| `manage.py test --parallel 4` | 6309 run, 15 failed (`test_sla_evidence`) | 6310 run, 5 skipped, 0 failed | PASS |
| `manage.py check` / `makemigrations --check` / Ruff | 0 / 0 / 0 | 0 / 0 / 0 | PASS |
| `tsc -b --noEmit` / `npm run build` | 0 / 0 | 0 / 0 (`4.62s` after `94685e24`) | PASS |
| `surface-audit` / `control-audit` / `modal-audit` / `table-header-audit` | 0 / 0 / PASS / 0 | 0 (1168) / 0 (786) / PASS / 0 (1182) | PASS |
| Vitest (`npx vitest run`) | 801/801 files, 5582/5582 tests | 802/802 files, 5591/5591 tests | PASS |
| `lint_hardcodes.py` (`min-w-[180px]`) | 1 real hit (`PmLineManagerDetailPage.tsx:229`) | 0 real hits (`min-w-44`) | PASS |
| Live Chromium (`e2e_pm`, `e2e_hbpr`, `e2e_employee_c`) | Focus loss, clipped search, 280px overflow, duplicate badge | 0 errors, 0 overflows, focus & layout clean | PASS |

## Commits & Fixes Applied

- `96389a8d` `fix(pm,tl_scorecard): throttle PM hours workbook export and expose attendee status`
  - A1 (`C4`): `apps/users/viewsets_pm_workspace.py` sets `throttle_scope = 'export'` only for `?export=` on `line_manager_overtime_standby`. Red test verified `200 != 429` before fix; green in `test_pm_workspace_api`.
  - A2: `plugins/tl_scorecard/serializers.py` adds `attended` and `absence_reason` (never `notes`) to `MeetingAttendeeSerializer`. Note: `test_meeting_template_models.py` was verified post-edit; it was not observed red standalone before editing due to a class-name typo in the initial red-run command.
- `787431cd` `test(ticket_kpi): allow holiday lookup DB access in SLA evidence tests`
  - A3: `plugins/ticket_kpi/test_sla_evidence.py` declares `databases = {'default'}` on 4 `SimpleTestCase` classes querying `PublicHoliday`. Red run verified before fix; 15/15 now pass.
- `e10098cd` `fix(ui,pm,tl_scorecard): restore dialog focus, refresh meeting schedules, and polish workspace parity`
  - B1: Lifted `useDialogFocus` to `frontend/src/hooks/useDialogFocus.ts` (re-exported by `tl_scorecard`); restored focus on `PmRecordDetailDrawer`, `SharedOneOnOnes`, and `LeaderEprNotes` (`DialogTrigger asChild`); replaced `SharedOneOnOnes` plain empty text with shared `<EmptyState>`.
  - B2 (`N2`, `N3`): `refreshScorecard` returns `Promise.all(...)`; `useRecordActions` invalidates `meeting-plans` and `team-members` on `meetings` mutations.
  - B3: `recordDetails.tsx` renders `Present` / `Absent` (+ general reason from `ABSENCE_REASONS`) while omitting status badges for legacy `attended == null`.
  - B4 (`C2`, `C3`): `usePmSidebarBadges` filters `!row.is_line_manager`; `PmEmployeeTicketsTab` keeps the performance link visible when the 30d source errors (still hidden when scope succeeds without the member), links to the selected period, and passes `returnTo` validated to `/pm/` (excluding `//`) in `TicketKPIDashboardPage`.
  - B5: `PmScorecardRecords` uses `Shared` / `Not shared` on `kind === "meeting"` rows; `PmLineManagerDetailPage` uses `min-w-44` and `sm:w-72`; `PmWorkspaceHeader` wraps cleanly at `280px`; `HbprWorkspaceHeader` drops `-mx-1 px-1` from `ScrollFadeX`; `MyRecordsPage` widens to `max-w-4xl`.
  - All 9 Batch B Vitest regression tests were observed red before editing and pass after (`244/244` targeted, `5591/5591` full).
- `94685e24` `fix(pm): widen scorecard records search field to fit full placeholder`
  - Widened `PmScorecardRecords.tsx:178` from `sm:w-80` (`246px` vs `247px` text) to `sm:w-96` (`310px` vs `247px`), re-verified in Chromium, ESLint, Prettier, `tsc`, `PmScorecardPage.test.tsx` (34/34), and `npm run build`.

## Live Chromium Before/After

- `PmRecordDetailDrawer` Escape focus: `BODY` -> `BUTTON:View` (`e2e_pm`, `/pm/scorecard?tab=records`).
- `PmScorecardRecords` placeholder: clipped (`247 > 246`) -> fits (`247 <= 310`), unshared Manager meetings render `Not shared`.
- `PmLineManagerDetailPage` placeholder: clipped -> fits (`203 <= 214`).
- `280px` container checks: `PmLineManagersPage` (`323 > 280` -> `0` overflow), `PmTeamAvailabilityPage` (`329 > 280` -> `0` overflow), `HbprWorkspacePage` `space-y-6` (`252 > 248`, `1136 > 1132` -> `0` overflow).
- `SharedOneOnOnes`: plain bordered sentence -> shared `<EmptyState>` (`"No shared 1-on-1s yet"`).
- `MyRecordsPage`: `"Milestones completed"` wraps 2 lines -> 1 line (`height: 16`, `lines: 1`).
- Console/page/5xx errors: 0 across all 3 verified roles in light and dark modes; no privacy leaks observed.

## Disproved / Intentional Rulings (Not Bugs)

- `LiveMeetingViewSet` returns `404` (not `403`) on `confidential/` to staff/superusers: intentional anti-existence-oracle scoping (`403` guards the PDF `minutes_audience()` door).
- `PmRecordDetailDrawer` omits mockup private-note exclusion notice and Copy button: intentional per owner rulings (`docs/lm-meetings.md:104,157`).
- Open OT/standby months display as `Provisional`: intentional per 2026-12-22(c) ruling.
- Unified `MeetingMinutes` `<dl>` layout kept across PM, HBPR, Employee, and PDF views (mockup 5-column KPI strip intentionally not copied).
- `Topic` label in `TeamFields.tsx` kept (`frontend/e2e/live-meetings.spec.ts:312,1108` pins exact group name).
- `lint_native_select.py` (Radix `<Select` false positives + test mocks) and `check_no_emoji.py` (`meetingBullets.test.ts:34` UTF-16 test + em/en-dashes) had 0 UI emoji and 0 production native `<select>`.
- `N4` (`docs/workflow-invariants.md:300`) was already resolved before Round 1.

## Deferred Backlog & Environment Notes

- `MeetingsTab.tsx` server pagination (MEDIUM, deferred from this round).
- Phase 6 `tl_sync` Manager meeting live template (awaits owner design, `docs/lm-meetings.md:303-309`).
- `AttendanceField.tsx` guest removal button (LOW, deferred).
- `lint_hardcodes.py` regex reports `1s` on the plural text `"1-on-1s"` (false positive, untouched).
- Environment: `Get-NetTCPConnection`, `Get-CimInstance`, and `wmic` hang on this host (use `netstat -ano -p tcp` and `Get-Process`). Earlier `task-573` cancellation left 4 `chrome-headless-shell` processes reported by `proc-report.mjs` (not killed by image name).

## NOT RUN

NOT RUN: Live PostgreSQL MVCC row-lock concurrency test, real Gotenberg PDF container, Safari/Firefox, screen-reader AT walkthrough, automated axe-core scan, computed hover/focus-ring contrast ratios, and live Vite run of `PM_MOCKUp-UPDATED` (compared via specs/source). Full `npx vitest run` was not re-run after the single-class `sm:w-80` -> `sm:w-96` commit `94685e24` (targeted `PmScorecardPage.test.tsx` 34/34, `tsc`, ESLint, Prettier, build, and Chromium re-verification were run).
