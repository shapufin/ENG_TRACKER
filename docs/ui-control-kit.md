# UI control kit, surfaces and admin page chrome

The reference for fields, buttons and surfaces. Other frontend rules: `docs/context/frontend-patterns.md`.
Fix a look in the token or the primitive, never per call site.

## Shared primitives (PM mockup look)

- `Badge`/`StatusBadge`: `rounded-md`, `text-xs`. `Dialog`: 12px radius. `SegmentedSwitch`: ink (dark) active option by default.
- Toasts: mount `components/ui/Toaster` only (bottom-right, token surface, clears the bottom nav and bulk bar).
- Touch (`pointer-coarse`): menu and select items, tabs, segmented options, bulk-bar controls and month-group toggles are 44px.

## Control kit (`frontend/src/components/ui/`)

- `controlSurface.ts` is the single definition of a field: height, radius, fill, edge, text size,
  placeholder, focus ring. Field text is 12px at every `controlSize`. `Input`, `Textarea`, `SelectTrigger`, `SearchField` consume it.
  The prop is `controlSize` (`sm | md | lg`), not `size` (native `<input size>`).
  `Button` keeps `size` and has `control-sm | control | control-lg` for toolbar alignment.
  `control-xs` (`-h-xs`: 1.75rem / 28px desktop, 2.5rem / 40px coarse) is for section, card and row actions
  only, never beside a field; `control-icon-xs` is its square icon form.
- `SearchField`: the one search box (icon slot, clear button, Esc clears, required `aria-label`).
  Never draw a `<Search>` icon next to an `<Input>` or add `pl-*` padding by hand.
