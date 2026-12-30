# Table Header Contract

Tracked handoff doc for the table-header centralization work (2026-10-05).
`DESIGN.md` holds the design decision; this file holds the engineering state —
the rule, the gate, the migration recipe, and what is still outstanding.

Read this before touching any table, and before "restoring" anything that looks
like a mockup value.

## 1. The rule

Single source of truth: `frontend/src/components/ui/tableStyles.ts`.

**No `<thead>` may declare header typography or a header fill inline.** Every table
— `DataTable` and the hand-rolled ones — imports the constants. This is what stops
4 tracking values, 3 font sizes and 5 band variants re-accumulating.

| Constant                                                | Use                                                                                                                                                                                     |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TABLE_HEAD_ROW_CLASS`                                  | header row: `bg-band` fill and bottom border                                                                                                                                            |
| `TABLE_HEAD_CELL_CLASS`                                 | header cell: `text-muted-foreground px-3 py-2 text-left text-micro-lg font-bold whitespace-nowrap` (~33px); type alone is `TABLE_HEAD_TEXT_CLASS`, for sticky and div grids             |
| `TABLE_HEAD_CELL_CHECKBOX_CLASS`                        | the selection cell: `w-10 px-3 py-2 text-left font-medium` plus `TABLE_CHECKBOX_HIT_CLASS`                                                                                              |
| `TABLE_CHECKBOX_HIT_CLASS`                              | 44px checkbox hit area on coarse pointers; put it on a body checkbox cell                                                                                                               |
| `TABLE_HEAD_GRID_CLASS`                                 | header row of a div-grid table (compose with the grid template)                                                                                                                         |
| `TABLE_BODY_CELL_CLASS`                                 | body cell: `px-3 py-2.5 align-middle text-xs`                                                                                                                                           |
| `TABLE_ROW_HOVER_CLASS`                                 | body row hover: `hover:bg-table-hover transition-colors`                                                                                                                                |
| `TABLE_BODY_DIVIDER_CLASS`                              | hand-rolled `<tbody>` row separators (`divide-line-subtle divide-y`, same as `DataTable`). Put it on the `<tbody>` and drop tr-level `border-b` / `last:border-0`, or the lines double. |
| `TABLE_ACTIONS_HEAD_CLASS` / `TABLE_ACTIONS_CELL_CLASS` | actions column, icon-width (`px-2 text-right`). Compose with `cn`.                                                                                                                      |

### Look (2026-12-27): follows `PM_MOCKUP` density

11px (owner decision; the one exception to the 12px minimum, ALLOW-listed for `tableStyles.ts`) bold muted header on a light tint, sentence case, 12px body. Replaces the
2026-10-05 shadcn override. The text is `muted-foreground`, not the mockup's
slate-500, to keep AA. `DataTable`'s sort button is 24px tall on a mouse and 44px
on a coarse pointer.

## 2. The gate

```bash
cd frontend
node --test scripts/table-header-audit.test.mjs   # the detector's own tests (33)
node scripts/table-header-audit.mjs; echo $?      # the repo scan
```

Both run in CI (`Table header contract` step). Exit 1 lists `file:line  RULE  text`.
Detection lives in `scripts/table-header-audit-lib.mjs`; the scan covers tracked **and
untracked** `src/**/*.{ts,tsx,js,jsx}` (non-test).

| Rule            | Fires on                                                                                                                                                                                                                                                                                        |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INLINE-HEADER` | inside any `<thead>` / `<TableHeader>` block: `uppercase`, `capitalize`, any `tracking-*`, `text-xs/sm/base/lg`, `text-[Npx]`, `font-light/normal/medium/semibold/bold`, `text-foreground/muted-foreground/muted`, `bg-muted/card/secondary/accent/background`                                  |
| `OPAQUE-CLASS`  | `className={ident}` inside a header block, unless the same file defines `const ident = [cn(]TABLE_�`                                                                                                                                                                                            |
| `GRID-HEADER`   | a line with `grid-cols` plus `uppercase` or `tracking-*` (a div-grid "table" has no `<thead>`)                                                                                                                                                                                                  |
| `BARE-HEADER`   | a `<th>` inside a header block that references no contract constant (directly, or via a local const composed from `TABLE_*`). Catches a header that forgot the typography entirely, which the three rules above cannot see (it renders UA-bold). Exempt: `aria-hidden` zero-width spacer cells. |

