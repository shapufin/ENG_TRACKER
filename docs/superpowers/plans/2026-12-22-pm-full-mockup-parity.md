# PM Full Mockup Parity Implementation Plan

> **Superseded 2026-12-29:** the note-only squad rule below is no longer current; see [docs/lm-meetings.md](../../lm-meetings.md). Kept as implementation history.

> For agentic workers: use superpowers:executing-plans. One phase = one tested local commit on `feat/PM-INTEGRATION`; never push.

**Goal:** every PM view, number and export in `PM_MOCKUP/DESIGN.md` works on real data, and meeting notes reach the people they are for.
**Architecture:** each plugin serves its own PM numbers through a read-only endpoint bounded by `get_pm_scope`; the PM pages combine them in the browser. A disabled plugin or missing data shows "Unavailable", never 0. No plugin imports another; core imports none.
**Spec:** `PM_MOCKUP/DESIGN.md`; findings `docs/audits/pm-final-2026-12-22/round-1.md`; rulings `docs/handover/PM-INTEGRATION-TRACKER.md` section 2. Senior plan review (Gemini Carbon, 2026-12-22) is folded in.
**Constraints:** no wages, private notes, employee leave reasons or historical/sick notes; Line Manager self-approval unchanged; labels "Manager"/"Line Manager"; dates in Europe/Tirane; shared UI kit; no new packages. New `plugins/*/viewsets_pm.py` use `PluginEnabledMixin` (not `PluginPermissionMixin`) and are added to `WIDENED_ROUTES`/`WIDENED_EXTRA` in `test_row_ownership_matrix.py`.
**Review focus:** former leader's decisions; plugin disabled at runtime (403, UI "Unavailable"); person with two clients; month with only pending rows; unpaired id 404.

- [x] **P1 Correct the numbers (F3-F6, F8).** Approved and pending hours apart on screen, CSV and workbook; open months marked Provisional with a `-provisional` file name (senior: a late joiner reopens closed months, so the mockup's gate would hide history); decision time = own decisions only; people per client; awaiting PIPs counted apart; CSV BOM.
- [x] **P2 SLA backend (F7, G3).** New `plugins/engagement/viewsets_pm.py` + test, `urls.py`.
  Per Line Manager, rolling 30 days: leave, overtime and standby on-time %, breaches, waiting, oldest, 14-day trend, due date per pending item. PM's own decisions: open, oldest, breaches, decided, on-time %, breach at 3 working days.
  `sla.deadline_for` for Line Managers; owner rule for overtime/standby only, leave has none; fall back to `created_at` when `submitted_at` is null. Tests: on time, late, pending past deadline, moved employee, null timestamp, no decisions gives null, constant query count, waiting equals the workspace count.
- [x] **P3 Tickets and hours split backend (G4, G5).** New `plugins/ticket_kpi/viewsets_pm.py`, `plugins/payroll/viewsets_pm.py`, `urls.py`, tests.
  Tickets: resolved and SLA breaches over 30 days, daily series per employee; a month without an import is null, closed tickets without a timestamp are counted and reported apart. Hours: day / evening / night / weekend-holiday from the month's banded rules, same period filter and owner rule as the workspace; no banded rules or calendar = unavailable; hours only.
  Tests: roles 403/404, no money key in the payload, cross-midnight, Saturday is a weekday, 'category' rule set, unimported month, split total equals the workspace total.
- [x] **P4 Scorecard page (G3, G5).** Split `PmScorecardPage.tsx` into `PmScorecardOverview.tsx` and `PmScorecardRecords.tsx`; `PmRecordDetailDrawer.tsx`.
  "Your decisions" strip, sortable table (decision health, waiting, breaches, tickets, trend, records), "Reset status only", person opens the employee drawer.
- [x] **P5 Leave (G1, G6).** `PmLineManagerDetailPage.tsx`, `PmLineManagerLeaveDrawer.tsx`, `PmDecisionTable.tsx`, new `PmLeaveBalanceHero.tsx`.
  Upcoming approved leave, balance hero with allowance, carry-over and projection, decisions inside the drawer, vacations list with days and balance, client coverage and seniority in overlaps, real due status.
- [x] **P6 Skills, overtime and employee drawer (G2, G4, G5).** New `PmSkillsTab.tsx`, `PmOvertimeStandbyTab.tsx`, `PmEmployeeDrawer.tsx`.
  Coverage cards from the most-rated skills, Summary/Full matrix; latest closed month by default; hours split; ticket trend and Performance link.
- [x] **P7 Meeting notes for the PM (F1, F2, F9).** `models.py` + migration (`Meeting.pm_note`), `serializers.py`, `viewsets/records.py`, `signals.py`, `viewsets_my_records.py`, `viewsets_pm.py`, `LogMeetingDialog.tsx`, `useRecordActions.tsx`, `MyRecordsPage.tsx`.
  "Note for your Project Manager" is shared on save, shown and accepted only while a PM is paired. The PM sees a squad meeting only when it has a PM note, and never its summary; 1-on-1 and Manager meetings show the shared summary plus the note. Squad summaries reach the squad of that leader (leader link, not `Meeting.team` alone), Manager summaries reach the Manager; dialogs name the readers.
  `pm_note` is blank for everyone but organizer, staff and the paired PM: HBPR, attendees, CSV, `?q=` (`private_search_fields`), evidence and year packs, year-close archives, audit values. A note-only edit sends no HBPR alert. Test each of these, plus ended pairing.
- [x] **P8 Exports (G7).** Server-side records workbook in `viewsets_pm.py` with `throttle_scope="export"` and a stated row ceiling; overview CSV merged in the browser with SLA, ticket and queue columns; mockup columns for decisions, availability and vacations; CSV and Excel per employee. Tests: totals and row counts equal source rows, CSV equals workbook.
- [x] **P9 Recurring squad and Manager meetings.** New plan model + migration, `meeting_plans.py`, Line Manager scorecard UI; reuse `core/utils/cadence.py`.
  Next due, log or skip with a reason, reminders to active teams/Managers only. Skips do not change the KPI target. Add the plan to `HOUSEKEEPING_MODELS` (skips stay out), guard signals with `raw`, pass `BackupCoverageGuardTests`.
- [x] **P10 Final gate.** Result: `docs/audits/pm-final-2026-12-22/round-2.md`. Full suites, build, UI audits, live click-through beside the mockup at 1440 and 390 px in light and dark, export totals against the database, fresh senior review, audit round 2, tracker and item 103.
