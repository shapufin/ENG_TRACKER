# Engineering Tracker Design Proposal

**Status: proposal, not an active design contract.** The tracked [`DESIGN.md`](DESIGN.md) remains authoritative until this proposal is reviewed and explicitly adopted. This document uses the Leave Requests mockup as a product and hierarchy reference; it does not treat the mockup as a second design system.

## Why make a proposal

The Leave Requests mockup exposes a useful site-wide question: dense operational screens need clear scope, trustworthy totals, and fast paths to the next action, while the production app already has a mature token and component system. The opportunity is to improve page composition and information hierarchy without creating a competing palette or changing shared controls based on one screen.

This proposal is intended to guide that evaluation across the product. It does not authorize a global visual migration or replace existing route, permission, data, and interaction contracts.

## Evidence and boundaries

- The current visual direction is **Obsidian Enterprise**: semantic theme tokens, Plus Jakarta Sans, JetBrains Mono for codes and tabular values, layered surfaces, and a restrained primary accent. See [`DESIGN.md`](DESIGN.md), especially its token and Admin visual lift sections.
- Production pages already share `PageShell`, `GlassCard`, `StatCard`, `DataTable`, `EmptyState`, `ConfirmDialog`, tone helpers, and the table/modal contracts. These components have broad use; their behavior is a compatibility boundary.
- A semantic, responsive four-up [`KpiStrip`](frontend/src/components/ui/KpiStrip.tsx) already exists for related filterable metrics. It is a better pilot primitive for a consolidated Leave summary than altering the shared `StatsCards` used by other admin pages.
- The user-provided Leave Requests mockup demonstrates a compact KPI strip, a distinct employee/request view switch, a compact filter hierarchy, and a flatter employee history. Its raw colors, fake records, client-side rollups, and speculative warning/undo behavior are not production evidence. Its reference spec is `leave request mockup/DESIGN.md` in the separate mockup folder, which is not part of this production repository.
- The leave-specific implementation plan is maintained separately as a local planning document. Its safety rules remain feature-specific: complete server aggregates, existing permission boundaries, overlap semantics, frozen day counts, carry-over rules, and no unverified overlap or low-balance alerts. The tracked leave rules remain in [`docs/workflow-invariants.md`](docs/workflow-invariants.md).

## Proposed direction: calm operational clarity

Keep Obsidian Enterprise as the brand. Improve the way data-heavy pages explain scope, priority, and action. A page should answer, in order:

1. Where am I and which role or dataset does this page cover?
2. What is the current total and what filters or time range shape it?
3. Which record or task needs attention first?
4. What will an action change, and how can I recover from an error?

Use one primary action per page region. Use color to communicate meaning, not decoration. Prefer concise labels, aligned tabular numbers, and clear section grouping over more cards, badges, or persistent borders.

## Visual system

### Color and theme

- Keep `tone.ts`, Tailwind semantic theme classes, and CSS variables as the color source of truth. Do not add a parallel palette or raw hex/Tailwind palette values to feature components.
- Use the primary token for the leading action and selected state. Use semantic success, warning, danger, info, accent, and neutral tones only when the meaning is present in the data or interaction.
- Design light and dark themes from the same semantic tokens. A component that needs a new meaning should propose a semantic token first; it should not invent a one-off color.

### Type and numbers

- Keep Plus Jakarta Sans for interface text and JetBrains Mono for identifiers, dates/codes where useful, and aligned numeric values.
- Use the existing type scale and minimum-size contracts. Do not shrink labels to make a dense table fit; change column priority, responsive composition, or the amount of simultaneously visible information.
- Use tabular numerals for counts, dates, amounts, and progress values. Give each metric a plain-language label and a defined scope.

### Surfaces and density

