# Ticket KPI Plugin Invariants

Rulings and leader import: `docs/workflow-invariants.md` items 69 and 96. Those win over this file.

## Render Surface Pattern

**Mixed pattern**: hardcoded nav items for BOTH app-layout and admin-layout
routes (unlike `analytics` which uses injection slots, or `payroll` which uses
only hardcoded admin nav).

- **App-layout routes** (4): `/ticket-kpi/upload`, `/ticket-kpi/dashboard`,
  `/ticket-kpi/team`, `/ticket-kpi/team-management` — discovered via hardcoded
  entries in `frontend/src/components/layout/hooks/useVisibleNavItems.ts`.
- **Admin-layout route** (1): `/admin/ticket-kpi/mappings` — discovered via
  hardcoded entry in `useAdminNavItems.ts` (group: "Tools", `fullAdminOnly:
  true`, `pluginName: "ticket_kpi"`).
- No injection slots are used. No `sidebar`/`sidebar-nav`/`admin-sidebar-nav`
  components are registered for this plugin.
- All 5 page components are registered in `frontend/src/plugins/index.ts` under
  the `ticket_kpi` key and loaded via `usePluginRouteObjects()`.

## Permission Action Map

Plugin declares 3 actions: `view`, `manage`, `configure`
(`plugin.py get_permission_actions()`). Manifest sets both `view` and `manage`
to `public: True` (all authenticated users).

| ViewSet | Action → Permission |
|---|---|
| `ExportProfileViewSet` | create/update/partial_update/destroy/test_mapping/auto_detect → `configure` |
| `TicketUploadViewSet` | analyze/preview/import_batch/delete_batch → `manage` |
| `TicketKPIDashboardViewSet` | monthly_summary/trend/categories/tickets/team_summary/team_trend/team_yearly_summary → `view` |
| `TicketKPIReportViewSet` | yearly_summary/export_excel/export_csv → `view`; purge_media → `manage` |
| `KPIEvidenceViewSet` | create/update/partial_update/destroy/review/unreview → `manage`; email_preview/download → `view` |

## Signal Connection Pattern (CRITICAL)

Signals MUST be connected in `plugin.py ready()`, NOT in `apps.py ready()`.

- `apps.py ready()` runs on **every Django startup** regardless of
  enabled/disabled state. Connecting signals there would re-activate KPI
  computation for a disabled plugin after a server restart.
- `plugin.py ready()` is called only by `registry.activate_plugin()` when the
  plugin is being activated. This is the correct place.
- `plugin.py disable()` disconnects both `post_save` and `post_delete`
  receivers.
- This matches the `notifications` plugin pattern. Do NOT revert to the
  `apps.py ready()` connection pattern.

## Disable Safety

- **Core/overtime have ZERO imports from ticket_kpi.** Disabling KPI breaks
  nothing in core or overtime.
- Core holds NO reference to this package (2026-10-18): the OpenAPI enum name
  `KPIEvidenceTypeEnum` is registered by `apps.py ready()`, and
  `test_core_coupling.CoreDoesNotImportKpiTests` fails if `apps/` or `config/`
  mention `plugins.ticket_kpi` again. Full removal needs no settings edit.
- `KPIEvidence.file` is a required `FileField` (no `null=True`). Code that
  accesses `evidence.file.name` after `serializer.save()` is safe — the file
  is always present at that point.
- Evidence files are removed from storage after the commit when the record is
  deleted or its file is replaced (`signals.delete_evidence_file`, the update
  path in `viewsets.py`). This is permanent.
- The `Client` model (`apps.overtime.models.core`) is shared: KPI references
  it via M2M on `ExportProfile.assigned_clients`, `TicketImportBatch.clients`,
  and `KPIEvidence.clients`. Disabling KPI does not affect the `Client` model.

## Analytics Invariants

- **Percentile math**: nearest-rank method. p50 = `values[int(n*0.50)]`,
  p75 = `values[int(n*0.75)]`, p90 = `values[min(int(n*0.90), n-1)]`. The
  `min(..., n-1)` guard on p90 prevents IndexError; p50/p75 don't need it
  because `int(n*0.50) <= n-1` for all n ≥ 1.
