# Employee year KPI pack design

Status — proposal was not owner-reviewed; see the implementation record at the end. Scope selection — **Employee records only**.

## Outcome and scope

Give signed-in users a way to download a year's worth of their own employee records for personal attachments. The pack combines two sources with different purposes. Personal dashboard data provides overtime, standby, and leave activity. My Records provides approved performance improvement plans (PIPs) and employee-visible employee performance review (EPR) goals and stage summaries.

The request is self-service for every signed-in account, including users who also hold privileged roles. “Employee records only” describes the data, independent of the requester's role name. Existing source permissions govern which sections each account can receive. The all-account entry point and source eligibility need explicit validation before the implementation plan is approved.

The pack excludes other employees, team aggregates, Manager and Line Manager scorecards, HBPR assignments, Ticket KPI, payroll amounts, internal approval notes, private review content, and all one-on-one records. The one-on-one exclusion covers shared meeting summaries and the next-meeting preview as well as private notes, plans, skips, and compliance calculations.

## Verified source behavior

| Source | Current behavior |
| --- | --- |
| Personal dashboard | The employee dashboard renders personal overtime, standby, and leave stats, progress, and rolling-week activity. These components supply no annual export or complete-year dataset. [EmployeeDashboardPage.tsx](../../../frontend/src/pages/dashboard/components/EmployeeDashboardPage.tsx), [PersonalDashboardView.tsx](../../../frontend/src/pages/dashboard/PersonalDashboardView.tsx) |
| My Records | The allowlist returns the requester's PIPs with `approved_at` set, their EPR cycles and goals, and stage summaries only where `shared_with_employee` is true. It excludes private PIP notes and evidence URLs. It separately returns shared one-on-one summaries and a three-field preview of the current leader's next planned meeting. The viewset applies HR-only, HBPR-only, and plugin-enabled guards. [viewsets_my_records.py](../../../plugins/tl_scorecard/viewsets_my_records.py), [My Records tests](../../../plugins/tl_scorecard/test_tl_scorecard_my_records.py), [workflow invariant 84](../../workflow-invariants.md#business-calendar-day) |
| Team exports | The Line Manager's XLSX and PDF use role masking and team data. Annual mode trends January through the selected month and takes the summary from that month. The company year-close archive is superuser-only under invariant 33. The verified Ticket KPI `YearlyReport` consumer is the admin `ReportsSection`. [Scorecard export](../../../plugins/tl_scorecard/viewsets/scorecard.py), [workflow invariant 33](../../workflow-invariants.md#business-calendar-day), [ReportsSection.tsx](../../../frontend/src/plugins/ticket_kpi/components/admin/ReportsSection.tsx) |
| Evidence and snapshots | Scorecard evidence stores reference URLs and exposes no evidence-file upload in the checked routes. My Records omits both the PIP and EPR reference URLs. Scheduler-owned team snapshots cover specific monthly blocks under invariant 36, with some YTD and current metrics still live. [Scorecard models](../../../plugins/tl_scorecard/models.py), [Scorecard routes](../../../plugins/tl_scorecard/urls.py), [snapshots.py](../../../plugins/tl_scorecard/snapshots.py), [HBPR and scorecard contract](../../hbpr-and-scorecard.md#governance-evidence-and-cadence), [workflow invariant 36](../../workflow-invariants.md#business-calendar-day) |

## Approach

| Approach | Trade-off |
| --- | --- |
| Dedicated server-side personal export | Binds the subject to the account, applies source-specific authorization, and gives every renderer the same year dataset. Requires a small collection and rendering layer. **Selected.** |
| Export from the browser's personal dashboard and My Records queries | Reuses the loaded UI data. Rolling-week data, pagination, and the two surfaces' visibility rules would require a second implementation of annual collection in the client. |
| Extend the Line Manager export | Reuses a document layout. Its team, roster, month, and masking assumptions give this feature the wrong source scope and increase the risk of exposing other users' data. |

The authenticated handler validates the year and format, resolves the account, and evaluates section eligibility. A read-only collector uses self-scoped domain queries and explicit projections. Reuse the PIP and EPR visibility predicates and field allowlists from My Records without invoking its combined one-on-one response. The collector materializes the dated rows, monthly series, coverage, and provenance once per request. PDF, workbook, and manifest render from that result. Reuse existing format libraries and safe output helpers where they fit.

## Proposed data contract

Each output identifies the reporting year, data window, generation timestamp, and coverage by section. The human-readable report identifies its owner by their existing display name. A row from an activity source is labeled **Personal record**. A row from My Records is labeled **Visible in My Records**. Use source dates or the source's year precision, with missing dates labeled **Date unavailable**.

| Dataset | Proposed fields and year membership |
| --- | --- |
| Overtime | Own work date, recorded hours, and status. Bucket by stored work date. Show approved hours separately from pending hours and retain other employee-visible statuses in the detail. Use the stored decimal hours and the domain's paid-block semantics. |
| Standby | Own work date, recorded hours, and status. Bucket by stored work date. Show approved hours separately from pending hours. Keep counts and hours distinct. |
| Leave | Own employee-visible leave category, date range, status, and counted days within the reporting window. Show approved and pending separately, labeled by category. Apply existing leave counting and period rules, including half-days, global holidays for vacation, and clipping overlapping requests to the window. Preserve the trusted stored count for a request wholly within the window. Totals containing an unknown contribution display **Data unavailable**. A historical balance requires a verified balance as of December 31 of the selected year. Otherwise display **Historical balance unavailable**. Date-stamp any eligible current-year balance. [Leave counting rules](../../../apps/leave_management/models/core.py), [Leave balance invariants](../../workflow-invariants.md#leave-balances) |
| PIPs | Own records visible under the My Records approval predicate that overlap the window by start and close dates. An absent close date leaves the interval open for selection. Export start date, recorded close date if present, status as of generation, and employee-shared notes. |
| EPR | Own cycle selected by its stored reporting year. Export goals and stage completion dates visible in My Records. Stage summaries and their evidence entries require the stage share flag at generation. Goal rows use the cycle year as their date precision. A late stage completion retains its actual date and belongs to its assigned cycle year. |
| Evidence index | Index included PIPs and shared EPR stages by type, date or cycle year, and visibility label. Describe where to find the source in My Records. If no entries qualify, say **No employee-visible evidence records**. The verified source supplies no employee-visible URLs for these entries. Any future reference must be explicitly employee-visible in the source allowlist. Exporters never request, preview, embed, or copy external evidence content. |

| File | Contents |
| --- | --- |
| `employee-year-YYYY.pdf` | Shareable summary of approved and pending activity, monthly trends with readable values, leave balance availability, dated PIP and EPR summaries, and an evidence index. |
| `employee-year-YYYY.xlsx` | Summary and monthly data with charts, separate Overtime, Standby, Leave, PIPs, EPR, and Evidence index sheets, and coverage and definitions. Include authorized shared notes, goal text, and stage summaries as literal text. XLSX is the first-release spreadsheet format. |
| `manifest.json` | Schema version, reporting year and timezone, inclusive coverage dates, generation timestamp, provisional status, per-section availability, record counts for authorized sections, and archive member names. Omit account identifiers, hidden record counts, free-text records, and evidence references. |
| `employee-year-YYYY.zip` | Exactly one PDF, one XLSX, and the manifest, with fixed filenames. Both documents come from the same collection in the ZIP request. Standalone PDF and XLSX downloads each reflect their own generation time. |

## Time and finality

Use the project business date and timezone helpers for Europe/Tirane year boundaries and timestamp conversion. Capture the reporting window once per request. Prior years cover January 1 through December 31. The current year covers January 1 through the current business day inclusive and is labeled **Year to date · provisional**. Future activity dates are outside that window. The current month is partial and future month buckets are unavailable. An elapsed month with verified coverage and zero activity displays zero. [Business calendar helpers](../../../core/utils/timezone_local.py)

Monthly and annual leave figures use the same collected requests. If a monthly split cannot be reconciled with a trusted request count, the affected monthly buckets display **Data unavailable**. An annual total may still use the trusted count of a request wholly inside the reporting window. If an overlapping request's in-window days cannot be established, the affected annual total also displays **Data unavailable**.

Past years are retrospective views of records currently available to the account. The pack reports generation-time statuses and sharing decisions. Source fields with a documented finalization state may describe that state. A closed calendar year, closed approval period, or team scorecard snapshot does not establish a frozen or certified employee report.

## Authorization, privacy, and download limits

Treat authorization and data export as **high risk** for the implementation audit. All reads use `request.user` as the subject. The proposed export request accepts a reporting year and one of `pdf`, `xlsx`, or `zip`. Reject subject overrides and unsupported parameters. The server evaluates source eligibility on every request before collecting rows. Elevated roles confer no cross-account access through this feature.

Use distinct coverage states for **Available**, **No records**, **Unavailable for this account**, and **Data unavailable**. Restricted sections have no rows, counts, or inferred totals. If some sources are eligible, return their sections with coverage labels. If none are eligible, refuse the download with a generic access message. Before planning, verify this contract against pure HR, HBPR-only, multi-role, Manager, Line Manager, staff, superuser, and disabled-plugin cases. HR-only and HBPR-only guards in the existing sources require particular attention. Resolving a conflicting eligibility requirement would require a separate authorization decision.

Send private attachments with `Cache-Control: private, no-store` and safe content types and filenames. Exclude report content from caches, logs, and analytics payloads. Encode document text and write spreadsheet text as literals to prevent injection of formulas and external links. Generate the package on demand under a bounded row count, output size, and existing export throttling. Set measured numeric limits before implementation, including a query budget. Over-limit requests receive a clear error without truncation. Return a ZIP only when all expected files have rendered successfully. Unexpected source or rendering errors fail the request and release temporary resources.

## UI flow

Add **Download year pack** to the personal dashboard. Verify the placement for signed-in accounts that land on a different dashboard. The action opens a dialog with server-supported years, defaults to the current business year, explains the current-year and coverage labels, and offers **Download PDF**, **Download XLSX**, and **Download ZIP**. Use the existing shared components and semantic tokens.

The dialog has labeled, keyboard-operable controls, manages and restores focus, and announces progress and errors. A request in progress suppresses duplicate submissions. A valid year with no matching records offers an explicitly empty report if an eligible source exists. On transient errors, preserve the year and offer retry. An unavailable account, expired session, and size limit have distinct messages. Charts have chronological labels, visible units, and accompanying numeric values so color and chart reading are optional. Browser rendering and visual critique follow UI implementation.

## Implementation acceptance

1. Test unauthenticated requests and subject overrides for rejection. For cross-account fixtures, privileged and restricted roles, and disabled plugins, check the exact authorized row set. Verify PDF text, workbook cells, and manifest exclude other accounts' data, private PIP and EPR content, and all one-on-one records. Assert zero external URL requests during generation.
2. For a fixture spanning the Tirane year and month boundaries, reconcile printable totals, chart data, and workbook values by domain and status. Exercise half-days, holiday and cross-year leave, missing historical balances, late EPR completion, and an approved PIP spanning years. Verify provisional dates, an elapsed zero month, a future unavailable month, and current visibility on a new export.
3. Download each format from the supported personal entry point and open the resulting file. Check the ZIP's three members and consistent metadata, the literal spreadsheet text, empty and denied states, and a rejected oversized request. Verify keyboard flow, focus, and light and dark layouts at supported mobile and desktop widths. Confirm fixed query and artifact-size budgets with a representative high-volume account.

## Planning checks and documentation

Resolve the precise dataset before writing implementation tasks. Verify source role guards and plugin behavior, the self-only queries and export-safe field projections, the collected historical years, and the date-provenance needed for leave balances. Reconcile the existing leave allocation helper against changed holidays and stored counts. Where the source cannot establish a historical value, preserve the specified unavailable state. Check reusable renderers for text escaping and formula handling and measure one-year workloads before setting limits.

During implementation, document the employee export visibility boundary in [HBPR and scorecard](../../hbpr-and-scorecard.md), and its reporting calendar, availability, and authorization invariants in [Workflow invariants](../../workflow-invariants.md). Add router pointers in [CLAUDE.md](../../../CLAUDE.md) and `.devin/rules/CONTEXT.md` only if implementation establishes a new invariant that needs routing.

After written-spec approval, invoke writing-plans and follow `.devin/context/11-PLAN-CREATION.md`. The plan records exact files, predicates, API shapes, output limits, test fixtures, and the failure decision rules. Include high-risk authorization and artifact-content tests, the relevant `py -3.14` Django checks, targeted frontend gates, and the workflow's final verification pass. This design-only review covers the employee self-export surface. Application tests, browser review, visual critique, and the implementation plan belong to later stages.

## Implementation record (2026-12-03)

**Superseded 2026-12-04:** the separate page was removed; the download lives on the Performance page and leaders can export a team member (`docs/workflow-invariants.md` item 96).

The original proposal above was not reviewed or approved as a design contract. The implementation follows the user's approved self-only scope and "Employee records only" selection. The supported surface is the protected `/my/annual-records` route and `GET /api/dashboard/personal-year-export/?year=YYYY&file=pdf|xlsx|zip`. The dialog offers Download PDF, Download XLSX and Download ZIP. Downloads are named `employee-year-YYYY.{pdf,xlsx,zip}`; the ZIP contains `summary.pdf`, `details.xlsx` and `manifest.json`. The ZIP includes self-owned overtime, standby, leave, and the employee-visible My Records whitelist documented in workflow invariant 96. One-on-one data, private fields, other accounts, team metrics, payroll/HBPR/year-close data, and fetched URLs are excluded. Existing role and plugin guards produce explicitly unavailable sections with no counts or rows. The current year uses `business_today()` in Europe/Tirane through today and is provisional; past years are retrospective and not certified. Approved and pending metrics are separate; rejected and cancelled rows remain in detail only. Approved PIPs overlapping the selected year are included. Historical leave balances remain unavailable. Bounds are 5,000 rows per source and 20 MiB per ZIP. See [workflow invariant 96](../../workflow-invariants.md) and the self-export tests for the implemented contract.
