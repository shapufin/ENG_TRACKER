# Next session (compact)

> History, from 1 December 2026. The current state is `docs/handover/2026-12-25-state.md`.

Full detail: `docs/handover/2026-11-29-team-overview-parity.md` and
`docs/ui-parity-workflow.md`. The UI sweep is **committed locally** on
`fix/team-overview-density` (101+ files, squash-amended through two Opus
review rounds + a round-3 mockup-parity pass + the final-review fixes below).
**Pushed — PR #380 open** (`8298c481` + CI fixes `668b17db` react-router audit,
`b0fe2f36` prettier-on-changed-files, `c4a3b891` date-flake test fix).
Final Opus 5.5 whole-commit review (`ui-sweep-final-review-1`, 2026-12-01):
**approve once three important fixes are in — all three are now fixed and
verified** (see "Final-review fixes" below).

## Done and verified (2026-12-01)

- **Cross-page sweep (owner-approved, all 4 items):** `StatusBadge`
  `appearance="plain"` on 12 table/queue call sites; Team approve/reject on
  `RowActions` (`appearance="boxed"`); `DataTable` `emptyStateAction` slot;
  Admin Teams Columns button via `columnsMenuProps`.
- **Light-mode focus halo** in `controlSurface.ts` (`ring-2 ring-ring/20`,
  `outline-hidden`); `TeamGroupControl` focus ring + arrow-key nav +
  `motion-reduce`.
- **Standby hours collapsed by default** in `StandbyDayCells.tsx`
  (`HH:MM-HH:MM +N` toggle, `aria-expanded`, covers `/team` + `/team/approvals`).
- **Compact filter bar:** `controlSize="sm"` → `text-xs`; `DateRangePicker`
  placeholder "Date", `sm:w-auto` (220px → 77px).
- **Sliding tabs** (`layoutId` + `density="compact"`) on TL Scorecard,
  HBPR workspace, Ticket KPI team, TL approvals headers; motion tokens in
  `lib/motion.ts`.
- **Line Manager table migrations to `DataTable` + `FilterToolbar` +
  `mobileCard`:** `RecordsTab.tsx`, `RecordListPanel.tsx`,
  `AssignedLeadersTable.tsx`, `HbprRecordExplorer.tsx`.
- **`$ui-style-graph` skill upgraded** (borderBottom, table_row probe,
  placeholder fallback, `stateComparison: skipped-unprobed`, `isDataPath`
  fix, score floor 1.5, `fileOfLink` fix); synced across agent dirs;
  self_test 20/20.
- **Opus review rounds 1+2:** 4 regressions found and fixed (paid-window
  display in `TeamOvertimeHoursCell`, invisible span-wrapped actions on
  phone cards, `client_name` missing from cards via `getAllCells`,
  page-only sorting in server mode now disabled). Regression tests added.
- **Owner rulings applied:** `rounded-xl` decoupled from `--radius-control`
  (cards keep 0.75rem; controls use 0.375rem); server-mode sort disabled
  app-wide (admin Users/Leave/HoursLogs lose fake page-only sort arrows —
  real server sorting would need a backend `ordering` param, future work).
- **`nul` deleted; `.gitignore` covers `team-overview-design/`,
  `HR RAPORTS/`, `.agent/`.**
- **Round 3 (mockup parity + bug fixes, owner-approved "do all"):**
  date-picker popover no longer overflows its container on mobile
  (`DateRangePickerPopoverContent` viewport-bounded width); control radius
  0.5rem; filter triggers/group control/tabs restyled to mockup metrics;
  header **Export dropdown** (`TeamExportMenu` + `teamCsvExport.ts` —
  filtered/selected CSV client-side, "All records" opens the Excel dialog);
  **inline same-day block sub-rows** (`TeamMonthTable` expansion props +
  `TeamOvertimeBlockRows`, per-block approve/reject/view, `single` reject
  flag prevents bulk-reject); **overlap conflict marker**
  (`hasOverlappingBlocks`); leave **Reason** column; **By Team/By Manager
  now render as in-table collapsible group rows** in one `TeamMonthTable`
  (was per-team cards). `scripts/proc-report.mjs` rode along in the amend.