- **Month subtraction**: use `total_months = anchor.year * 12 +
  (anchor.month - 1) - i` then `datetime(total_months // 12, total_months %
  12 + 1, 1)`. This works for any `months` parameter, not just `i <= 12`.
  Do NOT use `anchor.month - i` with manual wrap-around.
- **Month normalization**: all month params are normalized to first-of-month
  via `_parse_month_param` → `parsed.replace(day=1)`. MonthlyKPI and
  TicketImportBatch store months as first-of-month only.
- **Trend date boundary**: `get_user_monthly_summary` must use
  `timezone.now().date()` (TZ-aware), not `date.today()` (naive server-local).
- **Shape consistency**: `compute_yearly_summary` and
  `get_team_monthly_summary` each have two paths (pre-computed via MonthlyKPI
  and dynamic via client-filtered ticket query). Both paths MUST return the
  same dict shape.
- **Empty-batch handling**: `compute_monthly_kpi` deletes the MonthlyKPI when
  no active batches exist OR when total tickets is 0. Do not change this to
  a "zero-filled" KPI — the absence of a record is the signal for "no data".

## Upload Validation Invariants

- `validate_upload(file_obj, policy_name)` MUST be called before
  `file_obj.read()` in every file-reading endpoint. The validator peeks
  the first 16 bytes for magic-signature checking and seeks back to 0, so
  the subsequent `read()` starts at the correct position.
- Three policies: `ticket_import` (10MB, 50K rows, 200 cols),
  `evidence` (10MB overridable via plugin config, non-tabular),
  `mapping_test` (5MB, 1K rows, 200 cols).
- `enforce_table_dimensions` must be called after `mapper.read_file()` to
  reject highly-compressible files that expand beyond row/column budgets.

## Concurrency Invariant

`import_batch` uses `select_for_update()` on the existing-batch row inside
`transaction.atomic()`, with an `IntegrityError` catch for the race fallback.
Override logic marks the old batch `is_overridden=True` BEFORE creating the
new batch. Do not reorder these operations.

## Filter options read from MonthlyKPI, never scan tickets

The `tickets` action builds `available_fields` and `filter_options` from `MonthlyKPI.field_breakdowns` (at most 12 rows), never by
reading tickets. A new filterable field goes into `_build_field_breakdowns` (`analytics.py`).

Pinned by `test_tickets_filter_options_do_not_scan_every_ticket`, which reads the SQL: a scan in Python costs one query too, so
a query count cannot show it. `import_batch` also calls `compute_monthly_kpi()` itself, on purpose: `TestCase` never runs
`on_commit`.

## Integration with Overtime

The `Client` model is the existing bridge. KPI may add a nullable/data-owned
link table with a one-way FK from KPI → `overtime.OvertimeLog`; core overtime
must never add an FK or import back into KPI. This preserves disable safety:
disabling KPI preserves the link table and changes no overtime code; uninstall
KPI drops only its own link table. The overtime app must remain installed while
KPI is installed because Django resolves the FK during app loading/migrations.
Use lazy model strings to avoid Python import cycles, not to pretend the apps
are independently installable.

For event-driven integration (such as future auto-matching), connect signals
in `plugin.py ready()` and disconnect every receiver in `plugin.py disable()`.
Optional plugin dependencies such as `audit_log` must be imported lazily with
a no-op fallback. Never reference KPI's reverse accessor (`ot.ticket_links`)
from overtime/core code, serializers, or views.

## Manual Ticket–Overtime Links (Phase 1)

`TicketOvertimeLink` belongs to the KPI plugin and links one
`OvertimeLog` to one `NormalizedTicket`. It has a unique constraint on the
pair, cascades when either source row is deleted, and stores manual/auto link
metadata plus review status. Link search is scoped to the requester's own or
managed non-overridden batches; it must never expose all tickets to regular
users.

Link mutation is object-authorized: only the overtime owner, their TL, or
admin/superuser may create/update/delete/review. HR can view all links but is
not a mutator by virtue of the public plugin `manage` manifest. Client and
month must match between overtime and the KPI batch. Non-KPI frontend files
must access `TicketLinkSection` through `getPluginComponent`, never a direct
KPI import.

## Structured Overtime References (Phase 3)

