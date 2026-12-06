# Leave Requests Mockup Port & Table Sizing

Port the layout, density, zero-pill styling, and interactive workflows from `leave request mockup/` onto the admin Leave Requests workspace (`frontend/src/pages/admin/LeaveRequestsPage.tsx`), while fixing `DataTable` column squeezing and wrapping across both admin Leave Requests and the employee/team `LeavePage` (`frontend/src/pages/leave_management/LeavePage.tsx`), and translating all mockup colors to the repository's root `DESIGN.md` semantic tokens.

## Terms

- **Semantic tokens**: The app's CSS-variable-backed Tailwind classes and helpers in root `DESIGN.md` (such as `bg-muted`, `border-line-subtle`, `tone.ts`, and `tableStyles.ts`). **Avoid:** raw palette classes, `slate-*`, `blue-*`.
- **Zero-pill styling**: The mockup's rule of rendering team codes, counts, and inline statuses as plain typographic text or hairline bars instead of rounded pill badges. **Avoid:** pill badges, rounded-full chips.

## Why

The live Leave Requests page does not match `leave request mockup/`—its 7 `StatCard`s wrap into a 6+1 grid, its filter bar wraps across multiple rows, and narrow `DataTable` columns squeeze elements like `1 pending` onto two lines. The goal is to bring the mockup's optimized sizing, compact layout, and review ergonomics into the real app using the root `DESIGN.md` token system.

## Locked decisions

### 1. Surface scope (`q1`)

**Decision: Option C — Full mockup port on Admin Leave Requests plus table column sizing (`meta.priority`) on Employee `LeavePage`.**

| Option | UX | Correct | Risk | Cost |
| --- | --- | --- | --- | --- |
| A: Admin Leave Requests only, plus shared DataTable/Badge wrapping fix | mixed | good | good | good |
| B: Full mockup redesign on both Admin and Employee/Team Leave pages | good | mixed | poor | mixed |
| **C: Full mockup port on Admin Leave Requests plus table column sizing (`meta.priority`) on Employee `LeavePage`** | **good** | **good** | **mixed** | **good** |

- **Why A lost:** Leaves the employee/team `LeavePage` table columns without `meta.priority` sizing, so narrow columns continue to squeeze at laptop widths.
- **Why B lost:** Forces admin-only multi-employee KPI strips and grouped views onto a personal employee view and widens the blast radius across two different API/hook shapes.
- **Trade-off on C:** Weakest axis is risk because touching two page suites widens the test surface slightly, though the employee-side edit is limited to column priorities.

### 2. Design system reconciliation (`q2`)

**Decision: Option A — Keep mockup layout, density, and zero-pill styling, translated to root `DESIGN.md` semantic tokens.**

| Option | UX | Correct | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Keep mockup layout, density, and zero-pill styling, translated to root `DESIGN.md` semantic tokens** | **good** | **good** | **good** | **good** |
| B: Copy the mockup's raw Tailwind palette classes directly into the app | good | poor | poor | good |
| C: Keep existing app `GlassCard`/`StatCard`/`Badge` styling and only adjust spacing | poor | good | good | good |

- **Why B lost:** Violates root `DESIGN.md` by introducing raw `slate-*`, `blue-*`, `emerald-*`, and `red-*` palette classes that break theme consistency.
- **Why C lost:** Preserves the visual clutter (7 separate `StatCard`s, pill badges, `GlassCard` elevation) that caused the divergence from the mockup.
- **Trade-off on A:** Best or tied on every axis; it costs nothing here.

### 3. KPI strip consolidation (`q4`)

**Decision: Option A — Replace all 7 `StatCard`s with the single bordered 4-cell interactive KPI strip (`Total`, `Pending review`, `Leave type mix` bar, `Low balance watch`).**

| Option | UX | Correct | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Replace all 7 `StatCard`s with the single bordered 4-cell KPI strip** | **good** | **good** | **mixed** | **good** |
| B: Keep separate `StatCard`s but trim to 4 cards so they fit one row | mixed | good | good | good |
| C: Keep all 7 `StatCard`s unchanged | poor | good | good | good |

- **Why B lost:** Misses the mockup's unified bordered strip, proportional type-mix bar, and click-to-filter interactions.
- **Why C lost:** Keeps the 6+1 orphan card grid.
- **Trade-off on A:** Weakest axis is risk because `Low balance watch` (vacation balance `<= 5` days) is computed from the loaded employee rows (50-row page size) unless a dedicated server count is added later.

