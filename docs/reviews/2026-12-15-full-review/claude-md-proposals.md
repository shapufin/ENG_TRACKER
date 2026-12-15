# Proposed CLAUDE.md / AGENTS.md rules (not applied — read-only review)

1. **Business dates in the frontend:** Never derive "today" or "current month" from `new Date().toISOString()`, `getMonth()` or `getFullYear()` for a default. Use `currentBusinessMonthKey()` and its business-day counterpart (Europe/Tirane). *Source: F-7-01, F-7-03, F-7-04.* Consider an ESLint `no-restricted-syntax` rule for `toISOString().slice(0, 7)`.
2. **Global key handlers:** Every `window` or `document` `keydown` listener starts with the shared guard: ignore editable targets, listbox and menu roles, `defaultPrevented`, and modifier keys. Prefer a listener on the dialog content element. *Source: F-7-02.* Enforce it with a small audit script, alongside the existing table and control audits.
3. **Date-dependent backend tests:** A test whose outcome depends on "today" (cutoff, closed-year lock, past or future validation) must pin the clock with `freeze_business_today(...)` and a patched `timezone.now`. *Source: #423, F-9-02.*
4. **New DRF viewsets:** A viewset with no `serializer_class` must carry `@extend_schema(responses=...)`. `SerializerMethodField` getters need return type hints. The deploy check must not add new drf_spectacular warnings. *Source: F-0-01.*
5. **Vitest flakes:** Page-level suites that render full pages must pass in the full run on a loaded runner. When a test only times out in the full suite, record it in the PR, as the Flaky-test rule says. *Source: F-9-01.*

## Fix pass: proposed CLAUDE.md diff (owner approved 2026-12-15; applied in condensed form to CLAUDE.md Hot Invariants)

Rules 1–5 above were each confirmed by a fix. Proposed as one change to the **Hot Invariants** list in `CLAUDE.md`. Each bullet points at the code that now carries the rule:

```diff
 - **Interaction baseline** — Never `prompt()`/`confirm()`/`alert()`; `role="button"` needs `tabIndex` + Enter/Space; clear `rowSelection` on filter change; use `DescriptionColumn` for truncated descriptions.
+- **Business dates & global keys (F-7-01..04, F-7-02)** — A default "today"/"this month" comes from `currentBusinessDateISO()` / `currentBusinessMonthKey()` / `currentBusinessMonthRange()` (`lib/date-format-utils.ts`, Europe/Tirane), never `new Date().toISOString()`, `getMonth()` or `getFullYear()`. A `window`/`document` `keydown` listener starts with `shouldIgnoreNavigationKey(e)` (`lib/keyboard.ts`: consumed, modified, editable, combobox/listbox/menu targets). Tests prove a month bug under `TZ=UTC`, since dev machines sit in CET.
 - **Checkboxes, bulk bars & motion** — …
+- **Date-dependent backend tests (F-9-02)** — A test whose outcome depends on "today" (closed year, month cutoff, rollover, rolling window, past/future validation) pins the clock in `setUp` with `self.addCleanup(pin_clock(day))` (`core/utils/clock_testing.py`; pins `business_today()` and `timezone.now()`). Year-close fixtures must not run unpinned in January (a year closes from 1 February). Check with the suite under a forward clock (time-machine at 2027-06-01 and 2028-01-15).
+- **OpenAPI for hand-written viewsets (F-0-01)** — A viewset without `serializer_class` puts `@extend_schema(responses=...)` on every action, ABOVE `@action` (below it drf-spectacular ignores it); `SerializerMethodField` getters carry return type hints. `check --deploy --settings=config.settings_production` must not add drf_spectacular warnings (`plugins/skills/tests/test_openapi_schema.py` pattern).
+- **Vitest workers (F-9-01)** — `vite.config.ts` caps `maxWorkers: '50%'`: one vmThreads worker per core starves workers during recycle GCs and times out even synchronous tests. Do not raise test timeouts or switch to `vmForks` (crashes natively on Windows, leaks `TZ` between files) to fix a full-suite-only timeout.
```
