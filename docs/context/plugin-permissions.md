# Plugin Permission and Render-Surface Context

Read this file for plugin permissions, permission dialogs, plugin metadata,
sidebar injection, or render-surface work.

## Permission model

`BasePlugin.get_permission_actions()` declares only capabilities the plugin
actually uses. Default actions are `view` and `manage`; add `configure` or
`export` only when an endpoint maps to that action. `PluginPermission` retains
four database actions for compatibility.

- `is_public` is separate from role/group grants and overrides them — **except
  when a denied role matches** (see below).
- Unspecified actions are explicit deny.
- Admin access is an implicit bypass in the permission UI, not a role row to
  duplicate.
- TL role codes are combined as one Team Leader category in the UI.
- Control Room users and CR-only admins are scoped separately from ordinary
  plugin role access.
- Plugin permission POST and resource-access group mutations are superuser
  only; GET permission metadata is admin-authorized.
- Validate `allowed_groups` as existing integer Group IDs before any M2M or
  permission-row mutation; perform changes atomically.

### Role denial (`denied_roles` / `denial_override_roles`)

`PluginPermission` also carries two M2M role sets (added 2026-10-01 for the HBPR
redesign). `has_access(user, *, role_ids=None, group_ids=None)` resolves in
exactly this order:

1. staff/superuser → **allow** (implicit bypass, unchanged);
2. a denied role matches and no override role matches → **deny**;
3. `is_public` → allow;
4. an `allowed_roles` match → allow;
5. an `allowed_groups` match → allow;
6. otherwise deny.

Denial therefore **beats `is_public`** — that is the whole point: Organigrama,
Skills and Ticket KPI stay public for ordinary employees while an HBPR-only user
is refused. An elevated role listed in `denial_override_roles` restores access,
so a multi-role HBPR+HR/TL/CR-admin keeps the other role's access. **Never list
`employee` as a denial override** — it would silently cancel every denial.

`denies_access(user, *, role_ids=None)` is the side-effect-free predicate
(staff/superuser → False; reads both M2M sets through `.all()` so a
`prefetch_related` cache is honored — callers checking many rows must prefetch
both fields, as `get_user_permissions` does). `active_metadata()` must skip a
denied plugin **before** its self-service fallback, or a blocked plugin's routes
and injection slots still register in the frontend.

Manifests declare these as `denied_roles` / `denial_override_roles` alongside
`roles`/`public`; `validate_manifest` validates them exactly like `roles`, and
sync always reconciles manifest-owned denial/override roles even when
`reset=False` (administrator customization of `allowed_roles`/`public` keeps the
existing reset policy).

## Render-surface invariant

A permission grant is useful only when an authorized render surface consumes
it. Valid surfaces are:

1. An `app`-layout route plus discoverability through hardcoded navigation or
   a mounted `sidebar`/`sidebar-nav` slot.
2. A mounted user-shell slot (`sidebar`, `sidebar-nav`, `header-mobile`, or
   `header-desktop`) whose component gates visibility appropriately.
3. An `admin`-layout route or `admin-sidebar-nav` slot behind the correct admin
   route guard.
4. An `hr`-layout route (2026-09-20, payroll plugin) behind `HRRoute` —
   `usePluginRouteObjects("hr")` in `frontend/src/components/routing/
   AppRoutes.tsx` filters `plugin.routes` by this layout value and splices
   them into the `/hr/*` route group. There is no `hr-sidebar-nav` injection
   slot; discoverability is a plain entry in `frontend/src/components/layout/
   hooks/useVisibleNavItems.ts` (`roles: ["hr"]`) — adding the route alone
   does not add a sidebar link.

Every declared slot must have a matching `PluginSlot`; unknown slots are
silent no-ops. Metadata alone does not render a link. Admin-only routes must
not be exposed through ordinary user-shell navigation.

## Action vocabulary is fixed

`PluginPermission.ACTION_CHOICES` is exactly `view`, `manage`, `configure`,
`export`, and `validate_manifest` in `apps/plugins/services/permission_manifest.py`
raises `Unsupported plugin action(s)` on anything else. Never invent a
per-feature action (`manage_users`, `manage_skills`, …) — the row cannot be
seeded and every non-staff user is denied. To scope inside a plugin, re-apply
the authority its own admin surface requires in the viewset (see the
`check_authority` hook in `plugins/data_import/`).

## Removal safety

`python manage.py remove_plugin <name>` deletes `plugins/<name>/` and
`frontend/src/plugins/<name>/`, and cleans `AppRoutes.tsx`,
`usePluginManagement.ts`, `frontend/src/plugins/index.ts` and the CI workflow.
Two blind spots decide whether removal is safe:

1. **Step 9 detects cross-plugin *Python* imports only.** A TypeScript import
   of plugin code is reported as `[OK] No cross-plugin imports found`.
2. **Step 5 matches frontend files by *filename*** against PascalCase /
   camelCase / kebab-case variants of the plugin name, and only under
   `pages/admin`, `pages/analytics` and `components/admin`. A component named
   for its function rather than its plugin is invisible to it.

So: **core code and other plugins must never statically import a plugin's
modules.** Expose the component through `frontend/src/plugins/index.ts` and
consume it via `getPluginComponent(pluginName, componentName)` behind a
core-owned wrapper that gates on `usePlugins().activePlugins` — the pattern
used by `PluginSlot`, `OvertimeFormDialog` (ticket_kpi `TicketLinkSection`)
and `components/admin/PluginImportButton` (data_import). Removal then
degrades to nothing rendered instead of a build failure.

Before claiming a plugin is removable:

```bash
grep -rn "plugins/<name>" frontend/src --include=*.ts --include=*.tsx \
  | grep -v "^frontend/src/plugins/<name>/"
python manage.py remove_plugin <name> --dry-run
```

Only `frontend/src/plugins/index.ts` may appear in the grep output.

Dropping tables goes through `PluginTableManager.drop_plugin_tables`, which
re-validates every table against a fresh introspection pass and the plugin's
own prefix and quotes the identifier before it reaches raw SQL. Keep that
guard: the table list must never flow from a caller into `DROP TABLE`
unchecked.

## Plugin workflow

- Plugin-owned routes come from authorized active metadata, not static route
  duplication.
- Plugin pages gate manage/export/configure controls with the corresponding
  permission callbacks.
- `ready()` registration and `disable()` cleanup must be paired and
  idempotent.
- Plugin service URLs use the shared Axios base contract; never duplicate the
  `/api` prefix.
- When removing a plugin, use the documented `remove_plugin` workflow and do
  not recreate removed `budget`, `email_notifications`, or `export` plugins.

## Disabled plugins (2026-10-18)

`PluginEnabledMixin` (a base of `PluginPermissionMixin`) returns 403 when the Plugin row is `is_enabled=False` (staff and superusers included; absent row = allowed). Tests that create a Plugin row via `update_or_create` must pass `is_enabled=True` (model default is False). Any test counting queries on a plugin viewset includes this one check.
