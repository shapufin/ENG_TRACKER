# TL Scorecard fixes and mockup alignment

Correct the year summary in PDF and XLSX, make historical survey and reassignment states explicit, and align the four Scorecard tabs with the supplied mockup. Keep production actions, data provenance and access rules in place.

## Terms

- **Approval engagement**. A Scorecard KPI about approval activity, with the metric definition and available components supplied by the Scorecard. Avoid “team engagement”.
- **Team engagement**. Engagement-plugin reporting data considered for an authorized export section. Avoid “approval engagement”.
- **Governance report workbook**. The reporting workbook exposed in Partnership log under the existing assignment and access rules. Avoid “monthly workbook unless scoped to a month”.

## Why

Build the implementation plan for fixing the TL Scorecard and aligning /tl-scorecard with the supplied scorecard mockup while preserving production workflows and access boundaries. A year export currently uses one month as its Summary. The live Scorecard also has truncated KPI titles, overlapping Records controls, a clipped management-review action and ambiguous evidence states.

## Locked decisions

### What period does a year summary cover?

**Use all available months in the selected year. Closed years cover January through December. Current years include available data through the current business month.**

A matches the meaning of a year export and makes changing the month selector harmless. Its weakest axes are risk and runtime cost. A year can cover more source data, and distinct populations, overlapping reporting windows and frozen-month evidence require explicit metric rules.

| Option | Experience | Correctness | Risk | Runtime cost |
| --- | --- | --- | --- | --- |
| **A. Use all available months in the selected year. Closed years cover January through December. Current years include available data through the current business month.** | good | good | mixed | mixed |
| B. Use January through the selected month and label the end month explicitly. | mixed | good | good | good |
| C. Use completed business months only, with an explicit year-to-date cutoff for the current year. | mixed | good | good | mixed |

- B. The selected month would continue to truncate a request explicitly labeled Year.
- C. Excluding the current business month would hide available current data.

### How closely should the four tabs follow the mockup?

**Match the mockup?s tab layouts and hierarchy. Keep production workflows in their relevant sections and use semantic tokens and shared components.**

A meets the four-tab parity goal while keeping Skill Progression and governance workflows discoverable. Its weakest axis is risk because reorganizing all four tabs raises the chance of changing focus, filters or actions. Verify those behaviors alongside screenshot comparisons.

| Option | Experience | Correctness | Risk | Runtime cost |
| --- | --- | --- | --- | --- |
| **A. Match the mockup?s tab layouts and hierarchy. Keep production workflows in their relevant sections and use semantic tokens and shared components.** | good | good | mixed | good |
| B. Fix the confirmed layout and state defects while keeping the current tab structure. | mixed | good | good | good |
| C. Start with Overview and Records. Give Team and Partnership a separate parity milestone. | mixed | good | good | good |

- B. A defect-only pass leaves the four-tab layout mismatch in place.
- C. It postpones the Team and Partnership parity the plan covers.

### Where should Visualize open?

**Open a route-backed dialog from the Scorecard, preserving the direct URL as a full-page entry.**

A gives the header the mockup interaction and keeps a usable direct entry. Its weakest axis is risk because contextual navigation, focus restoration and direct loads need distinct checks.

| Option | Experience | Correctness | Risk | Runtime cost |
| --- | --- | --- | --- | --- |
| **A. Open a route-backed dialog from the Scorecard, preserving the direct URL as a full-page entry.** | good | good | mixed | good |
| B. Keep Visualize as a full-page route and align the chart content with the mockup. | mixed | good | good | good |
| C. Use a page-local dialog and keep the existing route as a redirect to the Scorecard visualization state. | good | mixed | mixed | good |

- B. Header activation would still leave the workspace context.
- C. The direct URL would no longer render its existing visualization page.

### How much team engagement belongs in the export?

**Include authorized team-level totals through a server-side provider contract. Preserve the Scorecard export when Engagement is disabled, with availability handled explicitly.**

A closes the reported gap and keeps plugin ownership and scope checks with the provider. Its weakest axes are risk and cost because an optional provider must work across disabled-plugin, authorization and renderer paths and may add report queries.

| Option | Experience | Correctness | Risk | Runtime cost |
| --- | --- | --- | --- | --- |
| **A. Include authorized team-level totals through a server-side provider contract. Preserve the Scorecard export when Engagement is disabled, with availability handled explicitly.** | good | good | mixed | mixed |
| B. Keep Engagement in its own export and link to it from the Scorecard for authorized users. | mixed | good | good | good |
| C. Include an authorized team summary and further Engagement dimensions through a server-side provider contract. | good | mixed | mixed | poor |

