# Agent overlay detail

Part of [`docs/workflow-invariants.md`](../workflow-invariants.md) (the index); same authority.

## Agent overlay detail (moved from CLAUDE.md, 2026-12-23)

`CLAUDE.md` keeps one line per rule; the full wording is here.

### Hot invariants

Older verbatim text is in `docs/archive/CLAUDE-invariants-full.md`.

- **Plugin import failures (`plugins.E001`)** — Missing plugin for every role = import error (usually missing `requirements.txt` dep in the serving venv), not permissions. Run `pip install -r requirements.txt` in that venv and restart.
- **Vite outdated optimize dep** — `504 (Outdated Optimize Dep)` / dynamic import failures mean stale Vite optimizer; run `npx vite --force` and list lazy-only deps in `optimizeDeps.include` (`frontend/vite.config.ts`).
- **Production admin routing** — Django admin is at `/django-admin/`; `/admin/*` is React SPA. Never proxy `/admin` to Django; keep `frontend/docker/nginx.conf.template` uppercase env vars distinct from `$lowercase` nginx vars.
- **Defer heavy feature libs** — `React.lazy` does not defer static imports inside a page; dynamically `await import(...)` heavy libs (e.g. an export print body) inside click handlers.
- **Payroll access & drafts** — Only staff, superusers, and `profile.is_hr` have company scope; `manage` alone is team-scoped (`_scoped_lines`, `_ensure_unrestricted`). `finalize_run` refuses stale snapshots/wages (`Regenerate` first). See `docs/payroll.md`.
- **Month closure & lifecycle** — One closer (Line Manager OR Manager); cutoff day 5 (`MONTH_CUTOFF_DAY`, next working day, `Europe/Tirane`), auto-closed by `auto_finalize_approval_periods`. `cancel_run` is a tombstone. See `docs/workflow-invariants.md` items 56–59.
- **Reference-table read caching** — Use `CacheKey.dashboard_reference` + `get_cached_response_data`; check cache before `get_or_create`. Tests hitting cached endpoints must call `cache.clear()` in `setUp()`.
- **Optional-plugin imports fail closed** — Catch `except ImportError:` only, never bare `except Exception:` returning `True`.
- **Button & light-mode tokens** — `outline` is `bg-card`; light tokens are pinned in `src/theme/tokens.test.ts`. Fix contrast in tokens/variants, never per call site.
- **Control kit & two-surface rule** — Use `SearchField`, `FilterToolbar`, `Chip`, `controlSize`, `controlSurface.ts`. Max 2 surfaces (page + card). Gates: `control-audit.mjs`, `surface-audit.mjs` (`docs/ui-control-kit.md`).
- **Admin dashboard aggregates** — `admin_overview`/`admin_trends`/`admin_people` are staff-only (`IsAdminUser`); new widgets are opt-in; mutations call `invalidateAdminDashboard(qc)`. CSV cells use `csv_safe.py` / `csvSafe.ts`.
- **"This month" series** — Admin KPI Overtime & Hours read `admin_overview.month_hours` / `admin_trends`, never lifetime `global_stats` (`docs/workflow-invariants.md` item 39).
- **Manager / Line Manager naming** — Display `italian_tl` as **Manager** and `albanian_tl` as **Line Manager** via `apps/permissions/display_names.py`; never write "Italian TL"/"Albanian TL" in UI/exports/docs (item 52).
- **Managers out of rosters** — Use `italian_tl_user_ids()` (`apps/users/services/team_leaders.py`) everywhere; never duplicate the `Q(...)` or cross-import plugins (item 40).
- **Admin visual lift & DataTable actions** — Cards lift via `.surface-lift`; `RowActions` renders in `RowActionsPill` on fine pointers (`TABLE_ACTIONS_*` in `tableStyles.ts`, composed with `cn(...)`).
- **Approve/reject always visible on user pages** — Overtime, Standby, Team, TL approvals, and Leave set `alwaysVisible: true` on Approve/Reject `RowAction`s; view/edit/delete keep hover reveal; Admin pages unchanged.
- **Self-approval (SEC-09)** — Nobody decides their own request, staff/HR/superusers included. Only two role exceptions: a team leader’s own overtime/standby (2026-10-21) and a Line Manager’s own leave (2026-12-10). Pinned by `apps/overtime/test_approval_scope.py`.
- **Palette & presets** — User search is admin-only (`userSearch` prop); presets resolve against available widgets; layout saves use the ordered queue.
- **Team confidentiality** — Employees see self only for statuses/queues/counts (except team vacation calendar); TLs see `get_team_member_ids()`. Enforced by `test_row_ownership_matrix.py`.
- **Passkeys & Phone approval** — WebAuthn (`apps/users/services/webauthn.py`) and phone approval (`phone_approval.py`, `Urgency: high`, `PHONE_REQUEST_TTL_SECONDS = 120`) are second factors only; `users.webauthn*` and phone tables stay out of Site Backup (items 89–90).
- **Two-factor authentication & password change** — Second-factor state lives in Postgres; missing/wrong `MFA_ENCRYPTION_KEYS` fails closed; never mint tokens before MFA passes (items 27–28).
- **Permissions & HR isolation** — Pure-HR uses `is_hr_only()` (`HRReadOnlyMixin`, `HrOnlyBlockedMixin`, `HrRestrictedRoute`, `hrOnlyHidden`). `/admin/*` is admin/superuser only; HR uses `/hr/*`. Never filter removed `profile__is_team_leader` / `profile__team`.
- **CR-scoped UI** — CR-only users get no My Clients, no notification preferences, no Organigrama sidebar injection.
- **Leave day counting & half-day** — Use `count_leave_days`/`count_request_days` (`days_counted` snapshot, `plain_days()` for `0.5` half-day); carry-over in `services/carry_over.py`. Overviews/exports use OVERLAP (`leave_days_in_window`), pinned by `test_export_integrity.py` & `test_balance_reconciliation.py` (item 58, 87).
- **Tables fit by `meta.priority`** — `DataTable` uses `w-full` table-auto (never `min-w-max`); columns declare `meta.priority` 1|2|3 (`docs/table-header-contract.md` §7a, item 94).
- **Sidebar** — Collapsible sections + `SidebarProfileMenu` footer (item 94).
- **Dev/prod parity** — Validate push URLs (`is_push_service_url`), `isAuthRejection` for refresh logout, `lock_person` on creation, no soft-deletes (`test_soft_delete_guard.py`), never redefine `window.location` in Vitest (item 87).
- **Project Manager is not a leader (item 103)** — `project_manager` (`permissions.0009`) pairs with Line Managers via dated admin-only `PmLineManagerAssignment` (`users.0033`); never add it to `TL_ROLE_CODES`, `leader_user_ids()`, or `get_team_member_ids()`. Backend supports paired Line Manager pending leave approval (`pm_requests/`, 409 row lock) and PM leave notifications. The PM workspace and `/pm/meetings` are shipped: access follows the live pairing and exports follow item 103; tracker: `docs/handover/PM-INTEGRATION-TRACKER.md`.
- **Overtime/standby single owner & leader links** — Decided rows belong to the decider (`owned_by_leader_q` / `owner_leader_id`); link writes go through `leader_link_error` + `record_leader_link_change` (items 82, 93).
- **Team member resolution (link-only)** — `get_team_member_ids()` uses `italian_tl`/`albanian_tl` FKs only; `TeamMembership`/`led_teams` are calendar-only (`get_calendar_member_ids()`) (items 64–65).
- **Calendar invariants** — Team calendars use `is_public=False`; API calls use `useValidWorkspaceIds`.
- **OT/standby monthly lock & `PayrollRunEntry`** — `MonthlyLockMixin` blocks past-month updates (pending deletes allowed); `perform_destroy` returns 400 if `PayrollRunEntry` references the row; past-month detail/delete calls pass `?ignore_date_filter=true`.
- **Tech levels** — `UserTech` is a plain `models.Model` on `user_profiles_techs` (never regenerate migration `0015`; never inherit `BaseModel`); write via `services/tech_assignments.py`.
- **Skills Matrix** — Read `docs/context/plugins/skills.md`; use `user_skill_id` for rate mutations.
- **Frontend plugin URLs & Query keys** — Plugin services use `BASE = "/plugins/<name>"` (never `/api/plugins/...`); query keys include all result-changing params.
- **Dialog contract** — Use `size="sm|md|lg|xl|panel"`, `side="right"` for detail panels, `DialogBody` for scroll, tone tokens (never `dark:`). Gate: `cd frontend && node scripts/modal-audit.mjs`.
- **Interaction baseline** — Never `prompt()`/`confirm()`/`alert()`; `role="button"` needs `tabIndex` + Enter/Space; clear `rowSelection` on filter change; use `DescriptionColumn` for truncated descriptions.
- **Business dates & global keys** — Default today/month come from `currentBusinessDateISO`/`currentBusinessMonthKey`/`currentBusinessMonthRange` (`lib/date-format-utils.ts`, Europe/Tirane), never `toISOString()`/`getMonth()`; prove month bugs under `TZ=UTC`. A `window`/`document` `keydown` listener starts with `shouldIgnoreNavigationKey(e)` (`lib/keyboard.ts`).
- **Date-dependent backend tests** — Pin "today" in `setUp` with `self.addCleanup(pin_clock(day))` (`core/utils/clock_testing.py`); year-close fixtures fail every January unpinned. Audit with time-machine at 2027-06-01 and 2028-01-15.
- **OpenAPI for hand-written viewsets** — No `serializer_class` ⇒ `@extend_schema(responses=...)` on every action, ABOVE `@action`; method-field getters carry return hints; `check --deploy` adds no drf_spectacular warnings.
- **Vitest workers** — `maxWorkers` is capped at 8, never a percentage (16 vmThreads workers starve in recycle GCs; '50%' left 4-vCPU CI 2 bloated workers and crashed one). Never raise timeouts or switch to `vmForks` to hide a full-suite-only timeout.
- **Checkboxes, bulk bars & motion** — Reuse `Checkbox`/`TriStateCheckbox`, `BulkActionBar`, `AnimatedNumber`; every `motion.*` must use `useReducedMotion()` or `useMotionTransition()` (`lib/motion.ts`).
- **react-table 9 typing** — Import `AppColumnDef<T>` and helpers from `components/ui/tableTypes.ts`; use `appFeatures`, `sortFn`, `table.state`; only `DataTable` calls `useTable`.
- **React Query mutation deps** — Never put the `useMutation(...)` return object in a `useMemo`/`useCallback` dep array: it is a new object every render, so the memo (and any table column/row model built from it) rebuilds on unrelated renders. Depend on the destructured stable primitives instead — `const { mutate } = mutation`, `isPending` — as `useTeamColumns.tsx` does. An unpaginated table that opens every section by default must also window its rows (see `TeamMonthTable`, `SECTION_INITIAL_ROWS`), because `defaultOpenAll` multiplies row count by section count; see `docs/workflow-invariants.md` item 98.
- **Plugin removal safety** — Never statically import `plugins/<name>` from core or other plugins; use `PluginSlot` / `getPluginComponent`.
- **OnlyOffice & plugin permissions** — Validate URLs with `is_document_server_url()` + `fetch_document_bytes()`; plugin actions are `view`/`manage`/`configure`/`export` only.
- **Data import** — Importer class is single source of truth; blank cell on UPDATE leaves optional fields unchanged; `file_format=` for templates; read `docs/context/plugins/data-import.md`.
- **Table header contract & tokens** — Headers come from `tableStyles.ts` (`TABLE_HEAD_CELL_CHECKBOX_CLASS` for selection, `cn(TABLE_HEAD_CELL_CLASS, ...)`); gate: `node scripts/table-header-audit.mjs`. `text-primary` (`--primary-text`) != `bg-primary` (`--primary`). Keep `.dark` block flat in `src/index.css`.
- **Dependency/build files** — Keep anchored `/lib/` `/lib64/` in `.gitignore`; install `requirements.txt` + `requirements-production.txt` in one `pip install` in `Dockerfile`.
- **Performance page & year pack** — The `ticket_kpi` plugin shows as **My Performance / Team Performance / Performance** (codes and URLs unchanged; no "Ticket KPI" in UI text). The year pack is its only personal export; add content with `PackSheet`/`PackDocument`, never a new page or a core import of the plugin (item 96).
- **Employee code & paid blocks** — Validate `UserProfile.code` via `validate_employee_code`. Timed OT in the same paid hour shares `paid_blocks.py` (`OvertimeLog.hours` = paid share, frozen on finalize; never `int()`).
- **Banded OT, superusers, closed years, year close, archives, team lifecycle, client CSV/keys/clock, notifications** — Banded OT (`overtime_pricing='banded'`), superusers excluded from payroll, `ClosedYear` freezes OT/standby (leave exempt), `plugins/year_close` (`SNAPSHOT_ROOT`), `/admin/archives` superuser-only, archive-not-delete teams (`docs/team-lifecycle.md`), `csvCell` + `currentBusinessMonthKey()` + `toneFillClass`, resubmission/kill-switch notifications. Details: `docs/workflow-invariants.md`.
- **God-node refactors need an impact check** — Hubs: `Button`, `GlassCard`, `cn()`, `Label`. Before editing: `trace-mcp` `get_change_impact` + `graphify explain "<Symbol>"` / `graphify query "<symbol>" --budget 2000` (never read `GRAPH_REPORT.md`). Run `graphify update .` in main if stale.

