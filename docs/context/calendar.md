# Calendar Page Context

Read this file for calendar, workspace, holiday, or calendar visibility work.

## Architecture

`/calendar` renders `CalendarPage` → `CalendarPageShell` with
`CalendarHeader`, `CalendarSidebar`, `CalendarPageMain`, and
`CalendarBottomCards`. `CalendarPageMain` switches `MonthGrid`, `WeekView`,
and `ListView`. `WorkspaceSelector` belongs only in `CalendarHeader`.

## Visibility invariants

- Team calendars must be created with `is_public=False`. Public is reserved
  for intentionally company-wide calendars such as global holidays.
- Workspace visibility must use `useValidWorkspaceIds`; never send raw
  `selectedWorkspaceIds` before invalid IDs are removed.
- Calendar workspace reach uses `profile.get_calendar_member_ids()` (direct TL
  FKs, shared `TeamMembership`, and active `led_teams`), whereas
  `profile.get_team_member_ids()` is link-only for internal data.
- `get_users_for_workspace()` returns only that workspace's own team members.
  `calendar_group` shares workspaces, not users.
- Inactive users are excluded from `workspace_users`.
- Leave is the calendar source of truth; do not create a parallel vacation
  entry model.
- Global holidays are unique by `(date, country_code)` when `calendar IS NULL`.

## UI and data rules

- Use semantic theme classes; no dark-only hardcoded colors.
- Frame/header separators use `border-border/70`, columns `/60`, and rows at
  least `/50`; avoid `/30` dense-table dividers.
- Event colors come from `components/calendar/calendarStyles.ts` — the single
  source of truth (5 fields per tone: surface/title/meta/chip/badge; ListView
  derives its maps from it). Every class string must be a COMPLETE literal
  (Tailwind JIT cannot see template-literal construction).
- Dark pill pattern: `bg-{c}-950/40 border-{c}-500/30 text-{c}-300`; light:
  `bg-{c}-50 border-{c}-200 text-{c}-700`. Small blue accents use
  `text-blue-700 dark:text-blue-400` (never `text-info` on dark wells — 3.3:1);
  small success/warning labels use `-700 light / -400 dark` palette classes.
- Day cells are flat white (`bg-card`) in a hairline grid (parent rows
  `gap-px bg-border/50`; no per-cell border/radius, no week-number gutter —
  mockup 2026-09: 7 columns Mon–Sun). Outside-month cells stay `bg-card` with
  dimmed numbers (`text-muted-foreground/60`), never a grey fill. Weekend cells
  use the same clean background as weekdays. Frame/header separators use
  `border-border/60`; header row is `bg-card`, not sunken.
- Today = `border-info/40 calendar-today-glow` + `bg-info` date badge + "Today"
  tag; "+ Book" affordance is aria-hidden + pointer-events-none (click-through
  uses the cell's existing onSelect).
- Icon-only controls need `aria-label` and `title`.
- Query keys include workspace scope. Holidays use
  `["holidays", "calendar"]`; standby/leave calendar queries include
  `calendar=true`.
- Partial workspace failures preserve successful groups and show a
  non-blocking warning; never silently present incomplete data.
- Sidebar extras: `CalendarSnapshotCard` (desktop only, hidden when sidebar
  collapsed) and per-member "Xd remaining" via `memberRemainingDays`
  (from `useCalendarPageData`; hidden when team balances are not visible).
