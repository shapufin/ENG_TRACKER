# ENG_TRACKER — Phased read-only review: findings

- **Reviewed revision:** `main` @ `6733463d` (pulled `0b3a21bf..6733463d`; #421 Skills progression, #422 TL scorecard Skills readiness, #423 CI fix)
- **Mode:** read-only. No source file was changed; only this folder was written.
- **Environment:** Linux, Python 3.12.16 + Django 6.1.4 (matches CI `python-version: 3.12` and `requirements.txt`), Node 22.24.0, SQLite. PostgreSQL and E2E servers were not available.
- **Companion files:** `plan.md` (phases), `checks.md` (every check with evidence), `progress.md` (status), `claude-md-proposals.md` (rules to add).

## How to use this file (for the fixing agent)

1. Read `CLAUDE.md`, `AGENTS.md`, and `docs/workflow-invariants.md` (items 38, 52, 69) first.
2. Fix findings in the **Fix order** below. Each finding is self-contained: location, invariant, evidence, suggested fix, and the test to add.
3. Keep one PR per finding group (they touch disjoint files). Branch from `origin/main`; stage explicit paths only.
4. Gates per PR: targeted Vitest, `npx tsc -b`, `npx eslint <touched>`, `npx prettier --check <touched>`, `npm run build`; backend: `ruff`, `manage.py check`, `makemigrations --check`, `manage.py test <app>`.
5. Re-verify each line number before editing. They are valid at `6733463d`.

## Summary

The baseline is healthy. Every CI gate run here passed, except that the full Vitest suite had load-related timeouts (F-9-01). The latest commits (#421–#423) enforce permissions server-side, as the Skills progression plan requires. No high-severity or security defect was found. The findings are invariant drift (business-month and keydown rules), test-suite robustness, OpenAPI schema gaps, and stale documentation.

| Severity | Count |
|---|---|
| High | 0 |
| Medium | 2 |
| Low | 8 |
| Info | 5 |

| ID | Sev | Area | Title | Status |
|---|---|---|---|---|
| F-7-01 | Medium | Frontend / TL scorecard | `LogReviewDeliveryDialog` derives current period and today from UTC browser clock | Confirmed |
| F-7-02 | Medium | Frontend / HR | `HRPersonnelDetailPanel` global ArrowUp/ArrowDown handler without guard | Confirmed |
| F-9-01 | Low | Frontend tests | 16 Vitest tests (6 files) time out in full suite, pass in isolation | Confirmed (flaky) |
| F-7-03 | Low | Frontend / hours logs | `buildCurrentMonthDateParams` uses browser-local month | Confirmed |
| F-7-04 | Low | Frontend / payroll, control room | Month defaults from `new Date().getMonth()` | Confirmed |
| F-7-05 | Low | Frontend / dashboard | `ActivityTimeline` animates without reduced-motion handling | Confirmed |
| F-0-01 | Low | Backend / API schema | New Skills viewsets missing from OpenAPI (drf_spectacular W001/W002) | Confirmed |
| F-0-02 | Low | Frontend / Skills | 2 ESLint warnings in `useSkillsGridVirtualizer.ts` | Confirmed |
| F-9-02 | Low | Backend tests | Hard-coded future dates without clock pinning (same class as #423) | Risk, unverified |
| F-10-01 | Low | Docs | Backlog has stale open items; README links to missing `docs/reviews/*` | Confirmed |
| F-1d-01 | Info | Backend / ticket_kpi | Mixed TL helpers (`has_team_leader_role` vs `profile.is_team_leader`) | Inconsistency |
| F-1a-01 | Info | Backend / Skills | `team_fields` counts inactive Fields | Needs product decision |
| F-1a-02 | Info | Backend / Skills | `cohort_count` includes viewer in `matrix` scope, excludes in `scorecard` scope | Needs product decision |
| F-10-02 | Info | Frontend | Duplicate `plural` helpers (backlog item still open) | Confirmed |
| F-10-03 | Info | Docs | Docs say Django 6.1.1; `requirements.txt` pins 6.1.4 | Confirmed |

## Fix order

1. F-7-01, F-7-03, F-7-04 (one PR: business-month helper adoption)
2. F-7-02 (keydown guard)
3. F-9-01 (test robustness), then F-9-02 (audit)
4. F-0-01, F-0-02 (schema + lint warnings)
5. F-7-05, F-10-02 (small cleanups)
6. F-10-01, F-10-03 (docs)
7. Info items F-1a-01, F-1a-02, F-1d-01: ask the product owner first; do not change behaviour silently.

---

## Medium

### F-7-01 — `LogReviewDeliveryDialog` uses UTC browser clock for current period/today

- **Location:** `frontend/src/plugins/tl_scorecard/components/LogReviewDeliveryDialog.tsx:23-24`
  ```ts
  const currentPeriod = () => new Date().toISOString().slice(0, 7);
  const todayIso = () => new Date().toISOString().slice(0, 10);
  ```
- **Invariant:** `docs/workflow-invariants.md` item 38(c) and AGENTS.md Frontend Rules: the current month comes from `currentBusinessMonthKey()` (Europe/Tirane).
- **Evidence:** `toISOString()` is UTC. `lib/date-format-utils.test.ts:192` shows the intended behaviour: `currentBusinessMonthKey(new Date("2026-10-31T23:30:00Z"))` is `"2026-11"`. The UTC slice gives `"2026-10"`.
- **Repro:** Freeze the clock at `2026-10-31T23:30:00Z` (00:30 on Nov 1 in Tirane) and open the dialog in create mode. The default period is October and the date is Oct 31.
- **Impact:** A TL logging a review delivery between 00:00 and 01:00/02:00 Tirane time on the 1st of a month gets the previous period by default. It is recorded against the wrong month unless they notice. The dialog is used by `TLScorecardPage.tsx:28` and `records/EditRecordDialog.tsx:5`.
- **Suggested fix:** Use `currentBusinessMonthKey()` for the period and the equivalent business-day helper from `lib/date-format-utils.ts` for today. If there is no business-today helper, add one next to `currentBusinessMonthKey` and use the same `Intl` Europe/Tirane formatting.
- **Test to add:** In `LogReviewDeliveryDialog.test.tsx`, use `vi.setSystemTime(new Date("2026-10-31T23:30:00Z"))` and assert the default period is `2026-11` and the date is `2026-11-01`.

### F-7-02 — `HRPersonnelDetailPanel` hijacks ArrowUp/ArrowDown globally

- **Location:** `frontend/src/pages/hr/components/HRPersonnelTable.tsx:101-112`
  ```ts
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowUp") { e.preventDefault(); onPrev(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); onNext(); }
  };
  window.addEventListener("keydown", onKeyDown);
  ```
- **Invariant:** `docs/workflow-invariants.md` item 38(b) and AGENTS.md Frontend Rules: global `keydown` handlers use a guard like `shouldIgnoreCalendarKey`.
- **Evidence:** There is no check for `e.defaultPrevented`, modifier keys, editable targets (`input`, `textarea`, `select`, `[contenteditable]`), or `role=listbox/menu/option` targets. The handler calls `preventDefault()` unconditionally.
- **Impact:**
  - Arrow keys can no longer scroll the side panel body (`DialogBody`).
  - Arrow keys in any focused control inside or above the panel (Radix Select or menu, text input) switch to another person instead.
  - The navigation is surprising and can make keyboard-only users lose their place (accessibility).
- **Suggested fix:** Reuse `shouldIgnoreCalendarKey` (or a generic guard extracted from it) at the start of the handler. Also return early on `e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey`. Consider scoping the listener to the dialog content element instead of `window`.
- **Test to add:** In `HRPersonnelTable.test.tsx`, fire ArrowDown on an `<input>` or a combobox inside the panel and assert `onNext` is not called. ArrowDown on the panel body should still navigate (current behaviour).

---

## Low

### F-9-01 — Full Vitest run: 16 tests in 6 files time out; all pass in isolation

- **Evidence:**
  - Full run `npx vitest run --reporter=dot`: `Test Files 6 failed | 746 passed (752)`, `Tests 16 failed | 5051 passed (5067)`, duration 193.9s on 12 CPUs. Causes: 8× "Test timed out in 5000ms", 1× "Test timed out in 20000ms", and `findBy*` misses (`Approve 201`, `Approve 301`, `Alice Smith`, `Anna Rossi`) cascading from slow renders.
  - Isolated rerun of the same 6 files: `Test Files 6 passed (6)`, `Tests 102 passed (102)`.
- **Files and tests:**
  - `src/pages/team/TeamManagementPage.test.tsx` (7 tests: bulk approve grouped overtime and standby, single-record approval, selection clearing, bulk panel reject reason, columns menu)
  - `src/pages/admin/GlobalSettingsPage.test.tsx` (4: two-factor confirmation cancel, read-only for non-superuser, logo file input, business timezone)
  - `src/pages/admin/components/AdminDashboardWidgets.test.tsx` (2)
  - `src/pages/admin/HbprAssignmentsPage.test.tsx` (1)
  - `src/pages/admin/LeaveRequestsPage.test.tsx` (1)
  - `src/plugins/tl_scorecard/pages/HbprWorkspacePage.test.tsx:565` (1)
- **Impact:** Under CPU contention (shared runners, parallel agents), CI can go red for no code reason. AGENTS.md "Flaky-test rule" requires recording this and opening a follow-up.
- **Suggested fix:** Profile these tests: they are heavy page-level renders. Options, best first:
  1. Reduce work per test (mock heavy child components and the virtualizer).
  2. Raise `testTimeout` per file (`vi.setConfig` or a `{ timeout }` option) only for page-level suites.
  3. Cap workers in `vite.config.ts` test config.
  Do not weaken assertions.
- **Verification:** Run the full suite twice in a row on CI-equivalent hardware with 0 failures.

### F-7-03 — `buildCurrentMonthDateParams` uses browser-local month

- **Location:** `frontend/src/lib/query-date-utils.ts:4-12`, used by `hooks/useOvertimeQueries.ts` and `hooks/useStandbyQueries.ts`.
- **Invariant:** item 38(c).
- **Evidence:** `new Date(new Date().getFullYear(), new Date().getMonth(), 1)` is the browser's local timezone, not Europe/Tirane.
- **Impact:** A user whose browser is in a different timezone (travel, a misconfigured laptop) gets the wrong default month window near month boundaries. Lower than F-7-01 because most users are in CET/CEST, where the Tirane month matches local time.
- **Suggested fix:** Derive `YYYY-MM` from `currentBusinessMonthKey()` and build `date_from` and `date_to` from it (first and last day of that month).
- **Test to add:** Unit test with `vi.setSystemTime("2026-10-31T23:30:00Z")` expecting `date_from: "2026-11-01"`, `date_to: "2026-11-30"`.

### F-7-04 — Month defaults from `new Date().getMonth()`

- **Locations:**
  - `frontend/src/plugins/payroll/pages/PayrollRunsPage.tsx:72` (`newMonth` default for the create dialog; the year is already server-derived, per the comment at L74)
  - `frontend/src/plugins/payroll/pages/PayrollCalendarPage.tsx:72` (`selectedMonth`)
  - `frontend/src/plugins/control_room/pages/ControlRoomDashboardPage.tsx:43-45` (`endOfMonthISO`)
- **Invariant:** item 38(c).
- **Impact:** These are defaults only, and the user can change them. For payroll, the month can disagree with the server-derived business year on Dec 31 / Jan 1 near midnight.
- **Suggested fix:** Parse the month from `currentBusinessMonthKey()`.

### F-7-05 — `ActivityTimeline` animates without reduced-motion handling

- **Location:** `frontend/src/components/dashboard/ActivityTimeline.tsx:46-50` (`motion.div` with `initial`, `animate`, and a staggered `transition`). Its only consumer is `pages/dashboard/PersonalDashboardView.tsx:101`.
- **Invariant:** CLAUDE.md motion rule (use `useReducedMotion` / `useMotionTransition`). The only `MotionConfig` in the app is in `export/PrintDocument.tsx`, so there is no app-level `reducedMotion="user"`.
- **Suggested fix:** Use the project's `useMotionTransition` helper (or `useReducedMotion()` to set `initial={false}`).
- **Test to add:** Mock `useReducedMotion` → true; assert no `initial` offset/opacity is applied.

### F-0-01 — New Skills viewsets missing from the OpenAPI schema

- **Evidence:** `manage.py check --deploy --settings=config.settings_production` exits 0 with 88 drf_spectacular warnings (68 W001, 20 W002): 44 from tl_scorecard and 8 from skills. The new ones from #421:
  - `plugins/skills/viewsets.py` `SkillReadinessViewSet` and `SkillProgressionViewSet`: no `serializer_class` and no `@extend_schema`, so their responses cannot be introspected.
  - `plugins/skills/serializers.py` `SkillFieldSerializer.get_categories` and `SkillStandardRevisionSerializer.get_publisher_name`: there are no return type hints.
- **Impact:** Generated API docs and clients lack these endpoints' shapes. There is no runtime effect.
- **Suggested fix:** Add `@extend_schema(responses=...)` (inline serializers are fine) and type hints such as `-> list[dict]` and `-> str | None`. Do not change response payloads.
- **Check:** The deploy check output no longer lists these 4 symbols.

### F-0-02 — ESLint warnings in `useSkillsGridVirtualizer.ts`

- **Location:** `frontend/src/plugins/skills/hooks/useSkillsGridVirtualizer.ts:33` (`react-hooks/incompatible-library`, React Compiler skips the `useVirtualizer` hook) and `:67` (`react-hooks/exhaustive-deps`, missing `scrollRef`).
- **Evidence:** `npm run lint` reports 0 errors and 2 warnings.
- **Suggested fix:**
  - L67: add `scrollRef` to the dependency array (a ref object is stable, so this is harmless).
  - L33: the incompatible-library warning is expected for TanStack Virtual. Either keep it with a short `eslint-disable-next-line` and a reason, or add `"use no memo"` per the React Compiler docs, following what the repo already does elsewhere.

### F-9-02 — Backend tests with hard-coded future dates and no clock pinning (risk)

- **Evidence:** #423 fixed a CI failure caused by a test that depended on today's date. A heuristic grep finds about 40 backend test files that use literal 2026/2027 dates without `freeze_business_today` or a patched `timezone.now`. Examples: `apps/leave_management/test_half_day.py` and `plugins/payroll/tests/test_holiday_guard.py`. Many are probably date-independent (fixed historic periods). None currently fail: the backend suite gives `Ran 5766 tests ... OK (skipped=2)`.
- **Impact:** Tests that compare literal dates with "today" (closed-year locks, monthly cutoffs, future-only validations) will start failing as the calendar moves. `apps/overtime/test_closed_year_lock.py:320` already self-skips on a calendar condition.
- **Suggested fix:** Audit each file. Where a test's outcome depends on `today` (cutoff, lock, past/future validation), wrap it with `freeze_business_today(...)` and patch `django.utils.timezone.now`, as #423 did. Leave date-independent tests alone.
- **Check:** Run the suite with the clock moved forward (for example with `time-machine` at 2027-06-01 and 2028-01-15). It should pass with no new failures.

### F-10-01 — Stale documentation

- `docs/backlog.md` "Open items" lists items that the code already fixes:
  - Branding admin cache: fixed. `SiteBranding.save()` calls `clear_maintenance_cache` (`apps/dashboard/models/core.py:178-181`).
  - "Save message" toast: fixed (`MaintenanceControlCard.tsx:72`).
  - Login/refresh throttling: partially resolved. Refresh and phone use `ScopedRateThrottle` only; login keeps anon+auth by design (`apps/users/views/auth.py:663-668`).
- README and `docs/backlog.md` reference `docs/reviews/2026-10-20-launch-review.md`, but `docs/reviews/` did not exist before this review.
- **Suggested fix:** Close or annotate the fixed backlog items with the commit/file evidence, and remove or retarget the dead links.

---

## Info

### F-1d-01 — Mixed team-leader helpers in `plugins/ticket_kpi/viewsets.py`
#423 changed `_can_tl_review_for_user` to `has_team_leader_role`. The other checks still use `profile.is_team_leader`: L1903, L1913, L1971, L2157 and L2394. Both look at role codes, so there is no known behavioural difference today. Choose one helper for consistency, and verify against `docs/workflow-invariants.md` item 69 before changing anything. Self-review of one's own uploads is intended (item 69(c)), not a defect.

### F-1a-01 — `team_fields` counts inactive Fields
`plugins/skills/services/readiness.py:193-198` (`team_fields`) annotates all `Tech`, including those with `is_active=False`. The person and team readiness paths do handle inactive Fields and Levels explicitly (L162, L256-L269), but they still show held grades. Ask the product owner: should an inactive Field with assignments appear in the team Field picker?

### F-1a-02 — `cohort_count` semantics differ by scope
In `SkillReadinessViewSet`, the `matrix` cohort uses `visible_user_ids`, which includes the viewer. The `scorecard` cohort excludes the viewer and Managers or Line Managers. `cohort_count` is therefore "team + me" in one scope and "team only" in the other. Confirm this is intended, and make the UI label explicit if it is.

### F-10-02 — Duplicate `plural` helpers
The canonical helper is `frontend/src/lib/plural.ts:2`. Copies remain at `lib/adminInsights.ts:26`, `plugins/tl_scorecard/components/team/TeamMemberDetailPanel.tsx:65`, and `plugins/tl_scorecard/components/hbpr/hbprMeta.ts:105`, which is exported. This backlog item is still open. Replace them with imports from `@/lib/plural`.

### F-10-03 — Django version drift in docs
AGENTS.md and the docs say Django 6.1.1, while `requirements.txt` pins 6.1.4 (the installed and tested version). Update the docs.

---

## Verified as correct (no action)

- **#421 Skills:**
  - Standards and Field authoring is staff-only (`_require_standards_author` plus the plugin `configure` permission).
  - Readiness uses `visible_user_ids`, and an out-of-scope ID returns the same 404 as a nonexistent one (no existence leak).
  - `confirm` (`services/rating_evidence.confirm_rating`) locks the row and rejects self-confirmation, out-of-scope users and users without edit rights. A stale level returns 409. This matches `docs/skill-matrix-progression-plan.md` §7.
  - Migrations 0009/0010 are additive with PROTECT/SET_NULL and check constraints.
  - The user-skills importer refuses to run while Skills is disabled.
  - `useConfirmRating` invalidating only `matrix` and `readiness` is sufficient, because only readiness reads confirmations.
- **#422 TL scorecard:**
  - The readiness panel is gated on `isTeamLeader` plus the plugin slot, and a 403 hides it.
  - Non-current months show "Not recorded for this month".
  - The `scorecard` cohort excludes Managers and Line Managers, matching the `TeamReadinessPanel` label.
- **Tech deletion:**
  - The signed confirm token (salt `users.tech-catalog.deletion-impact.v1`, 900s) covers a digest of the impact. A mismatch or a protected reference returns 409.
  - The preview requires `IsAdminUser`.
  - `apply_tech_assignments` moved inside the try block, which removes a partial-commit risk.
  - Covered by `apps/users/tests_app/test_tech_deletion_guard.py`, including 403 for non-admins.
- **#423:** Clock pinning uses `freeze_business_today` plus a patched `timezone.now`, which is legitimate.
- **Security:**
  - Production settings set HSTS, secure cookies and `X-Frame-Options: DENY`, with explicit CORS origins and no `csrf_exempt`.
  - Every `AllowAny` endpoint is guarded by a token or capability: branding current, maintenance GET, signed single-use download nonces, and consumed export tickets.
  - Every backend CSV writer uses `csv_safe` (tl_scorecard uses its `_cell` mirror).
  - The only raw SQL is a quoted DROP TABLE in the plugin initializer and Django's `sequence_reset_sql`.
  - The `except Exception` blocks in `permission_service` wrap only the cache and fail closed.
  - `can_approve` enforces SEC-09.
- **UI language:** There are no "Italian TL"/"Albanian TL" user-visible strings (item 52) and no native `prompt`/`confirm`/`alert` calls.
