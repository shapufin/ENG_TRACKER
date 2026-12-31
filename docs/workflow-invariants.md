# Workflow invariants (shared, tracked)

This file is the tracked home for project rules that agents must keep when
they change payroll, overtime, standby, leave, notifications, or the e2e
environment. Area notes are in `docs/context/`; this file and `docs/invariants/` win over them.
This is the index: the gates below apply to every change, and each other rule lives in one
topic file under `docs/invariants/`. `item n` (`WI n`) and `§Section` references resolve through
the index at the end. Read only the topic file you need. A new rule takes the next free number
(104 and up), goes in its topic file and gets an index line here.
`.devin/` is local-only (`.gitignore`): nothing anybody needs may live only there. Keep this file short and
update it in the same PR as the behaviour change.
The full text before the 2026-12-29 compression (incidents, measurements, verification records) is in
[archive/workflow-invariants-full-2026-12-29.md](archive/workflow-invariants-full-2026-12-29.md); it is history, not a rule source.

Last verified: 2026-11-04

## Test gate

- Full suite: `py -3.14 manage.py test`. Run `py -3.14 manage.py makemigrations --check` first.
- Ruff on every changed Python file.
- Focused runs: `py -3.14 manage.py test apps.<app>` or `apps.<app>.tests.<Class>`.

## Frontend gate (a UI change is not done without it)

- `cd frontend && npx tsc --noEmit && npx eslint src && npx vitest run && npm run build`, then the audits: `node scripts/surface-audit.mjs --strict --exclude=src/plugins/engagement`, `control-audit.mjs` (same flags), `modal-audit.mjs`, `table-header-audit.mjs`. Run the full suite once before merging, not only the files you touched.
- Tests prove code, not behaviour. Anything that changes what a table, calendar or export shows is also **exercised in the browser with dummy data** (e2e DB, CloakBrowser): open the page, then use every action on the changed rows, not just render them.
- **Phone width for every table.** Open the page at 390 and 320 px: the status and the row action must be inside the viewport without a sideways scroll. A hand-written `<table>` needs a `md:hidden` card list beside it with the same status and action (`DataTable` has `mobileCard`); share the cell components, so the two cannot differ. jsdom renders both, so a unit test cannot show that one is off-screen.
- Never merge or push a UI change from a "looks right" screenshot. A visual-only check once shipped a broken bulk delete (2026-11-16).
- **Local review stack (recipe, verified 2026-11-18).** Port 8000 is often taken by your own dev server, and the frontend talks to `http://<host>:8000/api` unless `VITE_API_URL` is set, so a review must not share it: (1) `py -3.14 manage.py migrate --settings=config.settings_e2e` then `prepare_e2e_db --settings=config.settings_e2e` (users and the shared test password are in `frontend/e2e/helpers.ts`; the seed has NO tickets); (2) `py -3.14 manage.py seed_dummy_tickets --username e2e_employee_a --settings=config.settings_e2e` (DEBUG only, refuses a user with batches unless `--replace`); (3) backend `runserver 127.0.0.1:8011 --noreload --settings=config.settings_e2e`; (4) frontend on **5173** with `VITE_API_URL=http://localhost:8011/api` (CORS allows only 5173, 5174 and 3000, so another port fails with a CORS error and login looks "invalid"); (5) dismiss the two-factor prompt ("Remind me later"), then click through as each role. File uploads need a browser tool that can set files (CloakBrowser `browser_file_upload`, allowed roots are the repo and `.playwright-mcp`; put the CSV in `.playwright-mcp`, which is gitignored). Check 1440, 768 and 320 px for sideways overflow (`scrollWidth` equals `clientWidth`), light and dark. A leader gets 404 on `/users/users/<memberId>/`: get a member's name and clients from the squad list (`my_team_members`, see `useMemberIdentity`), never from the user record.

## Change-class checklists (read the one that matches before editing)

