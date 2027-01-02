# Frontend patterns

Rules that are not written elsewhere. The look of things is in `DESIGN.md`; tables in `docs/table-header-contract.md`; fields,
buttons and surfaces in `docs/ui-control-kit.md`; phones in `docs/mobile-redesign.md`. Those win over this file.

## 1. Pages, hooks, services

- A page puts things together. Form state, validation and columns live in `pages/<feature>/hooks/`, dialogs in
  `pages/<feature>/components/`. Read `pages/overtime/` as the example. Routes: `components/routing/AppRoutes.tsx`.
- Every page uses `PageShell`; grouped content uses `GlassCard`. Never copy their classes.
- Role checks come from `usePermissions()`, never from `user.is_staff`.
- Services only do HTTP and return typed promises. API errors go through `handleApiError` or `lib/apiFormError.ts`.
- **A refusal is not an outage.** A page that a role may open by URL but the API refuses shows a no-access state for a
  403, without Retry, and sets `meta: { silentForbidden: true }` on that query so the global "Failed to load data"
  toast stays away. Every other failure keeps the error card, Retry and the toast.
- **A query key holds every parameter that changes the answer** (user, workspace scope, page size, month, year). A mutation
  invalidates in `onSuccess`.
- **Array parameters are joined with commas** (`tech: ids.join(",")`): axios writes `tech[]=1`, which Django never matches,
  so the filter silently does nothing. Check the request URL, not only the screen.
- Workspace ids sent to the API go through `useValidWorkspaceIds`, never raw from the context: the first render can hold
  stale ids from localStorage.
- `DataTable` owns the scroll area; never wrap it in another `overflow-x-auto`. Phone cards come from `mobileCard`.
- Shared form parts (`components/common/forms/`): `useFormFieldUpdater`, `FormErrorBanner`, `UserSelectField`, `SwitchField`.

## 2. Tests

- Keep a test beside its code. `src/test/` is for shared setup only. Vitest is configured in `frontend/vite.config.ts`.
- Test behaviour and permission branches, not snapshots.
- `DataTable` draws desktop and phone copies: use `getAllByRole(...)[0]`, and `within(screen.getByRole("dialog"))`.
- A `framer-motion` mock must include `useReducedMotion`.

## 3. Phones and offline

- Safe areas: `env(safe-area-inset-*)`. Touch targets on phones: 44 px. Action rows wrap (`flex-wrap`).
- Phone overlays: `role="dialog"`, a name, focus kept inside and given back, Escape and outside click close.
- `usePushNotifications()` gives `pushAvailability`: `unsupported`, `installed-required` or `available`.
- `offlineApiCache` and `offlineQueue` belong to one user, are limited, and are cleared at sign-out.
- Service worker tests need the production preview: `npm run test:e2e:pwa`.

## 10. Accessibility Baseline

Every UI change must satisfy these rules. They are enforced by tests
on `GlassCard`, `WeekViewUserRow`, and
`HRDashboardPendingLeave`; new shared components should follow the same
patterns.

### Motion system (2026-09-10)

`frontend/src/lib/motion.ts` is the single source of truth for animation:

- `DURATION`/`EASE` — shared duration/easing constants. Don't inline
  `duration: 0.2` etc. in new components; import from here.
- `LAYOUT_ID` — shared `layoutId` string constants for framer-motion's
  shared-layout animations. `sidebarActive` (app sidebar active bar) and
  `adminPluginSidebarActive` (a REAL cross-file duplicate — both
  `ControlRoomAdminSidebarItem` and `AnalyticsAdminSidebarItem` must use the
  identical string so their active bars animate contiguously as siblings)
  are meant to be shared. Never
  share one between unrelated tab groups: they would animate into each other.
- `bulkBarEnter` — the shared `BulkActionBar`/`UsersPageBulkBar` entrance
  variant (both must stay visually identical; see Contract in §14).
- `staggerContainer`/`staggerItem` — small list mount stagger. Safe only for
  short, non-virtualized lists (e.g. `HRTeamLeaderBarList`). Never apply to
  the Skills Matrix/Dense/Heatmap virtualized grids.
- `hoverLiftClass`/`hoverScaleClass` — CSS-only (Tailwind `transition-transform`
  + `hover:`) hover tokens, no framer-motion cost. Use these ONLY on elements
  that don't already have their own `transition`/`transition-colors` class —
  `cn`/`twMerge` treats `transition` and `transition-transform` as the SAME
  conflict group (transition-property axis), so appending
  `transition-transform` after an existing bare `transition` class SILENTLY
  DROPS the element's other transitions (border-color, background, etc.).
  When a `transition` class already exists (e.g. `EventCard`), just add the
  bare `hover:-translate-y-0.5`/`hover:scale-[1.02]` utility instead of the
  full token.