### E2E rules and standing simulation gates

**E2E (Playwright) rules:** a long-lived `db.e2e.sqlite3` keeps links and rows that earlier specs wrote (an HBPR reassign left TL B as Line Manager of Team A and made `role-workflows` fail twice, 2026-11-17). Before a full run delete the file, run `migrate` and `prepare_e2e_db` with `config.settings_e2e` (python shim for 3.14, see the e2e runbook), never edit specs mid-run, and judge a failing spec by rerunning its file alone on fresh data and on `main` before calling it a regression. `npm test` runs with `pool: 'vmThreads'` (58 s): tests must not redefine `window.location` (mock `@/lib/pageNavigation`).

**Standing simulation gates (run with the backend suite):** `plugins/payroll/tests/test_year_2027_simulation.py` (clock moved through the year change), `plugins/payroll/tests/test_year_start_simulation.py`, `apps/leave_management/test_balance_reconciliation.py`, `apps/reports/test_export_integrity.py` (reports, CSVs, dashboards, analytics export), `plugins/payroll/tests/test_export_totals.py` (payroll Excel/PDF and carried-over entries), `plugins/year_close/test_year_close.py::YearCloseDressRehearsalTests` (a realistic year closes, freezes and survives a reopen). A change to leave, holidays, payroll, reports or the year rollover must keep them green; a bug they find gets a regression test first.

