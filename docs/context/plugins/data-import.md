# Universal Data Import Plugin

Read this file before touching `plugins/data_import/`, adding an import
target, or changing an admin page's import entry point.

## Shape

- Backend: `plugins/data_import/` — `importers/` (one module per target),
  `viewsets.py`, `models.py` (`ImportProfile`, `ImportBatch`).
- Frontend: `frontend/src/plugins/data_import/` — `components/`,
  `pages/DataImportPage.tsx`, `services/dataImportService.ts`.
- Shared parsing lives in `core/utils/tabular_file.py`
  (`read_tabular_file`, `suggest_mapping`, `resolve_mapping`) and is also
  used by `ticket_kpi`. Never reimplement it.

## The importer is the single source of truth

An importer fully describes its target. **Never branch on `target_key` in the
frontend** — if a target needs something the UI cannot express, extend the
schema, not the components.

`BaseImporter` (`plugins/data_import/importers/base.py`) declares:

| Member | Purpose |
|---|---|
| `get_fields()` | `ImportField[]` — the columns the target accepts |
| `get_alias_suggestions()` | field key → lowercase column aliases for auto-detect |
| `get_dedupe_keys()` | field keys used to match an existing record |
| `get_options()` | `ImportOption[]` — what the options panel renders |
| `get_sample_rows()` | fallback static valid rows for template generation |
| `get_dynamic_sample_rows()` | live sample rows populated with real DB entities if present |
| `get_reference_data()` | dict of lookup tables for the Excel "Reference Data" sheet |
| `get_field_dropdowns()` | field key → list of allowed strings for Excel Data Validation |
| `check_authority(user)` | denial reason, or `None` to allow |
| `permission_scope` | the plugin action (`view`/`manage`/`configure`/`export`) |
| `icon` / `page_route` | target-picker icon and the admin page that owns the data |
| `prepare_batch()` / `finalize_batch()` | optional two-pass hooks |
| `commit_row(..., dry_run, context)` | the write; must write nothing when `dry_run` |

`ImportOption.option_type` is `bool`, `string`, `secret` or `choice`.
`depends_on` (e.g. `{"password_strategy": "fixed"}`) hides an option until
its dependency holds. `plugins/data_import/test_importer_contract.py`
enforces the whole contract across every registered importer.

## Registered targets

| target_key | Model | Dedupe | Authority |
|---|---|---|---|
| `users` | `User` + `UserProfile` | username | staff |
| `clients` | `overtime.Client` | code | staff |
| `teams` | `users.Team` | code | staff |
| `techs` | `users.Tech` | code (upper-cased) | staff |
| `leave_balances` | `LeaveBalance` | user+type+year+carry_over | staff |
| `public_holidays` | `PublicHoliday` | date+calendar+country | staff |
| `skill_categories` | `SkillCategory` | code | `skills` plugin manage |
| `skills` | `Skill` | code | `skills` plugin manage |
| `user_skills` | `UserSkill` | user+skill | `skills` plugin manage |
| `control_room_access` | `ControlRoomAccess` | user | `control_room:manage` |
| `overtime_logs` | `overtime.OvertimeLog` | username+date+client_code | staff |
| `standby_logs` | `standby.StandbyLog` | username+date | staff |
| `wages` | `payroll.WageAssignment` | username | `payroll` plugin manage |

### Tech levels in the `users` and `techs` targets

`techs` takes an optional semicolon-separated `levels` column (`L1;L2;L3`),
ranked by position. It is **additive only**: a listed level that is missing gets
created, existing ones keep their rank, and levels absent from the cell are
never deleted — a spreadsheet typo must not wipe grades people already hold.
Blank cell leaves the scale alone, per the importer-wide blank rule. The work
happens in `TechImporter.commit_row`, which calls `super()` first (levels live
in a separate table) and then syncs; `dry_run` creates nothing.