- B. An authorized user would still need a separate artifact to see both summaries.
- C. Extra dimensions widen the export’s data surface and query load beyond the agreed totals.

### How should Partnership show reassignment history?

**Group authorized year evidence by assignment and date. Keep authoring tied to the active assignment and show its workbook period.**

A makes the reassignment boundary visible and lets authorized viewers reconcile a year?s evidence without combining separate workbooks. Its weakest axes are risk and runtime cost because additional grouping needs accurate boundaries and bounded queries.

| Option | Experience | Correctness | Risk | Runtime cost |
| --- | --- | --- | --- | --- |
| **A. Group authorized year evidence by assignment and date. Keep authoring tied to the active assignment and show its workbook period.** | good | good | mixed | mixed |
| B. Keep one evidence timeline. Label every row?s assignment and show the active assignment in the hero. | mixed | good | good | good |
| C. Keep the default Partnership history focused on the active assignment, with authorized previous assignments accessed from an archive control. | mixed | good | mixed | good |

- B. A single list makes handover boundaries harder to scan.
- C. An archive interaction hides part of the authorized year history during routine review.

### Which period should the survey score represent?

**Keep the selected-month reading and add a separately labeled year reading to historical views when the server can compute it safely.**

A keeps the current monthly metric useful and answers whether the team has a reportable historical year result. Its weakest axes are privacy risk and runtime cost because the annual cohort and aggregation need server-side validation, including differencing risk.

| Option | Experience | Correctness | Risk | Runtime cost |
| --- | --- | --- | --- | --- |
| **A. Keep the selected-month reading and add a separately labeled year reading to historical views when the server can compute it safely.** | good | good | mixed | mixed |
| B. Keep the metric monthly for every year and make the selected month and empty state explicit. | mixed | good | good | good |

- B. A historical year can contain eligible responses even when its selected month is empty.

## Routine choices

- Render rings and chart details only for real, authorized metrics. Verify the weighted components against the approved metric definition and show an explicit unavailable state for unsupported data.

## Verified facts

- The current export action calls `scorecard_trend` and selects its last point for both scopes. Both PDF and XLSX use the shared report KPI mapper. Cached annual and live-state fields recur across trend points. Leave and overtime expose decision counts, and the 1:1 block exposes eligible and compliant counts.
- The Overview obtains a month-bound Approval engagement summary through Engagement’s existing endpoint. The Engagement definition includes the 40/20/20/20 component weights. The survey aggregate is separately month-bound and currently suppresses results with fewer than three responses.
- The HBPR year-end pack entry point accepts an assignment ID and reporting year. Production separates the Line Manager Scorecard and the HBPR workspace. Table headers and decision controls have shared repository contracts.
- The supplied mockup browser captures cover four tabs and Visualize at 1280 × 800 and 1440 × 900. They measured a 1360px maximum workspace and a 700 × 478px dialog. Production inspection independently recorded defects and limited Team and Partnership data for its account. Paired authenticated app screenshots and a post-change visual comparison remain implementation gates. The prior year-export proposal is [available here](2026-12-08-tl-scorecard-year-export.md).

## Risks

- Trend points mix monthly, annual and current-state values. Explicit per-metric windows and weighted calculations protect the Summary from cumulative overcounting and misleading historical values.
- Rendering and provider paths must preserve assignment, subject and role scope. Test restricted inputs and rendered output separately.
- Annual survey results can expose small cohorts through comparisons with monthly figures. Apply a disclosure test before exposing the result.
- Default mockup captures cannot establish populated production parity or browser history behavior. Verify using scoped fixtures, real controls and both contextual and direct navigation.

## Deferred

None.

## Open threads

None.

## Implementation plan

### Acceptance criteria

- Year PDF and XLSX share the authorized aggregate for the chosen reporting window. Selecting a different month in the same year follows the locked period rule. Month exports preserve their existing metrics.
- The four tabs match the agreed layout at both measured widths. All four KPI titles are readable, the management-review action and category heading fit, and the Skill Progression chart mounts with positive dimensions. The workspace preserves keyboard and mobile access to actions.
- Evidence, survey and export states identify their actual periods. A previous HBPR’s evidence stays within authorized assignment scope. Visualize works from the Scorecard header and from its direct URL.

### Batch 1. Correct year exports

