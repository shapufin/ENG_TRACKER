# Engineering Tracker — Design System & Surface Inventory

Persistent design memory. Read before any UI work. Source of truth order:

1. This file.
2. Theme tokens (`frontend/src/components/ui/tone.ts`, `frontend/src/theme/tokens.*`, `tailwind.config`).
3. Admin lift invariants: `docs/archive/CLAUDE-invariants-full.md`,
   "Admin visual lift" (traps 1 to 5),
   `docs/ui-control-kit.md`, `docs/table-header-contract.md`.
4. Approved mockups in `Time Tracker UI Project/extra/` (Settings, HR Reports,
   Add Skills dialog, Admin Users — structural targets, already ported) and the
   `Downloads/AdminGUI` mockup (admin lift reference; its dark mode is broken
   and its data is fake — see the lift section below). `Design System.md` was
   merged into this file on 2026-10-10 — read this file, not that one.

Pattern rules live in `docs/context/frontend-patterns.md` (§10 accessibility and
motion, §13 dialog contract, §14 checkboxes and bulk bars, §15 tone scale) and
`docs/ui-control-kit.md` (fields, buttons, surfaces). This file does not repeat
them.

## Named direction: "Obsidian Enterprise" (+ admin lift, 2026-10-10)

Deep-slate layered surfaces, muted slate dividers, single accent via the
`primary` token — **cobalt `221 83% 53%` in light and dark** (PM*MOCKUP look,
2026-12-23; white text 5.17:1; dark text role `--primary-text: 213 94% 68%`) —
monospace numerics, no gradients except the primary CTA
(`Button variant="gradient"`; the `.admin-canvas` glow tokens are now alpha 0),
no glassmorphism except `GlassCard` and modal
backdrops. Any surface that reaches for raw palette classes
(`slate-`/`zinc-`/`gray-`/`blue-`/`emerald-`/hex) or a second accent is
off-direction — including anything copied from the AdminGUI mockup, which is a
\_translation source* (see lift section), never a literal class spec.

## Tokens (light values re-measured 2026-12-23)

