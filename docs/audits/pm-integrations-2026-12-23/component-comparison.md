# App-wide mockup adoption: component comparison (2026-12-23)

Branch `fix/pm-integrations`. Mockup `PM_MOCKUP/` (read-only), app `frontend/`. Frontend styling only; no backend or API change is implied.

**How to read this.** Section 1, the `components/ui`, shell and a few calendar/dashboard rows are written from source (and, for the screens listed in section 6, screenshots). All other rows are classified by a static scan of the file (palette, uppercase, radius, table, gradient classes) and were not compared visually one by one.

**Main finding.** The app is already structurally close (Plus Jakarta Sans + JetBrains Mono, canvas + white cards, 8/12px radii, 36px controls, KPI strip and Overtime toolbar near-identical). The visible gap is colour (indigo and darker edges vs cobalt and slate), density (13-14px vs 12px, 64px vs ~34px table headers), label style (uppercase mono vs sentence case) and pill/large-radius shapes.

## 1. Global tokens

| Token | App (`src/index.css`, `tailwind.config.js`) | Mockup | Action / note |
|---|---|---|---|
| Sans | `Plus Jakarta Sans Variable`, self-hosted `@fontsource-variable` (`main.tsx`) | `Plus Jakarta Sans` 400-700, Google Fonts `<link>` | keep self-hosted (PWA, offline) |
| Mono | `JetBrains Mono` fontsource 400/500/700 | 400/500/600, Google Fonts | add 600 import: mockup uses `font-semibold` mono (app synthesises or falls to 700) |
| Font features | `rlig, calt` | `cv02, cv03, cv04, cv11` | skip unless a visible glyph difference is confirmed |
| Root size | 16px | 16px (no override) | same |
| Type scale: page title | 24/700 | 18-20px on PM home; ~24px on Overtime | keep 24 for workspaces |
| Type scale: section/card title | 14-18px | 14px bold (`text-sm`), sub 12px | CardTitle 18 -> 14 |
| Type scale: body/table | 14px; table `text-dense` 13px; cell rows 39-59px | 12px (`text-xs`); rows ~44-60px | table 13 -> 12 |
| Type scale: table head | 13/500 foreground, 64.5px tall | 11/600 slate-500, ~34px | biggest density gap |
| Type scale: captions | `micro` 10px, `micro-lg` 11px, xs 12px | 11px, 10px, 9px | do not adopt 9px |
| `--background` | 220 20% 96.5% (#f4f5f8) | #f1f5f9 = 210 40% 96.1% | pinned |
| `--foreground` | 222 47% 11% | #0f172a | same |
| `--card`, `--popover` | white | white | same |
| `--primary` / text / ring | 230 80% 55% (indigo) | #2563eb = 221 83% 53%; hover #1d4ed8 224 76% 48% | pinned; white on #2563eb is 5.17:1 (computed from hex) |
| `--muted` / `--secondary` / `--accent` | 220 16% 93 / 220 18% 95 / 220 16% 92 | slate-100 #f1f5f9, header tint slate-50 #f8fafc | restyle |
| `--muted-foreground` | 220 10% 36% | slate-500 #64748b; slate-400 #94a3b8 for captions | **keep app value**: slate-500 on #f1f5f9 = 4.34:1, slate-400 on white = 2.56:1, both below AA (computed from hex) |
| `--border` | 214 20% 81% | slate-200 #e2e8f0 (often /90), dividers slate-100 | pinned, with a >=1.6:1 assertion the mockup value fails |
| `--control-edge` / hover | 214 16% 72 / 62% | slate-200 / slate-300 | pinned >=2:1 |
| `--field-bg`, `--input` | 220 25% 98.5%, 215 16% 58% | white | pinned |
| `--line-subtle`, `--surface-sunken`, `--table-hover` | 220 18% 90 / 220 20% 94 / 220 25% 95 | slate-100 / slate-50 / blue-50 35% | line-subtle and sunken pinned |
| `--destructive` | 0 72% 51% | red-700 #b91c1c (buttons), #dc2626 (charts) | app value is already #dc2626-like |
| success / warning / info tones | 150 60% 45 / 38 92% 50 / 201 96% 32 + tone-* | emerald-50/200/700-800, amber-50/200/800, blue-50/200/700 | restyle tone surfaces to 50/200 pairs, keep AA text values |
| accent violet, `--chart-1..5`, `--icon-*`, `--glass-*`, `--canvas-glow-*` | present | none | glow and gradients: remove visually; glass tokens unused by mockup |
| Dark theme | full `.dark` block, violet primary | **none (light only)** | keep app dark; derive dark values for any new token; owner to decide violet vs cobalt in dark |
| Radius | `--radius` 10px (lg), md 8, sm 6, xl 12, `--radius-control` 8, surface 16, dialog 24 | control 8, tag 6, card/popover/dialog 12, checkbox 4 | stop using 2xl/3xl; `--radius*` are pinned, so change component classes |
| Shadow | `shadow-card` 3 layers, `shadow-pop`, `shadow-lift` | `0 1px 2px rgba(15,23,42,.03)`; `shadow-lg/5` menus; `xl/10` dialogs; `2xl` drawers | card string pinned |
| Spacing | Card `p-4 sm:p-5`, PageShell `space-y-6` | `py-2.5 px-3` cells, `space-y-4`, container `max-w-[1360px] px-4 sm:px-6 lg:px-8` | tighten; add container width |
| Control heights | 28/32/36/40, coarse 40/44 | 28/32/36 | same; keep coarse sizes |
| Scrollbar | 8px thin, muted 30% | 6px slate-300 | cosmetic |
| Focus | per-component `ring-2` | ring + global `*:focus-visible` outline | keep app (global outline would double) |
| Motion | `framer-motion`, `lib/motion.ts` tokens, per-component reduced-motion + CSS rule; Button press scale, card lift | `motion` with `MotionConfig reducedMotion="user"`; 150-160 micro, 160-200 page, 220-300 drawer; ease `[0.22,1,0.36,1]` / `[0.16,1,0.3,1]` | align values in `lib/motion.ts`; do not add the `motion` package |
| Overlay | `222 47% 11% / .6` + blur-md | slate-900/25-30 + blur 1-2px | pinned |
| Toasts | `sonner` `top-right richColors closeButton` (`App.tsx:36`, ~86 files import sonner) | `bottom-right`, white, slate-200 border, shadow-lg | one-line restyle; check `bottom-right` against mobile bottom nav and bulk bar |

## 2. Component comparison

Files: 285. By action: restyle token: 81 · restyle component: 91 · extend: 4 · create: 0 · keep: 109 (`create` items are elements with no app file: section 3).
Consumers = non-test files that import the module directly (static import scan). Barrel re-exports are undercounted.

| App (`frontend/src/`) | Mockup equivalent | Differences | Action | Uses | Risk |
|---|---|---|---|---:|---|
| `components/admin/ApprovalActionsWithView.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/ArchiveClientDialog.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/ArchiveTeamDialog.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/CalendarGroupCard.tsx` | none | uppercase labels -> sentence case [uppercase×1, GlassCard×1, text-lg+×1] | restyle component | 1 | Med |
| `components/admin/CalendarGroupInfoCard.tsx` | none | uppercase labels -> sentence case [uppercase×1, GlassCard×1, text-sm×1, text-lg+×1] | restyle component | 1 | Med |
| `components/admin/CalendarGroupStatsCard.tsx` | none | uppercase labels -> sentence case [uppercase×1, font-bold+×1, GlassCard×1, text-lg+×1] | restyle component | 1 | Med |
| `components/admin/CalendarGroupWorkflowCard.tsx` | none | inherits tokens/primitives [rounded-full×1, GlassCard×1, text-sm×1] | restyle token | 1 | Low |
| `components/admin/ClientDataTable.tsx` | none | inherits tokens/primitives [GlassCard×1] | restyle token | 1 | Low |
| `components/admin/ClientFormDialog.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/ClientLifecycleDialog.tsx` | none | inherits tokens/primitives [text-sm×12] | restyle token | 1 | Low |
| `components/admin/CustomizeDashboardModal.tsx` | none | uppercase labels -> sentence case; gradient -> solid [uppercase×1, gradient×1, text-sm×1] | restyle component | 1 | Med |
| `components/admin/DescriptionColumn.tsx` | none | inherits tokens/primitives [text-sm×3] | restyle token | 6 | Low |
| `components/admin/FacetRow.tsx` | none | no styling signal; composes shared primitives | keep | 2 | none |
| `components/admin/PluginCRUserDialogs.tsx` | none | no styling signal; composes shared primitives | keep | 3 | none |
| `components/admin/PluginClientOnboarding.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/PluginConfigDialog.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/PluginConfigPermissions.tsx` | none | uppercase labels -> sentence case [uppercase×4, text-sm×7] | restyle component | 1 | Med |
| `components/admin/PluginConfigSettings.tsx` | none | inherits tokens/primitives [text-sm×2] | restyle token | 1 | Low |
| `components/admin/PluginImportButton.tsx` | none | no styling signal; composes shared primitives | keep | 10 | none |
| `components/admin/PluginManagementGrid.tsx` | none | uppercase labels -> sentence case [uppercase×1, GlassCard×1, text-sm×2, text-lg+×1] | restyle component | 1 | Med |
| `components/admin/StatsCards.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/TeamDataTable.tsx` | none | inherits tokens/primitives [GlassCard×1] | restyle token | 1 | Low |
| `components/admin/TeamFacetFilter.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/TeamFormDialog.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/TeamGroupAssignPopover.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/TeamLeaderSelect.tsx` | none | no styling signal; composes shared primitives | keep | 2 | none |
| `components/admin/TeamLifecycleDialog.tsx` | none | inherits tokens/primitives [text-sm×13] | restyle token | 1 | Low |
| `components/admin/TeamMultiSelect.tsx` | none | inherits tokens/primitives [text-sm×2] | restyle token | 5 | Low |
| `components/admin/TeamsTable.tsx` | none | inherits tokens/primitives [GlassCard×1] | restyle token | 2 | Low |
| `components/admin/TeamsTableFooter.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 1 | Low |
| `components/admin/TeamsTableHeader.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/TeamsTableRow.tsx` | none | 16/24px radius -> 8/12px [rounded-2xl/3xl×1, rounded-full×1, text-sm×2] | restyle component | 1 | Low |
| `components/admin/TeamsTableToolbar.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/TechDeletionDialog.tsx` | none | inherits tokens/primitives [text-sm×4] | restyle token | 2 | Low |
| `components/admin/TechFacetFilter.tsx` | none | no styling signal; composes shared primitives | keep | 2 | none |
| `components/admin/TechFormDialog.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/TechLevelEditor.tsx` | none | uppercase labels -> sentence case [uppercase×1, text-sm×5] | restyle component | 1 | Med |
| `components/admin/TechMembersDialog.tsx` | none | inherits tokens/primitives [text-sm×4] | restyle token | 1 | Low |
| `components/admin/TechMultiSelect.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 3 | Low |
| `components/admin/TlRevokeBlockedDialog.tsx` | none | inherits tokens/primitives [text-sm×3] | restyle token | 1 | Low |
| `components/admin/UserBulkCommandDrawer.tsx` | none | uppercase labels -> sentence case [rounded-full×2, uppercase×2, font-bold+×1, text-sm×3] | restyle component | 1 | Med |
| `components/admin/UserCell.tsx` | none | inherits tokens/primitives [rounded-full×1] | restyle token | 14 | Low |
| `components/admin/UserDetailPanel.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/UserFilterTabs.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/admin/hooks/usePluginConfigDialog.ts` | none | logic only | keep | 1 | none |
| `components/admin/pluginConfigTypes.ts` | none | no own look (logic/types) | keep | 3 | none |
| `components/admin/teamsColumns.ts` | none | no own look (logic/types) | keep | 4 | none |
| `components/analytics/AnalyticsConfigModal.tsx` | none | inherits tokens/primitives [rounded-full×1, text-sm×1] | restyle token | 1 | Low |
| `components/analytics/AnalyticsControls.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/analytics/AnalyticsFilters.tsx` | none | uppercase labels -> sentence case [uppercase×4, GlassCard×1] | restyle component | 1 | Med |
| `components/analytics/AnalyticsHotspots.tsx` | none | inherits tokens/primitives [rounded-full×2, GlassCard×1, text-sm×1] | restyle token | 1 | Low |
| `components/analytics/AnalyticsInsights.tsx` | none | inherits tokens/primitives [GlassCard×2, text-sm×3] | restyle token | 1 | Low |
| `components/analytics/AnalyticsMetrics.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 1 | Low |
| `components/analytics/AnalyticsTrendCharts.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/analytics/FilterMultiSelect.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 1 | Low |
| `components/analytics/ReportsPanel.tsx` | none | inherits tokens/primitives [GlassCard×1, text-sm×2] | restyle token | 1 | Low |
| `components/analytics/ScheduledReportsPanel.tsx` | none | inherits tokens/primitives [GlassCard×1, text-sm×6] | restyle token | 1 | Low |
| `components/analytics/types.ts` | none | no own look (logic/types) | keep | 6 | none |
| `components/auth/BackupCodesPanel.tsx` | none | inherits tokens/primitives [text-sm×2] | restyle token | 2 | Low |
| `components/auth/CRUserGuard.tsx` | none | routing/guard logic | keep | 1 | none |
| `components/auth/HRRoute.tsx` | none | routing/guard logic | keep | 1 | none |
| `components/auth/HbprRestrictedRoute.tsx` | none | routing/guard logic | keep | 1 | none |
| `components/auth/HoursRoute.tsx` | none | routing/guard logic | keep | 1 | none |
| `components/auth/HrRestrictedRoute.tsx` | none | routing/guard logic | keep | 1 | none |
| `components/auth/MfaCodeField.tsx` | none | inherits tokens/primitives [text-sm×1, text-lg+×1] | restyle token | 6 | Low |
| `components/auth/MfaEnrollment.tsx` | none | inherits tokens/primitives [text-sm×4] | restyle token | 2 | Low |
| `components/auth/MfaPromptModal.tsx` | none | inherits tokens/primitives [rounded-full×1, text-sm×1] | restyle token | 2 | Low |
| `components/auth/PMRoute.tsx` | none | routing/guard logic | keep | 1 | none |
| `components/auth/PhoneApprovalWait.tsx` | none | inherits tokens/primitives [font-bold+×1, text-sm×2] | restyle token | 1 | Low |
| `components/auth/PluginPermissionGuard.tsx` | none | routing/guard logic | keep | 2 | none |
| `components/auth/ProtectedRoute.tsx` | none | routing/guard logic | keep | 1 | none |
| `components/auth/SuperuserRoute.tsx` | none | routing/guard logic | keep | 1 | none |
| `components/auth/TLRoute.tsx` | none | routing/guard logic | keep | 1 | none |
| `components/auth/mfaCode.ts` | none | no own look (logic/types) | keep | 1 | none |
| `components/calendar/CalendarDayCell.tsx` | none | uppercase labels -> sentence case [rounded-full×1, uppercase×2, font-bold+×1] | restyle component | 1 | Med |
| `components/calendar/CalendarSidebar.tsx` | none | no styling signal; composes shared primitives | keep | 2 | none |
| `components/calendar/CalendarSidebarFacets.tsx` | none | uppercase labels -> sentence case [rounded-full×1, uppercase×2, font-bold+×1] | restyle component | 1 | Med |
| `components/calendar/CalendarSidebarFooter.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/calendar/CalendarSidebarHeader.tsx` | none | uppercase labels -> sentence case [uppercase×2, font-bold+×1] | restyle component | 1 | Med |
| `components/calendar/CalendarSidebarLayers.tsx` | none | uppercase labels -> sentence case [rounded-full×1, uppercase×1, font-bold+×1] | restyle component | 3 | Med |
| `components/calendar/CalendarSidebarUserList.tsx` | none | uppercase labels -> sentence case [rounded-full×1, uppercase×3, font-bold+×3] | restyle component | 1 | Med |
| `components/calendar/CalendarSnapshotCard.tsx` | none | uppercase labels -> sentence case; gradient -> solid [rounded-full×1, uppercase×1, font-bold+×4, gradient×1] | restyle component | 1 | Med |
| `components/calendar/CarryOverCard.tsx` | none | 16/24px radius -> 8/12px [rounded-2xl/3xl×1, font-bold+×1, text-lg+×1] | restyle component | 1 | Low |
| `components/calendar/CollapsedCalendarSidebar.tsx` | none | uppercase labels -> sentence case; 16/24px radius -> 8/12px [rounded-2xl/3xl×1, rounded-full×1, uppercase×1, font-bold+×1] | restyle component | 1 | Med |
| `components/calendar/ConflictBadge.tsx` | none | no styling signal; composes shared primitives | keep | 2 | none |
| `components/calendar/ConflictCard.tsx` | none | 16/24px radius -> 8/12px [rounded-2xl/3xl×1, rounded-full×1, text-sm×1] | restyle component | 1 | Low |
| `components/calendar/ConflictTooltip.tsx` | none | 16/24px radius -> 8/12px [rounded-2xl/3xl×1, font-bold+×2] | restyle component | 2 | Low |
| `components/calendar/ConflictsModal.tsx` | none | 16/24px radius -> 8/12px [rounded-2xl/3xl×1, rounded-full×1, text-sm×2, text-lg+×2] | restyle component | 2 | Low |
| `components/calendar/DayEventsDialog.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 1 | Low |
| `components/calendar/EventActionButtons.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 1 | Low |
| `components/calendar/EventActionModal.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/calendar/EventApprovalActions.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/calendar/EventCard.tsx` | TeamLeaveTimeline | raw sky/emerald/amber/rose -> tone tokens | restyle component | 2 | Low |
| `components/calendar/EventEditForm.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/calendar/EventInfoDisplay.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 1 | Low |
| `components/calendar/EventModalHeader.tsx` | none | inherits tokens/primitives [rounded-full×1, text-sm×1, text-lg+×1] | restyle token | 1 | Low |
| `components/calendar/EventTooltip.tsx` | none | 16/24px radius -> 8/12px; drop blur [rounded-2xl/3xl×1, rounded-full×2, font-bold+×3, backdrop-blur×1, text-sm×2] | restyle component | 2 | Low |
| `components/calendar/ListView.tsx` | none | uppercase labels -> sentence case; drop blur; hand table head -> 11px/600 slate-500 via tableStyles [uppercase×1, backdrop-blur×1, raw <table>×1] | restyle component | 1 | Med |
| `components/calendar/ListViewAgenda.tsx` | none | uppercase labels -> sentence case [rounded-full×2, uppercase×1, text-sm×2] | restyle component | 1 | Med |
| `components/calendar/ListViewEmptyState.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 1 | Low |
| `components/calendar/ListViewHeader.tsx` | none | inherits tokens/primitives [text-lg+×1] | restyle token | 1 | Low |
| `components/calendar/ListViewRow.tsx` | none | inherits tokens/primitives [rounded-full×3, text-sm×3] | restyle token | 1 | Low |
| `components/calendar/MonthGrid.tsx` | none | uppercase labels -> sentence case [uppercase×1, font-bold+×1] | restyle component | 1 | Med |
| `components/calendar/OverflowTooltip.tsx` | none | uppercase labels -> sentence case; 16/24px radius -> 8/12px [rounded-2xl/3xl×1, rounded-full×1, uppercase×1, font-bold+×1] | restyle component | 1 | Med |
| `components/calendar/StatCard.tsx` | none | 16/24px radius -> 8/12px [rounded-2xl/3xl×1, rounded-full×1, font-bold+×1, text-lg+×1] | restyle component | 1 | Low |
| `components/calendar/TimelineView.tsx` | none | inherits tokens/primitives [rounded-full×2, font-bold+×6, text-sm×1] | restyle token | 1 | Low |
| `components/calendar/UpcomingHolidays.tsx` | none | 16/24px radius -> 8/12px [rounded-2xl/3xl×1, text-sm×2] | restyle component | 1 | Low |
| `components/calendar/UserAvatar.tsx` | none | uppercase labels -> sentence case [rounded-full×1, uppercase×1, text-sm×1] | restyle component | 16 | Med |
| `components/calendar/UserStatusModal.tsx` | none | uppercase labels -> sentence case; 16/24px radius -> 8/12px [rounded-2xl/3xl×7, rounded-full×10, uppercase×1, font-bold+×6, text-sm×3, text-lg+×2] | restyle component | 1 | Med |
| `components/calendar/WeekView.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/calendar/WeekViewDayHeader.tsx` | none | uppercase labels -> sentence case [uppercase×1, text-lg+×1] | restyle component | 1 | Med |
| `components/calendar/WeekViewHeader.tsx` | none | uppercase labels -> sentence case [uppercase×1, text-lg+×1] | restyle component | 1 | Med |
| `components/calendar/WeekViewUserRow.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 1 | Low |
| `components/calendar/WorkspaceButtons.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/calendar/WorkspaceDropdown.tsx` | none | uppercase labels -> sentence case; 16/24px radius -> 8/12px; drop blur [rounded-2xl/3xl×1, rounded-full×1, uppercase×1, font-bold+×1, backdrop-blur×1] | restyle component | 1 | Med |
| `components/calendar/WorkspaceSelector.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 2 | Low |
| `components/calendar/calendarFacets.ts` | none | no own look (logic/types) | keep | 2 | none |
| `components/calendar/calendarSidebarUtils.ts` | none | raw 400-level palette dots -> tokens | restyle component | 5 | Low |
| `components/calendar/calendarStyles.ts` | TeamLeaveTimeline patterns (4) | raw emerald/dark: classes -> tone tokens; striped pending pattern | restyle component | 6 | Med: calendar gates |
| `components/calendar/hooks/useEventActionPermissions.ts` | none | logic only | keep | 1 | none |
| `components/calendar/hooks/useMonthGrid.ts` | none | logic only | keep | 1 | none |
| `components/calendar/hooks/useUserStatusData.ts` | none | logic only | keep | 1 | none |
| `components/calendar/hooks/useWorkspaceData.ts` | none | logic only | keep | 3 | none |
| `components/calendar/hooks/useWorkspaceInit.ts` | none | logic only | keep | 1 | none |
| `components/calendar/hooks/userStatusHelpers.ts` | none | logic only | keep | 3 | none |
| `components/calendar/initials.ts` | none | no own look (logic/types) | keep | 3 | none |
| `components/calendar/types.ts` | none | no own look (logic/types) | keep | 30 | none |
| `components/calendar/useEventActions.ts` | none | no own look (logic/types) | keep | 1 | none |
| `components/calendar/weekViewUtils.ts` | none | no own look (logic/types) | keep | 2 | none |
| `components/charts/printMode.ts` | none | behaviour | keep | 2 | Low |
| `components/common/forms/FormErrorBanner.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 6 | Low |
| `components/common/forms/SwitchField.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 6 | Low |
| `components/common/forms/UserSelectField.tsx` | none | uppercase labels -> sentence case [uppercase×1] | restyle component | 2 | Med |
| `components/common/forms/useFormFieldUpdater.ts` | none | no own look (logic/types) | keep | 4 | none |
| `components/dashboard/ActivityItem.tsx` | none | inherits tokens/primitives [GlassCard×1, text-sm×1] | restyle token | 1 | Low |
| `components/dashboard/ActivityTimeline.tsx` | none | inherits tokens/primitives [rounded-full×1, GlassCard×1, motion×1, text-sm×2] | restyle token | 1 | Low |
| `components/dashboard/ChartCard.tsx` | card header band | header no tint -> `bg-slate-50/75`; title 14px matches | restyle component | 8 | Low |
| `components/dashboard/CircularProgress.tsx` | none | inherits tokens/primitives [font-bold+×1, text-sm×1, text-lg+×1] | restyle token | 1 | Low |
| `components/dashboard/DashboardSectionShell.tsx` | none | inherits tokens/primitives [GlassCard×1, text-sm×1, text-lg+×1] | restyle token | 7 | Low |
| `components/dashboard/DashboardSwitcher.tsx` | none | no styling signal; composes shared primitives | keep | 2 | none |
| `components/dashboard/RoleSwitcher.tsx` | none | inherits tokens/primitives [rounded-full×1] | restyle token | 2 | Low |
| `components/dashboard/StatusRow.tsx` | none | inherits tokens/primitives [rounded-full×1, text-sm×1] | restyle token | 1 | Low |
| `components/dashboard/dashboardSegments.ts` | none | no own look (logic/types) | keep | 1 | none |
| `components/dashboard/widgetRegistry.ts` | none | no own look (logic/types) | keep | 6 | none |
| `components/hbpr/CadenceScheduleFields.tsx` | none | uppercase labels -> sentence case [uppercase×1] | restyle component | 4 | Med |
| `components/layout/AdminBreadcrumbNav.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/layout/AdminCommandPalette.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/layout/AdminShell.tsx` | none | drop blur [backdrop-blur×1] | restyle component | 1 | Low |
| `components/layout/AdminSidebar.tsx` | `PM_MOCKUP/src/components/layout/AppSidebar.tsx` | same as Sidebar | restyle component | 1 | Low |
| `components/layout/AppShell.tsx` | PmManagementPage shell | `admin-canvas` radial glows -> flat #F1F5F9; top header bar (team pill, search, bell) has no mockup counterpart: keep | restyle component | 1 | Med |
| `components/layout/CommandPalette.tsx` | none | inherits | restyle token | 2 | Low |
| `components/layout/CustomizeTabsSheet.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 1 | Low |
| `components/layout/HeaderProfileMenu.tsx` | none | uppercase labels -> sentence case [rounded-full×2, uppercase×1, text-sm×7] | restyle component | 2 | Med |
| `components/layout/HeaderSearch.tsx` | none | `rounded-full` -> control radius 8px | restyle component | 1 | Low |
| `components/layout/MainContentTransition.tsx` | none | inherits tokens/primitives [motion×1] | restyle token | 2 | Low |
| `components/layout/MaintenanceBanner.tsx` | none | no styling signal; composes shared primitives | keep | 2 | none |
| `components/layout/MobileBottomNav.tsx` | none (mockup: top bar + off-canvas) | keep | keep | 1 | Do not drop |
| `components/layout/MobileHeaderActions.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/layout/MobileOverlay.tsx` | none | drop blur [backdrop-blur×1, motion×1] | restyle component | 2 | Low |
| `components/layout/PageShell.tsx` | OvertimeHeader / workspace header band | h1 24px/700 (workspaces match; PM home 18-20px); `category` eyebrow `uppercase tracking-[0.25em]` absent in mockup; subtitle 16px -> 12-13px; optional white header band + border-b; container 1360px | restyle component | 66 | Med: 66 importers |
| `components/layout/Sidebar.tsx` | `PM_MOCKUP/src/components/layout/AppSidebar.tsx` | gradient logo tile + mono uppercase role -> plain `text-sm font-bold` wordmark; width ~243px matches | restyle component | 1 | Low |
| `components/layout/SidebarContext.tsx` | none | no styling signal; composes shared primitives | keep | 3 | none |
| `components/layout/SidebarNav.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/layout/SidebarNavGroup.tsx` | none | uppercase labels -> sentence case; drop blur [rounded-full×1, uppercase×1, backdrop-blur×1, text-sm×2] | restyle component | 1 | Med |
| `components/layout/SidebarNavLink.tsx` | AppSidebar item | active `bg-primary/10 ring-primary/25` = mockup `bg-blue-50 ring-blue-200`; row h-8 -> ~36px; count badge tinted -> solid blue when active | restyle component | 16 | Low: text-contrast test |
| `components/layout/SidebarProfileMenu.tsx` | AppSidebar footer card | boxed `bg-muted/60 border` -> borderless `bg-slate-50/90`; add role line | restyle component | 2 | Low: e2e logout path |
| `components/layout/SidebarSection.tsx` | AppSidebar group label | `text-xs uppercase tracking-wider muted/80` -> `text-[11px] tracking-wide` sentence case; keep collapse | restyle component | 2 | Low |
| `components/layout/TeamContextPill.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/layout/adminBreadcrumbs.ts` | none | no own look (logic/types) | keep | 1 | none |
| `components/layout/adminRouteGuards.ts` | none | no own look (logic/types) | keep | 1 | none |
| `components/layout/hooks/useAdminNavItems.ts` | none | logic only | keep | 5 | none |
| `components/layout/hooks/usePinnedTabs.ts` | none | logic only | keep | 3 | none |
| `components/layout/hooks/usePmSidebarBadges.ts` | none | logic only | keep | 1 | none |
| `components/layout/hooks/useVisibleNavItems.ts` | none | logic only | keep | 9 | none |
| `components/layout/paletteItems.ts` | none | no own look (logic/types) | keep | 2 | none |
| `components/layout/paletteRecents.ts` | none | no own look (logic/types) | keep | 1 | none |
| `components/layout/useInstallAction.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 1 | Low |
| `components/layout/useMobileSidebarFocus.ts` | none | no own look (logic/types) | keep | 2 | none |
| `components/leave/LeaveDurationPicker.tsx` | none | inherits tokens/primitives [font-bold+×1] | restyle token | 2 | Low |
| `components/leave/leaveDuration.ts` | none | no own look (logic/types) | keep | 9 | none |
| `components/maintenance/MaintenanceGate.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/maintenance/MaintenancePage.tsx` | none | uppercase labels -> sentence case [rounded-full×7, uppercase×3, font-bold+×1, GlassCard×1, motion×1, text-sm×2, text-lg+×3] | restyle component | 2 | Med |
| `components/maintenance/useCountdown.ts` | none | no own look (logic/types) | keep | 1 | none |
| `components/offline/InstallAppNotice.tsx` | none | inherits tokens/primitives [text-sm×1] | restyle token | 1 | Low |
| `components/offline/OfflineIndicator.tsx` | none | drop blur [backdrop-blur×3, text-sm×3] | restyle component | 1 | Low |
| `components/offline/ServiceWorkerUpdateNotice.tsx` | none | drop blur [backdrop-blur×1, text-sm×1] | restyle component | 1 | Low |
| `components/plugins/PluginSlot.tsx` | none | no styling signal; composes shared primitives | keep | 4 | none |
| `components/routing/AppRoutes.tsx` | none | logic only | keep | 1 | none |
| `components/routing/HomeRedirect.tsx` | none | logic only | keep | 1 | none |
| `components/standby/StandbyDayCells.tsx` | none | inherits tokens/primitives [rounded-full×2] | restyle token | 3 | Low |
| `components/team/RecordDetailModal.tsx` | none | uppercase labels -> sentence case; drop blur [uppercase×3, backdrop-blur×2, text-sm×3, text-lg+×1] | restyle component | 5 | Med |
| `components/team/TLApprovalStats.tsx` | none | no styling signal; composes shared primitives | keep | 2 | none |
| `components/team/TLBulkActions.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/team/TeamBulkOperationsPanel.tsx` | none | no styling signal; composes shared primitives | keep | 1 | none |
| `components/team/usePhoneRecordDetail.ts` | none | no own look (logic/types) | keep | 3 | none |
| `components/ui/ActiveFilterChips.tsx` | active-filter text line (DESIGN 3) | mockup prints one `Active filters: ...` sentence instead of chips | keep | 1 | Low |
| `components/ui/AnimatedNumber.tsx` | none | behaviour | keep | 7 | Low |
| `components/ui/BulkActionBar.tsx` | none | gradient violet->primary count disc and blur: replace with solid primary | restyle component | 7 | Low |
| `components/ui/BulkDrawerHeader.tsx` | drawer header | gradient disc -> solid | restyle component | 2 | Low |
| `components/ui/CalendarPanel.tsx` | none (native date inputs) | keep picker | restyle token | 2 | Low |
| `components/ui/CalendarPopoverContent.tsx` | popover | inherits | restyle token | 1 | Low |
| `components/ui/Chip.tsx` | segmented filter (5.5) | filled `bg-muted` chip, active primary/10 -> mockup segmented shell with dark active; chips are multi-select, mockup has no facet chips | restyle component | 12 | Med |
| `components/ui/ColumnToggleMenu.tsx` | Columns button | inherits | restyle token | 2 | Low |
| `components/ui/ColumnVisibilityMenu.tsx` | Columns button | inherits | restyle token | 2 | Low |
| `components/ui/ConfirmDialog.tsx` | `PM_MOCKUP/src/components/ui/dialog.tsx` | inherits Dialog/Button | restyle token | 50 | Low |
| `components/ui/DataTable.tsx` | OvertimeTable / LeaveDecisionTable | sort button `min-h-11` makes header 64px vs ~34px (keep 44px only on pointer-coarse); table 13px -> 12px; wrapper is a bordered box inside the card (mockup: flush, divider only); footer 12px -> 11px mono | restyle component | 43 | High: 43 tables, priority fit, sticky actions |
| `components/ui/DataTableCards.tsx` | mobile stacked rows (6.2) | 14px title -> 12px semibold; dividers same | restyle component | 26 | Med: touch targets |
| `components/ui/DatePicker.tsx` | native date inputs | keep picker | restyle token | 6 | Low |
| `components/ui/DateRangePicker.tsx` | OvertimeHeader range button | mono date text in trigger | restyle component | 13 | Low |
| `components/ui/DateRangePickerPopoverContent.tsx` | none | inherits | restyle token | 1 | Low |
| `components/ui/DetailDrawer.tsx` | EmployeeDrawer / LineManagerLeaveDrawer | hero avatar `rounded-2xl h-12 border-primary` -> round `h-10 bg-blue-50 ring-1`; sections boxed `rounded-2xl border p-4` -> unboxed `divide-y`; headings `uppercase tracking-wider` -> sentence case 12px semibold | restyle component | 6 | Med: two-surface rule improves |
| `components/ui/EmptyState.tsx` | state templates (6.6) | `text-sm` -> `text-xs font-semibold` + 11px hint; icon well mockup round | restyle component | 65 | Low |
| `components/ui/ErrorBoundary.tsx` | none | inherits | restyle token | 1 | Low |
| `components/ui/ErrorCard.tsx` | Error state (6.6) | text sizes only; role=alert surface | restyle component | 71 | Low |
| `components/ui/FieldLabel.tsx` | inline labels | `font-mono uppercase tracking-wider` -> sentence-case sans | restyle component | 14 | Low |
| `components/ui/FilterChipRow.tsx` | none | inherits | restyle token | 17 | Low |
| `components/ui/FilterToolbar.tsx` | LeaveWorkspaceToolbar / OvertimeWorkspaceToolbar | layout only (gap-2 matches) | keep | 17 | Low |
| `components/ui/FormDialog.tsx` | overtime/OvertimeEntryModal | inherits; mobile sheet has no mockup counterpart | restyle token | 40 | Low |
| `components/ui/FormField.tsx` | none | inherits Label | restyle token | 7 | Low |
| `components/ui/GlassCard.tsx` | card recipe (2.3, 6.1) | same as Card; mount fade-slide kept; `surface-lift` hover translate + primary ring has no mockup counterpart (mockup only tints rows) | restyle component | 159 | High: hub 159 |
| `components/ui/IconWell.tsx` | ScorecardSectionPrimitives IconWell | rounded-xl; mockup round amber well in gate states | keep | 11 | Low |
| `components/ui/InfoCallout.tsx` | authority strip (6.5) | `rounded-xl text-sm` -> `rounded-lg text-xs px-3.5 py-2.5` | restyle component | 22 | Low |
| `components/ui/KpiStrip.tsx` | OvertimeKpiStrip / LeaveKpiStrip | value `text-2xl` mono matches; label `text-sm font-medium` -> 12px slate-500; dividers match | restyle component | 3 | Low: already close (screenshot) |
| `components/ui/LeaveBalanceBadge.tsx` | balance pill | inherits Badge | restyle token | 2 | Low |
| `components/ui/LoadingCard.tsx` | Loading skeleton (6.6) | spinner -> row-height skeleton for tables | extend | 38 | Low |
| `components/ui/LoadingStateWrapper.tsx` | none | behaviour | keep | 4 | Low |
| `components/ui/ModalSection.tsx` | drawer sections | uppercase mono -> sentence case | restyle component | 17 | Low |
| `components/ui/MonthPicker.tsx` | month stepper (DESIGN 8b) | mockup `< [Month] >` stepper | extend | 1 | Low |
| `components/ui/OptionPills.tsx` | none | rounded-xl bordered tiles bold -> follow control radius 8px | restyle token | 1 | Low |
| `components/ui/PageLoader.tsx` | none | behaviour | keep | 1 | Low |
| `components/ui/RowActions.tsx` | OvertimeTable approve/reject squares | h-7 w-7 rounded-md matches; approve/reject need tinted border (`border-emerald-200 bg-emerald-50`) at rest | restyle component | 26 | Med: always-visible rule |
| `components/ui/RowActionsPill.tsx` | none | floating pill; mockup keeps plain icons | keep | 1 | Low |
| `components/ui/RowActionsPillContext.ts` | none | no own look (logic/types) | keep | 2 | none |
| `components/ui/ScrollFadeX.tsx` | none | behaviour | keep | 3 | Low |
| `components/ui/SearchField.tsx` | inline search (5.2) | mockup h-8 text-xs, 14px icon at left-2.5; app controlSize md, 16px icon at left-3; `/` kbd hint exists on both | restyle component | 48 | Med |
| `components/ui/SearchableCombobox.tsx` | none | inherits popover | restyle token | 4 | Low |
| `components/ui/SectionHeading.tsx` | section title | uppercase mono pill -> unboxed sentence case; 16px -> 14px bold | restyle component | 8 | Low |
| `components/ui/SegmentedSwitch.tsx` | segmented (5.5) | shell `border-border bg-muted/40` -> slate-200/90 bg-slate-50/75; already has the `bg-foreground` active variant: make it the default look | restyle component | 7 | Low |
| `components/ui/StatCard.tsx` | hairline summary strip (6.1) | separate cards -> mockup prefers one strip; migrate callers to KpiStrip only where 3-4 sit together | restyle component | 29 | Med: 29 importers |
| `components/ui/StatusBadge.tsx` | LeaveDecisionTable StatusBadge; OvertimeTable StatusCell | pill `rounded-full backdrop-blur` -> `rounded-md` 11px; `appearance="plain"` already = mockup table cell; pending tone amber both (PM queue uses blue) | restyle component | 29 | Med |
| `components/ui/TicketIdBadges.tsx` | OvertimeTable TicketReference | bordered badges -> unboxed mono joined by `·` | restyle component | 3 | Low |
| `components/ui/TimeHoursGrid.tsx` | none | inherits | restyle token | 2 | Low |
| `components/ui/TimeInput.tsx` | none | inherits | restyle token | 2 | Low |
| `components/ui/TriStateCheckbox.tsx` | `PM_MOCKUP/src/components/ui/checkbox.tsx` | indeterminate tinted -> mockup solid fill + Minus | restyle component | 2 | Low |
| `components/ui/avatar.tsx` | initials circles (4) | `bg-muted` -> `bg-slate-100 ring-1`, mono 10px initials | extend | 2 | Low |
| `components/ui/badge.tsx` | status badge (6.5) | `rounded-full text-xs px-2.5` -> `rounded-md text-[11px] px-2`; tone tokens map 1:1 to emerald/amber/red/blue-50 recipes | restyle component | 102 | High: 102 importers, count badges should stay round |
| `components/ui/button.tsx` | `PM_MOCKUP/src/components/ui/button.tsx` | radius `rounded-md`/8px token -> mockup `rounded-lg` (8px: same px), `xs` `rounded-md` 6px; `default` = bg-primary (mockup default = slate-900; its `primary` = app default: do NOT remap); no `subtle` variant; `ring-offset-2` -> `ring-offset-1`; `outline` border-control-edge -> slate-200; app `active:scale-[0.98]` kept; `gradient` variant has no mockup counterpart | restyle component | 257 | High: hub, tokens.test pins, control-audit |
| `components/ui/card.tsx` | card recipe (2.3) | rounded-xl same; shadow-card (3 layers) -> `0 1px 2px rgba(15,23,42,.03)`; border 214 20% 81% -> slate-200/90; CardTitle 18px -> 14px bold | restyle component | 28 | High: shadow string pinned |
| `components/ui/checkbox.tsx` | `PM_MOCKUP/src/components/ui/checkbox.tsx` | border-input (strong) + shadow-sm -> `border-slate-300`, radius 4px, check `h-3 stroke-2.5` (app h-4) | restyle component | 36 | Low-med: border contrast drops below 3:1 |
| `components/ui/chipSelection.ts` | none | no own look (logic/types) | keep | 2 | none |
| `components/ui/columnFit.ts` | none | no own look (logic/types) | keep | 2 | none |
| `components/ui/columnVisibilityStorage.ts` | none | no own look (logic/types) | keep | 3 | none |
| `components/ui/controlSurface.ts` | inline inputs | `bg-field-bg` + `border-control-edge` + `shadow-xs` -> `bg-white border-slate-200/90`, no shadow; focus `border-ring ring-2 ring-ring/20` -> `ring-blue-500/15` (same recipe); md 36px/14px matches; toolbar uses 32px/12px = `controlSize="sm"` | restyle token | 6 | High: edge contrast pin >=2:1 vs mockup 1.2:1 |
| `components/ui/dialog.tsx` | `PM_MOCKUP/src/components/ui/dialog.tsx + hand-built drawers (6.3)` | center radius `rounded-2xl sm:rounded-3xl` (24px) -> `rounded-xl` 12px; overlay bg-overlay .6 + blur-md -> slate-900/30 + blur 1px (drawer /25 + 2px); title `font-extrabold` -> `font-semibold/bold`; `shadow-2xl` -> `shadow-xl/10` for dialogs; right panels 540/580 ALREADY exist | restyle component | 68 | High: overlay + radius-dialog pinned; modal-audit |
| `components/ui/dropdown-menu.tsx` | `PM_MOCKUP/src/components/ui/dropdown-menu.tsx` | item `text-sm` -> `text-xs`; focus bg-accent -> slate-100; label `text-xs muted` -> `text-[11px] slate-400` (AA fail, keep muted); shadow-pop -> shadow-lg/5 | restyle component | 10 | Low |
| `components/ui/input.tsx` | inline `<input>` (COMPONENTS 5.2) | via controlSurface | restyle token | 89 | High: every form |
| `components/ui/label.tsx` | inline labels | 14px medium -> mockup 12px semibold | restyle component | 108 | Med: 108 importers |
| `components/ui/popover.tsx` | `PM_MOCKUP/src/components/ui/popover.tsx` | `w-72 p-4 align=center sideOffset 4` -> `w-64 p-3 align=end offset 6`; change padding only, keep align default | restyle component | 19 | Med: width overrides at call sites |
| `components/ui/progress.tsx` | balance / micro bars (6.4) | single segment `bg-primary/20` track -> slate-100; needs second (pending) segment | extend | 3 | Low |
| `components/ui/select.tsx` | `PM_MOCKUP/src/components/ui/select.tsx` | trigger chevron h-4 opacity-50 -> h-3.5 slate-400, hover bg-slate-50; content shadow-pop -> shadow-lg slate-900/5; item `py-2 text-sm`, check RIGHT, focus primary/10 -> `py-1.5 text-xs`, check LEFT (pl-8), focus slate-100 | restyle component | 81 | High: keep wheel stopPropagation |
| `components/ui/separator.tsx` | divide-y | inherits | restyle token | 2 | Low |
| `components/ui/switch.tsx` | none | inherits primary | restyle token | 17 | Low |
| `components/ui/tableColumnHelpers.tsx` | none | no styling signal; composes shared primitives | keep | 4 | none |
| `components/ui/tableStyles.ts` | `<th>/<td>` recipes (6.2) | th `text-foreground font-medium px-4 py-2.5` 13px -> `text-[11px] font-semibold text-slate-500` on `bg-slate-50/75`; row divider border/50 -> slate-100; hover table-hover -> blue-50/35 | restyle component | 29 | High: header contract + audit |
| `components/ui/tableTypes.ts` | none | no own look (logic/types) | keep | 50 | none |
| `components/ui/tabs.tsx` | underline tabs (5.5) | underline: `text-sm font-medium h-9` -> `text-xs font-semibold py-2.5`; indicator already layoutId; pill variant matches segmented | restyle component | 30 | Med: 30 importers |
| `components/ui/textarea.tsx` | inline reject reason (5.2) | via controlSurface area | restyle token | 23 | Low |
| `components/ui/tone.ts` | semantic colours (2.2) | map success/warning/danger/info to emerald/amber/red/blue 50-200-700/800; `accent` violet has no mockup role | restyle token | 110 | High: 110 importers, contrast pins |
| `components/ui/tooltip.tsx` | `PM_MOCKUP/src/components/ui/tooltip.tsx` | app light popover (rounded-xl, shadow-2xl shadow-black/40, blur-xl) -> mockup dark `rounded-md bg-slate-900 text-white px-2.5 py-1.5 shadow-md` | restyle component | 15 | Med: rich tooltip content styled for light bg |
| `components/ui/useContainerWidth.ts` | none | no own look (logic/types) | keep | 2 | none |
| `components/visualization/ChartSection.tsx` | none | inherits tokens/primitives [GlassCard×1, motion×1, text-sm×1] | restyle token | 2 | Low |
| `components/visualization/chart.tsx` | performance/PerformanceTrendChart, pm SlaCharts | recharts inherits --chart-1..5; mockup cobalt/red/slate only | restyle token | 7 | Med: print/PDF colours |
| `plugins/control_room/components/TeamMultiSelect.tsx` | none | no styling signal; composes shared primitives | keep | 6 | none |
| `plugins/data_import/components/ImportSampleButton.tsx` | none | no styling signal; composes shared primitives | keep | 3 | none |
| `plugins/payroll/components/PayrollCalculationInfoDialog.tsx` | none | uppercase labels -> sentence case; hand table head -> 11px/600 slate-500 via tableStyles [rounded-full×1, uppercase×1, raw <table>×1, text-sm×6] | restyle component | 3 | Med |
| `plugins/skills/components/SkillsMemberCell.tsx` | none | raw palette -> tone tokens; uppercase labels -> sentence case; gradient -> solid [uppercase×1, font-bold+×1, raw palette×11, gradient×1, text-sm×1] | restyle component | 4 | Med |
| `plugins/skills/components/SkillsMemberList.tsx` | none | inherits tokens/primitives [text-sm×2] | restyle token | 8 | Low |
| `plugins/ticket_kpi/components/BreakdownSection.tsx` | none | inherits tokens/primitives [GlassCard×1, text-lg+×1] | restyle token | 3 | Low |
| `plugins/ticket_kpi/components/KPICard.tsx` | none | inherits tokens/primitives [text-sm×1, text-lg+×1] | restyle token | 4 | Low |
| `plugins/ticket_kpi/components/KPITrendChart.tsx` | none | inherits tokens/primitives [text-sm×2] | restyle token | 4 | Low |
| `plugins/tl_scorecard/components/ExportButton.tsx` | none | no styling signal; composes shared primitives | keep | 4 | none |
| `plugins/tl_scorecard/components/LogMeetingDialog.tsx` | none | no styling signal; composes shared primitives | keep | 4 | none |
| `plugins/tl_scorecard/components/MemberSelectField.tsx` | none | no styling signal; composes shared primitives | keep | 8 | none |
| `plugins/tl_scorecard/components/records/StateBadge.tsx` | none | inherits tokens/primitives [rounded-full×1] | restyle token | 3 | Low |
| `plugins/tl_scorecard/components/records/recordKinds.tsx` | none | no styling signal; composes shared primitives | keep | 11 | none |

Plugin components with fewer than 3 importers are page-local and not listed; they inherit the token and primitive changes and need a per-screen pass.

## 3. Mockup elements missing (or only partly present) in the app

"Not found" means not found in the shared layer; `pages/pm/` already implements several PM-local versions.

| Element | Mockup source | App today | Action |
|---|---|---|---|
| Card footer readout band ("Showing 1-4 of 6" + authority note) | COMPONENTS 6.1 | DataTable footer only | extend |
| Integrated hairline summary strip inside a workspace card | 6.1 | `KpiStrip` is its own card | extend |
| Workspace card header band (title + count tag + actions) | `LeaveDecisionTable` | no shared component | create |
| White page header band with border | `ManagementHomeView` | `PageShell` has none | extend |
| `·`-separated unboxed metadata helper | rule 3 | none shared | create (or convention) |
| Trailing "Open ->" drill affordance | 6.2 | ad hoc | create |
| Inline column micro-bar | 6.4 | PM-local only | create if reused |
| Dual-segment balance bar | 6.4 | `progress.tsx` single segment | extend |
| Striped/dashed pending timeline patterns | 4 | `PmTeamLeaveTimeline` local | promote if calendar adopts |
| 5-dot skill meter | 6.4 | `PmSkillsTab` local | keep local |
| Gated state (amber round icon + CTA) | 6.6 | `EmptyState` | extend (tone) |
| `subtle` button variant | 5.1 | `secondary` covers it | keep |
| Month stepper `< Month >` | DESIGN 8b | `MonthPicker` | extend |

## 4. Conflicts with project rules

1. **`src/theme/tokens.test.ts` pins** primary, background, border, muted-foreground, line-subtle, control-edge, field-bg, radius, shadow-card, overlay and tone text, and asserts contrast (`border` >=1.6:1, `control-edge` >=2:1 on white). Cobalt is a clean, reviewed pin update. Slate-200 edges are not: it needs an owner ruling to lower the edge-contrast floor, or keep darker edges and accept a visible difference.
2. **Button tokens.** `outline` must stay `bg-card` (mockup agrees). The mockup's `default` is slate-900; remapping would recolour every default button (257 importers).
3. **Approve/reject always visible** (Overtime, Standby, Team, TL approvals, Leave): mockup agrees. Keep `alwaysVisible: true`. Do not take the mockup's "View" text actions as a reason to move approve/reject into menus.
4. **Two-surface rule:** mockup is mostly stricter (flat sections). Its tinted header bands and inset segmented shells must pass `surface-audit.mjs`.
5. **Control kit:** the mockup hand-writes inputs, segmented controls and tabs inline. Implement as variants of `SearchField`, `FilterToolbar`, `Chip`, `SegmentedSwitch`, `controlSize`; never copy its markup. Gate `control-audit.mjs`.
6. **DataTable priority fit:** mockup tables use `min-w-[680-820px]` + horizontal scroll; its Overtime capture clips the Status column under sticky actions. Keep `meta.priority`; do not copy.
7. **Header contract:** change only `tableStyles.ts` (+ DataTable sort button); gate `table-header-audit.mjs`.
8. **Reduced motion:** every new `motion.*` needs `useReducedMotion()` or `useMotionTransition()`.
9. **Dialog contract:** mockup drawers are hand-built (`z-[70]` select workaround; its own map records a focus-trap leak). Keep Radix `Dialog` with `side="right"`; gate `modal-audit.mjs`.
10. **Mobile:** mockup has no bottom tab bar or install banner, and uses 24-32px targets. Keep bottom nav, `mobileCard`, coarse-pointer 40/44px. Any header-height reduction must be pointer-fine only.
11. **Accessibility:** slate-400 captions, 9-10px text and some row-as-button markup fail AA or semantics. Keep app contrast values.
12. **Fonts:** no Google Fonts CDN.
13. **Text rules:** keep Manager / Line Manager display names and real data; never copy mockup sample data or "mock" disclaimers.

## 5. Suggested order

1. Tokens + tokens.test (one reviewed PR, owner rulings on edge contrast and dark primary).
2. `tableStyles.ts` + DataTable header height/size (largest visible gain).
3. Badge/StatusBadge, Card/GlassCard, Dialog radius, tooltip, select/menu items, toasts.
4. Sentence-case labels (FieldLabel, SectionHeading, ModalSection, SidebarSection, then call sites).
5. Raw-palette and large-radius cleanup per area.

Each step: capture before (`scripts/visual-verify.mjs`), run the three audits, click through light + dark, 1440 + 393px.

## 6. Evidence and NOT RUN

Screenshots (temp, not in repo): `C:\Users\EDEMNUSHIW\AppData\Local\Temp\goat-threads-VwB16y\4cbcbca2fd5e5ad5\claude\21e143682d704354\cc82771b-ca7d-4b8d-b503-51b0bb0f429c\scratchpad\shots\`
- App (throwaway e2e SQLite, 1440x900): login, dashboard, overtime, team, settings, calendar, admin, admin users, admin teams; 390x844: dashboard, overtime. `app-leave.png` is a redirect to the dashboard (wrong route), so the leave page was not captured.
- Mockup: management, availability, scorecard, performance, leave, overtime; 390px management.

Only four captures were opened and compared by eye: mockup management, mockup overtime, app overtime, app admin users. Pixel values quoted for the app are computed styles from the capture run; mockup values come from source classes.

`ui-mimic` preflight and mapping ran (`graphify-out/ui-mimic/index.md`, git-ignored; 118 mockup exports: 17 reuse, 3 renamed, 40 extend?, 58 create). Its name matches are guesses and were not used as one-to-one equivalence.

NOT RUN: `run_edit.mjs` style dissect/diff; `layout_gate.mjs`; hover/focus/open states; dark theme captures; measured contrast or axe; drawers, dialogs, toasts and tabs in a browser; employee/HR/HBPR/CR/PM role screens; `graphify update` (app graph reported fresh, mockup graph older than sources); any test suite or audit gate. The task's named `ui-style-graph/PM-IMPLEMENTATION-MAP.md` lives at `PM_MOCKUP/ui-style-graph/`.