Core `OvertimeLog.ticket_references` is an optional list of up to 20 trimmed
strings (each max 200 characters), stable-deduplicated by the shared matching
normalization. It is a core field, not a KPI dependency: disabling or
uninstalling KPI leaves overtime CRUD and this field intact. KPI auto-match
checks structured references first and falls back to tokenized free-text
`evidence`; core overtime code never imports KPI. The auto-match candidate
query must include overtime rows with structured references even when free-text
`evidence` is empty; the ticket-only form flow depends on this.

**Form UX invariant (2026-08-12):** `OvertimeFormDialog` shows exactly ONE
evidence field at a time. When `evidence_type === "ticket"`, only the
structured `ticket_references` input is rendered (free-text `evidence` is
hidden). When evidence_type is email/call/other, only the free-text `evidence`
field is rendered. Both fields remain in form state and API payloads regardless
of evidence_type (mixed evidence allowed). **Exports** (CSV + Excel) populate
the Evidence and Reference Code columns from `ticket_references` joined as
`", "` when `evidence_type === "ticket"`; non-ticket entries use the raw
`evidence`/`reference_code` fields; structured references fill only empty
export cells and never hide existing values. `RecordDetailModal` shows
"Ticket References" for ticket-type entries and also preserves any existing
Evidence/Reference Code values; non-ticket entries show the standard fields.

## Auto-Match Review (Phase 2)

`auto_match_links_on_batch_import` runs with `transaction.on_commit` after a
new non-overridden batch is saved. It matches only exact normalized evidence
tokens for the same user/month and compatible batch clients; substring matches
are forbidden. Suggestions are `link_method='auto'` and
`review_status='pending'`, and duplicate races are harmless. The signal must
be connected only in `plugin.py ready()` and disconnected in `plugin.py
disable()`. Review is restricted to the overtime owner's TL or admin; HR and
overtime owners cannot approve/reject auto-match suggestions solely from
public plugin permissions.

## Percentile Statistics (p50/p75/p90)

- `MonthlyKPI` has `p50/p75/p90_resolution_hours` (FloatField, nullable).
- Computed in `analytics.compute_monthly_kpi` via nearest-rank: $P_p = x[\lfloor n \cdot p \rfloor]$.
- Exposed via `MonthlyKPISerializer`, `monthly_summary`, trend data.
- Frontend: `TicketKPIStats` shows p50/p90 cards (more robust than averages).

## Period-over-Period Comparison

- `monthly_summary` accepts `?compare_month=YYYY-MM-DD` (first of month).
- Returns `comparison` with previous values + deltas (`*_delta` = current - previous). Deltas are `null` when either month lacks data.
- Frontend: `useTicketKPIDashboard` auto-computes previous month. `KPICard` renders delta badges (green=improvement, red=regression). `lowerIsBetter` inverts color for resolution-time metrics. Query key includes `compareMonth`.

## Upload mapping, bulk review, remembered choice

- `preview` and `import_batch` accept `field_mapping_overrides` (our field to their column); an override wins over the profile and
  counts for that call only. `save_mapping_overrides=true` writes it to the shared `ExportProfile`, for its creator or an
  admin only. The screen hides the checkbox for others, but the server decides.
- `bulk_review_batches` applies the rule of `review_batch` per batch and answers `{reviewed, skipped}`: one refused batch never fails
  the rest. Row selection is keyed by batch id, never by index.
- The last profile and clients are kept per user in `localStorage` (`utils/lastUploadSelection.ts`). A choice that is no longer allowed is
  dropped, and it never replaces what the user picked now.

## Upload flow no longer requires the month up front

`TicketUploadViewSet.analyze` now returns `suggested_month` (`YYYY-MM-01`),
the majority month across the file's own detected `created_at` values
(`ColumnMapper.suggest_month`, `mapping_engine.py`) — omitted when no date
column was detected or nothing in it parsed. The frontend
(`TicketUploadPage.tsx`) no longer blocks the Analyze button on `!month`; an
explicit choice the user already made is never overridden, but an unset month
is filled from the response. If neither the user nor the file supplies one,
Analyze stops with a toast rather than silently falling through to a bad
`monthDate`. `UploadForm.tsx`'s Analyze button is gated on `!file` only now.

