# UI audit: PM mockup vs app (2026-12-27)
Method: light theme, 1440 x 900, dummy data (e2e settings, scratch database), computed styles. Not run: 1280 and mobile widths, dark theme, card padding/radius measurement (source only), ui-mimic `run_edit.mjs` (values were read in the browser instead).
## 1. Why the app still looks different
- The mockup was mostly ported already: Team tab, PM pages and Leave Requests share its layout. What is left is shared-primitive drift plus page-level choices.
- The app defaults to the system theme (`context/ThemeContext.tsx:9`); the mockup is light only. On a dark OS every screen looks unlike it. Confirm which theme the owner compares.
- The mockup is not consistent itself: page title 18 (PM), 22 (TL), 26 px (Leave, Overtime); two table densities.
- The app has three page headers: `PageShell.tsx:35` (24 px), PM pages by hand (20 px, `PmWorkspaceHeader.tsx:29`), TL (22 px, `TLScorecardHeader.tsx:163`).

| Property (mockup / app) | Team tab | Availability | Leave Requests | Overtime |
| --- | --- | --- | --- | --- |
| Page title px | 22 / 22 | 18 / 20 | 26 / 24 | 26 / 24 |
| Section heading px | 15 / 16 | 14 / none | none | none |
| Table head height | 37 / 36 | 33 / 36 | 36 / 36 | 36 / 40 |
| Table head text px/weight | 11/700 / 12/600 | 11/700 / 12/600 | 12/700 / 12/600 | 12/700 / 12/600 |
| Head, cell side padding | 10-16 / 16 | 12 / 16 | 12 / 16 | 12 / 16 |
| Cell top/bottom padding | 10 / 8 | 10 / 8 | 12 / 8 | 12 / no rows |
| Row height | 51 / 49 | 51 / 53 | 61 / 51 | 60 / no rows |
| Button height, radius | 28 r6 / 28 r8 | 24 r6 / 28 r8 | 32-36 r8 / 32-36 r8 | 36 r8 / 36 r8 |
| Input height, text | 32, 12 / 36, 14 | 32, 12 / 36, 12-14 | 36, 12 / 36, 12 | 36, 12 / 36, 14 |

PM home: title 18 / 20, head 33 / 36, row 52-54 / 48-49, buttons 24-28 r6 / 24-28 r8.
Matching already: body text 12 px, card radius 12 px, section gap 24 px on Team.

| Difference | One owner | Reach (files importing) |
| --- | --- | --- |
| Head weight, size, padding; cell padding | `components/ui/tableStyles.ts:24,38,47` | 29 direct, `DataTable` 48; hand tables need a check |
| Button radius 8 vs 6 | `--radius-control`, `index.css:78,176` | all controls (`Button` 270); mockup uses both 6 and 8, so optional |
| Search/input 14 px, 36 px | `Input` / `SearchField` | about 130 |
| Page title size | `PageShell` plus the PM and TL headers | 67 via `PageShell`, about 8 by hand |
## 2. LM Team tab (`/tl-scorecard?tab=team`, `team/TeamTab.tsx`)
Today: three tiles (reports, EPR goal setting, open governance), then a roster (employee, seniority, leave, EPR, next 1-on-1, governance, wage, action) and a side drawer.
Actions that must survive: set recurring 1-on-1 (all, or one from the drawer); show/hide wages; search; column picker; sort by employee; open row; start 1-on-1 or log meeting; skip; change or remove schedule; open records; loading, empty, error and mobile card states. Manager (non Line Manager) logging form stays.
Confusing:
- Tile says "goal setting done" but its ring shows final-review percent (`TeamTab.tsx:329,358-367`). Fix first.
- "Leave 22 d" does not say available (the mockup shows days taken).
- Nothing says who is due or overdue; no quick filter.
- Unset, Not set, None and a dash fill most cells; the wage reason is hover/screen-reader only.
- Records link is in the drawer only and is not filtered to the person.

Mockup pattern: `tl-scorecard/ScorecardTeamTab.tsx` (four tiles, roster toolbar with segmented scope, highlighted due row).

