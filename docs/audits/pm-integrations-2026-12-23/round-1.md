# PM integration audit, round 1 (2026-12-23, HEAD 40cd9a5c, branch fix/pm-integrations)

Phases 0-2 only: no source edits, no fixes. Compared with `PM_MOCKUP/DESIGN.md` and the owner rulings in `docs/handover/PM-INTEGRATION-TRACKER.md` section 2.
**Preflight:** tree clean. trace MCP not connected, so graphify and direct reads were used. Full test baseline: run by the parent.

## Scope and risk ranking
1. **Deepest:** PM leave decisions, pairing scope and privacy, overtime/standby read-only rule, SLA figures, exports.
2. **Middle:** PM pages (Line Managers, detail and drawers, Team availability, Scorecard, Leave queue), PM Assignments, `create_year`.
3. **Light:** shared shell (sidebar, badges, routing), passkey dialog fix (#434; diff read only).

## Findings
"Verified" = shown in code; "probe" = also reproduced by a throwaway backend test outside the repo. Paths: `pm/` = `frontend/src/pages/pm/`.

| ID | Page | Issue | Type | Sev | Fix sketch | File:line | State |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | Line Managers, detail SLA card, both overview CSVs | "SLA status" is a queue count (over 5 = Breached), not the engagement deadline the 2026-12-22 ruling (d) requires. Same data, opposite verdicts: one overdue leave = "Healthy" while the scorecard says 0% on time; six fresh overtime requests = "Breached" with 0 real breaches. F7 of the 2026-12-22 audit was only fixed on the scorecard | Data | HIGH | Take status, filter, chart labels and CSV from `/engagement/pm/sla/`; name the count "Queue"; no engagement data = "Unavailable" | `apps/users/viewsets_pm_workspace.py:286-292`, `pm/PmLineManagersPage.tsx:32-60`, `pm/PmSlaChartCard.tsx:23,59-79`, `frontend/src/lib/pmLeaveUtils.ts:217-225` | Verified + probe |
| A2 | Team availability (desktop) | "View" on a leave row opens the drawer on the current month, not the leave's month. With the default 14-day range, a January leave shows "No recorded leave this month". The name link passes the month, "View" does not | UI | HIGH | Pass `initialLeaveMonth` as `renderPerson` does; share one helper | `pm/PmTeamAvailabilityPage.tsx:717-726` vs `:335-343` | Verified |
| A3 | Team availability (below 768 px) | Cards list only leave entries. A team with nobody away is an empty card with no message, because `hasAnyRow` counts working members that only the desktop table draws | UI | HIGH | Draw working members as cards too | `pm/PmTeamAvailabilityPage.tsx:557,611,805-829` | Verified in code, unverified-visual |
| B1 | Team availability | A Line Manager's own pending leave reads "Pending LM · not confirmed" (screen, count, CSV), though the PM decides it | Data | MED | Label by `is_line_manager`: "Pending your decision" | `frontend/src/lib/pmLeaveUtils.ts:167,178`, `pm/PmTeamAvailabilityPage.tsx:81-85,588` | Verified |
| B2 | Detail, Leave tab | Overlaps use the month shown in the team calendar, so a request in another month says "Overlaps unavailable", and changing month changes it. Home, queue and drawer use the request's own dates | UI | MED | Reuse the pending-request window; extract one hook (copied 3 times) | `pm/PmLineManagerDetailPage.tsx:109-113,571-573`, `pm/PmDecisionTable.tsx:109-113` | Verified |
| B3 | Detail header, latest note | "Open PM Scorecard" and "See all records" are plain links; DESIGN §2 wants the note link to open Records scoped to this manager | Parity | MED | Read manager and tab from URL parameters in `PmScorecardPage` | `pm/PmLineManagerDetailPage.tsx:224,322`, `pm/PmScorecardPage.tsx:66-67` | Verified |
| B4 | Scorecard to detail | Back link knows only "Availability" or "All Line Managers"; "Back to PM Scorecard" (DESIGN §2) is missing, and scorecard tab, filters and page are lost | Parity | MED | Pass the origin; keep scorecard state in the URL (with B3) | `pm/PmLineManagerDetailPage.tsx:63,190-194`, `pm/PmScorecardOverview.tsx:551,685` | Verified |
| B5 | Employee drawer, Leave | One month only, with a one-line balance. The mockup has the balance hero, breakdown, upcoming leave and year history | Parity | MED | Reuse `PmLeaveBalanceHero`; load a year window (API allows 400 days) | `pm/PmEmployeeDrawer.tsx:56-64,220-267` | Verified |
| B6 | Line Manager leave drawer | History omits who decided and when (DESIGN §6); the API already returns both and the queue page shows them | Parity | MED | Show `approved_by_name` and `approved_at` | `pm/PmLineManagerLeaveDrawer.tsx:252-283` | Verified |
| B7 | Detail | If the team request fails, every tab is replaced by an error, so pending leave cannot be decided here | UI | MED | Limit the error to the tabs that need the roster | `pm/PmLineManagerDetailPage.tsx:331-342` | Verified |
| C1 | Sidebar | No "Leave Requests" item (DESIGN §2); `/pm/leave` is reachable only from page links | Parity | LOW | Add a `pmOnly` item | `frontend/src/components/layout/hooks/useVisibleNavItems.ts` (Management items) | Verified |
| C2 | Sidebar | The Team availability badge includes Line Managers; DESIGN says employees away. Audit 2026-12-22 round 2 says there is no badge | Parity | LOW | Skip `is_line_manager` rows; correct the note | `frontend/src/components/layout/hooks/usePmSidebarBadges.ts:30-34` | Verified |
| C3 | Employee drawer, Tickets | "Open full performance" always opens the current month, normally not uploaded yet, and disappears if the 30-day source fails; the way back goes to the list, not the manager | UI | LOW | Use the chosen period, always show the link, carry the origin | `pm/PmEmployeeTicketsTab.tsx:246-248`, `TicketKPIDashboardPage.tsx:209` | Verified |
| C4 | Overtime/standby workbook | No export throttle, while the records workbook has one | Backend | LOW | Apply the `export` scope to workbook requests | `apps/users/viewsets_pm_workspace.py:410,613` | Verified |
| C5 | Docs | Tracker still says "not pushed" and to resume on `feat/PM-INTEGRATION`; the cancel docstring says "today or later" but the rule is after today | Docs | LOW | Update both | Tracker sections 2 and 4, `apps/users/viewsets_pm.py` `cancel` | Verified |

## "Would break if" (first regression tests)
- **A1:** one overdue leave is not a breach, or six in-time overtime requests are one, on the Line Managers page or its CSV.
- **A2:** "View" on a leave starting next month does not show that leave.
- **A3:** at phone width, a team with no leave shows no members.

## Top 10
A1, A2, A3, B1, B2, B7, B3, B4, B5, B6.

## Cross-cutting
- **Two SLA definitions** (queue count, deadline) share the words "SLA" and "Breached". Fix once, at the source (A1).
- **PM pages keep navigation state in memory:** B3, B4 and part of C3 are one fix (URL parameters plus an origin).
- **Leave window logic is copied** in three places and missing in the fourth (B2).
- **Checked, no problem found:** the PM branch in `can_approve` covers only paired Line Managers' leave, never overtime or standby, and re-checks under lock. PM pages have no overtime/standby write. PM endpoints are bounded by `get_pm_scope`; no wages, private notes or employee leave reasons found in them. No fixture data found in the PM pages.

## Disproved
- "A PM loses the Overtime and Standby menu": `isEmployee` does not exclude a PM (`computePermissions.ts:88`).
- "Rejection reasons are missing": hidden on purpose (ruling 2026-12-21). "Open months should be gated": Provisional by ruling (c).

## Deferred / owner questions
- Employee leave type, including "Sick leave", is visible to the PM and in CSVs. Reasons are hidden, but no ruling covers the type; the mockup's PM data has no sick leave.
- Promotion `decision_note` is shown to the PM as the "Shared summary". Confirm it is meant for them.
- Known and accepted: overtime split unavailable without banded rules; no tickets by client; no year pack.

**Checks run:** `manage.py check` 0 issues; narrow PM/payroll tests 158 run, OK, 2 skipped; `tsc -b` and ESLint on PM files clean; table, modal, control and surface audits pass.
**NOT RUN:** full backend/Vitest suites, build, Playwright, any browser or visual check (1440, 280 px, dark mode), PostgreSQL concurrency tests, pixel comparison.