The scan is **text-based on purpose**. The earlier tag-level regex was truncated by the
`>` in variants such as `[&>span]:uppercase`, and listed only `tracking-wider|widest`, so
`tracking-wide`, class strings in a variable, shadcn `TableHead`, and div-grid headers
all slipped through (found in the 2026-10-05 review). Each evasion is now a test case.

Allowlisted (documented, sticky/virtualised grids that keep an opaque fill and compact
type � `DESIGN.md` "Known intentional token exceptions"):
`components/calendar/ListView.tsx`, `plugins/skills/components/SkillsMatrixTable.tsx`,
`SkillsDenseMatrix.tsx`, `SkillsHeatmapGrid.tsx` (the last two use `role="columnheader"`).

Div-grid headers use `TABLE_HEAD_GRID_CLASS`: `cn("grid grid-cols-[�]", TABLE_HEAD_GRID_CLASS)`
(`TeamsTableHeader.tsx`).

**Status: PASS, 0 violations; 33/33 detector tests.** If you change a pattern, add the
evasion as a test first.

## 3. Queue — COMPLETE (0 violations)

Every file that carried inline header typography or a header fill has been
converged. **All `<thead>`-bearing files are now compliant.** Column counts are
re-derivable with `grep -c '<th ' <file>` (trailing space) — a bare `grep -c '<th'`
also counts `<thead`.

| File                                                            | Was | How                                                                                       |
| --------------------------------------------------------------- | --- | ----------------------------------------------------------------------------------------- |
| `components/ui/DataTable.tsx`                                   | 3   | the lever — consumes the contract                                                         |
| `plugins/tl_scorecard/components/hbpr/AssignedLeadersTable.tsx` | 8   | contract, composes `px-3`                                                                 |
| `plugins/engagement/components/TeamBreakdownTable.tsx`          | 9   | **migrated onto `DataTable`** — 8 column defs, custom card header kept, no `searchColumn` |
| `plugins/tl_scorecard/components/hbpr/HbprRecordExplorer.tsx`   | 7   | contract, composes `py-2`                                                                 |
| `pages/admin/ResourceAccessPage.tsx`                            | 6   | contract; its select-all cell uses `cn(TABLE_HEAD_CELL_CHECKBOX_CLASS, "w-12")`           |
| `plugins/tl_scorecard/components/records/RecordListPanel.tsx`   | 6   | contract, composes `py-2`; `max-md:sr-only` kept on the `<thead>`                         |
| `plugins/skills/components/SkillsCatalogWorkspace.tsx`          | 4   | contract, composes `px-3`                                                                 |
| `pages/admin/components/ResourceAccessMemberList.tsx`           | 4   | contract, bare                                                                            |
| `pages/settings/components/ClientAssignmentSection.tsx`         | 3   | contract, composes `px-0 py-0 pb-2 pr-2`                                                  |
| `plugins/ticket_kpi/components/MemberTicketRecordsTable.tsx`    | 2   | contract, bare                                                                            |
| `pages/hr/components/HRTableShell.tsx`                          | 1   | contract, bare                                                                            |
| `pages/admin/components/HolidayTable.tsx`                       | 1   | **migrated onto `DataTable`** (pilot)                                                     |
| `pages/admin/components/ReportUserTable.tsx`                    | 1   | contract, composes `px-6 py-4`                                                            |
| `plugins/payroll/components/PayrollRunLinesTable.tsx`           | 1   | row class only                                                                            |
| `plugins/site_backup/components/RestorePreviewTable.tsx`        | 1   | row class only                                                                            |
| `plugins/site_backup/pages/BackupRestorePage.tsx`               | 1   | row class only                                                                            |
| `plugins/ticket_kpi/components/TestMappingResult.tsx`           | 1   | contract, composes `px-2 py-1`                                                            |
| `plugins/ticket_kpi/components/UploadPreviewPanel.tsx`          | 1   | contract, composes `px-3 py-2`                                                            |
| `pages/standby/components/WeeklyGeneratorDialog.tsx`            | 1   | contract, composes `px-3 py-1`; pinned test rewritten                                     |

