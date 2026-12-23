# User-Facing Frontend Modernization Proposal

**Status: decision-ready proposal; not an active design contract.** The current [DESIGN.md](../DESIGN.md) remains authoritative through the Team Overview pilot. [NEW_DESIGN.md](../NEW_DESIGN.md) remains a proposal. Promote validated cross-page rules only after pilot review and explicit approval.

The first pilot is the Team Overview at **/team**. The [Team Overview prototype](user-frontend-modernization-visual.html) is a low-fidelity concept for testing its fast-scan hierarchy before production changes.

## Terms

- **User-facing scope** — authenticated routes outside **/admin/**, including employee self-service, team and team-leader pages, and role-gated **/hr/** pages. Avoid using “employee-only” for this scope.
- **Pilot** — the first bounded implementation and validation, on **/team**. It is a learning step, not a full rewrite.
- **Page-scoped composition** — a component or layout that stays owned by its feature until more than one route proves the same need. Avoid premature “user design system” abstractions.
- **Semantic token** — an intent-based theme value from the existing token and tone systems. Avoid raw palette values and one-off colors.
- **Evidence-backed workflow improvement** — an interaction change supported by role-based task checks and tests. It must preserve business rules, permissions, and existing API contracts.
- **Admin regression consumer** — an **/admin/** route that is checked when a shared primitive or token changes, even though admin pages are outside the redesign. Avoid treating those checks as an admin redesign.
- **Prototype** — a low-fidelity, synthetic-data concept used to validate hierarchy before production code. Avoid production employee data in prototypes.

## Why

The user wants a more modern and maintainable experience across the user-facing app, building on the strongest parts of Team Overview and HR Reports while leaving admin pages out of the redesign. The modernization should improve how people scan information and complete tasks, not create a parallel design system or adopt a library for its own sake.

## Locked decisions

### 1. Scope: all authenticated routes outside /admin/

**Decision: include employee, team/team-leader, and HR routes in the program; exclude admin routes from direct redesign.**

| Option                                                               | UX       | Correct  | Risk      | Cost     |
| -------------------------------------------------------------------- | -------- | -------- | --------- | -------- |
| **A. All routes outside /admin/**                                    | **good** | **good** | **mixed** | **poor** |
| B. Employee and team/team-leader pages; HR routes only as references | good     | good     | good      | mixed    |
| C. Employee self-service only; team and HR later                     | mixed    | good     | good      | good     |

Option B lost because it would leave the requested HR Reports surface out of scope. Option C would narrow the effort to employee pages despite the user asking for a broader user-facing modernization. Option A costs more because the inventory and validation must cover distinct employee, team-leader, and HR role journeys.

### 2. Library policy: evaluate a targeted gap, not a broad replacement

**Decision: keep the current stack as the default. Evaluate a new library only when a specific pilot or route gap is demonstrated and a prototype shows a clear benefit.**

| Option                                            | UX       | Correct  | Risk     | Cost      |
| ------------------------------------------------- | -------- | -------- | -------- | --------- |
| A. Add no libraries under any circumstances       | mixed    | good     | good     | good      |
| **B. Evaluate for a demonstrated capability gap** | **good** | **good** | **good** | **mixed** |
| C. Adopt a new integrated component kit           | good     | mixed    | poor     | poor      |

Option A lost because it would rule out a useful capability even if the current stack cannot meet a measured need. Option C lost because a broad replacement adds migration, compatibility, accessibility, and lock-in risk without evidence. Option B takes time to evaluate but keeps new dependencies evidence-gated.

### 3. Reuse strategy: page-scoped first

**Decision: refine the pilot’s composition first. Promote patterns only after multiple routes prove the same need and usage impact is measured.**

| Option                                                | UX       | Correct  | Risk     | Cost      |
| ----------------------------------------------------- | -------- | -------- | -------- | --------- |
| **A. Page-scoped first; promote after evidence**      | **good** | **good** | **good** | **mixed** |
| B. Build a shared user workspace kit before the pilot | good     | mixed    | poor     | poor      |
| C. Keep all page patterns independent                 | mixed    | mixed    | good     | good      |

Option B lost because it would establish shared abstractions before the pilot proves what should be shared. Option C lost because it would prevent reuse when the same pattern is clearly needed across routes. Option A adds a review step, but protects maintainability and the shared components that already have many consumers.

### 4. Visual foundation: measured refinements within the existing brand

**Decision: retain the Obsidian direction and allow measured refinements to semantic type, spacing, or surface tokens when multiple non-admin pages benefit. Preserve light/dark parity.**

| Option                                                                    | UX       | Correct  | Risk      | Cost      |
| ------------------------------------------------------------------------- | -------- | -------- | --------- | --------- |
| A. Keep all tokens unchanged; update only page layouts                    | mixed    | good     | good      | good      |
| **B. Refine shared semantic tokens when multi-page evidence supports it** | **good** | **good** | **mixed** | **mixed** |
| C. Create a separate user-facing theme                                    | good     | poor     | poor      | poor      |

Option A lost because it would prevent fixing a shared visual issue even when several user pages demonstrate the same need. Option C lost because a separate theme would fork the visual language and increase maintenance. Option B retains the brand and costs more because every shared change needs usage analysis and light/dark checks.

Do not copy the leave mockup’s raw slate/blue palette, add a separate font system, or change a token for a single page.

### 5. Workflow scope: evidence-backed interaction improvements, stable business/API rules

**Decision: allow workflow and interaction improvements when task evidence supports them. Preserve permissions, business rules, and API contracts; record API or business-rule changes separately for review and approval.**

| Option                                                                         | UX       | Correct  | Risk      | Cost      |
| ------------------------------------------------------------------------------ | -------- | -------- | --------- | --------- |
| A. Visual/layout only; preserve every interaction                              | mixed    | good     | good      | good      |
| **B. Evidence-backed workflow improvements with existing contracts preserved** | **good** | **good** | **mixed** | **mixed** |
| C. Redesign UI and API/business/permission behavior together                   | good     | mixed    | poor      | poor      |

Option A lost because it could leave a demonstrated interaction problem in place. Option C lost because changing permission or business behavior inside a UI modernization would expand risk and make review less clear. Option B still requires behavior tests because workflow changes can affect user expectations.

### 6. Admin boundary: no admin redesign; regression-check shared changes

**Decision: admin routes are not redesigned. Shared changes may be used when they benefit multiple user-facing routes, after usage analysis and admin regression checks. A small incidental visual shift is acceptable; a deliberate admin redesign is out of scope.**

| Option                                                                       | UX       | Correct  | Risk      | Cost     |
| ---------------------------------------------------------------------------- | -------- | -------- | --------- | -------- |
| A. Admin output must remain visually identical; use page variants otherwise  | good     | good     | good      | mixed    |
| **B. Allow shared changes after usage analysis and admin regression checks** | **good** | **good** | **mixed** | **good** |
| C. Include admin pages whenever a shared primitive changes                   | good     | mixed    | poor      | poor     |

Option A lost because it can force user-specific variants when a shared improvement is safe and has demonstrated benefit. Option C lost because it would expand the work into admin pages the user explicitly excluded. Option B accepts some shared visual side effect, but requires checking admin consumers before the change ships.

### 7. Design contract: keep this proposal non-authoritative through the pilot

**Decision: keep NEW_DESIGN.md as a proposal through the Team Overview pilot. Promote only validated cross-page rules after review and explicit approval.**

| Option                                                                   | UX       | Correct  | Risk     | Cost      |
| ------------------------------------------------------------------------ | -------- | -------- | -------- | --------- |
| **A. Keep as proposal through pilot; promote after review and approval** | **good** | **good** | **good** | **mixed** |
| B. Adopt now for the user-facing app                                     | good     | mixed    | mixed    | good      |
| C. Replace DESIGN.md before the pilot                                    | mixed    | poor     | poor     | poor      |

Option B lost because it would make unvalidated rules active before the pilot. Option C lost because DESIGN.md is already the active shared contract and replacing it would broaden risk before evidence exists. Option A requires temporary coordination between proposal and contract, but keeps the current source of truth clear.

## Routine choices

- **Modernization goal:** prioritize a visual refresh of layout, surfaces, type hierarchy, and motion while retaining current workflows unless evidence supports an interaction improvement.
- **Pilot order:** start with Team Overview, then apply proven patterns to employee self-service, then HR/reporting and remaining non-admin routes.
- **Success measures:** use role-based task outcomes, accessibility/responsive experience checks, and engineering measures for maintainability and performance.
- **Team Overview’s lead job:** fast team scan—workload, status, grouping, filters, and record inspection. Keep approval decisions on the existing **/team/approvals** page.
- **Rollout:** ship one measured pilot, then phase the work by route archetype. Do not upgrade shared primitives first and migrate every page together.
- **Refactor depth:** decompose the Team Overview orchestration only where measurement identifies complexity or duplication. Keep routes, data contracts, and permissions stable.
- **Prototype:** validate a low-fidelity Team Overview concept before production code.
- **User validation:** test with 3–5 people spanning Employee, Team Leader, and HR roles, using short realistic tasks. If the full sample is unavailable, record which roles were not tested and treat their feedback as an open assumption.
- **Visual character:** keep calm operational clarity—precise hierarchy, restrained accent, clean surfaces, and subtle motion.