## Core-coupling audit

- Team scope uses core `get_team_member_ids()` (`_get_tl_team_members`, `_is_tl_for_user`); never re-derive it.
- `normalize_ticket_id` IS core's `normalize_ticket_reference`.
- `TicketOvertimeLinkViewSet.perform_update` authorizes the link's current owner AND the new target.
- Config schema is only `max_file_size_mb`.
- Nav: `/ticket-kpi/team`, `/team-management`, `/dashboard` carry `pluginName: "ticket_kpi"`.
- `delete_kpi_on_batch_remove` ignores overridden batches, like `compute_monthly_kpi`.
## Documents and Import Tickets naming

- User-facing copy: `KPIEvidence` is shown as **Documents** and the ticket upload as **Import Tickets** ("Imports Review" for the Line Manager batch page). API paths, model, query keys and file names keep the old names on purpose (label-only rename, no migration). Core overtime `evidence` is a different feature.
- `/ticket-kpi/upload` has its own nav entry (Skills & KPI). When a Line Manager (or admin) views a member's dashboard the header shows **Import for member** (routes to `/ticket-kpi/upload?for=<userId>`); a viewer who may not import sees no button.
- Line Manager squad view: Team Performance has a **Documents** tab (`TeamDocumentsPanel`, hook option `squad: true`). The API already scopes to `_get_tl_team_members` (Managers excluded); `get_object` 404s a Manager's document before the permission check, pinned by `test_tl_cannot_reach_a_managers_document`.
- `/ticket-kpi/team` nav item is `exact`, or it highlights together with `/ticket-kpi/team-management`.
- Team KPI card fills use `toneFillClass`, not raw palette classes.
- Leader moves: access is recomputed per request from the member's current `italian_tl`/`albanian_tl`; data never moves. Pinned by `test_team_moves.py`. Never cache or copy a leader's roster. Item 69 in `docs/workflow-invariants.md`.
- `getEvidence` follows every API page (50 per page); the squad panel drops the leader's own documents.
- Backup: all ticket_kpi models + media are covered; guard test fails if a file-storing model is excluded.

## Leader import, status groups and breakdown

See `docs/workflow-invariants.md` item 69 (g)-(k): `upload_scope.py` (target rules, client rule, replace rule), `uploaded_by`, `status_groups.py`, `unmapped_statuses` / `status_overrides`, `categories?client_id&status_group` (`analytics.get_breakdown`), null trend months, signal and error hardening. Tests: `test_leader_upload.py`, `test_stabilise.py`, `test_breakdown_filters.py`. Frontend: `BreakdownSection`, `RankedBars`, `rankBreakdown`, `KPITrendChart`.

## Team export formats

See docs/workflow-invariants.md item 69 (m). Profile fields `keep_columns` and `date_format`; reader `plugins/ticket_kpi/export_reader.py`; The "Backup" profile: `manage.py seed_backup_profile` (13 columns, day-first dates). Real exports hold customer names and stay out of git.

## Year pack and naming

Tracked source: `docs/workflow-invariants.md` item 96. `reports/year-pack/` on `TicketKPIReportViewSet`;
content in `plugins/ticket_kpi/year_pack.py`, formats in `apps/dashboard/year_pack.py`. UI names are
Performance (My / Team / admin); code, URLs and permissions stay `ticket_kpi`.

## Team workspace: PM view, sorting and row export

- The three team endpoints resolve their roster in `_team_roster`: a leader gets their own team; a PM must pass a paired `line_manager_id`. Pinned by `test_team_workspace.py`.
- `dashboard/tickets/` takes `ordering` from `TICKET_SORT_COLUMNS` only; any other value is a 400.
- `dashboard/tickets_export/` (CSV, formula-safe, `export` throttle) follows the list's period and filters; `team=true` is the leader's roster. It never allows a PM to export another person's rows.
- The member table's low-SLA filter and SLA tones use `utils/slaTone.ts`.
- Team percentiles come from every resolved ticket of the roster (`_team_percentiles`), never from averaging members' figures. `monthly_summary` returns `subject` (team, seniority) for the member header.
- Records sort on the server through `DataTable`'s `server.sort`; phones use the "Sort tickets" select.