`users` takes `tech_codes` as comma-separated codes, each optionally carrying a
level after a colon: `INFRA:L3,DB`. A bare code means "assign, leave any
existing grade alone" — the same semantics as a plain Tech id everywhere else.
An unknown level, or a level belonging to a different Tech, is a row error
naming the offending pair (`INFRA:L9`), never a silent skip.

### The TL chain in the `users` target

`users` has both the role booleans (`is_italian_tl` / `is_albanian_tl`) and the
per-person links (`italian_tl_username` / `albanian_tl_username`). The booleans
grant or revoke the role, the usernames set the leader links.

Links are resolved in `_resolve_tl_id` and deferred, because leaders can name each other in one file: `prepare_batch` records
every username, a leader that exists is linked at once, one named elsewhere in the file waits in `context["deferred_tls"]`
for `finalize_batch`. A leader found nowhere and a row naming itself are row errors; a blank cell keeps the link.

### `leave_requests` — individual dated leave, separate from `leave_balances`

Creates one `LeaveRequest` per date range (target `leave_requests`,
`plugins/data_import/importers/leave_requests.py`), distinct from
`leave_balances`'s year totals. Built because the calendar reads
`LeaveRequest` rows directly (`frontend/src/lib/calendarEvents.ts`), not a
separate event table — importing only a balance total gives no calendar
entries. Rows land `approved` by default, same convention as
overtime/standby. `LeaveRequest.clean()`'s two rules (end not before start, at
least one business day in range) are never invoked by bulk creation, so the
importer replicates them as explicit row checks rather than silently letting a
zero-business-day range through. Dedupe key is `(username, request_type,
start_date, end_date)` — no natural single-field key exists. **Does not touch
`LeaveBalance`** — import `leave_balances` separately for correct
remaining-days math; this importer only creates the calendar-visible request
rows.

### Logical-match keys are coarser than the data

`overtime_logs` matches on `username + date + client_code` and `standby_logs` on
`username + date` (`get_dedupe_keys`, used only for skip-vs-update — neither model
has a DB uniqueness constraint, an overlap check replaced it). Both models allow
several logs per person per day, so a second genuine shift on the same day is read
as a repeat and skipped. *Update existing* does not
help — it overwrites the same record once per row. Widening the keys with
`start_time` is the fix if this matters; it would also change how a corrected
re-upload behaves (edited time creates a second log instead of updating one).

With *Update existing*, a row without `start_time`/`end_time` prefers the
hours-only entry of that day; if several entries still match, the row is refused.

Related: creating a user also creates their default vacation balance, so
`leave_balances` rows all skip as "already exists" unless *Update existing* is on,
even against an empty database.

### `wages`

Gross **monthly** wages only (there is no yearly input anywhere — the
calculator divides `WageAssignment.gross_monthly_wage` by monthly standard
hours). Payroll draft runs are still only ever produced as a side effect of
the OT/standby importers' `generate_draft_payroll` option (below); `wages` is
the only Payroll-owned target.

- **Match** = the user's most recent active assignment
  (`filter(user, is_active=True).order_by("-effective_from").first()`), the
  same row the page's `find()` picks, so the "Download CSV" export round-trips.
- **In-place update**: *Update existing* edits that row; blank cells keep the
  current value (including `effective_to`, which is never cleared by a blank).
  Without it a matched user is skipped as `User already has an active wage
  assignment.`