- `useMotionTransition(transition)` — one-line reduced-motion-safe wrapper:
  returns `{ duration: 0 }` when `useReducedMotion()` is true, otherwise the
  given transition unchanged. Use this for any `motion.*` component that
  doesn't already call `useReducedMotion()` directly.

Reduced-motion gating rules (unchanged, now enforced via the helper above):

- `index.css` has a global `@media (prefers-reduced-motion: reduce)`
  rule that sets `animation-duration` and `transition-duration` to
  `0.01ms`. This covers CSS-driven animations only.
- **This does NOT stop framer-motion's JS/`transform`-driven animations**
  (springs, `useMotionValue`/`useSpring`). Every component with a `motion.*`
  element MUST additionally gate via `useReducedMotion()` (GlassCard/
  LoginPage pattern: `initial={false}` + `transition={{duration:0}}`) or
  `useMotionTransition()`. `AnimatedNumber` is the reference example: its
  `useSpring`-driven counter used to keep animating under reduced motion
  until it was retrofitted to read from the un-sprung motion value when
  `useReducedMotion()` is true.
- When mocking `framer-motion` in tests, always include
  `useReducedMotion: () => false` (or `() => true`, to test the reduced path)
  in the mock factory — `vi.mock("framer-motion", async () => ({ ...(await
  vi.importActual("framer-motion")), useReducedMotion: () => true }))` keeps
  `useMotionValue`/`useSpring`/`useTransform` real while only overriding the
  preference, needed for components (like `AnimatedNumber`) that use those
  APIs directly.

### Truncated text — accessible full-value path

- Any element using `truncate` (or `whitespace-nowrap` on dynamic
  content) MUST also set `title={value}` so the full value is
  reachable via tooltip / assistive technology.
- Do NOT add `truncate` without a `title` in new code.

### Status indicators — not color alone

- Colored dots, pills, or swatches that convey status MUST include
  `role="status"` and `aria-label="..."` (or a visible text label).
  Color is supplementary, never the sole affordance.

### Contrast (light mode)

- Body text: use `text-foreground` (≈16:1 on white). Never apply
  `opacity-50` or lower to body text.
- Secondary text: use `text-muted-foreground` at full strength (≈5.6:1 on white,
  4.8:1 on `--accent`). Never add an alpha step (`theme/mutedText.test.ts`) and
  avoid `opacity-60` on already-muted text (drops below 3:1).
- Text contrast, and text on a solid destructive fill, are computed in
  `theme/tokens.test.ts` for light and dark. `export/print.css` repeats the
  light values: change both.

### Roles must match the keyboard

- Navigation is a list of plain links (`SidebarNavLink`, `SidebarNavGroup`).
  `menu`/`menuitem` and `aria-haspopup="menu"` are only for a widget with arrow
  keys, i.e. a Radix `DropdownMenu`. Tests find sidebar items by role `link`;
  a leftover `menuitem` query with `toHaveCount(0)` passes without testing.
- `PopoverTrigger asChild` puts button semantics on its child, so the child is a
  button. Around a text field use `PopoverAnchor`, name the content, and ignore
  presses on the field in `onInteractOutside` (`HeaderSearch`).
- `TabsTrigger` always writes `aria-controls`: wrap what the tabs switch in a
  `TabsContent` with the selected value, inside the same `Tabs`
  (`HbprWorkspaceHeader`). Use links or `SegmentedSwitch` when there is no panel.

### Target size (WCAG 2.2 SC 2.5.8, AA)

- Interactive targets need **≥24×24 CSS px**. A standalone text link styled
  `inline-block text-xs` renders only **16px tall** and fails; so does
  `sm:min-h-0` on a link that is 44px on mobile. Use
  `inline-flex min-h-6 items-center` (24px) for link-shaped actions, and keep
  `min-h-11` where the mobile tap target matters.
- The exception is a link **inline inside a sentence** — a table cell or
  card-footer action is not that.

### Focus indicators — check `:focus-visible`, not just `outline`

- The app's focus rings are `focus-visible:ring-2 ring-*` (**box-shadow**),
  and some controls indicate focus with a border/background change
  (`HeaderSearch` uses `focus:border-border-focus focus:bg-card`). A checker
  that only looks at `outline` will report false "no focus indicator"
  findings — assert `el.matches(":focus-visible")` and read `boxShadow`
  after focusing, and confirm visually before "fixing" anything.

## 13. Dialog contract + tone scale (2026-09-09)

Widths, the scroll contract, padding and dividers live in the `DialogContent` primitive.

### Size scale — never pass `max-w-*`

```tsx
<DialogContent size="lg">      // sm 448 | md 512 (default) | lg 672 | xl 896 | full
<FormDialog size="lg">          // FormDialog defaults to lg — 2-column forms fit
<ConfirmDialog>                 // locked to sm; confirmations stay compact
```