Migrated so far (2 of the hand-rolled tables): `HolidayTable` (5 cols) and
`TeamBreakdownTable` (8 cols). Both prove the recipe in §4.

Not yet migrated onto `DataTable` (deliberate — they have custom cells, a mobile card
mode, or a feature `DataTable` cannot express). The admin-scope ones were converged
in place on 2026-10-13 (§8): `ResourceAccessPage`, `ResourceAccessMemberList`,
`ReportUserTable`, `PayrollRunLinesTable`, `RestorePreviewTable`, `BackupRestorePage`,
`SkillsCatalogWorkspace`, `TeamsTableRow`. Still hand-rolled: `AssignedLeadersTable`,
`RecordListPanel`, `HbprRecordExplorer`, `TestMappingResult`, `UploadPreviewPanel`,
`ClientAssignmentSection`, `WeeklyGeneratorDialog`, `MemberTicketRecordsTable`
(dynamic columns + its own server-side pagination).

**Migrating those is a separate, still-open de-bloating task.** It would delete
their `<thead>`/`<tbody>` markup and column-width logic, but each needs column
defs, a test and a browser check — and several need a card mode that `DataTable`
does not have (see §6). The header contract does not depend on it. Ordering advice:
smallest first (`ReportUserTable` 88 lines, `PayrollRunLinesTable` 125,
`TeamBreakdownTable`-style); note only 2 of the remaining files have a test today
(`ResourceAccessPage`, `MemberTicketRecordsTable`), so the rest need a test written
as part of the migration.

## 4. Migration recipe

**Converge in place** (the table has custom cells / a mobile card mode that
`DataTable` cannot express):

1. Import `TABLE_HEAD_ROW_CLASS`, `TABLE_HEAD_CELL_CLASS` and `cn` from
   `@/lib/utils` (most of these files do not import `cn` yet — check).
2. Put `TABLE_HEAD_ROW_CLASS` on the header `<tr>` (not the `<thead>`) when the
   `<thead>` carries a non-visual class such as `max-md:sr-only`.
3. Replace each `<th>`'s typography with the constant. **Compose** any
   table-specific padding: `cn(TABLE_HEAD_CELL_CLASS, "py-2")`. `cn` is
   tailwind-merge, so the later padding wins — but only for the padding group.
4. Never append an _alignment_ in a template string. `text-left` and `text-right`
   are the same merge group; in a template string both survive and CSS source order
   decides. Use `cn(TABLE_HEAD_CELL_CLASS, "text-right")`.

**Migrate onto `DataTable`** (array-driven rows, ≥3 columns, in a card or page):

1. Build `useMemo<AppColumnDef<Row>[]>(...)` from `@/components/ui/tableTypes`.
2. Reuse `createEditDeleteActionsColumn` / `createCrudActionsColumn` /
   `createViewApproveRejectActionsColumn` from `@/components/ui/tableColumnHelpers`
   for action columns — they already carry accessible labels.
3. **Omit `searchColumn`** unless you intend to _add_ a search box. `DataTable`
   renders its toolbar only when it has a search, a Columns menu (on by default) or `toolbarActions`.
   A migration must be behavior-preserving.
4. Drop the table's own `overflow-x-auto` wrapper (`DataTable` owns the single
   scroll viewport) and use the documented wrapper:
   `<GlassCard className="p-4"><DataTable … /></GlassCard>`.
5. Tests that render a real `DataTable` need the jsdom stub:
   ```ts
   vi.stubGlobal(
     "ResizeObserver",
     class {
       observe() {}
       unobserve() {}
       disconnect() {}
     },
   );
   ```

**Migrating a table also breaks the CONSUMING page's test.** `DataTable` mounts a
`ResizeObserver`, which jsdom lacks, so a page test that previously rendered a plain
`<table>` now throws `ReferenceError: ResizeObserver is not defined`. This has
happened twice: `HolidayTable.modernization.test.tsx` and
`EngagementMetricsPage.test.tsx` (via `TeamBreakdownTable`). Add the stub above; the
assertions themselves are unchanged. Grep for the component's consumers before you
migrate, and add the stub to each page test in the same diff.