1. In `plugins/tl_scorecard/viewsets/scorecard.py`, keep the parsed export scope distinct from the resolved viewer scope. Use the former for period calculation, rendering and attachment names. Resolve the leader and authorize the existing paths before adding a period resolver or data provider.
2. Derive the year window using the locked period decision and the Europe/Tirane business calendar. Make the annual request use one bounded trend computation. Figure labels, Summary, trend timeline and filenames must agree. Month exports retain the selected-month Summary and six-month trend. A year with no eligible periods has an explicit no-data result.
3. In `services.py` and `report_kpis.py`, classify every summary row before aggregation. Sum disjoint monthly sync and team-meeting counts. For leave SLA, overtime SLA and 1:1 compliance, compute the aggregate from eligible numerators and denominators. Treat 1:1 compliance as compliant member-months divided by eligible member-months. For onboarding, count each joiner in the due month with the existing eligibility rules. Sum exact overtime elapsed workday totals over eligible decided rows, then round once. Older frozen snapshots can lack newer fields or exact totals. Preserve their historical baseline and surface unavailable evidence if exact inputs cannot be established without rewriting frozen history. Keep null for absent or redacted metrics. A measured zero remains zero.
4. Read management reviews once from the native reporting-period source and derive the target from the annual cutoff. Review, promotion, EPR and governance fields need their native reporting windows. Do not add exported YTD totals across trend rows. Anchor pending leave to the cutoff month. Label open idle, PIP, absence and escalation values with their actual observation basis and leave unprovable historical state unavailable. Exercise roster changes and the existing owner-attribution model. Apply the existing masks to inputs and the final render payload, including partial rows and trend charts.
5. Feed one authorized report model through `report_kpis.py`, `pdf_export.py` and `excel_export.py`. Verify all active PDF entry points, including a ticketed renderer if the implementation branch has it. Preserve file-format parameters and successful month-scope artifacts. Implement authorized annual Engagement data according to the locked decision. For a provider, use a narrow typed server-side contract and let Engagement own plugin enabled state, viewer/subject checks and aggregation. Return only the approved totals. Use identical section data for PDF and XLSX. Verify optional-plugin absence, data absence, provider failure and denied access as distinct cases. Keep browser-supplied figures out of the report contract.

### Batch 2. Make evidence and historical state explicit

1. In `plugins/tl_scorecard/viewsets/evidence.py` and the export path, preserve assignment-scoped lookup and access. Use the requested reporting year for EPR records and the calendar occurrence year for cadence evidence. Independently verify the assignment’s period and the viewer’s grant. Confirm authorization assumptions in the tracked HBPR contract and request separate approval before any authorization change. Exercise previous and replacement HBPRs, an authorized Line Manager, staff and an unrelated viewer across direct pack, annual export and rendered payload.
2. In `TLScorecardPage.tsx`, `HbprPartnershipSection.tsx` and `EvidenceExportSection.tsx`, map loading, error with retry, loaded without assignment, assigned without evidence, and populated history to distinct states. Keep optional evidence failures from suppressing successfully loaded sections. Display the selected year in the workbook action. Use the locked reassignment presentation for records a viewer can already access. Keep cadence editing and evidence authoring tied to the existing eligible assignment.
3. Treat the current Overview survey as monthly. Apply the chosen historical survey behavior in `TLScorecardPage.tsx` and, only if required, the survey aggregate action in `plugins/tl_scorecard/viewsets/records.py`. Any new annual result needs a fixed authorized cohort definition, server-side response-weighted computation, suppression of small cohorts and a privacy review of releases alongside monthly results. Return a suppressed state wherever differencing could reveal an ineligible cohort. Cache by period and authorized subject. Never compute an annual result by averaging monthly display averages. Distinguish loading, suppressed, empty and failed results.

### Batch 3. Align the workspace

