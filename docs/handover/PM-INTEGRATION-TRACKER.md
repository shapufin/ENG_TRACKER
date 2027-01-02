# Project Manager: current contract

What the Project Manager (PM) may see, do and export. Role, pairing and guards: `docs/workflow-invariants.md` item 103.
Meetings and meeting alerts: `docs/lm-meetings.md`, which wins on meeting access. Org chart:
`docs/context/plugins/organigrama.md`. Phase history: [docs/archive/pm-integration-history.md](../archive/pm-integration-history.md).

## Owner rulings

- **R1:** one PM leads many Line Managers; a Line Manager has at most one open PM pairing.
- **R2:** the PM is a payroll subject (Albania); Managers (`italian_tl`) are not.
- **R3:** only admins grant `project_manager` and manage pairings (`/admin/pm-assignments`).
- **R4:** the PM never approves overtime or standby.
- **R5:** the PM approves or rejects pending leave of their own paired Line Managers only (409 if already decided).
- **R7 (kept 2026-12-20):** Line Manager chart nodes show `"PM: name"`; the PM has a `"Project Manager"` badge, not a tree level. Since 2026-12-29: after staff/HR and leader precedence, `narrowed_visible_user_ids()` unions the applicable HBPR and paired-PM scopes and their Manager roots. `build_narrowed_tree()` and lazy subtree authorization use that scope. A PM with neither a pairing nor another applicable scope receives the ordinary chain, including eligible Tech siblings.
- **2026-12-18 (supersedes old R6):** the PM sees paired Line Managers' team data; never wages, payroll, private 1-on-1 notes, HBPR partnership data or employee leave reasons. The mockup that defined the design (`PM_MOCKUP/`) is not in the repository; its rules are here, in item 103 and in the code.
- **2026-12-20:** while paired, the PM may see the Line Manager's full leave history, also from before the pairing, and team annual leave balances, read-only. For a Manager sync with a Manager outside the PM's scope, the PM may see the Manager's name and the published shared summary. The PIP `In progress` filter means the backend's `active`. Team-specific meetings were hidden from the PM (superseded for meeting access by `docs/lm-meetings.md`).
- **2026-12-21:** hide from PM reads the Line Manager's rejection reasons, historical leave notes and all sick-leave notes, pending ones too. A pending non-sick request ending today or later keeps its request note. This applies to mixed-role accounts too; non-PM access stays with the caller's own authority.
- **2026-12-22:** (a) a Line Manager with a paired PM may still approve their own leave (may change later); (b) the PM workspace follows the mockup, backend included; (c) open overtime/standby months stay visible and exportable, marked Provisional (the mockup's lock is not used); (d) Line Managers are measured by the engagement deadlines, the PM's own leave decisions by 3 working days; (e) a Line Manager writes a separate note for the PM on a live squad meeting, or on a Manager meeting or 1-on-1 in the legacy form (live 1-on-1s reject `pm_note`); it is shared on save, except a 1-on-1 note, which needs an active hand share and an eligible meeting date; for squad meetings the PM read only that note (replaced 2026-12-28 and again 2026-12-29: see `docs/lm-meetings.md`).
- **2026-12-23:** the PM sees only `Leave` for employee leave, never its type (the Line Manager's own type stays, because the PM decides it), and never a promotion `decision_note`. The server enforces both on screen, search and exports.

## Scope

- Every read is bounded by the pairings in effect today (`apps/users/services/pm_scope.py`): paired Line Managers and their active linked members, without Managers, Line Managers and PMs.
- The endpoints below require the role itself; staff without it are refused (`apps/users/pm_permissions.py`).
- A pairing ended or changed closes access from the next read. A pairing dated ahead grants nothing before its first day. An unpaired PM gets empty lists and 403/404 on a named Line Manager.

## Workspace (`/api/users/pm-workspace/`, read-only)

- `line-managers/`, `line-managers/{id}/team/`, `leave/` (400 days at most; `history=all` adds rejected and cancelled for Line Managers only), `line-managers/{id}/overtime-standby/?month=YYYY-MM`.
- Balances come after `ensure_year_end_rollover()`. Teams, clients and techs shown are active and not deleted.
- Deciding a Line Manager's leave stays on the leave endpoints (item 103(e), (j)).
- `line-managers/` also returns each team's approval queue: breached above 5 waiting; near at 4 or 5, or when the oldest is 3 days old. Its 30-day series is rebuilt from submission and decision times (no stored history). Its average decision time counts only the Line Manager's own decisions.

### Overtime and standby

- Approved and pending hours are always separate (screen, CSV, workbook). Rows follow `apps/users/services/pm_hours.py`; do not copy that filter.
- CSVs are built in the browser from the scoped response, with a UTF-8 BOM. Table filters (employee search, category, client) apply to table totals and CSVs; the KPI strip and the ledger cover the whole month. The carried filter excludes rejected rows. Closing a ledger resets its filter and returns focus to View.
- `?export=xlsx` gives a `Summary` / `Team` (or `Employee`) / `Entries` workbook of the full month; `user_id` limits it to one paired member (404 outside scope). Text is formula-safe. No wages, descriptions, evidence, reference codes or rejection reasons. An open month is `-provisional` with a notice.
- The month is chosen or stepped. It reads closed only when per-user closure snapshots cover every employee of the current team, also for past months; a partial close stays open. The closer is a name, `System`, `Multiple scopes` or `Unknown`; dates show in `Europe/Tirane`. Exports stay disabled until the response matches the chosen month. There is no finalization control.

### Leave pages

- Team availability summarizes recorded leave within the PM’s Line Manager pairings. Choose Today, Next 14 days, This month or a custom range of up to 400 days. Search by team name and filter by approval status.
- Each team row or mobile card counts distinct people with leave, approved requests and pending requests. A request counts once even when several managers are paired. Teams appear alphabetically with “No team” last. The totals above the results count requests and people. The Export CSV button counts teams.
- The CSV follows the filtered team order and includes the date range. Neither view includes individual names, client details or links to personal records. A failed load hides results and totals and disables export. A 403 hides the filters and export control and offers no Retry.
- The balance in the detail header opens the Line Manager's leave drawer and names the balance year.

## Plugin endpoints

- `/api/plugins/engagement/pm/sla/`: deadlines, breaches and waiting per Line Manager, the PM's own decisions, due date per pending request. The Line Managers page takes its SLA state, filter and CSV from here (Breached = a missed deadline in 30 days, Near SLA = a deadline today, no data = Unavailable); the queue count is named Queue.
- The PM Scorecard's queue states come from the workspace queue above. It is a queue signal, not an on-time percentage; missing or incomplete data shows as unavailable.
- `/api/plugins/ticket_kpi/pm/tickets/`: closed tickets and SLA breaches over 30 days. No upload is `null`, never zero; `missing_months` names the gap; show `closed_without_sla` beside breaches; `closed_without_date` counts closed tickets without a closing time; `previous_resolved` is `null` unless every month of the earlier 30 days was uploaded.
- Ticket team figures: `team_summary`, `team_trend`, `team_yearly_summary` with `line_manager_id` (unpaired or missing id refused), read-only at `/ticket-kpi/team?line_manager_id=`. Ticket year pack, row export, documents and writes are denied. Skills are read-only, with notes redacted for PM-only scope.
- `/api/plugins/payroll/pm/line-managers/{id}/overtime-bands/?month=`: approved hours as day, evening, night, Sunday/holiday and untimed; `available: false` with a reason without banded rules or a work calendar; never a wage, rate or amount.

## Records and meetings (`/api/plugins/tl_scorecard/pm/`)

- `overview/`, `records/`, `records/{kind}/{pk}/`, `meeting-totals/`, `records/export/`. Server-paginated; `records/` serves every kind unless `meetings=false`. No EPR, private organizer or attendee notes, `Absence.reason` or `reference_url`.
- Scorecard record lists (no tab since 2026-12-31): idle, absence, review, PIP, promotion (`meetings=false`; overview counts leave meetings out). Its CSV fetches at most 20 pages of 100 (2,000); above that the button names the cap and the download is reported as partial. Governance totals count visible records, also restricted ones.
- PM Meetings (`/pm/meetings`, `?manager=<id>`): `type=meeting` with type filters, and an Excel export of the filtered list, up to 20,000 matching records, refused above that. Long summaries continue on rows marked "continued", the PM note on the first only. A readable squad report needs no PM note; a note alone shows date and note.
- Meeting facts and open/escalated action totals come from readable published or released copies; open items count once, in the latest published minutes of each person or squad. Notes count independently.
- The latest-note lookup on a Line Manager's page searches meeting and PIP pages for either `pm_note` or `shared_summary`, then selects the newest record by `recorded_date`; a note-only meeting qualifies. a failed lookup shows as unavailable with Retry. A meeting note links to PM Meetings, a PIP to the Records tab.
