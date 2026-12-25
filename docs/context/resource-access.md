# Resource Access Context

Read this file for `/admin/resource-access`, Group/UserGroup membership, or
plugin group grants.

## Architecture

`/admin/resource-access` is a searchable, paginated group directory. Each
group opens `/admin/resource-access/groups/:groupId` for member management.
Both routes are under `SuperuserRoute` and `AdminShell`.

- Groups use `StandardResultsPagination` with page size 25, query parameter
  `page_size`, and maximum 100.
- Group listing annotates `member_count` and orders by `name`, then `id`.
- Member candidates exclude existing members and inactive users and are
  paginated.
- UserGroup search covers username, email, first name, and last name with
  deterministic ordering.
- UserGroup creation validates active users, rejects duplicates, and converts
  race-condition `IntegrityError` to a 400 response.

## Permission and mutation rules

- Group/UserGroup create, update, delete, and bulk delete are superuser-only;
  staff admins may list/retrieve.
- Plugin permission mutation is superuser-only. `allowed_groups` must be a
  list of existing integer Group IDs; booleans and unknown IDs are invalid.
- Empty `allowed_groups` means no group grant, not public access.
- Validation completes before permission rows or M2M relations mutate; updates
  are atomic.
- Bulk deletion removes selected groups, memberships, and allowed-group rows,
  but never roles or user roles. The response includes affected plugin/action
  access.

## Frontend rules

- Directory and member search/page state is URL-driven with `useSearchParams`.
- Query keys include group ID, search, page, and page size wherever applicable.
- Search resets page to 1; placeholder data preserves prior results during
  refetch.
- Add-member search debounces 250ms and does not flash a false empty state
  while waiting.
- Member changes invalidate members, group detail, and directory counts, but
  do not invalidate plugin queries.
- Use `extractApiErrorMessage` for mutation errors so DRF field-level errors
  are not hidden behind a generic detail fallback.