| Surface | Mockup mapping and implementation |
| --- | --- |
| Header and shell | Use the mockup header hierarchy and underline treatment through accessible shared controls. Target a 1360px maximum workspace and 32px horizontal inset at desktop. Make tabs, selectors and actions wrap at narrower widths. Preserve existing tab query state, direct report context, methodology and user actions. Derive the quarter label from the active business period. State the chosen month/year scope in the export controls and menu labels. |
| Overview | In `components/scorecard/ScorecardOverview.tsx`, let all four KPI titles wrap and reserve space for compact rings where an eligible value and target exist. Use four desktop KPI columns, then a 7:5 Approval engagement and seniority split at the measured wide sizes. Give the Approval engagement card the six-month window ending at the selected month and four authorized component values if the existing contract can provide them. The weights are 40%, 20%, 20%, 20%. Keep missing points as gaps and percentages available as text. Use meaningful seniority values only and place Skill Progression in a standalone section using its existing slot or authorized source. Give its chart a container with positive dimensions and test mount, resize and tab changes. Keep all cadence, risk and queue actions reachable. The management-review action must fit at 1280px and wrap with a readable name on narrower screens. |
| Team | In `components/team/TeamTab.tsx`, place the Team Snapshot above the compact roster toolbar and table where the chosen scope includes Team. Use real aggregates and retain member detail, one-on-one actions and authorized empty states. Use table-owned horizontal scrolling when needed. |
| Records | In `components/records/RecordsTab.tsx`, use a 216px sticky desktop category rail beside one ledger with summary and existing filters, search and record actions. Place the progress graphic on its own layout row so it cannot cover the category heading. Keep the mobile category selector and use local table overflow. Reuse shared table header and action metadata. Add column visibility only when the existing table supports it without moving decision controls out of view. |
| Partnership log | Use the mockup’s hero, three context wells and cadence timeline with real assignment data. Keep the year control and existing evidence interactions. Use Line Manager and Manager role labels throughout. |
| Visualize | Implement the locked navigation decision using the existing visualization view and route. For a route-backed dialog, preserve the parent tab and selected period, use the shared dialog primitive, trap and restore focus, support Escape and Back, and keep direct loads usable as a full page. Reuse one chart/summary component across both entries. At 1280px and 1440px compare the contextual dialog against the mockup’s measured 700 × 478px reference. Allow scrolling and sizing within small viewports. |

Use existing semantic tokens and shared primitives for card surfaces, tables and controls. Follow `docs/table-header-contract.md` for any touched table. Compare theme-token contrast for new text and control treatments before implementation. Inspect light and dark modes, keyboard focus and reduced motion. Use the supplied measurement files and mockup screenshots for geometry. Compare paired browser captures at 1280 × 800 and 1440 × 900 plus a narrow viewport. Check both populated and empty states. Measure document width, title wrapping, action bounds and chart container size in addition to reviewing screenshots.

### Verification and gate sequence

- Reproduce each defect with a targeted test before editing its batch. In the export suite, make January and February deliberately different and use unequal denominators. Assert both exported summaries, cutoff and filenames. Include a frozen point with missing newer fields, the current business-month boundary, a year with zero evidence and a historical year independently of the selected month. Check month-scope regression, owner/staff/HBPR masking and a non-owner denied path. For evidence, seed two successive assignments and a second reporting year with distinguishable entries. Test the prior and replacement viewers and the UI’s true empty and error states.
- Use the existing `test_scorecard_export_formats.py`, `test_hbpr_governance_evidence.py`, `test_epr_stage_records.py`, `test_trend_budget.py`, `TLScorecardPage.test.tsx`, `TLScorecardVisualizationPage.test.tsx` and `tlScorecardService.test.ts` as anchors. Add targeted tests for uncovered behaviors. Run `py -3.14 manage.py check`, `py -3.14 manage.py makemigrations --check`, `py -3.14 manage.py test plugins.tl_scorecard` and Ruff on touched Python files. Run Engagement tests when its provider changes.
- From `frontend`, run targeted `npx vitest run src/plugins/tl_scorecard`, `npx tsc -b`, `npx eslint <touched files>`, `npx prettier --check <touched files>`, `node scripts/table-header-audit.mjs` for table changes and `npm run build`. Substitute explicit paths for the lint and formatting commands. Run one final integrated verification pass after targeted checks are green. Use the tracked E2E preparation recipe with isolated fixtures before running authenticated browser checks.
- A summary mismatch goes back to metric inputs and cutoff tests. A privacy or scope mismatch stops the batch until the permission case passes. A layout failure goes back to the recorded viewport and component. Fix a chart warning at its container lifecycle. Record commands, observed results, screenshots and any environment-blocked checks before calling implementation complete.

### Scope boundary

Implement within the Scorecard workspace and its own report builders. Touch the Engagement provider only if the locked export decision requires it. Keep public month API behavior, role promises, existing table column and keyboard semantics, and unrelated workstreams intact. No migration, production configuration or permission grant is included in this plan. Use a GOAT-managed checkout for later implementation and keep the shared checkout’s dirty paths intact.