## 5. Traps a checker must not "fix"

1. **The selection checkbox cell must use `TABLE_HEAD_CELL_CHECKBOX_CLASS`**, never
   `TABLE_HEAD_CELL_CLASS`. The latter's padding fights `w-10` and breaks
   `DataTable.test.tsx`'s `select-all checks every row on the current page`.
2. **`DataTable`'s header has only the light `TABLE_HEAD_ROW_CLASS` tint.** It has no
   `sticky`, so it needs no opaque band; `bg-muted/90` on it is a bug.
   Sticky headers (skills grids, calendar list) legitimately keep an opaque fill.
3. **`DataTable.test.tsx`'s band test** now asserts `not.toContain("bg-muted/90")`.
   That is the current, intended state — not a broken test.
4. **`HolidayTable.modernization.test.tsx`** stubs `ResizeObserver` because
   `HolidayTable` now renders a `DataTable`. Assertions unchanged.
5. **`WeeklyGeneratorDialog.test.tsx`** asserts the contract (`border-b`, and NOT
   the band). Its old assertion pinned the mockup's opaque band and was rewritten
   deliberately.
6. **Table padding is composed per table on purpose.** Dense lists, inline form
   tables and preview grids keep their own padding via `cn`. That is not drift —
   the _typography_ and _fill_ are what the contract owns.

## 6. Known gaps (verified, not assumed)

- **Phone cards are opt-in.** `DataTable` renders cards below 768px when given
  `mobileCard`; without it the viewport scrolls sideways. `AssignedLeadersTable`
  and `RecordListPanel` still use their own phone layouts.
- **`/admin/backup-restore` shows its table only when backups exist.** The
  2026-10-13 browser check used a dev DB with one backup (7 headers, all
  contract-weight).