### 4. Workspace toolbar consolidation (`q5`)

**Decision: Option A — Adopt the 2-tier workspace toolbar, moving `From`/`To` into a `Date range` popover with presets and removing the redundant `All Users` select and `Columns` visibility toggle.**

| Option | UX | Correct | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Adopt the 2-tier toolbar with `Date range` popover and remove redundant `All Users` and `Columns` controls** | **good** | **good** | **mixed** | **good** |
| B: Adopt the 2-tier toolbar but keep the `Columns` visibility toggle and `All Users` dropdown | mixed | good | good | good |
| C: Keep the existing `LeaveFilterBar` layout unchanged | poor | good | good | good |

- **Why B lost:** Keeps redundant controls that crowd the single-row filter bar at laptop widths.
- **Why C lost:** Leaves multi-row wrapping and separate status/type chip bars in place.
- **Trade-off on A:** Weakest axis is risk because existing `LeaveFilterBar` unit tests asserting on inline `From`/`To` date inputs will need updating (note: `DataTable` still exposes its `Columns` menu whenever columns declare `meta.priority` per `DataTable.tsx:519`).

### 5. Table engine (`q7`)

**Decision: Option A — Keep `DataTable` with `meta.priority` sizing, mockup cell layouts, sticky `Review leave` CTA, and footer totals.**

| Option | UX | Correct | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Keep `DataTable` with `meta.priority` sizing, mockup cell layouts, sticky `Review leave` CTA, and footer totals** | **good** | **good** | **good** | **good** |
| B: Replace `DataTable` with custom raw HTML tables copied from the mockup | good | poor | poor | mixed |

- **Why B lost:** Breaks `docs/table-header-contract.md`, `tableStyles.ts`, and `node scripts/table-header-audit.mjs`, and drops existing row selection and keyboard accessibility.
- **Trade-off on A:** Best or tied on every axis; it costs nothing here.

## Routine choices

- **Table wrapping fix (`q3`)**: Add `meta.priority` and tuned widths on Leave columns (`LeaveUserGroupedTable.tsx`, `LeaveRequestsTable.tsx`, and `useLeaveColumns.tsx`), plus `whitespace-nowrap` on `Badge` (`frontend/src/components/ui/badge.tsx`) and inline status chips so `1 pending` never wraps.
- **Vacations modal enhancements (`q6`)**: Add the employee `Previous`/`Next` stepper (with `Left`/`Right` arrow navigation), the 12-month rhythm strip, and the pinned `Awaiting review` zone with balance-overdraft warnings and quick reject reason chips in `UserLeaveRequestsModal.tsx`. Omit client-side same-team overlap warnings.
- **Frontend-only scope (`q8`)**: Omit `Revert to pending` and admin `Log Leave` dialog; keep `Export CSV`, `Approve`, `Reject`, and `Delete` using existing `leaveService.ts` endpoints.

## Verified facts

- `DataTable.tsx` writes `{ width: size, maxWidth: size }` onto non-flex, non-actions cells, and `LeaveUserGroupedTable.tsx` previously capped `pendingCount` at `size: 110` with no `meta.priority` (so priority auto-fit never activated).
- `frontend/src/components/ui/badge.tsx` lacked `whitespace-nowrap`, causing `<Clock /> 1 pending` to wrap inside ~86px of inner content width.
- `useLeaveRequestsServerData.ts` already returns server `status_counts` for `total`, `pending`, `approved`, `rejected`, `vacation`, `sick`, and `recovery_holiday`.
- `leaveService.ts` provides `getAdminRequests`, `approve`, `reject`, `bulkApprove`, `bulkReject`, and `deleteRequest`, with no `revertPending` endpoint.
- `leave request mockup/` has no `graphify-out/graph.json` (`false`).

## Risks

- `Low balance watch` in the 4-cell KPI strip reflects balances present in the currently loaded server page (50 rows per page) until/unless a backend aggregate is added.
- Updating `LeaveFilterBar`, `LeaveUserGroupedTable`, and `UserLeaveRequestsModal` will require updating their corresponding Vitest test files and running `node scripts/table-header-audit.mjs`.

## Deferred

- Client-side same-team overlap warning in `UserLeaveRequestsModal.tsx` (omitted in `q6`; revisit if a backend overlap endpoint is added).
- `Revert to pending` and admin `Log Leave` dialog (omitted in `q8` to keep this pass frontend-only).

## Open threads

None.
