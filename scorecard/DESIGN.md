# TL Scorecard — Design & Architecture Specification (`DESIGN.md`)

This document captures **why** each visual separation, compact executive density budget, inline SVG micro-visualization, laptop-first breakpoint, and cross-tab synchronization rule was built for the **TL Scorecard** workspace (`Overview`, `Team`, `Records`, `Partnership log`) so any engineer or AI agent can maintain or connect it to Django REST Framework cleanly.

---

## 1. Visual Separation & Compact 3-Tier Surface System

The workspace balances unmistakable visual separation with compact executive density so Team Leaders on 13"–14" laptops (`1280×800` / `1440×900`) see high-signal KPIs, engagement trends, and cadence status immediately above the fold:

| Surface Tier | Token / Styling | Purpose |
| --- | --- | --- |
| **Tier 0 — Cool Slate Canvas (60%)** | `bg-[#F1F5F9]` · `py-5` | Provides crisp figure-ground contrast beneath white elevated cards while reclaiming vertical viewport height. |
| **Tier 1 — Slim Header & Elevated Cards (30%)** | Full-bleed white header (`~98px`) · `rounded-xl border border-slate-200/85 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_12px_-3px_rgba(15,23,42,0.05)]` | Separates persistent navigation from content and visually lifts every metric tile and data workbench off the canvas. |
| **Tier 1.5 — Tinted Headers & Recessed Wells** | `bg-slate-50/90 border-b border-slate-200/80 px-4 py-2.5` (headers) · `bg-slate-50/75 border border-slate-200/80 rounded-lg p-3` (wells) | Cleanly distinguishes card headers and nested status panels from primary table/chart content. |
| **Tier 2 — Semantic Accents & Icon Anchors (10%)** | Cobalt Blue (`#2563EB`) · Emerald (`#059669`) · Amber (`#D97706`) · Crimson (`#DC2626`) · `IconWell` (`28px` soft-tinted square) | Anchors metric corners and interactive CTAs cleanly with zero static pill clutter or decorative pulsing dots. |

---

## 2. Inline SVG Micro-Visualizations (`ScorecardMicroCharts`)

Zero-dependency inline SVG micro-charts provide instant glanceability with crisp HiDPI rendering and `JetBrains Mono` tabular figures:

- **`ProgressRing`**: Animated circular SVG progress gauge (`stroke-dashoffset` transition) used on `Leave SLA`, `Overtime SLA`, `1-on-1 Compliance`, `Direct Reports EPR`, `Approval Engagement (9.2/10)`, Team `EPR cycle progress`, Records rail `Resolved rate`, and Partnership `Annual Cadence (9/10)`.
- **`DonutBreakdown`**: Live multi-segment SVG donut inside `Seniority mix` showing `Junior` (blue), `Mid` (slate), `Senior` (emerald), and `Unset` (light slate) proportions — updates smoothly in real time as levels change on the `Team` tab.
- **`MiniSparkline`**: Compact 6-month emerald engagement trajectory curve embedded inside `Approval engagement`, clicking straight into the full 12-month `Visualize` modal.

---

## 3. Compact Tab-by-Tab & Laptop-Responsive Architecture (`1024px–1440px+`)

- **Full-Bleed Slim Header (`TlScorecardHeader`)**: Compact `~98px` shell with single-line Month/Year group, `?` Methodology rubric Popover, `Export` CSV dropdown, `Visualize` CTA, and bottom-anchored 4-tab bar — zero wrapping on `1024px–1280px` screens.
- **Overview (`ScorecardOverviewTab`)**: Four distinct `SectionBand`s separated by `space-y-6` and `pt-5` hairline top rules:
  1. **Approvals & Engagement**: Compact 4-col KPI row (`p-3.5 sm:p-4`) with inline rings + paired Engagement (`col-span-7`, ring + 6-month sparkline + 2×2 weighted bars) and Seniority Mix (`col-span-5`, live SVG donut + 2×2 legend).
  2. **Cadence & Team Syncs** & **3. Risk & Flagging Radar**: Responsive `grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5` elevated metric tiles (`p-3.5`) with subtle `IconWell` anchors so cards never crush at `1024px` and sit on a single balanced 5-col row at `1280px+`.
  4. **Action Queues**: Compact `Escalations & PIPs` (`col-span-4`, `min-h-[144px]` empty state) paired with `EPR Cycles (2026)` (`col-span-8`, inline milestone bar + compact `py-2.5` employee rows).
- **Team (`ScorecardTeamTab`)**: Compact 4-col `Team Snapshot` (with EPR ring) above `Direct Reports Roster` tuned to `min-w-[820px]` with `py-2.5` rows so all 8 columns (including inline `Seniority` select, pay privacy toggle, and `Log 1:1` + `Records` jump) fit natively on `1280px` laptops without horizontal scrolling.
- **Records (`ScorecardRecordsTab`)**: Slim sticky `216px` left Category Rail (with `Resolved rate` SVG ring in footer) paired with 3 compact KPI cards and a `min-w-[700px]` collision-free ledger supporting `/` search, state segmented filter, date filter, column visibility Popover, and 1-click `Share notes` / `Resolve`.
- **Partnership Log (`ScorecardPartnershipTab`)**: Compact HRBP Hero card with tinted partner header + 3 recessed status wells (including `9/10` annual cadence ring, inline `Mark held` / `Reschedule`, and `EPR milestones`) above a high-density searchable `Cadence Meeting History` card (`py-2.5` rows) fitting the full year cleanly.

---

## 4. Live Cross-Tab Synchronization & DRF Integration (`useTlScorecard`)

All four tabs consume one DRF-ready state hook (`src/hooks/useTlScorecard.ts`):
- **Log 1:1** → updates Overview `1-on-1 compliance` ring, Team `Next 1:1`, and Records → `Meetings`.
- **Complete EPR Step** → updates Overview & Team EPR rings (`2/3` → `3/3`) and logs to Records → `Reviews`.
- **Edit Seniority** (Team) → live-updates Overview `Seniority mix` SVG donut.
- **Flag Idle / Absence / Open PIP / Nominate Promotion** → updates Risk Radar, Escalations queue, Team `Governance`, and Records.
- **Mark HRBP Held / Edit Session** → updates Overview HRBP sync count, Partnership cadence ring (`9/10` → `10/10`), and History rows.

**DRF Endpoints**:
- `GET /api/tl-scorecard/overview/?month=2026-12`
- `PATCH /api/tl-scorecard/members/:id/seniority/` · `POST /api/tl-scorecard/members/:id/epr/complete-step/`
- `GET/POST /api/tl-scorecard/records/` · `PATCH /api/tl-scorecard/records/:id/toggle-state/`
- `GET /api/tl-scorecard/hrbp/?year=2026` · `POST/PATCH /api/tl-scorecard/hrbp/meetings/` · `POST /api/tl-scorecard/hrbp/slot/mark-held/` · `PATCH /api/tl-scorecard/hrbp/schedule/` · `POST /api/tl-scorecard/hrbp/year-end-summary/`