**A. You change which rows a list shows (collapse, bundle, group, filter, re-sort, paginate differently).** Row identity leaks into more places than the cells. Walk this list and tick each one in the PR text:
1. **Selection keys.** `rowSelection` keys are whatever the table's `getRowId` returns: the **record id** on tables that set `getRowId` (`HoursLogDataTable`, `TeamGroupedTables`, `HoursLogsTable`, `LeaveRequestsTable`, `UsersPageTable`, `HR*` tables, Pending Approvals), the **position in the table's displayed `data`** on tables that do not. A selection is also dropped when its page, filters or month change (`useScopedRowSelection`), and cleared only after the server accepts the bulk action. Never index a list with a key; map keys to rows by id (`selectedRecordIds`). `src/lib/selectionKeyContract.test.ts` fails on a position lookup outside its documented allow-list.
2. **Row actions and bulk actions** (approve, reject, delete, edit): each must reach every record the row stands for, say so on failure (toast, never a silent `.then` with no `.catch`), and refetch. Overtime and Standby page workspaces must load every API page (`downloadAllLogs`) before deriving local filters, totals, or rows; if the pagination safety cap is reached, fail visibly instead of presenting partial data. Bulk endpoints can return HTTP 200 with `failed_ids`; show a partial-failure warning with succeeded/failed counts and refetch. Keep both contracts covered by tests.
3. **Detail views and edit forms** that read the row: a merged row carries the first record's fields, so an edit form needs a choice of record (`StandbySegmentPicker`).
4. **Counts and badges** (tab counts, "N results", dashboard cards, sidebar badge) still count records, not display rows.
5. **Exports and files**: every writer of the same data (CSV endpoint, Excel exporter, year-close bundle, client CSV/JSON, payroll). Decide per writer: bundle (human files) or stay raw (JSON dump), and test it.
6. **Other surfaces of the same record**: calendar, Control Room, mobile cards, notifications, dashboards. Grep for the model name, do not trust memory.
7. **One status per record.** The server derives the status text once (`status_label`); list, search, detail, phone card and export print it and never build their own. One test compares all of them for every case (example: `test_one_status_for_a_meeting_in_list_search_detail_and_workbook`). A "restricted" or "not shared" notice is only for a kind of record that can have that text.
8. **Browser pass**: select several rows (a merged one included) and bulk delete; approve and reject a merged row as the leader; edit each record; download each export.

**B. You change a backend rule that existing production rows may break** (overlap rules, caps, required fields). Run the matching management command or a query against a copy of the real data shape first, list the rows it would reject, and ship the repair path (dry run, backup, restore) in the same change. Production data predates the rule.

**C. You add a table whose rows are selectable.** Set `getRowId` to the record id and write handlers against ids.

*Source: the 2026-11-16 bulk-delete incident (a bulk handler read record-id selection keys as list positions; see the selection rule in item 63).* The router row in `CLAUDE.md` sends agents here on the words "bundle", "group rows", "selection", "bulk", "export".

## Index

Numbers 15, 89, 90 and 99 were each used twice; both entries are listed.

### [Overtime, standby and leave](invariants/requests.md)

- §Month cutoff, §Approval transitions, §Leave balances
- 23: Overtime paid blocks
- 24: Paid-block audit lessons
- 26: A request's status, owner and decision fields are never writable through the create/edit serializers
- 47: Standby patterns are personal; only a superuser touches a superuser
- 58: Half-day vacation
- 82: Overtime and standby belong to one owner leader

### [Payroll and pricing](invariants/payroll.md)

- §Payroll and TL closure
- 20: Holiday sync runs from the boot path, not from `ready`
- 42: Superusers are never payroll subjects and excluded from wage assignments
- 49: Managers are excluded from wage assignments and HR wages page
- 56: Month cutoff auto-finalizes unclosed approval periods
- 57: A cancelled payroll run is a tombstone
- 59: Automatic payroll lifecycle and working-day dates
- 62: Banded overtime pricing, finalized reprice, employment type

### [Roles, team scope and confidentiality](invariants/access.md)

- §Team confidentiality, §Workspace peers are calendar data only, §Role drift, offboarding and role guards
- 19: A team's Manager and Line Manager are derived from its members, not stored
- 44: Data check and calendar facets
- 45: Team hints for admins
- 51: Data check consolidation and tech-aware team suggestions
- 52: Manager / Line Manager are display names only
- 63: Client Assignment leaves Managers out
- 64: Internal data scope is link-only; teams are calendar-only
- 65: A Line Manager has no Line Manager above them
- 103: Project Manager role, dated pairings, backend leave approval, and workspace scope

### [Sign-in, sessions and security](invariants/auth.md)

- 27: Two-factor authentication
- 28: Self-service password change
- 29: Security event audit logging and monthly compression archiving
- 48: Session expiration lifetimes and PWA update activation
- 60: Pre-production audit follow-ups
- 80: Audit 2026-11-13: fail-closed session limit, link-only org chart, hardened site backup
- 89: Passkeys are an alternative second factor
- 90: Phone approval sign-in: a paired phone approves a login