```
[Reports 6] [1-on-1s due 1] [EPR final 0/6, goals 0/6] [Open governance 0]
Direct reports roster                       [Show pay] [Set recurring 1-on-1]
[Search /]                  (All 6) (Due or overdue 1) (EPR pending 6) [Columns]
Employee     Seniority  Leave left  EPR      Next 1-on-1   Governance  Wage  Actions
name, code   Unset      22 d        --- 0/3  12/01  Due    Clear       ***   [Start] [Records]
Showing 6 of 6
```
Due counts come from `meetings.plan.status`, already in the roster. Not proposed: the mockup's inline seniority editor (needs a write path and a permission decision).
## 3. PM Team availability (`/pm/team-availability`, `PmTeamAvailabilityPage.tsx`)
| Block | Question it should answer | Problem |
| --- | --- | --- |
| Header buttons | Where else can I go? | Page switch, grouping and date presets are three identical dark segmented controls |
| Presets, From, To | Which period? | Native date inputs follow browser locale (month/day in the test browser); tables show day/month |
| Status chips | What kind of absence? | "All (8)" counts requests, but the list also shows "Working" people (`:543,786`) |
| Notice line | What do the figures mean? | Permanent disclaimer competing with data |
| Team card header | How thin is this team? | "members, confirmed, pending LM, pending your decision": mixed people and request counts |
| Rows | Who is out, and when? | Under a name: "Leave" or "Annual leave" or "Team member" (`:659`), reads as a job title |
| Dates | How long? | "(5d)" means days inside the window, unlabelled (`:694`) |
| Status | Is it certain? | Away now, Approved, Pending LM not confirmed, Pending your decision, Working |
| View column | Details | Repeats the name link |
| By Client | Which client is thin? | "8/11" has no label; useful otherwise |

No block shows overlap by day, which is the main question. The mockup lists leave only (`pm-management/PortfolioLeaveOverview.tsx`) and has a month timeline (`TeamLeaveTimeline.tsx`).

```
Team availability                                  [Line Managers | Availability]
[Today | 14 days | Month]  dd/mm - dd/mm        Group: Manager v   [Export CSV]
Out today 1   |   Out in period 6 people   |   Waiting for you 1   |   Waiting for LM 2
[All] [Approved] [Waiting]                                          [Search]
Team A, manager        most out on one day: 3 of 6 (30/12)         [Open]
  person      |27|28|29|30|31|01|02|      (solid approved, hatched waiting)
  person      |  |  |##|##|##|##|  |
  + 2 not on leave (expand)
```
Remove: "Working" rows from the default list (keep behind expand), View column, leave type as a subtitle, standing disclaimer (move to a help tip). Keep: client grouping with "8 of 11 on leave" wording, search, reset, export with the same rows, drawers, manager links, retry states. `PmTeamLeaveTimeline.tsx` can be reused; it takes a year and month, so it needs a from/to range.
## 4. Fix batches, in order
| # | Batch | Risk | Check |
| --- | --- | --- | --- |
| 1 | Team tile/ring mismatch; "Leave left" label | low | `TeamTab.test.tsx` first failing; click tab |
| 2 | Availability wording: subtitle, day count, status names, counts, date format | low | page test and CSV test; click both groupings and export |
| 3 | Availability: hide non-leave rows behind expand; drop View column | medium: export and filters must match rows | row/CSV parity test; Frontend gate |
| 4 | Availability timeline with range | medium: half days, overlap, privacy of leave type | timeline tests with `pin_clock`-style fixed dates; click 14 days and month |
| 5 | Team tab: due tile, scope chips, records shortcut, sort | medium: keep every action above | tests per action; click each dialog |
| 6 | `tableStyles.ts` to the chosen density | high reach | whole vitest, table-header audit, 1280 and 1440 layout gate |
| 7 | One page-title token across the three headers; search field 12 px | medium | whole vitest, screenshots per header type |
| 8 | Optional: control radius 6 px | wide, cosmetic | control audit; needs owner approval |

Decide before batch 6: one density for all tables (suggest the mockup PM one: 11 px bold head, 12 px side padding), and which theme is the reference.