## Verified facts

- The active design direction and component rules are in [DESIGN.md](../DESIGN.md); NEW_DESIGN.md is explicitly a proposal. The [UI control kit](ui-control-kit.md) documents the two-surface composition rule.
- The route tree in frontend/src/components/routing/AppRoutes.tsx separates shared employee pages, /team, TL-only /team/approvals, HR-restricted /hr/_, and admin routes. This proposal includes HR routes and excludes /admin/_.
- Team Overview already uses TeamFilterBar, TeamOverviewCard, data and action hooks, grouped tables, and row-detail components. It is a substantial pilot, not a page starting from zero.
- HR Reports already separates filters, action controls, results, report hooks, and result components such as HR insights, personnel and leave tables, and the trend chart.
- The frontend already includes Radix primitives, TanStack Table/Query/Virtual, Framer Motion, and Recharts. A new library is not an assumed prerequisite.
- [The mobile redesign contract](mobile-redesign.md) already covers responsive cards, bottom sheets, phone navigation, 44px targets, and role-safe data. The redesign must preserve these contracts and verify changed flows at narrow, tablet, and desktop widths.

## Risks

- The scope includes multiple role-specific journeys; a single visual pattern may not work for Employee, Team Leader, and HR pages.
- Shared tokens and primitives have consumers outside the redesign. Token or primitive changes can alter admin appearance, so usage analysis and admin regression checks are part of the change gate.
- A polished prototype can conceal missing behavior. Test it with synthetic data and role-based tasks before implementation; do not infer backend capabilities from a mockup.
- The 3–5 participant sample may be difficult to recruit. Incomplete role coverage must be recorded rather than presented as validated.
- No numeric performance or task-completion thresholds were selected. Capture a baseline first and set target improvements with the product owner before implementation.
- Library adoption can add bundle, accessibility, compatibility, and long-term maintenance costs. Evaluate only a concrete gap and measure the candidate against the current stack.

## Deferred

- Exact task scripts and numeric improvement thresholds: define them after the route/role inventory and before coding the pilot.
- Any specific token changes: decide only after multi-route usage and before/after light/dark checks.
- Any new library: evaluate only if the pilot exposes a capability gap.
- Whether to promote proposal rules into DESIGN.md: decide after pilot findings, review, and explicit approval.
- Production implementation: do not begin until the low-fidelity prototype is reviewed and the pilot acceptance criteria are agreed.

## Open threads

None. All grill questions have an answer. The prototype and implementation plan remain subject to user review before production work starts.