### Task router notes

- permission: Most complex system; easy to break
- model: Entity relationships before queries
- component: Composition + test conventions
- table: `tableStyles.ts` is the single source; gate `cd frontend && node scripts/table-header-audit.mjs`
- screenshot: Fingerprint capture + diff tooling + Playwright spec conventions
- search bar: Control kit, two-surface rule, control-audit + surface-audit gates
- mockup: Capture both sides, read the layout delta, list every consumer before a shared change, gate and click
- button: Button variants + light tokens single source; browser verification recipe
- breadcrumb: Lift, density, row actions, breadcrumbs
- modal: Dialog contract + tone scale + onWheel stopPropagation; then `cd frontend && node scripts/modal-audit.mjs`
- checkbox: Reuse the shared checkbox/badge/entrance treatment
- animation: `lib/motion.ts` tokens + reduced-motion gate requirement
- status color: tone.ts semantics; check the "not migrated" list first
- endpoint: DRF + service layer patterns
- add feature: Step-by-step recipes
- overtime: Domain rules that must not break
- Line Manager change: One owner per overtime or standby row
- year pack: One download on the Performance page; another account's pack drops My Records, keeps approved documents and the viewer's own rows; core never imports the plugin
- export ticket: Every PDF is a Gotenberg-printed React print route behind a single-use ticket; no ReportLab or client-capture fallback; batch and validation rules
- export: Report windows use overlap and clip a request to its days inside; every export and overview (reports, CSVs, dashboards, payroll Excel/PDF, analytics, carried-over entries) is cross-checked against the source rows
- year rollover: Time-travel simulation, holiday recount, accrued display, first-read rollover, 4 Jan 2027 behaviours
- leave day count: `count_leave_days` snapshot, year-end carry rollover
- paid block: Entries starting inside one paid hour share it; frozen after payroll finalize; bundled TL/HR Excel
- timezone: AST guard `core/test_business_today_guard.py`
- closed year: A closed year refuses every write, superusers included; `reopen_year` is the only way out, and the next close rebuilds the set as a new version
- year snapshot: Readiness decides, ClosedYear is written last, bundles are disjoint by user; a purge checks counts, confirmation and payroll references
- previous years: Superuser-only page + signed single-use download; payroll defaults to the server's business year
- delete user: Users are deactivated, not deleted; superuser erase override, what it never erases
- new leader-owned record: Checklist of the mistakes found while building 1-on-1 plans
- 1-on-1: A plan schedules, the leader logs or skips with a reason; never auto-creates a meeting, never HBPR-visible, shared schedule maths
- notification: Kill-switch, push after commit, pagination, `prune_notifications`
- audit log: Opt-in deletion, security audit events, monthly gzip archive & pruning
- onboarding: Exact-host fetch guard
- team archive: Archive not delete, history survives (`SET_NULL` + labels), one membership writer, freeze rule `computed_at >= freeze_at`
- client: Archive replaces delete; PROTECT + pre_delete guard; pickers active-only
- confidentiality: Ruling 2026-10-20
- payroll: Payroll lifecycle invariants
- project manager: PM is not a leader; dated admin-only pairing; Option B backend kept; workspace shipped, live pairing scope, meetings on `/pm/meetings`
- bundle rows: Selection keys are record ids on `getRowId` tables and positions on the rest; every action, count, export and surface of a changed row list; browser pass with real clicks before merge
- overnight: Per-band additive OT pricing, forward-only rollout, the one sanctioned finalized-run reprice command, full-time = 40 h contract
- month cutoff: One closer is enough; the system closes the rest at 00:00 on the 5th (Europe/Tirane)
- leader change: Owner rule map, rules for new code, pre-ship checklist, open rulings
- control room: CR scoping rules
- ticket: Ticket KPI invariants; copy-only rename, access recomputed from live links
- skills: Skills plugin invariants
- TL scorecard skill progression: Read-only from history; no backfill; display only; mounted through the plugin slot
- organigrama: Live chart + builder invariants
- client CSV export: `csvCell`, key-guard and Tirane month rules
- Line Manager dashboard: One roster and owner rule for every figure; every request mutation refreshes the dashboard
- this month: Monthly vs lifetime source, focus-refetch exception
- engagement guide: Weights live in two places; fixed-height charts
- Manager: Display names only; codes unchanged; where labels come from
- Manager: One core helper; out of rosters and wage assignments
- import: Importer contract + per-target authority
- backup: Backup/restore invariants: PK-based fixture, dependent closure, `raw=True` signal guards, superuser-only
- maintenance: Kill switch, DRF-auth enforcement, `Retry-After` 503 contract
- calendar: Calendar privacy + workspace rules
- chart: Chart sizing + data-source rules
- scorecard: Scorecard metrics computed live (completed frozen months keep their stored figures); HBPR role, assignment, denial and evidence invariants
- onboarding 1-on-1: Two constants for one overtime SLA, onboarding owned by the due month, HBPR masking, frozen months lack new keys
- engagement: SLA deadlines (`Europe/Tirane`), on-read staleness, weighted aggregates
- passkey: Alternative second factor beside TOTP; Postgres state, one token path, shared lockout, RP ID bound for life
- phone approval: Second factor via a paired phone; Postgres state, one token path, excluded from Site Backup, switch off = 404; every push is `Urgency: high` with a TTL
- plugin permission: Group grants, plugin gates, removal safety
- file location: Directory inventory
- plan: Senior plan protocol: zero-hallucination specs + self-correcting gates; verify a plan against the code before building it
- employee code: Uniqueness, NULL-not-blank, where the code is and is not exposed
- past bug: Session logs
- production security: Deploy, rollback, cron, ingress
- change password: Second-factor invariants; key travels with the DB; break-glass `reset_user_mfa`
- column priority: `DataTable` fits by priority, never `min-w-max`; only explicit menu toggles pin
- sidebar section: Section state key, active section, one profile row, deferred dialog actions, e2e logout path
- session timeout: 4h idle / 8h absolute session timeout & SW user-activation contract
- upgrade: Cross-phase upgrade history and gotchas (git-tracked)
- mobile: Cards reuse the table cells; tab bar pins only visible nav items; fixed bottom notices clear the bar
- cross-stack impact: Precomputed graph — use instead of 10 grep/read calls
- codebase structure: Architecture + cross-community impact; complements trace-mcp's exact symbol usage