- **Errors**: unknown username, negative wage, `effective_to <
  effective_from`, and a day-level overlap with another active row (the
  serializer's rule). A second wage sharing a *calendar month* without sharing
  a day is a **warning**, because `resolve_for_month` errors later on two
  same-month wages.
- **Guarded import**: `plugins.payroll` is imported lazily; when Payroll is
  missing the target's `check_authority` denies it, so it never appears in
  `/targets/`.
- **HR grant**: the `data_import` manifest grants `view`/`manage` to `hr`, and
  migration `0002_grant_hr_data_import_access` applies it to already-seeded
  databases. Per-target authority still applies — HR only reaches targets it
  already manages (e.g. `wages` via payroll `manage`).

### `overtime_logs` / `standby_logs`

These importers exist now, after a design pass covering `MonthlyLockMixin` and
the `PayrollRunEntry` guard (`docs/workflow-invariants.md`):

- **Why `create` needed no bypass.** `MonthlyLockMixin` only gates
  `update`/`partial_update`/`destroy` via `check_object_permissions`, never
  `create`. Both importers write through the ORM directly (`OvertimeLog.
  objects.create(...)` / `StandbyLog.objects.create(...)`), bypassing the
  viewset entirely — the same pattern every other importer already uses — so
  past-month rows import with no special-casing.
- **Rows are created already `approved`.** These targets are documented as
  for finished, already-known-good months; `commit_row` sets `status=
  "approved"`, `approved_by=context["actor"]`, `approved_at=timezone.now()`
  on create. Existing rows matched on update are left alone (their
  approval state is never touched by re-import).
- **`hours` vs. `start_time`/`end_time`.** Both models' `save()` recomputes
  `hours` from the time range whenever both `start_time` and `end_time` are
  set — unconditionally, including on a plain re-save. The importers mirror
  this: when a row supplies both times, `hours` is not required and is
  ignored (the model computes it); otherwise `hours` is required. On
  **update**, a blank `start_time`/`end_time` cell leaves the existing times
  alone (same "leave this alone" invariant as below) — setting only one of
  the pair, or neither, never overwrites the other.
- **Optional draft payroll generation.** Both importers add a
  `generate_draft_payroll` bool option (only listed by `get_options()` when
  `plugins.payroll` is importable — see `importers/payroll_draft.py`).
  `commit_row` records every `(year, month, user)` touched in
  `context["payroll_periods_users"]`; `finalize_batch` (real commit only,
  never `dry_run`) hands that to
  `payroll_draft.generate_draft_runs_for_periods`, which per period: skips if
  a `draft`/`finalized` `PayrollRun` already exists for that year/month;
  skips if no active rule set resolves for the 1st of that month; calls
  `WageAssignment.resolve_for_month` per user **defensively** (it raises
  `ValidationError` for a missing/ambiguous wage — the underlying
  `generate_draft_run` has no such guard and would abort the whole period on
  the first raise) and excludes any user it raises for; then creates the
  `PayrollRun` and calls `generate_draft_run` for the remaining eligible
  users inside their own `transaction.atomic()` savepoint. **The whole
  per-period body is wrapped in `try/except Exception`** — a failure here
  (Payroll-side bug, unexpected exception) is recorded as a skip with a
  reason, never re-raised, because `finalize_batch` runs inside the same
  outer `transaction.atomic()` as the row commits in
  `DataImportViewSet.commit()`; letting it propagate would roll back the
  entire already-successful log import, not just the payroll side-effect.
  The result (`runs_created`/`runs_skipped`/`users_without_wage`) is stored
  on `context["payroll_result"]` and surfaced by `DataImportViewSet` as a
  `payroll` key in both the `preview` and `commit` responses (mirroring how
  `users`' one-time `credentials` are surfaced) — always generated
  server-side per target, no frontend branching needed. This only ever
  produces a **draft** run; finalizing it is a separate, explicit step in
  Payroll's own admin UI, same as any other run.

## Shared helpers

Never copy these into an importer: `importers/helpers.py` has `resolve_user`
(username, then email; an ambiguous email is no match), `parse_bool(value,
default=None)` (blank returns `default`; `None` means "leave alone") and
`is_blank`. `base.row_error_from_exception` is the one row-error envelope:
`ValueError` is a readable row error, anything else is logged and reported as
"Unexpected error". `parsing.py` holds cell coercion (`_parse_value`),
`_build_mapped_rows` and the template builders; `viewsets.py` is HTTP only.

## Invariants

- **Core never imports plugin code.** Admin pages mount
  `@/components/admin/PluginImportButton` (core-owned), which resolves the
  plugin's button through `getPluginComponent("data_import",
  "ImportPageButton")` and renders nothing when the plugin is inactive or
  gone. A direct `@/plugins/data_import/...` import from core would break
  `npm run build` on removal — `remove_plugin`'s cross-reference sweep is
  **Python-only**, and its frontend sweep matches *filenames* against the
  plugin name, so `ImportPageButton.tsx` is invisible to it. Verify with:
  `grep -rn "plugins/data_import" frontend/src | grep -v "^frontend/src/plugins/data_import/"`
  → only `frontend/src/plugins/index.ts` may match (removal step 8 cleans it).
- **Per-target authority.** The plugin's `manage` grant only says the tool may
  be used. Each importer re-applies the authority its own admin surface
  requires via `check_authority` (`importers/authority.py`), so one grant does
  not unlock every target. `/targets/` lists only targets the caller may
  import, which is also what hides the per-page button. The same scoping
  applies to `ImportProfileViewSet` (list + create/update) and to
  `DataImportViewSet.batches` — `row_errors` quotes values from the failed
  rows (usernames, emails, team codes), so history is not readable across
  targets. Denials are memoized per request in `ImporterAccessMixin`;
  without it, listing targets re-queries each importer's permission.
- **A committed import is never reported as failed.** `_record_batch` wraps
  the `ImportProfile`/`ImportBatch`/audit writes and swallows their errors:
  the rows are already committed, so a bookkeeping failure must not surface
  as a 400 that invites the admin to re-run and duplicate work.
- **An empty cell means "leave this alone" — for booleans too, and this now
  holds on every importer's update path.** `parse_bool` (`importers/helpers.py`) returns `None` for a blank cell and `_build_field_values` skips it. A default there would
  silently switch disabled records back on. Only the create path of `PublicHolidayImporter` uses a default.
- **A blank required field on create is a clean row error, not a DB
  exception.** `CodeKeyedImporter.commit_row` only checked the dedupe `code`
  key; other `required=True` fields (typically `name`) fell through to
  `Model.objects.create()` and surfaced whatever the DB raised. It now loops
  `self.get_fields()` for every `required` key other than `code_key` that is
  also in `scalar_fields`/`bool_fields`, and returns `["<key> is required."]`
  when any is blank — **before** `objects.create()` runs. This check is
  **create-only**: on update, a blank required field still means "leave this
  alone" (`_build_field_values` already skips it), matching the invariant
  above — do not extend the check to the update path, that was tried and
  reverted during design because it would reject a legitimate "just update
  the Active flag" row that leaves `name` blank on purpose. A field resolved
  through `resolve_relations` (e.g. `skills.category_code`) is not covered by
  this loop — those already raise their own `ValueError` inside
  `resolve_relations` and do not need it.
- **The downloadable template marks required columns.** `_template_frame`
  appends `" *"` to a required field's header label (column list and sample
  row keys). `core/utils/tabular_file.normalize_columns` strips a trailing
  `"*"` before the alias-matching lowercase compare, so `suggest_mapping`/
  `resolve_mapping` still auto-detect `"Name *"` against the plain `"name"`
  alias when a filled-in template is re-uploaded — verify this holds with
  `test_downloaded_sample_imports_cleanly` in `test_viewset_hardening.py`
  before changing either function.
- **Platform action vocabulary.** `PluginPermission.ACTION_CHOICES` is fixed at
  `view`/`manage`/`configure`/`export`, and
  `validate_manifest` in `apps/plugins/services/permission_manifest.py` raises on
  anything else. Never invent per-target plugin actions.
- **Upload limits before parsing.** `_read_file` checks
  `max_file_size_mb` against the declared upload size *before*
  `read_tabular_file` runs, then the row limit after. All three write
  endpoints go through it.
- **Template parameter is `file_format`, not `format`.** DRF reserves `format`
  for renderer negotiation and answers 404 for an unknown value.
- **Templates are generated from the schema**, never checked in, so a sample
  can never drift from the fields its importer accepts.
- **Skill ratings go through `UserSkill.save()`** so the skills `post_save`
  signal writes `SkillRatingHistory`; pass the importing admin as
  `last_updated_by` (from `context["actor"]`). Never write history rows
  directly. `Skill.display_order` was removed in migration `0005`.
- **Secrets never persist.** `_sanitize_options_for_storage` strips
  `default_password` before an `ImportProfile` or `ImportBatch` is written.
- **The audit record is written after the data transaction commits**, so a late
  failure cannot erase the history of what already ran. One `log_action`
  entry per batch, never per row, with action `data_import` — which had to be
  added to `AuditLog.ACTION_TYPES` (migration `audit_log/0006`). Django does
  not enforce `choices` on `.create()`, so an unlisted action writes fine but
  `get_action_display()` returns the raw code and the audit filter cannot
  select it.
- **Profiles are soft-deleted**; the queryset filters `is_active=True`.
- **Empty Control Room scope means no visibility**, not global visibility —
  the importer warns rather than silently granting nothing.

## Dynamic Sample Files, Excel Dropdowns & Reference Directory

Sample CSV and XLSX files are generated dynamically from live system data:
1. `get_dynamic_sample_rows()` populates sample rows with real active teams, managers, line managers, clients, techs, and users from the database, falling back cleanly to `get_sample_rows()` on empty databases.
2. Excel templates (`.xlsx`) use `openpyxl` to build:
   - **Sheet 1**: Styled template with frozen header row, auto-fit columns, and in-cell Excel Data Validation dropdowns (`get_field_dropdowns()`).
   - **Sheet 2 (`Reference Data`)**: Formatted directory tables listing all existing valid active entities (`get_reference_data()`).
   - **Re-upload compatibility**: `read_tabular_file` reads Sheet 1 (`sheet_name=0`) by default, so Sheet 2 is completely transparent to the importer on re-upload.
3. **Resilient normalization**: `normalize_columns` in `core/utils/tabular_file.py` strips both trailing `*` and parenthetical/bracketed example hints (e.g. `Team Code (e.g. ENG, HR)` -> `team code`) to guarantee seamless auto-mapping on re-upload.

## Adding a target

1. Write `plugins/data_import/importers/<target>.py`. Reuse
   `CodeKeyedImporter` (`importers/catalog.py`) when the model is matched on a
   unique code; otherwise subclass `BaseImporter`.
2. Mix in the right authority from `importers/authority.py`.
3. Decorate the class with `@register` (raises on a duplicate `target_key`).
   `importers/__init__.py` imports every module in the package, so no list to edit.
4. Mount `<PluginImportButton targetKey="<target>" invalidateKeys={[[...]]} />`
   (from `@/components/admin/PluginImportButton`) in that page's header. No
   other frontend change is required — and never import the plugin's
   `ImportPageButton` directly.
5. `python manage.py test plugins.data_import` — the contract tests cover the
   new target automatically.

## Testing notes

- Plugin URLs are mounted from the runtime plugin registry at import time, so
  they are absent in tests when the plugin row is disabled. Exercise views
  directly (`ViewSet.as_view({...})(request, ...)` + `force_authenticate`), as
  every test module here does; do not reach for URL paths.
- Page tests whose header mounts `PluginImportButton` need
  `vi.mock("@/context/PluginContext", () => ({ usePlugins: () => ({ activePlugins: [], isLoading: false }) }))`.
  With no active plugin the button renders nothing, which also exercises the
  removal/disable path.
- Test-only importers registered by `test_data_import.py` and
  `test_importer_contract.py` stay in the module-level `_REGISTRY` for the
  whole session. Contract tests therefore select shipped importers by module
  (`type(i).__module__.startswith("plugins.data_import.importers.")`), never
  by target-key prefix.
