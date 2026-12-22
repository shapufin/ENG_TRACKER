# PM integration final audit, round 1 (2026-12-22, HEAD dab39930)

Sources: backend code review (Opus), mockup-to-code matrix (SubQ Savant, larger gaps re-checked in code), live run (SWE-2, done).
Privacy: no wages, private notes, attendee notes or employee leave reasons found in the PM endpoints; scope is today's pairings.
Owner ruling 2026-12-22: a Line Manager with a PM may still approve their own leave (unchanged for now).

| ID | Sev | Finding | File |
| --- | --- | --- | --- |
| F1 | High | Share dialog says "Summary for the team member"; the PM reads it too and nothing says so | `useRecordActions.tsx:26` |
| F2 | High | Shared squad and Manager meeting notes reach neither the squad nor the Manager | `viewsets_my_records.py` |
| F3 | Med | Overtime/standby totals and exports include pending hours without a label; open months are not gated | `PmOvertimeStandbyTab.tsx`, `viewsets_pm_workspace.py` |
| F4 | Med | PM CSVs have no UTF-8 BOM, so ë/ç can break in Excel | `pmLeaveUtils.ts` `triggerCsvDownload` |
| F5 | Med | Average decision time counts decisions made by HR, a Manager or a former Line Manager | `viewsets_pm_workspace.py` `_team_sla_metrics` |
| F6 | Med | Client counts in Team availability count requests, not people | `PmTeamAvailabilityPage.tsx` |
| F7 | Med | "SLA" is a queue-size signal; the queue badge uses fixed 2/5-day cutoffs, not the engagement deadline | `viewsets_pm_workspace.py`, `PmDecisionTable.tsx` |
| F8 | Low | "Active PIPs" counts drafts awaiting approval; the Active filter does not | `viewsets_pm.py` `overview` |
| F9 | Low | Meeting form says "TL sync"/"Italy team leader"; default date uses UTC | `LogMeetingDialog.tsx` |
| G1 | Gap | Leave tab: no "Upcoming approved leave"; drawer lacks allowance, carry-over, projection, decisions | `PmLineManagerDetailPage.tsx`, `PmLineManagerLeaveDrawer.tsx` |
| G2 | Gap | Skills tab: no coverage cards, strongest/weakest, or full matrix | `PmLineManagerDetailPage.tsx` |
| G3 | Gap | Scorecard: no "Your decisions" 30d strip; table lacks decision health, queue, breaches, tickets, trend, sorting | `PmScorecardPage.tsx` |
| G4 | Gap | Overtime: no regular vs night/weekend split, not defaulted to the latest closed month | `PmOvertimeStandbyTab.tsx` |
| G5 | Gap | Employee drawer: no ticket trend, no Performance hand-off; record person is not a link | `PmEmployeeDrawer.tsx`, `PmRecordDetailDrawer.tsx` |
| G6 | Gap | Overlap details lack client coverage, seniority and pending age | `PmDecisionTable.tsx` |
| G7 | Gap | Exports: overview lacks SLA/ticket/queue columns; vacations lacks month/balance; records capped at 2,000 | `pmScorecardService.ts`, `pmLeaveUtils.ts` |

Not gaps: hidden rejection reasons (ruling 2026-12-21), EPR, wages, "Year pack (PDF)" (the mockup itself shows it as unavailable), "Simulate finalization" (mock only).

Live run: backend 5,981 tests, 1 failure (`test_user_throttle_rate_and_retry_after_header_exposed`: `settings_e2e` clears throttle rates; passes under default settings); vitest 5,208/5,208; build and tsc pass. All exports matched API/DB rows, payload scan clean, employee/Line Manager/HR/admin refused with 403, unpaired id 404, stale approve 409.
Not run: PostgreSQL concurrency (no local server), pixel comparison, 320 px, dark mode on the detail page.