- `FilterToolbar` (+ `.Search`, `.Group`): layout only; the `max-w-sm flex-1` wrapper lives here once.
- `Chip` (`pressed` -> `aria-pressed`): toggle chip, 28px (`h-7`), `rounded-lg`, `text-xs` — soft `bg-muted` at rest, soft `bg-primary/10` tint when pressed (2026-10-10 refinement; the lift's original 32px `rounded-full` solid-indigo pill was too loud for a filter row). `FacetRow` (`components/admin`)
  puts a quiet 12px label in front of a wrapping chip row.
- `DateRangePicker` uses the same surface (`controlSize`), so it aligns with fields and buttons.
  `DataTable` takes `toolbarActions` (filters, chips) so search, filters and Columns share ONE toolbar row.
- `FormField`: label, `helper` (12px muted), `error` (`aria-invalid` + `aria-describedby`), required marker
  (CSS, not in the label text). Use it instead of Label + Input + hand-written error `<p>`.
- Tokens (`theme/tokens.css`, light and dark): `--control-h-xs/-h-sm/-h/-h-lg` (1.75 / 2 / 2.25 / 2.5rem; under `pointer: coarse`
  `-h` is 2.75rem, `-h-sm` 2.5rem and `-h-xs` 2.5rem, so chips and `control-sm` buttons grow on touch), `--control-radius`,
  `--control-edge`, `--control-edge-hover`, `--field-bg`. Contrast values are pinned in `theme/tokens.test.ts`.
- Pale edges (theme plan, 2026-12-29, replaces decision D1): the light field edge is the card edge,
  about 1.24:1; the focus ring (>= 3:1) and the always-visible icon/placeholder carry the rest.
  `prefers-contrast: more` gives 3:1. Controls keep a real `border` (forced-colors safe).
- `Chip`: a pressed chip gets Highlight colours and a check glyph under `forced-colors`. Counts inside a chip
  inherit its text colour at full opacity (never `opacity-70`). `SearchField`: no `role="search"` wrapper; Esc
  clears a non-empty field and is swallowed before a surrounding Dialog/Popover sees it (second Esc closes).
- A toolbar `Button` takes `size="control-sm|control|control-lg"` (`control-xs` only for section/card/row actions), never `h-N` (icon-only `h-N w-N` squares and
  `size="icon"` are fine). A Radix `Select` whose value can be missing from its items (an inactive level, a
  deleted record) must render that value as an extra item, e.g. `Retired (inactive)`, or the trigger goes blank.

## Two surface levels

A page has only two surfaces: the **page** and the **card** (`GlassCard`, shell from `surface.ts`: raised by default
(`shadow-card`), flat on request; no blur, hover lift only with `interactive`). A filter or chip panel is never a third grey card: it is the
header strip of the card that holds the table (`border-b border-border`), or a borderless row on the page.
A toolbar and the table it filters live in ONE card (example: `UsersPageTable` + `UsersPageFilters`).
Scoped exception (`tl_scorecard`, D2): tinted card header strips (`SCORECARD_TINTED_HEADER_CLASS`) and recessed sub-panel wells (`SCORECARD_WELL_CLASS`) using `bg-muted/50` inside a `bg-card` container count as part of that card, not a third surface.

## Admin page chrome

- `PageShell` (used app-wide, not only in admin): title `text-page-title font-bold` (22px; also the PM, HBPR and TL headers), subtitle muted `text-xs`,
  actions right-aligned and wrapping.
  One primary action per header; the others are `outline`/`ghost`. Header and form buttons use
  `size="sm"` or `size="control"` (36px), never the 40px default beside 36px fields.
- Summary figures above a table: `KpiStrip` (one card; `phoneColumns` 1-3).
- Stat tiles: `StatCard` (p-4, 12px label, `tabular-nums` value, 24px `shrink-0` icon, `min-w-0` text); grid is 2 columns on phones
  (an odd last card spans both), 5 on `xl`, no hole.
- Empty/loading/error: `EmptyState`, `LoadingCard`, `ErrorCard`.
- Text is never below 12px (`text-xs`); `text-micro`/`text-micro-lg` and any `text-[<12px]` are audit violations,
  except the ALLOW list below (which includes the 11px table head in `tableStyles.ts`). Colours come from tone tokens and `dark:` colour classes are banned outside that list.
  Raw palette steps (`bg-amber-500`, `text-emerald-400`) still exist in 33 files (progress bars, status icons,
  identity systems): `surface-audit.mjs --warn-raw-palette` lists them (warn-only, never fails). Do not add more.
- Table headers: `tableStyles.ts` (do not edit).

## Audits (all run in CI, `frontend/`)

Control audit rules: SEARCH-ICON, SEARCH-TYPE (`<Input type="search">`), INPUT-PAD, CONTROL-HEIGHT (`h-8..12` on
Input/Textarea/SelectTrigger/Button/DatePicker/DateRangePicker), RAW-CONTROL, TOOLBAR-WRAPPER. The e2e probe in
`e2e/visual-guards.spec.ts` checks every `[data-filter-toolbar]` on six admin pages has equal-height controls.

- `node --test scripts/control-audit.test.mjs && node scripts/control-audit.mjs --strict`
- `node --test scripts/surface-audit.test.mjs scripts/class-rules.test.mjs && node scripts/surface-audit.mjs --strict`
- `node scripts/modal-audit.mjs`, `node scripts/table-header-audit.mjs`

The drift rules (card shells, shadows, alpha edges, label sizes, dialog scrollers) are listed in
`DESIGN.md` §Theme contract.

## Surface audit ALLOW list (`scripts/surface-audit-lib.mjs`)

Keep it short; each entry names a rule a token cannot express. Anything else is a violation.

- Identity colour systems (a person, skill category, org node is not a status): `calendarStyles.ts`, `UserAvatar`,
  `proficiencyLevels.ts`, `categoryAccents.ts`, organigrama `OrgNode`/`BuilderNode`/`CustomChartViewer`/
  `OrgChartMobileList`, `viewerHelpers`, `OrganigramaBuilderPage` (DARK-OVERRIDE; the org nodes, helpers and builder
  also STRAY-FILL; `proficiencyLevels`, `BuilderNode` and `CalendarDayCell` also DARK-EXTRA; `BuilderNode`,
  `CustomChartViewer` and the builder page also MICRO-TEXT).
- A fixed white tile that is not a theme surface: `MfaEnrollment` and `PhoneApprovalWait` (STRAY-FILL; a QR code must be
  dark on white to scan in both themes).
- Light and dark use different steps of one token (border vs line-subtle, 5% vs 10% foreground): `ConflictCard`,
  `EventActionButtons`, `CalendarDayCell`, `EventCard`, `SkillsDenseMatrix`, `SkillsHeatmapGrid`,
  `SkillsMemberColumn` (DARK-OVERRIDE).
- MICRO-TEXT, fixed boxes where 12px does not fit: `NotificationBell` (16px count circle),
  `ProficiencyBadge` `size="sm"` (pinned by its test), and the month grid's fixed cells
  (`CalendarDayCell`, `EventCard`, `MonthGrid`). The calendar sidebar, snapshot card and status modal use `text-xs`.
- Control audit bespoke inputs: `CommandPalette`, `HeaderSearch` (own chrome) and file Dropzones may use a raw
  `<input>`; `HeaderSearch` is the one remaining `type="search"` outside `SearchField`.
- The Team page grouping control's selected segment (`frontend/src/pages/team/components/TeamGroupControl.tsx`)
  uses the primary tint pair (`border-primary/30 bg-primary/10 text-primary`), matching the mockup's
  active segmented option — not raw palette steps.

## Admin dashboard grid

`react-grid-layout` v2 renders the admin dashboard (`pages/admin/components/dashboard-grid/`). Layout is
stored as `version: 2` (`widgets` = 12-column `lg` placements, optional `layouts.md` = 6-column); old
layouts are migrated by `gridLayout.migrate`. Drag and resize exist only in explicit **Edit layout** mode,
on the All tab, from a visible grip (keyboard: Alt+Arrow moves, Alt+Shift+Arrow resizes). Below 768px the
grid is a plain stack. One `updateLayout` per gesture, through the ordered save queue.

## Searchable picker (2026-11-03)

`components/ui/SearchableCombobox.tsx` is the single-select picker with type-ahead: label plus description are searched, options may carry initials, a disabled option stays visible but unselectable, `clearable` adds a clear button. It consumes `controlSurface`, so it aligns with Input, SelectTrigger and DateRangePicker. Use it for people, team and leader lists; keep `Select` for short fixed lists. `TeamLeaderSelect` and the HR report `FilterSelect` use it. Tests drive it by opening the `combobox` and clicking an `option`; do not mock `ui/select` for it. Follow-ups still on plain Select: `UserSelectField`, `MemberSelectField`, `SkillsLeaderFilters`.

`components/ui/ActiveFilterChips.tsx` is the summary row for a filter bar: one removable chip per active filter plus "Reset all filters", hidden when nothing is filtered (used by the HR report filters). HR Reports opens on the current business month (Europe/Tirane) and runs once on mount; later filter edits wait for Generate. Report tables go through `DataTable` (own search, sort, row click opening a right-side panel from already-loaded data).
