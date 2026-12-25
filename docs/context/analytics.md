# Analytics and Visualization Context

Read this file for Recharts, dashboard charts, analytics metrics, or chart
exports.

## Recharts layout and theme

- Every `ResponsiveContainer` must receive `width="100%" height="100%"`.
- Its parent must have an explicit height such as `h-[350px]`, `h-80`, or an
  inline height. Otherwise Recharts can measure `-1` and render blank charts.
- Chart colors use `hsl(var(--chart-N))`, never bare `var(--chart-N)`.
- Axis labels use `hsl(var(--muted-foreground))`; tooltips use
  `hsl(var(--popover-foreground))`.
- Prefer shared `ChartCard` and `ChartAxisGrid` over bespoke chart wrappers or
  inline grid/axis styling.
- Verify charts in light mode, dark mode, narrow widths, and with empty data.

## Analytics data source

- Analytics trends use real-time ORM aggregation from OvertimeLog,
  StandbyLog, and LeaveRequest (`TruncDay`/`TruncMonth`).
- Do not make the UI depend on manually populated snapshots unless an
  automated population mechanism and a freshness signal exist.
- The Analytics snapshots table and bespoke legacy chart components were
  removed; do not recreate them.
- Analytics filters use searchable Popover multi-selects for large Teams and
  Users lists, plus compact toggle controls for fixed Categories and Status.

## Export and insight rules

Analytics Excel export includes Daily Summary, User Breakdown, Raw Records,
Charts, and Client Breakdown. Do not restore the removed Team Breakdown sheet.
Insights are structured trend/concentration/backlog/spike/bottleneck data from
`GET /api/plugins/analytics/metrics/insights/`. Scheduled reports must preserve all filter
parameters and require the appropriate manage permission.