- **Final-review fixes (Opus `ui-sweep-final-review-1`, all applied):**
  1. `TeamMonthTable` group-row `colSpan` was `expandedColSpan` (double-counted
     expander+selection cells) → now `dataColumnCount`; expanded sub-row keeps
     `expandedColSpan`. New `it.each` test asserts every tbody row's total span
     equals the header cell count across all selection/expander combos.
  2. `TeamExportMenu` "All records (Excel)…" opened the dialog while the Radix
     menu was still closing (invariant 94d) → deferred via `pendingAction` ref
     run in `DropdownMenuContent onCloseAutoFocus` (`SidebarProfileMenu`
     pattern); CSV items moved to `onSelect`. Verified live, mouse + keyboard:
     `frontend/scripts/verify-export-menu.mjs` — 7/7 PASS.
  3. Leave Reason column now uses `DescriptionColumn` (free-text rule);
     `truncate: true` meta dropped.
     Nits also fixed: block sub-row approve/reject disabled during grouped
     mutations; aria-labels use `block N for <name> on <date>` not db ids;
     overlap `AlertTriangle` wrapped in `role="img"` span + test; CSV flatten no
     longer leaks block-1 client/description/tickets to later blocks
     (`blockToRecord` same); payroll label omits empty parens; filename gains
     month span (`exportData` already appends the date); team/manager pending
     counts now count underlying segments via `pendingIdsOf`.
     **Known limit (accepted):** phone cards cannot expand same-day blocks —
     per-block approve/reject is desktop-table only; whole-day actions still work.

## Verification already run (all green)

- Vitest touched areas: 784 tests, 0 fail. Full suite: 4710 tests — 8
  timeout flakes under parallel load (TeamManagementPage ×3,
  GlobalSettingsPage ×5), **all pass in isolation** (13/13, 11/11).
  Post-review-fix: 18 team test files / 136 tests pass; `tsc` + ESLint clean.
- `table-header-audit`, `control-audit --strict`, `surface-audit --strict`: 0 violations.
- `npm run build` clean.
- Live browser (Playwright, dev servers on :5173/:8000/:3000):
  `/team`, `/tl-scorecard?tab=records`, `/hbpr?view={overview,leaders,records,evidence}`,
  `/engagement/metrics`, `/ticket-kpi/team`, `/team/approvals` — 0 console/page
  errors, 0 overflow at 1440px; `/hbpr` leaders+records render cards at 375px.
  `e2e_admin` on `/hbpr` gets 403 → NoAccess (pre-existing role isolation).
- **Keyboard pass (Playwright, real key events):** `TeamGroupControl`
  roving arrow-key focus + Enter activation + visible focus ring;
  month section toggle `aria-expanded` flips on Enter; standby multi-shift
  toggle unit-tested (`StandbyDayCells.test.tsx`) — no multi-segment standby
  rows in e2e data to exercise live. Gotcha: an MFA-enrollment dialog opens
  post-login and `aria-hidden`s the page — press Escape before role queries.
- **Export menu live check:** `frontend/scripts/verify-export-menu.mjs` — 7/7 PASS
  (mouse + keyboard open "All records" dialog only after menu closes; CSV
  download fires with month-span filename). Auth state `.agent/uig/auth.json`
  expires fast — re-login as `e2e_tl`/`e2e_pass_2026` if redirected.

## NOT RUN / open

- Screen-reader pass (only keyboard verified; `scope="col"`/`rowgroup` +
  per-section `<tbody>` added on `fix/ui-survey-followups`).
- PR #380 CI re-running after fixes; merge needs owner go-ahead.
- PR #381 (`fix/ui-survey-followups`, stacked on #380): graphify survey
  follow-ups — dead code deleted (DataTableActions, ProgressRing,
  SeverityBanner, TopBottlenecksCard, calendarRowDivider), phone cards can
  expand same-day blocks via DataTableCards expansion props. Review
  applied: per-section tbody for correct rowgroup scoping, 44px expand
  hit-area, stale .fallowrc/DESIGN/surface-audit refs cleaned.
- Still deferred: server-side sorting (needs backend `ordering`),
  `mobileCard` rollout for ~14 DataTable consumers, TeamMonthTable↔DataTable
  duplication refactor. (`buildLeaveRequestsCsv` looked dead to the survey
  but is live — `exportLeaveRequestsToCSV` calls it internally.)

## Rules to keep

- Shared components change only via opt-in props; defaults unchanged.
- Verify delegated implementer output after every run.
- One vitest/dev server at a time; kill only PIDs you started.
- Token budget: delegate sweeps to swe-2-flash-medium / deepseek free tier;
  Opus for final review only (weekly quota nearly spent 2026-11-29).
