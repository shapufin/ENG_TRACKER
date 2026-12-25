# Maintenance mode

> Load when touching `core/maintenance/`, `apps/dashboard` maintenance state,
> the DRF authentication classes, the login/refresh/MFA views, the
> `/api/dashboard/maintenance/` endpoint, `MaintenanceGate`, `MaintenancePage`,
> the Global Settings **Maintenance** tab, or the admin banner.

## What it is

A site-wide switch (Global Settings → Maintenance) that closes the platform to
everyone except staff admins.

| Piece | File |
|---|---|
| Model (singleton `pk=1`, `db_table='dashboard_maintenance_state'`) | `apps/dashboard/models/core.py` → `MaintenanceState` |
| Single source of truth (cache + self-heal + exemption) | `core/maintenance/state.py` |
| 503 contract | `core/maintenance/exceptions.py` → `MaintenanceModeActive` |
| DRF enforcement | `core/maintenance/authentication.py` (wired in `DEFAULT_AUTHENTICATION_CLASSES`) |
| Public status + staff PATCH | `apps/dashboard/viewsets.py` → `MaintenanceView`, `/api/dashboard/maintenance/` |
| Read/write service + audit | `apps/dashboard/services/maintenance.py` |
| SPA gate | `frontend/src/components/maintenance/MaintenanceGate.tsx` (mounted in `App.tsx` inside `AuthProvider`, above `PluginProvider`) |
| SPA screen | `frontend/src/components/maintenance/MaintenancePage.tsx` |
| Admin control | `frontend/src/pages/admin/components/MaintenanceControlCard.tsx` (Global Settings tab, `?tab=maintenance`) |
| Admin reminder | `frontend/src/components/layout/MaintenanceBanner.tsx` (in `AdminShell`) |

## Invariants

> The tracked source of truth for this feature is `docs/workflow-invariants.md` item 37;
> open/deferred items live in `docs/backlog.md` (both git-tracked). This file adds the
> file map and the traps an implementer hits first.

1. **One state reader.** Nothing outside `core/maintenance/state.py` may query
   `MaintenanceState` for the gate or cache it. `MaintenanceState.save()` clears
   the cache; the self-heal `UPDATE` clears it explicitly and bumps `updated_at`.
2. **Fail open.** Cache outage, missing table, or any read error = inactive.
   Maintenance must never be the reason every request 500s.
3. **Enforcement lives in DRF authentication**, not middleware. Django's
   `AuthenticationMiddleware` sees JWT users as anonymous; a middleware would
   guard nothing the auth classes do not already guard.
4. **Exemption is `is_staff or is_superuser`.** A role-only CR admin
   (`cr_admin` without `is_staff`) is **not** exempt — deliberate.
5. **503 body is `{"detail": ..., "code": "maintenance"}`** plus
   `Retry-After: 60`. The SPA switches on `code`, never on the status alone
   (502/503/504 already mean "backend down" in `lib/api.ts`).
6. **The status GET must never 503.** `MaintenanceView.get_authenticators()`
   returns `[]` for GET so a stale non-staff bearer token cannot break the one
   call the maintenance screen depends on.
7. **Refresh is blocked before rotation.** `CustomTokenRefreshSerializer`
   checks maintenance before `super().validate()`, so
   `BLACKLIST_AFTER_ROTATION` never consumes the token and the session resumes
   when maintenance ends.
8. **`ends_at` self-expires on read** (bounded idempotent `UPDATE`). No
   scheduler job. Auto-expiry is noticed within the 60 s cache TTL; a manual
   toggle is instant because every write clears the cache.
9. **503 is not an auth failure.** `lib/api.ts` must not call
   `clearAuthAndRedirect()` and must not serve the offline cache on a
   maintenance 503; `AuthContext.bootstrap` keeps the stored user;
   `QueryContext` skips the "Failed to load data" toast.
10. **Gate placement matters.** Above `PermissionProvider`/`PluginProvider`, or
    locked-out users mount fetchers that 503 and toast behind the page.
11. **`/login?admin=1` is the only keyhole** to the sign-in form while closed
    (the maintenance screen's "Administrator sign in" link carries it). Plain
    `/login` renders the maintenance screen for everyone else — without this,
    `ProtectedRoute` bounces a signed-out visitor to the form and they never
    see the page. The login form maps a 503 to maintenance copy on the
    password step AND the MFA steps, never "invalid password".
12. **Health endpoints stay public** (`/api/health/live/`, `/api/health/ready/`)
    so orchestrators do not restart containers during the window.
13. **`force_authenticate` bypasses the gate.** Tests for it must use real JWTs
    (`RefreshToken.for_user(...)` + `client.credentials(...)`).
14. **The `scheduler` service is not gated** — due plugin jobs still write
    during maintenance. Stop the scheduler or disable the plugin if that is not
    wanted.
15. **The status endpoint has its own throttle scope** (`maintenance: 120/min`,
    plus the production literal in `settings_production.py` and the scope list
    in `config/test_deployment.py`). The SPA polls every 30 s while closed /
    every 5 min otherwise; the shared `anon` bucket (100/hour) would 429 the
    page after ~50 minutes.
16. **The request interceptor skips the proactive token refresh for
    `/dashboard/maintenance/`** — the endpoint ignores auth server-side, and a
    near-expiry access token would otherwise abort the status call before it
    is sent (the maintenance screen would never appear).
17. **The gate requires `!authLoading` and reloads only when `!exempt`.** A
    gate that treats "session still loading" as "locked out" reload-loops on
    every staff boot (page → staff resolved → reload).
18. **Branding rides in the cached state** (`site_name` + raw `logo_path`);
    a `SiteBranding` write clears the maintenance cache. A warm status GET
    costs zero queries. A blank stored name falls back to the default.
19. **A copy-only PATCH while off preserves a pre-staged `ends_at`** — only a
    real off-transition clears the window. "Save message" works while off.
20. **The Django admin form is read-only**; the admin GUI's `apply_update` is
    the single write path.
21. **Audit actions**: switch changes are `MAINTENANCE_ON`/`MAINTENANCE_OFF`,
    refused sign-ins are `MAINTENANCE_BLOCKED` (never `LOGIN_FAILED` — a
    window of refusals must not read like a brute-force burst). Copy edits on
    an active window are not audited.

## Refocus exception

`useMaintenanceStatus` sets `refetchOnWindowFocus: true` and `staleTime: 0`,
alongside `PluginContext` and `usePluginPermissions`. A kill switch flipped
elsewhere must be seen when the user returns to the tab; do not add a
`staleTime` to it.

## Tests

- Backend: `apps/dashboard/tests/test_maintenance.py` (status, toggle, gate,
  expiry, cache, audit, health).
- Frontend: `components/maintenance/*.test.tsx`, `lib/api.maintenance.test.ts`,
  `context/AuthContext.maintenance.test.tsx`,
  `pages/admin/components/MaintenanceControlCard.test.tsx`,
  plus the maintenance cases in `GlobalSettingsPage.test.tsx`,
  `AdminShell.test.tsx`, `LoginPage.test.tsx`.
- Gates: full backend suite, full vitest, `control-audit`, `surface-audit`,
  `modal-audit`, `admin-routes.test.mjs`, `visual-route-manifest.test.mjs`.