- Preserve the existing elevation order: page canvas, shell/panel, card, and sunken surface. Avoid nested bordered cards when one workspace surface can hold a toolbar and result region.
- Follow the documented two-surface composition: page plus workspace/card. Filters should read as a toolbar or header strip, not a third nested card layer. See the [UI control kit](docs/ui-control-kit.md#two-surface-levels).
- Use hairline dividers to group related rows and summaries. Reserve raised surfaces for a distinct interactive region, not every item in a list.
- Keep the established radius, spacing, and shadow tokens. Do not apply mockup geometry globally without showing the same need in other page archetypes.

### Data summaries

- Do not force seven equal cards into a grid when the final item wraps alone. Prefer a compact summary band with a deliberate hierarchy, such as a few primary values plus a clearly labeled composition or status breakdown.
- Show only values with an authoritative source and a clear denominator/scope. When a value is not available, use an explicit unavailable state rather than a plausible estimate.
- Make summary controls keyboard operable and expose their selected/filter state to assistive technology. Keep non-interactive metrics out of button styling.

## Page archetypes

Use these as composition patterns, not route or permission categories. A route can combine more than one archetype; its audience and data rules still come from the backend and existing route guards.

### Self-service task page

For `/leave-management` and similar employee flows, lead with the next personal task, the user's own balance or status, and a short history. Keep form rules visible next to the relevant input. Preserve the shared `hours_logs/` structure and `DataTable` `mobileCard` behavior used by leave, overtime, and standby. Do not pull the HR workspace's all-employee filters into self-service pages.

### Team review workspace

For managers reviewing a bounded team queue, state the team and time range, show the actionable queue before historical totals, and keep decision controls directly available. The existing TL approval dashboard and Team Overview are reference compositions. The backend remains authoritative for which employees and records the manager may see.

### Admin and HR control plane

For `/admin/*` and `/hr/*`, make scope and filters explicit, use complete server totals, and distinguish employee rollups from record-level lists. Continue the established admin lift patterns such as `AdminBreadcrumbNav`, `FilterChipRow`, `SectionHeading`, `BulkActionBar`, and `RowActions`. Keep global administration tasks separate from employee self-service actions. Search for a person only within the permission-safe candidate set.

### Reports and monitoring

For analytical pages, put the question, date range, and source context before the chart or table. Use compact metric summaries only when they help interpret the visualization. Provide a table or text equivalent where chart interpretation carries meaning.

### Calendar and planning

For calendar and schedule pages, prioritize date navigation and the current workspace, then show records with clear ownership and status. The existing calendar full-bleed shell is an intentional exception to standard page padding. Do not use color alone to identify a type or approval state.

## Interaction and component rules

- Prefer existing primitives and their documented APIs. Follow [`docs/table-header-contract.md`](docs/table-header-contract.md), the table row-action contract in `AGENTS.md`, and the dialog contract in `DESIGN.md`.
- A filter bar must make its scope clear, preserve URL behavior where the page already uses it, reset pagination and selection when the result set changes, and offer a usable no-results recovery path.
- Selection controls must say whether they select the current page or all filtered results. Bulk actions must report partial failures and refresh every affected query.
- Dialogs must have an accessible title, one main scroll region, a clear close path, keyboard focus management, and a retryable error state where data can fail to load.
- Buttons, tabs, menus, selects, and inputs need deliberate default, hover, focus-visible, active, disabled, loading, error, and success states. Preserve reduced-motion preferences; motion must not carry meaning by itself.
- Do not add optimism/undo, delete/revert actions, or inline warnings unless the server contract, failure behavior, audit requirements, and permission scope are understood and tested.

## Responsive and accessible behavior

- Start with the narrow layout. At 320px and 375px, keep the page itself free of horizontal overflow; tables may use their own bounded scroll region or a semantically equivalent mobile row/card layout.
- At tablet and desktop widths, prioritize visible identity, status, and primary action columns. Hide lower-priority columns through the existing `DataTable` priority contract, not by clipping text without a way to inspect it.
- On mobile, preserve `mobileCard`, bottom-sheet dialogs, pointer-coarse control sizing, and bottom navigation where the route already uses them; do not copy the mockup's desktop-only minimum-width table.
- Keep all interactions available to keyboard and touch users. Use visible focus, adequate target size, accessible names that include visible labels, and text or icon-plus-text in addition to color.
- Verify light and dark themes, empty/loading/error states, reduced motion, and both keyboard and pointer use for changed flows.

## Mockup translation guide

| Mockup idea                                      | Proposal                                                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Four-part KPI hierarchy and leave-type mix       | Adopt the information architecture where the server provides complete counts; map appearance to existing tokens and validate it on the HR workspace first.   |
| Employee/request view switch and compact filters | Adopt when both views preserve the same authorized filter scope and clearly label whether counts are employees or requests.                                  |
| Flat history list and complete employee summary  | Adopt where the API can return complete, correctly scoped data; keep long history paginated and label all-history totals.                                    |
| Mockup slate/blue palette and fonts              | Translate to existing semantic tokens and the product type system; never copy literal classes or add fonts solely for this screen.                           |
| Low-balance watch and overdraft warning          | Use only after the authoritative balance, business year, carry-over, accrual, and request-type rules are proven for the viewing role.                        |
| Same-team overlap warning                        | Use only with an authoritative, role-safe roster and date-overlap source. Matching display names or team strings are insufficient.                           |
| Optimistic undo and revert-to-pending            | Do not adopt unless server transitions, audit trail, concurrency, and permission behavior are explicitly designed and tested.                                |
| Log leave on behalf of an employee               | Keep out of the HR page until the existing create endpoint and target-user permission behavior are verified; reuse the validated production form if allowed. |

## Shared versus page-scoped changes

Start page-scoped. A shared change is a candidate only when all of the following are true:

1. The same user-visible defect exists in more than one consumer.
2. A usage/importer analysis identifies affected routes, roles, and mobile/desktop states.
3. Before/after measures show a real usability, accessibility, correctness, or performance gain.
4. The shared API remains compatible, and consumer tests plus browser checks cover the impact.

Run the relevant usage graph and Graphify/trace queries before proposing a broad component edit. Do not change `DataTable`, `PageShell`, or theme tokens just to make one feature resemble a mockup.

## Safe adoption sequence

1. **Inventory and baseline:** list affected routes, roles, APIs, primitives, current tests, and page/network/render behavior. Use current project docs and targeted Graphify queries; do not treat graph edges as proof of runtime behavior.
2. **Content and scope:** confirm the questions the user must answer, the meaning and source of each metric, and permission-safe result boundaries. Keep employee and HR journeys distinct.
3. **Prototype:** validate hierarchy and interaction scope with synthetic data before porting behavior. Record task outcomes, misinterpretations, and unresolved issues. Keep all mock data in the prototype.
4. **Feature implementation:** use existing tokens and page-scoped composition first. Write behavior tests before production changes and preserve API defaults unless an additive contract is explicitly approved.
5. **Visual and accessibility check:** inspect changed flows at 1440, 1280, 768, 375, and 320px where relevant; light/dark; keyboard; focus; error/empty/loading; reduced motion. Run current table, modal, control, surface, and build gates for the touched area.
6. **Shared-system decision:** only after evidence from multiple consumers, decide whether to propose a shared primitive or token update. Record scope and before/after measures in the PR.
7. **Rollout:** rerun focused and full required suites on the final code head, review the complete diff, and list any unrun gate. Keep the proposal separate from the active `DESIGN.md` until the design owner approves adoption.

## Open decisions before adopting this proposal

- Which page archetypes should receive a visual pilot after Leave Requests, and which should remain unchanged?
- Which current page or shared-component measurements define a meaningful improvement for density and task completion?
- Who owns approving changes to the active `DESIGN.md` and semantic token set?
- Which user research sample is available for HR, team-review, and employee self-service flows?

Until those decisions are answered, this document is guidance for future evaluation only. Existing design and engineering contracts remain in force.