`DialogContent` also owns:
- **Scroll contract** — `flex flex-col overflow-hidden` is baked in. The
  scrollable middle is the exported `DialogBody`; use exactly ONE per
  dialog, never a nested `max-h-[Npx] overflow-y-auto`.
- **`padded={false}`** for full-bleed shells. A callsite `p-0` does NOT
  work — see the merge-group rule below.
- **`hideClose`** instead of `[&>button]:hidden` (which also hid footer
  buttons that happened to be direct children).
- `DialogHeader` / `DialogFooter` carry `shrink-0` + their divider rule;
  pass `bordered={false}` to drop the rule.

### tailwind-merge precedence (non-obvious, costs hours to rediscover)

`cn` is `twMerge(clsx(...))`. A merge group is keyed by **variant prefix +
property axis**, so:

| Baked default | Callsite | Result |
|---|---|---|
| `max-w-lg` | `max-w-2xl` | callsite wins |
| `max-w-lg` | `sm:max-w-md` | both survive; source order decides |
| `sm:rounded-lg` | `rounded-3xl` | default silently wins ≥640px |
| `overflow-y-auto` | `overflow-hidden` | both survive → double scroll |
| `sm:p-6` | `p-0` | `sm:p-6` survives ≥640px |

Rule: emit any overridable default **unprefixed and on the same property
axis** the callsites use; where that is impossible (responsive padding),
expose a boolean prop instead of expecting a class override.

### Tone scale — replaces raw palette classes

`bg-tone-<t>-surface` / `border-tone-<t>-border` / `text-tone-<t>-text` for
`t` in `success | warning | danger | info | accent | neutral`. The tokens
already carry the light (-700 range) and dark (-400 range) values, so a
`dark:` variant at the callsite is a bug, not a nicety. Helpers:
`toneSurfaceClass` / `toneTextClass` in `components/ui/tone.ts`.

### Primitive catalog (2026-09-09)

| Primitive | Use for | Not for |
|---|---|---|
| `DialogBody` | the one scroll region in a dialog | any nested scroller |
| `ModalSection` | grouped, grid-laid dialog fields (`columns={1\|2}`; a wide field takes `sm:col-span-2`) | page-level layout |
| `FieldLabel` | mono uppercase micro-label | body copy |
| `IconWell` | tinted icon square (decorative, `aria-hidden`) | interactive targets |
| `InfoCallout` | read-only tinted context row | empty states (`EmptyState`) or errors (`ErrorCard`) |
| `OptionPills` | short high-signal choice, real `role="radiogroup"` + arrow keys | long lists (keep `Select`) |
| `Button` `gradient` | ONE hero CTA per surface | ordinary actions |
| `Badge` `success\|warning\|info\|neutral` | status pills | anything needing an icon (`StatusBadge`) |

### Modal content hierarchy (2026-09-23)

Inside a dialog: one compact header (icon + title + close, no subtitle
paragraph — `DialogDescription sr-only` already covers AT), one summary band
that owns the single progress visual, then flat sections. Never nest
`bg-surface-sunken` inside `bg-surface-sunken` (borders vanish in light
mode); never repeat the same number in two cards; day counts render trimmed
(`8 d`, `8.5 d` — never `8.00 d`). Status color comes from the tone scale —
raw `pink-*`/`indigo-*` classes without a dark pair are a bug.

### Radius + micro type tokens

`--radius-control` / `--radius-surface` / `--radius-dialog` back
`rounded-xl` / `rounded-2xl` / `rounded-3xl`. `--radius` (8px) drives
`rounded-lg/md/sm` app-wide (8/6/4px). `text-micro` (10px) and
`text-micro-lg` (11px) replace the arbitrary `text-[10px]`/`text-[11px]`;
tracking belongs to the label component, not the size token.

`src/theme/tokens.test.ts` slices the `.dark` block to the **first `}`**
after it — keep the token list flat, or every assertion fails with a
misleading message.

### Gate

`node scripts/modal-audit.mjs` (exit 1 + `file:line`) now also rejects
literal `max-w-*` on `DialogContent`, restated scroll-contract classes,
callsite `p-0`, `[&>button]:hidden`, and `text-[10px]`/`text-[11px]`. The
primitive itself (`components/ui/dialog.tsx`) is exempt — it owns the
contract.

## 14. Checkboxes, bulk-action bars, and count badges (2026-09-09)

`Checkbox` and `TriStateCheckbox` (`components/ui/`) share one visual
contract: `rounded` corner off the control radius token, `transition-colors
duration-150`, a `hover:border-primary/70` state, and the check/indeterminate
glyph pops in via `data-[state=checked]:animate-in data-[state=checked]:zoom-in-50`
— the same convention `DialogContent` uses for open/close, not a new one.
Never add a bespoke checkbox className that re-declares these; extend via
`className` only for spacing.