### [Retention, year close and lifecycle](invariants/lifecycle.md)

- 16: A retention setting needs an enforcer, and deletion is opt-in
- 17: Retention commands are the only deleters, and each is bounded
- 30: Client archive lifecycle
- 31: Closed-year write lock
- 32: Year close engine
- 33: Previous Years surface
- 36: Team lifecycle and metric durability
- 74: Closed-year archive carries scorecard, EPR, engagement and evidence
- 76: The Archives area
- 77: Retention, notices and the archive purge
- 75: Past years never use today's team or the browser's year
- 83: A user with business records is deactivated, never deleted
- 88: Audit 2026-11-17: year close, retention, exports, locks
- 96: Year pack on the Performance page
- 97: Restore-safe Client/Team lifecycle

### [Scorecard, meetings and HR cadence](invariants/scorecard.md)

- §TL scorecard metrics
- 34: HBPR meeting schedule is TL-editable
- 67: Scorecard leaders, EPR evidence and the HBPR cadence
- 68: Cadence reminders, EPR overdue and the partnership backfill
- 72: HBPR cadence is optional
- 73: Promotion history: what is and is not recorded
- 81: HBPR export evidence, cadence label, year range
- 84: Recurring 1-on-1 plans: a plan schedules, the leader confirms
- 86: Checklist for a new leader-owned record or schedule
- 89: Scorecard monthly filtering, year reset and empty-metric presentation
- 90: TL Scorecard Records date range filter
- 91: Line Manager KPI measurement: overtime within 2 working days, Manager syncs 26 or 45, onboarding 1-on-1s
- 99: Skill progression on the TL scorecard

### [Dashboards, reports and exports](invariants/reports.md)

- 39: "This month" figures read the current business month, never `global_stats`
- 43: The HR dashboard reads `hr_overview`, never the personal OT/SB list endpoints
- 46: HR reports and admin data integrity
- 54: Exports honour every on-screen filter; bulk role writes confirm first
- 92: Visual export kit, formula safety, and client PDF capture contracts
- 93: Line Manager dashboard figures count the same rows as the queue
- 101: Browser-rendered PDFs

### [UI behaviour](invariants/ui.md)

- 35: Full-audit resilience & UI doctrine
- 38: Client-side export, keyboard and month-clock hardening
- 50: Mouse wheel scrolling in nested popovers and selects inside dialogs
- 53: Calendar hub layout: full-bleed, auto-collapsed shell, team layers
- 61: Phone layout: cards, tab bar and fixed notices
- 94: Team Overview speed, table fit and concise sidebar
- 95: Month-grouped tables resolve their rows from the pre-paginated row model
- 98: Team Overview bounds open-section rows and keeps search selection/export in sync
- 102: Hours log month presets use the business calendar

### [Plugins, tickets and imports](invariants/plugins.md)

- §Plugin audit checklist
- 18: A plugin disabled at runtime refuses its API for everyone, staff included
- 40: Ticket KPI rosters leave out Managers
- 41: Engagement metrics guide
- 69: Ticket KPI: Documents, Import Tickets and leader moves
- 70: Engagement team-move pruning, frozen manager-change marker, and swap staleness
- 78: Dynamic data import samples, Excel dropdowns, and resilient column mapping
- 99: Dynamic ServiceNow column auto-detection and business duration
- 100: Multi-month ticket import splitting and automatic Standby tagging

### [Dates, notifications, backup and maintenance](invariants/platform.md)

- §Business calendar day (item 15)
- §Notification delivery
- 15: "What day is it" comes from `business_today`, never the server clock
- 21: Employee code
- 22: Verify a plan against the code before building it
- 25: Calendar groups
- 37: Site-wide maintenance gate
- 55: Site backup restore resets sequences, guards raw signal saves, has a headless command, no schema override
- 66: Production readiness audit hardening & truncated hours table descriptions
- 79: Audit follow-ups: restore, import codes, HBPR EPR notes
- 85: A site restore must not write audit rows
- 87: Audit 2026-11-16 fixes

### [E2E and browser testing](invariants/testing.md)

- §E2E environment, §Browser automation

### [Agent overlay detail](invariants/agent-overlay.md)

- §Agent overlay detail
- §Hot invariants, §E2E rules and standing simulation gates, §Task router notes
