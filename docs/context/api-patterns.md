# API patterns

How the Django REST Framework backend exposes APIs and how the frontend calls them. Rules only; for a full example read
`apps/overtime/viewsets.py` and `frontend/src/services/overtimeService.ts`.

## 1. Viewset mixins

Order matters: a mixin only wraps what stands to its right. The live example is `OvertimeLogViewSet`: role blocks first
(`HbprBlockedMixin`, `HrOnlyBlockedMixin`), then `IdempotentCreateMixin`, `SuperuserPermissionMixin`, `HRReadOnlyMixin`, the
queryset filter (`PersonalOnlyFilterMixin` or `TeamLeaderFilterMixin`), `MonthlyLockMixin`, `BulkActionMixin`, `ModelViewSet`.

| Mixin | Purpose |
|---|---|
| `HbprBlockedMixin`, `HrOnlyBlockedMixin` | Refuse users who hold only that role |
| `SuperuserPermissionMixin` | Superusers bypass the permission checks |
| `HRReadOnlyMixin` | Pure HR (`is_hr_only()`) is view-only; HR with a leader role keeps write |
| `StaffFilterMixin` | Filters the queryset for non-staff through `filter_for_regular_user()` |
| `PersonalOnlyFilterMixin` | Own rows only, unless `workspace_ids` is given |
| `TeamLeaderFilterMixin` | A leader also sees their team |
| `MonthlyLockMixin` | Past months are locked; stands before `BulkActionMixin` |
| `BulkActionMixin` | `bulk_approve`, `bulk_reject`, `bulk_delete` |
| `PluginPermissionMixin` | `PluginPermission` rows per action, and a disabled plugin answers 403 |
| `CacheInvalidationMixin` (`core/mixins/cache.py`) | Clears related cache keys |

All others are in `core/mixins/permissions.py`. Leader scope for overtime and standby is `owned_by_leader_q`, never a list of
team members (`docs/role-movement-checklist.md`).

## 2. Serializers

Use one serializer to read and one to write, chosen in `get_serializer_class`.

### The login response body must match `/users/users/me/`

`AuthContext` hydrates the user object from **two** sources: `data.user` in the
login response on sign-in, and `GET /api/users/users/me/` (plain
`UserSerializer`) on every reload. If those two disagree on a field's shape,
the field silently changes shape across a page refresh.

So `CustomTokenObtainPairSerializer.validate` builds `data['user']['techs']`
with the same `serialize_assignments()` helper `UserSerializer.get_techs` uses
— nested `level` object. The **JWT claim itself** (`token['techs']`, set in
`get_token`) is the only place allowed to use the flatter `level_code` string,
because that payload is attached to every request. Keep the two deliberate and
separate; never "simplify" by pointing the response body at the token helper.

### Reverse OneToOne is not populated by `select_related`

`UserProfileSerializer` nests `UserSerializer`, and `TeamSerializer` nests it
again as `team_leader`. Every one of those nested serializers reaches
`user.profile` — a **reverse** OneToOne. `UserProfile.objects.select_related('user')`
populates the forward side only, so `user.profile` refetches, and the refetched
instance has none of the parent queryset's prefetches. That turns any
`profile.<related>.all()` inside `UserSerializer` into one query per row.

Two defences, use both:

1. Prefetch every path that reaches a nested `UserSerializer`, including the
   non-obvious ones — `UserProfileViewSet` needs
   `teams__team_leader__profile__tech_assignments__*` on top of its own
   `tech_assignments__*`, because `teams_detail` serializes team leaders.
2. Make the read resilient. `serialize_assignments()` checks
   `_prefetched_objects_cache` and falls back to a single `select_related`
   query, so an unprefetched path costs 1 query instead of 1-per-related-row.
   Same precedent as `UserSerializer.get_client_ids`.

Regression guard: `apps/users/tests_app/test_tech_levels.py`
`TechLevelQueryBudgetTests` seeds users **who also lead teams** and asserts the
Tech query count is identical at 5 and 21 rows. Count by table, not by SQL
shape — a bulk prefetch over a single id renders as `WHERE id = 1`, not
`IN (1)`, so shape cannot tell a prefetch from a lazy read.

## 3. URLs

**Frontend service URL convention (CRITICAL)**: The shared axios instance
(`lib/api.ts`) already ends its base URL in `/api` (`API_BASE_URL` in `lib/constants.ts`). Frontend
service paths must NOT repeat the `/api` prefix — the axios baseURL prepends
it automatically.

- **Core app services**: use `api.get('/overtime/logs/')` → resolves to
  `/api/overtime/logs/`.
- **Plugin services**: use `BASE = "/plugins/<name>"` → resolves to
  `/api/plugins/<name>/...`.
- **WRONG**: `BASE = "/api/plugins/<name>"` → resolves to
  `/api/api/plugins/<name>/...` → 404.

The backend mount point (`/api/plugins/<name>/`) is the URL the browser sees, NOT the path the frontend
service passes to axios. Frontend tests mock the API layer and do not
validate URL paths, so a wrong `BASE` constant passes all tests silently.

## 4. Query parameters

| Param | Used By | Description |
|---|---|---|
| `workspace_ids` | `PersonalOnlyFilterMixin` | Comma-separated workspace IDs for scoping |
| `date_from`, `date_to` | `PersonalOnlyFilterMixin` | Date range filter |
| `ignore_date_filter=true` | `PersonalOnlyFilterMixin` | Show all dates, not just current month |
| `status` | `filterset_fields` | Filter by status |
| `client` | `filterset_fields` | Filter by client ID |
| `search` | `SearchFilter` | Full-text search |
| `page`, `page_size` | DRF pagination | Pagination |
| `role` | `UserProfileViewSet` | Admin Users role tab (`italian_tl`/`albanian_tl`/`no_tl`); server-side mirror of `UserFilterTabs` |
| `tech` (comma-joined) | `UserProfileViewSet` | Tech-facet filter, e.g. `?tech=1,2`; use `getlist('tech')` + split-on-comma, not a bare repeated param — see the array-param rule in `docs/context/frontend-patterns.md` |

**`UserProfileViewSet` (`/users/profiles/`) vs `UserViewSet` (`/users/users/`)**:
the Admin Users table is fed by `userService.getProfiles()` → `UserProfileViewSet`,
*not* `UserViewSet` — `UserViewSet.stats` (`/users/users/stats/`) is a separate
endpoint only for the KPI cards. A list-filtering or facet-count feature for
the Admin Users page belongs on `UserProfileViewSet`; adding it to `UserViewSet`
first (an easy mistake — its permission/role logic looks identical) is dead
code the frontend never calls.

## 5. OpenAPI

The public schema endpoint is `/api/schema/` and must return OpenAPI 3.0.3 JSON with the configured API title and representative core paths. Keep schema smoke tests in `config/test_deployment.py`; use `HTTP_HOST="localhost"` because test settings do not allow Django's default `testserver` host.

Hand-written viewsets need `@extend_schema` above `@action`.