**Selection count badges** — any UI that shows "N selected" (bulk-edit
drawer headers, bulk-action bars) uses the same treatment:
```tsx
<div className="... bg-gradient-to-br from-accent-violet to-primary ... shadow-lg shadow-accent-violet/25" aria-label={`${count} selected`}>
  <span aria-hidden="true"><AnimatedNumber value={count} duration={0.4} /></span>
</div>
```
The digit is `aria-hidden` with the count only exposed via the wrapper's
`aria-label`, so assistive tech gets one announcement instead of a moving
number. `AnimatedNumber` (`components/ui/AnimatedNumber.tsx`) is the shared
spring-driven counter already used by KPI cards — reuse it, don't hand-roll
another number animation.

**Bulk-action bars** — `components/ui/BulkActionBar.tsx` is the shared
primitive: `AnimatePresence` + slide/fade entrance (`initial={{opacity:0,
y:-8/-10, height:0}}`), never an instant pop-in. A page-specific bulk bar
(e.g. `UsersPageBulkBar`) must match this entrance, not skip it — a
duplicated bar that renders without motion is the exact regression fixed
2026-09-09.

Pending approvals use all pending months for overtime, standby and leave.
The navigation badge withholds partial totals while queries load and shows
`!` if any source fails. The dashboard labels a failed category **Unavailable**
or marks its cached count **Outdated**. Retry reloads that category alone.
A 403 shows **No access** and removes that category’s cached months from
the picker. Never substitute the currently selected month’s row count.

## 15. Tone scale: status or identity

Status colours come from `components/ui/tone.ts` (`toneSurfaceClass`, `toneTextClass`).

**Solid fills (2026-10-29):** progress bars/meters use `toneFillClass` (`bg-tone-<t>-text`); mapping indigo=info, purple=accent, emerald=success, amber=warning, rose=danger. Also: `CustomChartViewer` toolbar buttons use `size="control-sm"`; global key handlers use `shouldIgnoreCalendarKey`; client month key is `currentBusinessMonthKey()`.

**Deliberately NOT migrated** — multi-hue systems where 6 tones would
collapse distinct meanings, or arbitrary per-item color wheels where no
status is being conveyed:
- `components/calendar/calendarStyles.ts` — 5 distinct event/status hues
  (standby=amber vs pending=orange); forcing both onto `warning` loses the
  distinction.
- `components/calendar/UserAvatar.tsx` — 6-color rotation keyed by user ID,
  purely for visual differentiation between people, not status.
- `plugins/skills/utils/proficiencyLevels.ts` / `categoryAccents.ts` — L1-L5
  tier scale and category color wheel, same reasoning as UserAvatar.
- `plugins/organigrama/components/{CustomChartViewer,BuilderNode,OrgNode}.tsx`
  — org-chart role/type color coding, not status.

Before migrating a new file: ask whether the color encodes **status**
(success/failure/pending/danger) — migrate — or **identity/category**
(which user, which tier, which org role) — leave it, and if genuinely
inconsistent, fix the inconsistency without introducing false status
semantics (see `ReportUserTable`'s total-vs-approved fix for the pattern).

## 16. Before you add or split a component

- Look in `components/ui/` and `components/admin/` for the same name first: duplicates compile without a word.
- `grep` for `confirm(` and `prompt(` in the file you touch; use `ConfirmDialog`.
- The one big number of a card has `font-mono` and `tabular-nums`; table cells only `tabular-nums`.
- Split a large page along its own cards and keep its tests unchanged: that proves nothing moved.

## 17. "Backend broken / plugin pages won't open" triage (2026-10-04)

Symptom: Organigrama, KPI etc. fail with `504 (Outdated Optimize Dep)` on
`/node_modules/.vite/deps/<pkg>.js?v=…` and `Failed to fetch dynamically
imported module …`. This is the **Vite dev server, not Django**. Triage order,
before touching any backend code:

1. `curl http://127.0.0.1:5173/api/plugins/<name>/` — `401` = route registered
   and healthy (auth required); `404`/`500` = a real backend problem.
2. `py -3.14 manage.py check` clean?
3. If 1+2 are fine: stale optimizer. Hard-reload the tab (Ctrl+Shift+R); if it
   persists, restart with `npx vite --force` (clears `node_modules/.vite`).

Root cause: a dep imported ONLY from a lazy chunk or `await import()`
(such as `dompurify` via `lib/sanitizeHtml`) is invisible to Vite's startup scan, so the first visit mid-session
re-optimizes and every already-open tab 504s on its old `?v=` hash. Also
triggered by any lockfile bump (e.g. 2026-09-30 dompurify patch) while the dev
server runs. Prevention: such deps are listed in `optimizeDeps.include`
(`vite.config.ts`). **When you add a dependency that is only imported from a
lazy page or dynamic import, add it there too.**
