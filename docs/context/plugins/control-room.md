# Control Room Plugin Invariants

## Scope and ownership

- **Plugin**: `plugins/control_room/` — read-only scoped projection of
  existing standby data. NOT a second user system or standby model.
- **Models**: `ControlRoomAccess` (OneToOne `auth.User`),
  `ControlRoomTeamScope` (FK to existing `apps.users.Team`).

## Critical invariant

Empty team scope for a non-admin user means NO visibility, NOT global
visibility. `scope_service.get_allowed_team_ids()` returns `None` for
global (admin), `set()` for empty, `{1,2}` for scoped. Callers MUST
distinguish `None` from `set()`.

## Permission model

Staff/superuser bypass everything. Non-staff need an active
`ControlRoomAccess` record. `PluginPermissionMixin` is NOT used for
dashboard access — `ControlRoomAccess` IS the permission. Access
management (CRUD) is `IsCRAdminOrStaff` (staff/superuser OR active
`cr_admin` role, `is_cr_admin` in `core/mixins/permissions.py`).

## Dashboard API

`/api/plugins/control_room/dashboard/{summary,roster}/`. All scoped via
`scope_service`. The frontend hardcodes `status_mode=approved_only` and
`include_rejected=false` — the CR dashboard is a clean read-only view of
approved standby only. The `trend` endpoint still exists but is no longer
called by the frontend. Status modes `pending_approved` and `all` remain
available on the backend for other consumers.

## Dashboard page

`/control-room/dashboard` (`ControlRoomDashboardPage`): primary UI for CR
users. Default date range = current calendar month. Uses `PageShell` +
`GlassCard`. Three view modes via `CRViewTabs`: Roster (default, one row
per person via `aggregateByUser`), By Team (`aggregateByTeamThenUser`),
By Day. All views share the same `useControlRoomDashboard` data —
switching tabs does NOT refetch. Roster `page_size=500` for client-side
aggregation.

## Aggregation utils

`utils/rosterAggregation.ts`: `aggregateByUser` (one row per person),
`aggregateByTeamThenUser` (grouped by team then user).

## Access API

`/api/plugins/control_room/access/` (CR admin/staff CRUD),
`/access/{id}/teams/` (add/remove scope), `/access/me/` (self-info),
`/access/create_cr_user/` (one-step user + CR access + scopes; payload:
`username`, `email`, `password` ≥6 chars, optional `team_ids` list, names,
`is_active`; 201 on success, 400 on validation errors, 403 for non-admin),
`/access/update_cr_user/` (single-user edit: basic info + scopes),
`/access/bulk_update_cr_users/` (bulk: `user_ids` 1–100, `team_ids`
optional, `is_active` optional; returns `{updated_count, failed_ids}`).
Bulk `team_ids` replaces scopes and the admin UI must make that
destructive scope replacement explicit; empty scope remains no visibility,
never global.

## CR admin assignment

Full admins assign `cr_admin` via user create/edit;
`_set_cr_admin_role(user, active=True)` is idempotent and seeded by
`0003_seed_cr_admin_role`.

## Frontend routes

`/control-room/dashboard` (app) and `/admin/control-room/access` (admin),
lazy-loaded via `frontend/src/plugins/index.ts`. The access admin UI uses
Page + Hook + Components, shared DataTable, and dialogs; no inline
per-row scope selectors. Grant/edit/revoke flow through dialogs; bulk
`team_ids` replacement must remain explicit and partial failures must
stay visible. Distinguish access/team query errors from empty data and
invalidate `admin/profiles` after access mutations. Keep
`CRBulkCommandDrawer` separately for the core UsersPage CR-only workflow.

## Audit logging

Best-effort via `plugins.audit_log.signals.log_action`. Passes
`ip_address=''` and `user_agent=''` (not `None` — `AuditLog` has
`blank=True` but not `null=True`).

## React Query keys

Include `dateFrom`, `dateTo`, `selectedTeamIds` (array), `search`,
`rosterPage`, `page_size` (500). Never use constant keys when
scope/date/team/status/page changes.

## Roster pagination

Backend `page_size` 1–500 (default 50). Frontend sends 500 for
client-side aggregation. `rosterPage` resets to 1 on any filter change
via `wrapFilterChange` (no setState-in-effect).

## Removal

`python manage.py remove_plugin control_room` for full code sweep. Does
NOT affect core standby/team/user data.