- **`RestorePreviewTable` cannot be browser-verified on the dev DB.** Picking a
  stored backup and pressing "Preview restore" returns the schema guard
  ("This backup was taken from a different database schema and cannot be safely
  restored here"), so the preview grid never mounts. It stays covered by
  `RestorePreviewTable.test.tsx`; re-check in a browser only against a backup
  taken from the same schema.
- **`/admin/reports` table is browser-verified (2026-10-13)** after clicking
  "Generate Intelligence": 17 rows, 4 headers, no bold cells. `ReportUserTable` is
  mocked in `ReportsPage.test.tsx`; `ReportUserTable.test.tsx` covers its columns
  and the empty-state `colSpan`.
- **`/admin/calendars` renders `TeamsTable` as a div grid**, not a `<table>`, so
  the table-header audit's `thead` check does not see it. Its header is
  `TABLE_HEAD_GRID_CLASS`; the grid's hover-reveal was browser-checked.
- **`/admin/payroll/runs` uses pill mode** (`DataTable`), so the in-row reveal check
  does not apply there; its header weights were checked.
- **The mocked `HolidayTable` grid is not screenshot-verified** — the e2e database
  has no holidays, so that tab renders the empty state. Covered by 4 unit tests.
- **The working tree carries several uncommitted workstreams** (a round-1 mockup
  refactor, an EPR stage-evidence feature, and this table work). Do not attribute
  every modified file to this contract.

## 7. Check commands

```bash
cd frontend
node --test scripts/table-header-audit.test.mjs   # 33 tests
node scripts/table-header-audit.mjs            # expect PASS: 0 violations
npx prettier --check src/components/ui/tableStyles.ts src/components/ui/DataTable.tsx
npx vitest run src/components/ui/DataTable.test.tsx
npx tsc -b
npx vitest run                                 # 542 files / 3474 tests (2026-10-13)
npm run build
node scripts/row-actions-pill-verify.mjs       # pill regression, 18/18 — needs Django :8000 + Vite :5173
```

Visual check: `frontend/scripts/shot-tables.mjs` (app captures, 320+1280 ×
light/dark) and `frontend/scripts/shot-refs.mjs` (shadcn references). Rendered
mockup captures live in `design-screenshots/tables-plan/mocks/`.

## 7a. Table fit (2026-11-28)

`DataTable` fits its container instead of scrolling by default.
(`docs/workflow-invariants.md` item 94.)

- The table is `w-full` with `table-auto` layout, never `min-w-max`
  (`table-fixed` was rejected: it spills unannotated badges and buttons on about
  30 tables). Horizontal scroll stays the fallback when the priority-1 columns
  alone exceed the container.
- `meta.priority` is `1 | 2 | 3`. `undefined` means never hidden; 3 hides first,
  right to left within a priority, then 2. Every column with a priority needs an
  explicit `id` (dev warning otherwise). `meta.truncate` renders `max-w-0
truncate` with the full text in `title`.
- **The priority rule (one rule for every table):** priority 1 = person/name,
  date, status, hours/days, actions, select; priority 2 = type, client, team;
  priority 3 = description/reason (also `truncate`), ticket references, payroll
  period, blocks, code, email, timestamps, carry-over/expiry flags, Manager/Line
  Manager assignment columns.
- Set a realistic `size` hint on each column: auto-fit compares the summed size
  hints of visible columns plus the real selection column width with the width of
  the scroll container (`useContainerWidth`).
- The Columns menu shows `Columns (n/m)` on any table with priorities. Only an
  explicit toggle in that menu pins a column against auto-fit (versioned v2
  override storage: `readStoredColumnOverride`/`writeStoredColumnOverride` in
  `columnVisibilityStorage.ts`); a default `true` never pins. Reset restores auto.
- Fitted and hand-rolled tables use the same 12px side padding from the shared cell
  constants.
- **Team Overview exception (2026-11-29):** the Columns control is ONE
  page-level button in the Team toolbar (`TeamFilterBar`'s `columnsMenu` slot),
  shared by every month section — `TeamManagementPage` owns the v2 override
  (`team-overview-columns` in `columnVisibilityStorage`) and forwards it through
  `TeamGroupedTables` to `TeamMonthTable`/`DataTable`. Sort arrows stay OFF on
  Team because the month group rows set the order. `ColumnToggleMenu` /
  `ColumnVisibilityMenu` gained opt-in `size`/`className`/`icon` trigger props;
  every other consumer keeps the old default.
- Legacy per-tab keys `table-visibility-team-overview-{overtime,standby,leave}`
  are no longer read; `TeamManagementPage` removes them from localStorage on
  mount so old saves cannot leak into the shared `team-overview-columns` override.

## 8. Change log

- **2026-10-05** — contract created; `DataTable` + `AssignedLeadersTable` +
  `HRTableShell` converged; `HolidayTable` migrated (pilot); audit tightened
  (bare-`bg-muted` hole); 47 → 34 violations.
- **2026-10-05 (later)** — remaining 8 files converged; **audit PASS: 0
  violations**. Full suite green, `tsc -b` / eslint / prettier / build clean.
  Browser-verified: `/settings`, `/tl-scorecard?tab=records`,
  `/admin/resource-access` (select-all checkbox intact in its `w-12` cell),
  `/admin/skills/catalog` — all headers read `14px / weight 500 /
text-transform: none / transparent`. Captures in
  `design-screenshots/tables-plan/{phaseA,phaseB}/`.
- **2026-10-05 (de-bloating start)** — `TeamBreakdownTable` migrated onto
  `DataTable` (8 column defs, custom card header kept, `searchColumn` omitted so no
  search box is added). Its page test needed the `ResizeObserver` stub — see §5.
  Audit file count 20 → 19. Full suite **456 files / 2755 tests**; `tsc -b` /
  eslint / prettier / build clean. Browser-verified at `/engagement/metrics`: 8
  columns, 1 row, sortable headers, result count, transparent header
  (`design-screenshots/tables-plan/engagement/`).
- **2026-10-12 (row-actions pill)** — `DataTable` moves `id: "actions"` cells into a hover-revealed floating pill (`RowActionsPill`) on fine pointers; coarse pointers keep the column. Approval-bearing columns opt out with `meta: { actionsDisplay: "column" }` (set in the approval helpers and on the approval columns). The actions column is no longer hideable. Browser-verified 2026-10-13 (`scripts/row-actions-pill-verify.mjs`, 18/18
  checks): hover/focus-within reveal, labeled actions at xl, Edit click
  through, opt-out columns unchanged, no pill on coarse pointers, dark theme OK.
- **2026-10-13 (pill clip fix)** — the pill renders INSIDE the `overflow-x-auto`
  scroll container, so its clip bound is the scroller's visible rect, not
  `window.innerWidth`: the card edge is ~50px inside the viewport in the admin
  shell and used to cut the last action on right-edge entry.
  `pillOffsetForEntry(clientX, rowRect, pillWidth, viewportWidth, clip?)` takes
  the scroller rect as `clip`; `DataTable` re-clamps the hovered row's pill on
  every scroll event (`pillEntryRef`), so the pill stays put when the table
  slides under a static cursor. Rerun `node scripts/row-actions-pill-verify.mjs`
  after touching this path — it asserts pill bounds against the scroller clip,
  incl. scrolled-right entry and scroll-back re-clamp.
- **2026-10-05 (review pass)** � independent review found the gate could be evaded and one
  real violation it could not see. Fixed: audit rewritten as a text-based detector with 24
  tests and wired into CI; `TeamsTableHeader` (div-grid, was `uppercase tracking-[0.2em]`)
  moved onto `TABLE_HEAD_GRID_CLASS`; skills-catalog select cell and the checkbox constant
  now set a weight. Browser sweep (`shot-review`, 20 pages � light/dark � 1280/320): every
  `thead th` is 14px / 500 / no transform / no tracking, no page-level horizontal overflow.
- **2026-10-13 (admin table convergence)** — the plan is
  `.devin/plans/plan-admin-table-convergence-2026-10-13.md` (revised after review, R1–R9).
  Found by the audit: `BackupRestorePage`, `RestorePreviewTable` and `PayrollRunLinesTable`
  had bare `<th>` tags with no contract class, so their headers rendered UA-bold.
  The three rules could not see it, so the `BARE-HEADER` rule was added and dry-run
  first (it flagged exactly those tables, 22 headers, plus two false positives that
  were fixed in the rule). Converged in place: those three headers and dividers;
  `BackupRestorePage` Download/Delete and `SkillsCatalogWorkspace` Edit/Delete moved
  onto `RowActions`; `ResourceAccessPage`, `ResourceAccessMemberList`, `TeamsTableRow`
  and `SkillsCatalogWorkspace` moved from `reveal="always"` to hover-reveal with
  `group/row` and `data-state="selected"`. `ResourceAccessMemberList`'s mobile card
  list keeps `reveal="always"`, since it has no row ancestor. `ReportUserTable` got
  contract padding and hover, and its empty-state `colSpan` now matches the tab's
  column count (it was always 4, so the Vacation tab was wrong). The payroll
  Generate/payslip buttons were kept (own disabled states, not `RowActions`).
  **Exempt by decision:** `ApproverSlaBody`, `TeamComparisonWidget` (compact
  `text-xs` widget tables), and the skills mobile card list.
  **Verified:** audit PASS 0 violations, 33/33 gate tests, 12 touched test files
  143/143, full suite 542 files / 3474 tests, `tsc -b` clean, eslint clean, build
  clean, pill verifier 18/18. Browser (Playwright, 1440 light): no bold header cells
  on `/admin/resource-access`, `/admin/backup-restore`, `/admin/skills/catalog`,
  `/admin/payroll/runs`; no doubled row dividers; hover-reveal confirmed on
  resource-access, backup-restore, skills-catalog and `/admin/calendars`; and
  `/admin/reports` after "Generate Intelligence" (17 rows, 4 headers, no bold).
  `RestorePreviewTable` stays unit-tested only — the dev DB's stored backup trips
  the schema guard (§6).
  **Not a DataTable pill:** hand-rolled tables keep a visible action column. The
  floating pill remains `DataTable`-only.
- **2026-11-28 (table fit)** — `meta.priority`/`meta.truncate`, container-width
  auto-fit and the Columns (n/m) menu added; see §7a.