- **Neutrals (light)**: page `210 40% 96.1%`, muted/sunken `212 36% 94%`,
  accent `214 32% 93%`, border and control edge `214 32% 91%` (slate-200, the
  mockup's pale edge, 2026-12-29; the old 1.6:1 / 2:1 floor is gone), line-subtle
  `214 32% 94%` (row dividers on white only: on the canvas or a tinted fill use
  `border`), band `210 40% 98%` (card header, table head, footer), muted text
  `215 16% 42%` (AA at full strength only: never add an alpha step). Light tone
  surfaces/borders are opaque 50/200 pairs.
- **Edges**: no alpha steps on `border`/`divide` (audit EDGE-ALPHA, strict outside
  admin). `prefers-contrast: more` restores the strong card edge and gives field
  edges, dividers and checkboxes 3:1 in both themes. `export/print.css` keeps the
  stronger edges and the old radius on purpose.
- **Shadows**: `--shadow-card` one hairline layer; `--shadow-pop`/`--shadow-lift`
  soft slate. **Tooltip**: `--tooltip*` ink surface; `.bg-tooltip` remaps the
  text and tone tokens so rich content stays readable.
- **Palette**: zero raw hex in any `.tsx` file. All color goes through Tailwind
  theme classes or `tone.ts` (`toneSurfaceClass`/`toneTextClass` are Records —
  index them, don't call them). This rule now explicitly covers mockup-ported
  classes: `slate-*`, `blue-600`, `emerald-50`+`*-700` pairs all map to tokens
  (`bg-muted`, `primary`, `toneSurfaceClass.*`), never literal classes.
- **Elevation**: `.admin-canvas` page fill (`--canvas-glow-1/2`, alpha 0 since 2026-12-23,
  on `<main>` in both shells) → sidebar/panel → `card`/`card-raised` →
  `surface-sunken` (wells). Interactive cards lift via `.surface-lift`
  (`--shadow-lift`, transform/opacity only — never `transition-all`, never a
  box-shadow transition).
- **Typography**: Plus Jakarta Sans (UI — the mockup's Inter was rejected,
  plan D2), JetBrains Mono (numerics/codes). Scale: `text-micro-lg` (11px, table
  heads only) / 12 / `text-dense` (13px) / 14 / 16 / 20 / `text-page-title`
  (22px, one page title) / 24 / `text-kpi` (26px, one KPI figure). Nothing else
  is below 12px; `surface-audit.mjs` lists the few fixed-box exceptions.
- **Radius**: `--radius` 8px (`rounded-lg`; `md` 6px, `sm` 4px),
  `--control-radius` (8px, buttons/inputs/tabs/chips), `rounded-xl` and
  `--radius-surface` (12px, cards and centred dialogs), `--radius-dialog` (12px,
  top corners of the phone bottom sheet).
- **Tone scale** (`components/ui/tone.ts`): `success|warning|danger|info|accent|neutral`,
  `toneSurfaceClass`/`toneTextClass`. Used for full tinted surfaces (badges,
  pills, callouts). **Not** the same rule as small inline text — see next.
- **Small-text status color exception** (§11, easy to misdiagnose as a `dark:`
  violation): standalone small text/count labels (not a full tone-surface
  pill) correctly use explicit `text-amber-700 dark:text-amber-400` -style
  palette pairs, because bare `text-success`/`text-warning`/`text-info` fails
  contrast on light backgrounds. A `dark:` variant is only a bug on a full
  tone-surface component (background+border+text bundled) — those must use
  `toneSurfaceClass` instead, which already encodes both modes.
- **Dialogs**: `DialogContent size="sm|md|lg|xl|full|panel|panel-md|panel-lg"`
  (448/512/672/896px, full = min(1100px, 95vw), then 480/540/580px; `panel*` + `side="right"` = side panel,
  `side="bottom"` = phone sheet), one `DialogBody` scroll region, `DialogFooter`
  divider. A short list inside a field scrolls in `PickList`. Gate:
  `node scripts/modal-audit.mjs` + `modal-visual-audit.mjs`.

## Theme contract (drift rules)

A page composes primitives; it does not restate their look. Surfaces come from
`components/ui/surface.ts` (`Card`, `GlassCard`, `CardBands` use it), elevation
from `shadow-card` / `shadow-pop` / `shadow-lift` (org chart person cards:
`shadow-node`), summary figures from `KpiStrip`.

`scripts/class-rules-lib.mjs` enforces this in CI. Outside admin paths any hit
fails, whatever the baseline says:

| Rule          | Fails on                                                                                      | Use instead                                    |
| ------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| EDGE-ALPHA    | `border-border/NN`, `divide-border/NN`                                                        | `border-border`, `divide-line-subtle`          |
| CARD-SHELL    | `rounded-xl` + `border` + `bg-card` written out, outside `components/ui/`                     | `surface.card` with `cardRaised` or `cardFlat` |
| RAW-SHADOW    | `shadow`, `shadow-2xs` to `shadow-2xl`, arbitrary non-inset shadows, outside `components/ui/` | the elevation tokens above                     |
| DIALOG-SCROLL | a hand-written scroll class inside a dialog or sheet, outside `components/ui/`                | `DialogBody`, `PickList`                       |
| RAW-LABEL     | a size class on `<Label>`                                                                     | the label's own variant                        |

Admin hits are counted in `scripts/audit-baseline.json`; the audit fails above
the count and below it (`--update-baseline` lowers it). A page that needs a new
look adds a variant to the primitive, with at least two real users.

## Admin visual lift (merged on `main` @ `8b9d377`, 2026-10-10)

All 27 admin routes were visually lifted to the `Downloads/AdminGUI` mockup's
density/polish. **If your checkout predates the merge, merge `main` first — do
not rebuild these primitives.** Full rule,
including traps (1) to (5): `docs/archive/CLAUDE-invariants-full.md`,
"Admin visual lift".

| Mockup pattern                                 | Primitive                                                                                      | Notes                                                                                                                                                                                                                                                                              |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| KPI card: icon chip + value + delta + link     | `StatCard` `iconTone`/`delta`/`to`/`onClick`                                                   | `GlassCard interactive` + `.surface-lift` when clickable; deltas only from real payloads                                                                                                                                                                                           |
| Labelled filter chips w/ counts                | `FilterChipRow` (`FacetRow`+`Chip`, `aria-pressed`)                                            |                                                                                                                                                                                                                                                                                    |
| Breadcrumbs                                    | `AdminBreadcrumbNav` via `resolveAdminCrumbs`; plugin routes register in `ADMIN_PLUGIN_CRUMBS` | rendered by `AdminShell`                                                                                                                                                                                                                                                           |
| Hover row actions (plain right-aligned column) | `RowActions` + `Button size="control-icon-sm"` + `TABLE_ACTIONS_*`                             | hover/focus/selection revealed on fine pointers, always on coarse; the cells must `cn()`-compose with `TABLE_BODY_CELL_CLASS` (trap 1); `group/row` lives in `DataTable`'s base row class (trap 2). **Not a sticky panel** — removed in the 2026-10-10 refinement pass (see below) |
| Two-line identity cell                         | `UserCell` (`components/admin/`)                                                               |                                                                                                                                                                                                                                                                                    |
| Compact empty state w/ CTA + preview           | `EmptyState` `size="sm"`/`tone`/`preview`                                                      |                                                                                                                                                                                                                                                                                    |
| In-page section header                         | `SectionHeading` (eyebrow + title + meta)                                                      |                                                                                                                                                                                                                                                                                    |
| Bulk-select bar + bulk edit                    | `BulkActionBar` → `UserBulkCommandDrawer`                                                      | §14 treatment; extend, don't hand-roll                                                                                                                                                                                                                                             |
| Ctrl/Cmd+K palette                             | `AdminCommandPalette` (AdminShell, `userSearch`); `CommandPalette` (AppShell, nav only)        | already shipped                                                                                                                                                                                                                                                                    |
| Mockup `slate/blue/emerald` classes            | tokens: `bg-muted`, `primary`, `toneSurfaceClass.*`, `.admin-canvas`                           | never raw classes                                                                                                                                                                                                                                                                  |

**Signal tiles (PM Scorecard, HBPR overview):** `components/ui/AttentionCard` — category, title, hint and count in one clickable tile (`to` for a link, `onClick`/`pressed` for a filter). A `null` count shows "—", never 0.

**Still open:** (1) **Page Gate debt** — the sweep merged with G1–G5 skipped;
run `node scripts/admin-shots.mjs --tag=after --only=<slug>` (light+dark) +
click-through before calling a page done, else commit `wip(visual):` naming
the missing gates, never `feat:`. (2) **Record detail side panel** — shipped
since this note: `UserDetailPanel` (Users, via "View details for …") and
`TeamMemberDetailPanel` (TL scorecard → Team, row click). Both are
`DialogContent side="right" size="panel"` on the shared Dialog contract; the
per-entity content follows one detail-drawer pattern, restyled 2026-10-13:
section = dot marker + `text-xs` uppercase label (**12px minimum** — the surface
contract bans micro text outside the fixed-badge allowlist), rows =
`grid-cols-[7rem_minmax(0,1fr)_auto]` so edit pencils share one column, unset
fields read "Not set" (italic, muted), and the footer keeps the destructive
action first/left as a quiet `text-tone-danger-text` ghost rather than a filled
button. Footer buttons all carry `min-h-11`; `DialogFooter`'s
`[&>button]:min-h-11` only reaches direct children, so buttons inside a wrapper
need it explicitly. (3)
`SUMMARY.md` leftovers — report history needs a backend writer
(`GeneratedReport` REST create exists, no producer — F11); stray `h-8`+emerald
classes on control-room access rows; `AdminDashboardWidgets` load flake.
(4) Out of scope, undecided: sticky `thead`, grid/card view toggle.

**Mockup data is fake — never port it.** "DMF Enterprise", "Mission Control",
`v2.6-admin`, "44 users", "14,820 records", "+2.08 d/mo", Alice Bianchi /
Ilir Hoxha / DOME_TEAM / NOC_SHIFT, "Article 2109" footnotes, "RSA-2048
Signed" badges, Rome/Tirana hubs. Deltas render only from real payloads;
otherwise omit.

## Admin refinement pass (2026-10-10)

The lift above landed the mockup's _structure_ but kept a few heavy treatments
of its own. This pass re-measured `/admin/users` in a real browser and pulled the
details back to the mockup. **Every change is in a shared primitive**, so all ~20
admin tables inherit it; nothing below was edited per call site.

Historical record of that change; current classes are in `tableStyles.ts`.

| What                 | Before                                                                                                                   | After                                                                                                                                                                                             | Primitive                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Actions column       | 120px sticky panel: `position: sticky`, `bg-card`, inset shadow line — a permanent white block on every row's right edge | plain right-aligned column **sized by its icons** (~150px of 4 icons), transparent, `px-2`, no shadow — an idle row shows nothing there because `RowActions` stays hover/focus/selection revealed | `tableStyles.ts` (`TABLE_ACTIONS_*`), `DataTable.tsx`, `useUserColumns`, `teamsColumns` |
| Row height           | 61px (`py-3`)                                                                                                            | **53px** (`py-2`)                                                                                                                                                                                 | `TABLE_BODY_CELL_CLASS`                                                                 |
| Filter chips         | 32px, `rounded-full`, solid indigo fill, `text-sm`                                                                       | **28px, `rounded-lg`, `text-xs`**, soft `bg-muted` at rest and soft `bg-primary/10` tint when pressed                                                                                             | `Chip.tsx`, `FilterChipRow.tsx`                                                         |
| Row action icons     | default ghost on hover                                                                                                   | muted at rest, per-tone colour + matching tinted hover well (`tone-*-surface`)                                                                                                                    | `RowActions.tsx`                                                                        |
| Bulk selection bar   | `rounded-2xl` + `border-primary/30` + `bg-primary/5` card, 32px badge                                                    | flat strip: `rounded-lg`, `bg-muted/40`, 24px solid badge, _Clear selection_ / _Bulk edit_ / _Delete_                                                                                             | `BulkActionBar.tsx`, `UsersPageBulkBar.tsx`                                             |
| Identity cell avatar | `h-8 w-8`                                                                                                                | `h-7 w-7`                                                                                                                                                                                         | `UserCell.tsx`                                                                          |

**Verified (Playwright, 1440×900, `e2e_super`, real data):** chips 28px/10px
radius/12px, rows 53px, actions cell `position: static` + transparent + no
shadow, bulk strip 10px radius with the mockup's three labels, and `docScrollX:
0` (no page-level horizontal scroll) at 1440, 768 and 375px; light + dark
captures with `consoleErrors: []` / `failedRequests: []`. Gates: table-header,
control, surface and modal audits all exit 0, `tsc --noEmit` exit 0.

**Intentionally unchanged:** the **table header** (band/fill/weight) — the
2026-10-05 override of the mockup's `bg-slate-50` + weight-600 header is still in
force (§Table header contract). Hover-reveal of row actions is also kept: the
mockup reveals on hover too.

**Known, measured, not fixed this pass:** the users table still needs ~467px of
horizontal scroll at 1440 because it carries 10 columns (CR Teams, CR, Manager and
Line Manager are all separate). That is a column-set decision (hide by default vs.
narrow), not a styling one — propose it separately rather than silently dropping
columns.

## Surface inventory

Role column: **A**dmin-only route, **TL** (team leader + admin), **All**
(every authenticated role), **Emp** (employee-facing, no admin variant).
State column: coverage confirmed this session (✓ = verified this audit,
`—` = not individually re-verified, inherits whatever the page already had).

**Note (2026-10-10):** the per-page "Notes" below predate the admin visual
lift (§ above). Every `/admin/*` row now additionally uses the lift
primitives (`AdminBreadcrumbNav`, `FilterChipRow`, `RowActions`+sticky
actions, `SectionHeading`, `text-dense` table bodies, `.admin-canvas` shell)
— treat "Verified this session" marks as 2026-09-11 evidence, and the lift's
unverified Page Gate debt as the current verification baseline.

### Core app (`AppRoutes.tsx`)

| Route                                                         | Role | Primary component                                                                                                      | Shared primitives used                                                                                                                                                                                                                         | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/login`                                                      | —    | `LoginPage`                                                                                                            | `GlassCard`, reduced-motion gate                                                                                                                                                                                                               | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/dashboard`                                                  | All  | `DashboardPage` → role-routed to `EmployeeDashboardPage`/`HRDashboardPage`/`TeamLeaderDashboard`/`DashboardEmptyState` | `PersonalDashboardView` (2-col grid), `EmptyState`, `GlassCard`                                                                                                                                                                                | **Verified this session** — clean role router, every branch has a dedicated component including the "no role matched" empty state. Numeric hero values fixed for `font-mono` (see Batch A below).                                                                                                                                                                                                                                                                 |
| `/overtime`                                                   | All  | `OvertimePage`                                                                                                         | `PageShell`, `LoadingCard`, `ErrorCard`, shared `hours_logs/` infra (`HoursLogDataTable`, `HoursLogBulkActionBar`, `HoursLogConfirmDialogs`, `HoursLogExportButtons`), `ConfirmDialog` (no native `confirm()`)                                 | **Verified this session** — proper loading/error states, zero token violations                                                                                                                                                                                                                                                                                                                                                                                    |
| `/standby`                                                    | All  | `StandbyPage`                                                                                                          | same shared `hours_logs/` infra as Overtime                                                                                                                                                                                                    | Structurally identical pattern to Overtime — not re-read line-by-line, inherits the same verification                                                                                                                                                                                                                                                                                                                                                             |
| `/leave-management`                                           | All  | `LeavePage`                                                                                                            | `DataTable`, `FormDialog`, `ConfirmDialog`                                                                                                                                                                                                     | **Verified this session** — clean, no native dialogs, proper loading state                                                                                                                                                                                                                                                                                                                                                                                        |
| `/admin/leave-requests` `LeaveRequestsTable`                  | A    | —                                                                                                                      | `ConfirmDialog`, `Input`                                                                                                                                                                                                                       | **CRITICAL fixed this session** — reject action called native `prompt()` directly, banned by §11; now routes through a local `ConfirmDialog`+`Input` component mirroring the file's own `DeleteLeaveRequestButton` pattern                                                                                                                                                                                                                                        |
| `/calendar`                                                   | All  | `CalendarPage` → `CalendarPageShell`                                                                                   | `CalendarHeader` (flat toolbar, `control-sm` only), `CalendarSidebar` (`CalendarSidebarLayers` + `CalendarSidebarFacets` + `CalendarSidebarUserList`), `MonthGrid`, `CalendarBottomCards` (tone tokens); calendar event hues stay exempt (§15) | **Redesigned 2026-11-02** — first full-bleed route: `MainContentTransition fill`, no shell padding, app sidebar auto-collapses on desktop and restores on leave. Month grid fits the viewport (no `min-h-*` on the day cell, no internal scroll at 839×721). Team Layers drive workspace selection through the existing `toggleWorkspace()`. Bottom metrics strip revived with the pre-existing prop API. Rules and traps: `docs/workflow-invariants.md` item 53. |
| `/team/approvals`                                             | TL   | `TLApprovalDashboard`                                                                                                  | `TLApprovalStats`, `ConfirmDialog`, `MonthPicker`, tabbed `DataTable`                                                                                                                                                                          | **Verified this session** — has a real permission-denied `GlassCard` state, no native `confirm()`, sensible stats→filters→tabs→table hierarchy                                                                                                                                                                                                                                                                                                                    |
| `/team`                                                       | TL   | `TeamOverviewPage`                                                                                                     | `StatCard` grid, `TeamOverviewCard`                                                                                                                                                                                                            | **Verified this session** — 4 hero numbers fixed for `font-mono`                                                                                                                                                                                                                                                                                                                                                                                                  |
| `/hr/reports`                                                 | TL   | `HRReportsPage`                                                                                                        | `HRInsightsCard` (4-cell interactive strip), `ReportExportMenu` (`DropdownMenu`), `HRTeamLeaderBarList` + `HRTrendChart` (12-col split), `HRPersonnelTable` (`DataTable embedded`)                                                             | **Redesigned 2026-11-28** — consolidated `Export` dropdown + `Generate` in `PageShell` actions, 5-col filter bar, unified 4-cell KPI strip, deduplicated leader/trend split, zero-pill mono team codes, real server `pending_hours`/`pending_days` deltas, and `By Team` grouping + drawer stepper                                                                                                                                                                |
| `/settings`                                                   | All  | `SettingsPage`                                                                                                         | 2-col grid, `NotificationPreferencesSection`, `MyClientsSection`, `ClientAssignmentSection`                                                                                                                                                    | **Verified this session** — already matches mockup                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/admin`                                                      | A    | `AdminDashboardPage`                                                                                                   | `StatCard`                                                                                                                                                                                                                                     | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/admin/users`                                                | A    | `UsersPage` → `UsersPageContent`                                                                                       | `DataTable`, `TechFacetFilter` (new), `UserFilterTabs`, `UserBulkCommandDrawer`                                                                                                                                                                | **Built this session** — tech-facet filtering, server-side pagination fix                                                                                                                                                                                                                                                                                                                                                                                         |
| `/admin/teams`                                                | A    | `TeamsPage`                                                                                                            | `DataTable`                                                                                                                                                                                                                                    | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/admin/clients`                                              | A    | `ClientsPage`                                                                                                          | `LoadingCard`, `ErrorCard`, `ClientDataTable`                                                                                                                                                                                                  | **Verified this session** — clean                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/admin/techs`                                                | A    | `TechsPage`                                                                                                            | `LoadingCard` (fixed), `EmptyState`, hand-rolled row list (not `DataTable`)                                                                                                                                                                    | **Fixed this session** — loading state was a hand-rolled `Loader2` spinner, inconsistent with every sibling admin page's `LoadingCard`; swapped. Architecture note: page owns all React Query logic inline instead of an extracted hook (§2 pattern), and rows are a manual flex-list, not `DataTable` like `ClientsPage`/`TeamsPage` — both are Batch B/C-scale restructures, not touched.                                                                       |
| `/admin/calendars`                                            | A    | `CalendarManagementPage`                                                                                               | —                                                                                                                                                                                                                                              | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/admin/leave-balances`                                       | A    | `LeaveBalancesPage`                                                                                                    | `DataTable`                                                                                                                                                                                                                                    | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/admin/leave-requests`                                       | A    | `LeaveRequestsPage` → `LeaveRequestsTable`                                                                             | `DataTable`, `StatusBadge`                                                                                                                                                                                                                     | **Fixed this session** — was importing a duplicate non-conformant `StatusBadge`, now uses the canonical `components/ui/StatusBadge` (tone tokens + `role="status"`)                                                                                                                                                                                                                                                                                               |
| `/admin/overtime-logs`                                        | A    | `OvertimeLogsPage`                                                                                                     | `DataTable`                                                                                                                                                                                                                                    | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/admin/standby-logs`                                         | A    | `StandbyLogsPage`                                                                                                      | `DataTable`                                                                                                                                                                                                                                    | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/admin/global-settings`                                      | A    | `GlobalSettingsPage`                                                                                                   | single narrow card, 3 fields                                                                                                                                                                                                                   | **Verified this session** — narrow card is correct here (short content, not the "narrow+tall" anti-pattern); no change needed                                                                                                                                                                                                                                                                                                                                     |
| `/admin/resource-access`, `/admin/resource-access/groups/:id` | A    | Resource access pages                                                                                                  | `DataTable`, dialogs                                                                                                                                                                                                                           | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/admin/reports`                                              | A    | `ReportsPage` (distinct from `/hr/reports`)                                                                            | —                                                                                                                                                                                                                                              | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `/admin/plugins`                                              | A    | `PluginManagementPage`                                                                                                 | —                                                                                                                                                                                                                                              | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

### Plugin routes

| Route                                                                           | Plugin        | Role   | Notes                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------- | ------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/skills`, `/skills/team`, `/skills/history`                                    | skills        | Emp/TL | `AddSkillDialog` **verified this session** — now `divide-x` 50/50 two-pane at `xl` size                                                                                                                                                                               |
| `/admin/skills/catalog`, `/admin/skills/settings`                               | skills        | A      | —                                                                                                                                                                                                                                                                     |
| `/control-room/dashboard`, `/control-room/access`, `/admin/control-room/access` | control_room  | varies | —                                                                                                                                                                                                                                                                     |
| `/organigrama`, `/admin/organigrama*`                                           | organigrama   | varies | Org-chart role/type color coding — §15 exempt from tone migration                                                                                                                                                                                                     |
| `/admin/payroll/*` (wages, runs, runs/:id, calendar, settings)                  | payroll       | A      | `PayrollSettingsPage` **refactored this session** — was cyclomatic 49/critical, split into `PayrollConfigurationForm` + `PayrollRuleSetsSection` + `PayrollRuleSetCard`; no longer flagged by `fallow health`. Code-reviewed, 0 findings, all 74 payroll tests green. |
| `/ticket-kpi/*`                                                                 | ticket_kpi    | varies | —                                                                                                                                                                                                                                                                     |
| `/admin/data-import`                                                            | data_import   | A      | —                                                                                                                                                                                                                                                                     |
| `/admin/audit-logs`                                                             | audit_log     | A      | —                                                                                                                                                                                                                                                                     |
| `/admin/backup-restore`                                                         | site_backup   | A      | Restore-preview UnicodeDecodeError **fixed this session**                                                                                                                                                                                                             |
| `/notifications`                                                                | notifications | All    | —                                                                                                                                                                                                                                                                     |
| `/analytics`, `/admin/analytics`                                                | analytics     | varies | —                                                                                                                                                                                                                                                                     |

**55 routes total** (28 core + 27 plugin). This session did a structural,
evidence-based conformance sweep (token/hex/dark:/dialog-contract greps +
`fallow health`/dead-code) across all of them, and a full critique +
implementation + screenshot-verify pass on 5 (`/admin/users`, `/settings`,
`/hr/reports`, `/skills` Add-Skill dialog, `/admin/leave-requests`). The
remaining ~50 surfaces were NOT individually opened and critiqued this
session — see `.devin/tracking/design-audit-2026-09-11.md` for what was and
wasn't covered, and why a full per-surface pass was deferred.

## Known intentional token exceptions (do not "fix")

Do not migrate these to `toneSurfaceClass` — they encode identity/category,
not status, and collapsing them loses real information (§15 in
03-FRONTEND-PATTERNS.md has the full reasoning per file):

- `components/calendar/calendarStyles.ts` and its consumers (`EventCard`,
  `ConflictCard`, `CarryOverCard`, `WeekView`, `ListView`, `MonthGrid`, etc.) —
  5 distinct event/status hues. `CalendarBottomCards` left this list on
  2026-11-02: its numbers are balance/carry-over/conflict semantics, not event
  types, so it uses `toneFillClass`/`toneSurfaceClass`.
- `components/calendar/UserAvatar.tsx` — 6-color user-ID rotation.
- `plugins/skills/utils/proficiencyLevels.ts` / `categoryAccents.ts` and their
  consumers (`SkillsDenseMatrix`, `SkillsHeatmapGrid`, `SkillsMatrixTable`,
  `SkillsMemberColumn`, `SkillsCatalogWorkspace`, `SkillsTeamToolbar`) — L1-L5
  tier scale + category color wheel.
- `plugins/organigrama/components/{CustomChartViewer,BuilderNode,OrgNode}.tsx`
  — org-chart role/type color coding.

## App-wide numeric convention (2026-09-11)

Hero/KPI numbers (bold, `text-lg` or larger, the primary metric a card
exists to show) MUST pair `font-mono` with `tabular-nums` — `tabular-nums`
alone only aligns digit widths within whatever font is active, it does not
switch to JetBrains Mono. The canonical `components/ui/StatCard.tsx` and
`components/calendar/StatCard.tsx` already did this correctly; a repo-wide
grep for `tabular-nums` found ~15 other hero-number spots that had
`tabular-nums` without `font-mono` (`TeamOverviewCard`,
`PersonalDashboardProgressCard`, `PersonalDashboardPendingCard`,
`MonthlyComparisonCard`, `CalendarGroupStatsCard`, `AggregateCard`,
`VacationReport`) — fixed this session. Dense inline table/list numerics
(ticket_kpi tables, `RestorePreviewTable`, `BackupRestorePage`,
`useUserColumns` hire_date column, control_room roster views,
`CalendarSidebarUserList`) were deliberately left alone: changing table-cell
typography app-wide is a Batch B call (visual regression risk across many
surfaces, needs screenshot validation), not a mechanical Batch A swap.

## Page titles and fields (2026-12-27)

Page titles (`PageShell`, PM, HBPR and TL headers) use the one `text-page-title` token (22px,
registered in `lib/utils.ts`). Field and search text is 12px (`controlSurface`).

## Table header contract (2026-10-05, look updated 2026-12-24)

Header look and density follow `PM_MOCKUP`: 11px, weight 700 (`TABLE_HEAD_TEXT_CLASS`, the one exception to the 12px minimum), muted, `bg-band`
fill, about 33px tall, 12px side padding, sentence case (never all caps); body text 12px. This
replaces the 2026-10-05 shadcn override of the older mockups. The header colour is
`muted-foreground` (not the mockup's slate-500) for AA contrast.

Single source of truth: `frontend/src/components/ui/tableStyles.ts`. No `<thead>`
may declare header typography or a header fill inline; that is how 4 tracking
values, 3 font sizes and 5 band variants accumulated across 21 files.

| Constant                                         | Use                                            |
| ------------------------------------------------ | ---------------------------------------------- |
| `TABLE_HEAD_ROW_CLASS`                           | header row: light tint and bottom border       |
| `TABLE_HEAD_CELL_CLASS`                          | header cell: 11px bold muted, `px-3 py-2`      |
| `TABLE_HEAD_CELL_CHECKBOX_CLASS`                 | the selection cell: `w-10 px-3 py-2 text-left` |
| `TABLE_BODY_CELL_CLASS`, `TABLE_ROW_HOVER_CLASS` | body cell / row hover                          |

Two traps, both test-pinned:

- The selection checkbox cell must use `TABLE_HEAD_CELL_CHECKBOX_CLASS`, **never**
  `TABLE_HEAD_CELL_CLASS` — the latter's padding fights `w-10` and breaks
  `DataTable.test.tsx`'s `select-all checks every row on the current page`.
- Compose alignment with `cn(TABLE_HEAD_CELL_CLASS, "text-right")`. Appending it in
  a template string does **not** merge: both `text-left` and `text-right` survive and
  CSS source order decides, not the class attribute.

Gate: `cd frontend && node scripts/table-header-audit.mjs` exit 0.

**Outstanding queue and the engineering detail** (per-file verdicts, migration
recipe, check commands, traps): the tracked **`docs/table-header-contract.md`**.
At handoff (2026-10-05) the gate reports **PASS — 0 violations across 19 files**;
every table is converged.

This closes the "Batch B" item noted in the numeric-convention section below:
table-cell typography is now decided once, app-wide, instead of per surface.

## Last Updated

2026-11-28 — **Mockup-aligned card/accordion/toolbar polish (app-wide)**: added
`DataTable embedded` prop (omits outer `rounded-xl border` box when nested flush
inside `GlassCard` without an internal `FilterToolbar` — applied to Team Overview
and 10 sibling card-wrapped tables); unified `Card` radius to `rounded-xl`;
tightened collapsible card stacks (`space-y-2` / `space-y-2.5`) with header
`border-b` rendered only when expanded; aligned sibling toolbar control heights
(`DateRangePicker` `controlSize="lg"`/`"sm"`, `Button size="control"`), removed
duplicate `<Calendar>` wrapper in `TeamFilterBar` and redundant `px-3` on
`SelectTrigger`, tightened `TabsTrigger` count `Badge`s, and removed ad-hoc
`shadow-xl` / `border-border/70` overrides on `GlassCard`s.

2026-10-12 — **Notification preferences matrix**: the settings card is now a
Category × Channel matrix (rows = categories, columns = In-app/Push switches;
channel meanings stated once in the intro, group sections kept). Fits 375px
after squeezing body/header cell padding below sm and shortening headers to
single words (`whitespace-nowrap` contract). All 11 existing tests pass
unchanged; verified light/dark/375px with zero console errors.

2026-10-11 — **AdminGUI adoption pass**: behaviours adopted from the mockup
(Teams StatCards/filters/search; inline Approve/Reject on admin
leave-requests; bulk-drawer Updating/Unchanged badges, impact banner, target
chips; editable UserDetailPanel for phone/hire-date; import radio-cards for
short choice lists). Mockup dark mode re-confirmed broken —
translation-source rule stands.

2026-10-11 — **App-wide table cleanup + review**: detached `DataTable`
footer moved inside the bordered box (all tables inherit); redundant TeamTab
Eye column removed; TL approvals, employee leave, and ticket-KPI batch cells
converged on inline decisions + `RowActions`; `DeleteRequestButton.tsx`
deleted. Follow-up review (fresh light/dark/375px shots + static sweep):
no further defects.

2026-10-10 — **Admin visual lift** merged on `main` (`8b9d377`): 27 admin
routes lifted; new primitives (`FilterChipRow`, `RowActions`+sticky actions,
`AdminBreadcrumbNav`, `SeverityBanner`, `SectionHeading`, `StatCard`
iconTone/delta, `EmptyState` size/tone/preview, `text-dense`, `.admin-canvas`,
`.surface-lift`); light `--primary` restored to indigo `230 80% 55%` (superseded 2026-12-23: cobalt `221 83% 53%`). Page Gate
G1–G5 was skipped in the first run — verification debt tracked above.
2026-10-10 — **Admin refinement pass**: the lift's own heavy treatments pulled
back to the `Downloads/AdminGUI` mockup and re-measured in the browser — sticky
actions panel removed (`TABLE_ACTIONS_*`, plain right-aligned icon-sized
column), rows `py-2` (61px → 53px), `Chip` 28px `rounded-lg` soft-tint, flat
`bg-muted/40` bulk bars, `UserCell` avatar `h-7`. Header treatment deliberately
unchanged (§Table header contract). Details + measurements above.
**`Design System.md` merged into this file** (single source of truth); that
file is now a redirect stub.

2026-10-05 — **table header contract** added and an explicit **override of the
`Time Tracker UI Project/` mockups** recorded (shadcn treatment chosen over the
mockup's 12px/muted/opaque-band header). Single source of truth
`components/ui/tableStyles.ts`, enforced by `scripts/table-header-audit.mjs`.
Supersedes the "Batch B" deferral in the numeric-convention section.

2026-09-11 (final) — initial creation + Admin Users tech-facet build, HR
Reports/Settings/Add-Skills-modal mockup verification, site_backup bug fix,
Batch A fixes (StatusBadge consolidation, app-wide hero-number `font-mono`
conformance, app-wide `PageShell` duplication fix across 4 pages), Batch C
(`PayrollSettingsPage` complexity refactor), and 4 widened surface passes
covering 23 deeply-critiqued surfaces plus a structural sweep of the rest.
Companion engineering audit: `.devin/tracking/engineering-audit-2026-09-11.md`
(dependencies, security, N+1/perf, write-loops, infra, indexes — all clean
or already-fixed). Session closed out; see both tracking files' "Closing
status"/"Recommendation" sections for what's left for a future pass.

## Component Swap & Density Map (Single Entry Point)

Quick reference for adjusting density or swapping shared primitives without hunting across docs:

| Primitive                          | Source file                                                                                                  | Current density / contract                                                                                                          | Companion doc / gate                                            |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `Button`                           | `frontend/src/components/ui/button.tsx`                                                                      | `default: h-9 px-3.5`, `sm: h-8 px-3 text-xs`, `xs: h-7 px-2.5 text-xs`, `icon: h-8 w-8`, `lg: h-10 px-6` + `control-*` token sizes | `button.test.tsx`, `control-audit.mjs`                          |
| `Card`                             | `frontend/src/components/ui/card.tsx`                                                                        | `surface.card` shell; padding on header/content/footer; `CardTitle: text-sm font-bold`, `CardDescription: text-xs`                  | —                                                               |
| `Input` / `Select` / `SearchField` | `frontend/src/components/ui/controlSurface.ts`                                                               | `--control-h` (`36px` / `h-9`), `--control-radius` (`0.5rem`), `border-control-edge`                                                | `docs/ui-control-kit.md`, `tokens.test.ts`, `control-audit.mjs` |
| `SegmentedSwitch`                  | `frontend/src/components/ui/SegmentedSwitch.tsx`                                                             | `tone: "primary" \| "ink"`, `size: "xs" \| "sm"`, `role="group"`, `aria-pressed`                                                    | `SegmentedSwitch.test.tsx`                                      |
| `Tabs`                             | `frontend/src/components/ui/tabs.tsx`                                                                        | `variant: "pill" \| "underline"` (with `layoutId` indicator)                                                                        | `tabs.test.tsx`                                                 |
| `Dialog` / drawers                 | `frontend/src/components/ui/dialog.tsx`, `DetailDrawer.tsx`                                                  | `side="right"`, `size: "panel" (480px) \| "panel-md" (540px) \| "panel-lg" (580px)`                                                 | `dialog.test.tsx`, `modal-audit.mjs`                            |
| `Table`                            | `frontend/src/components/ui/tableStyles.ts`                                                                  | Shared header/body/action cell classes (never inline `<thead>` classes)                                                             | `docs/table-header-contract.md`, `table-header-audit.mjs`       |
| `Sidebar` & `AdminSidebar`         | `frontend/src/components/layout/{Sidebar,AdminSidebar,SidebarNavLink,SidebarSection,SidebarProfileMenu}.tsx` | `244 / 68px`, flat `bg-card`, `min-h-[56px]`, full-row active pill (`bg-primary/10 ring-1`), `badgeTone` + collapsed dot            | `Sidebar*.test.tsx`, `AdminSidebar.test.tsx`                    |
| `StatusBadge` / tones              | `frontend/src/components/ui/StatusBadge.tsx`, `tone.ts`                                                      | Semantic `toneSurfaceClass` / `toneFillClass` / `toneTextClass` (never raw hex or `dark:`)                                          | `docs/ui-parity-workflow.md`                                    |
| Tokens                             | `frontend/src/theme/tokens.css`, `frontend/tailwind.config.js`                                               | `--primary` cobalt `221 83% 53%` (light and dark); Plus Jakarta Sans + JetBrains Mono (`font-mono tabular-nums` on KPIs)            | `frontend/src/theme/tokens.test.ts`                             |
