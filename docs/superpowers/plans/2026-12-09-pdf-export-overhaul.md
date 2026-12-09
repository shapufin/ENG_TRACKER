# PDF Export Overhaul: every PDF browser-rendered (plan, rev 2)

**Date:** 2026-12-09 · **Branch:** `feat/pdf-export-overhaul` · **Class:** C4 (new auth path, new container, public endpoints, financial archives, dependency removal) · **Status:** implemented through Phase 9 (legacy ReportLab and client-capture code and dependencies removed, docs updated); final gate recorded in the Phase 9 handover, uncommitted pending owner review.

**Rev 2 (owner ruling 2026-12-09):** 100% of PDF output moves to Gotenberg 8 + React print routes. Nothing generates a PDF with ReportLab, `html2canvas-pro`, `jspdf` or `svg2pdf.js` after Phase 9. Payroll run PDFs, payslips, Year Close archives, the Analytics report, Hours Logs and HR Reports are in scope. Former decisions D1 (payroll stays ReportLab) and D2 (Hours/HR later) are withdrawn. `pypdf` stays (EPR goal import `plugins/tl_scorecard/epr_goal_import.py:15`, and PDF validation/merge below).

> Plan-length note: the global rule caps plans at 40 lines with no code. This plan is longer because the owner asked for a full inventory, the batch-render design and a per-phase bug-proofing checklist. Rules are given in prose, not code.

## 0. Outcome and acceptance criteria

Outcome: every PDF the product produces (download, emailed report, archived file) comes from headless Chromium printing a React print route, with the app's fonts and Recharts, behind a single-use ticket.

1. Every kind in §3 returns `application/pdf`, A4, selectable text, fonts embedded as Plus Jakarta Sans + JetBrains Mono (`pdffonts` lists both; no Helvetica in body text).
2. A ticket works once: a second data fetch with the same token is 403, an expired one is 403, a ticket minted by user A never returns rows user B's live check would refuse (pinned by tests). System tickets cannot be minted over HTTP.
3. `grep -rn "reportlab\|html2canvas\|jspdf\|svg2pdf"` over `apps core plugins config frontend/src frontend/package.json requirements*.txt` returns nothing after Phase 9; `pip check` and `npm ls` clean.
4. A Year Close build with a stopped renderer ends `blocked` (readiness) or `failed` (mid-build), never `ready`, and leaves no `.zip` in `SNAPSHOT_ROOT` without a matching `YearSnapshotFile.sha256`.
5. The 8 P0/P1 visual defects in `docs/handover/2026-11-25-visual-export-layout-audit.md` §2-3 are absent (Playwright PDF spec + captures).

## 1. Architecture and engine

### Decision: Gotenberg 8 sidecar, the only renderer

Graded against: no new Python dep, fits sync gunicorn 120 s / 1 CPU, works from the scheduler, ops cost. Playwright-for-Python in the backend was rejected (new pip dep + ~450 MB Chromium in both backend and scheduler images, OOM risk at 3 workers). Gotenberg is a Docker image called with stdlib `urllib.request` (multipart built by hand: form fields plus one `footer.html` part).

No pluggable renderer and **no ReportLab fallback**. One module `core/utils/pdf_render.py`:

- `render_url_to_pdf(url, *, title, timeout) -> bytes` — one Gotenberg call; validates the result (see §2 "PDF validation") before returning.
- `renderer_healthy(timeout=3) -> bool` — `GET {PDF_RENDERER_URL}/health`, `status == "up"` and `details.chromium.status == "up"`.
- Errors are typed: `RendererUnavailable` (connection refused, DNS, 503), `RendererBusy` (429 / queue full), `RendererTimeout` (socket timeout or 504), `RenderFailed` (Gotenberg 4xx/5xx carrying a page error, invalid PDF). Views map them to 503 `pdf_renderer_unavailable` (+ `Retry-After: 30`), 503 `pdf_renderer_busy` (+ `Retry-After: 10`), 504 `pdf_render_timeout`, 502 `pdf_render_failed`. Never 500, never a silent empty file.

### Deployment

- `docker-compose.yml`: service `pdf-renderer` (`gotenberg/gotenberg:8`, pinned digest), on `frontend_net` + `backend_net`, no published port, `read_only`, `tmpfs /tmp`, `no-new-privileges`, `cpus 1.0`, `memory 1G`, healthcheck on `/health`. Flags: `--api-timeout=90s`, `--chromium-allow-list=^http://frontend:8080/.*`, `--chromium-max-queue-size=6`, `--chromium-restart-after=50`, `--chromium-auto-start`, `--log-level=warn`. `backend` and `scheduler` get `depends_on: pdf-renderer: condition: service_healthy`.
- Settings (`config/settings.py`, env-overridable in `settings_production.py`):
  - `PDF_RENDERER_URL` (dev `http://localhost:3000`, prod `http://pdf-renderer:3000`).
  - `PDF_RENDER_ORIGIN` — the origin Chromium opens (dev `http://host.docker.internal:5173`, prod `http://frontend:8080`). Never derived from the request `Host`.
  - `PDF_RENDER_TIMEOUT_SECONDS = 45` (interactive; below gunicorn 120 s), `PDF_BATCH_RENDER_TIMEOUT_SECONDS = 90` (scheduler/CLI only).
  - `EXPORT_TICKET_MAX_AGE = 60` (user tickets), `EXPORT_SYSTEM_TICKET_MAX_AGE = 180` (batch tickets: queue wait + render).
  - `EXPORT_RENDER_CONCURRENCY = 2` — batch worker count. Must be ≤ `--chromium-max-queue-size` − 2 so interactive users keep two slots during a Year Close; a system check (`core.E0xx`) refuses a value < 1 or > 4.
  - `PDF_RENDER_RETRIES = 2` (batch only; interactive never retries inside the request).
- `.env.example` + `docs/deploy/production-runbook.md`: the env vars above, renderer health check, "Year Close requires the renderer" line in the Year-start checklist.
- nginx (`frontend/docker/nginx.conf.template`): `/export/` and `/api/exports/data/` get `access_log off` (tokens are in the query string) and `add_header Cache-Control no-store` + `Referrer-Policy no-referrer`. Fonts are self-hosted (`@fontsource`), so no CSP change.

### Where rendering runs

| Caller | Mode | Ticket | Timeout / retry |
|---|---|---|---|
| Interactive download (SPA button) | sync, one Gotenberg call per request | user ticket | 45 s, no retry; busy → 503 + `Retry-After` |
| Payroll run PDF (cover + every payslip) | sync, one render; chunked if Phase 0 measures > 30 s for 200 lines (render 50-payslip chunks, merge with `pypdf.PdfWriter`) | user ticket per chunk | 45 s per chunk |
| Year Close bundles + company ZIP | scheduler / `close_year` CLI, bounded pool | system tickets | 90 s per PDF, 2 retries with backoff |
| Analytics scheduled report email | scheduler (`run_due_reports`) | system ticket | 90 s, 2 retries, then the run is logged failed and `next_run_at` is not advanced (retried next tick) |
| Year Pack `zip` (`summary.pdf` inside) | sync request | user ticket | 45 s, no retry |

## 2. Security and auth handshake

### Interactive flow

1. SPA → `POST /api/exports/pdf/` `{kind, params}`.
2. Django: JWT → registry lookup (unknown/disabled-plugin kind → 404) → kind `check_permission(user, params)` with the live user (same function the JSON endpoint uses) → maintenance → 503 with `Retry-After` → validate `params` with the kind's serializer → create `ExportRenderTicket` → sign token → audit `export_pdf_minted`.
3. Django → Gotenberg `POST /forms/chromium/convert/url`: `url={PDF_RENDER_ORIGIN}/export/{route}?token=…`, `waitForExpression=window.__REPORT_READY__ === true`, `paperWidth=8.27`, `paperHeight=11.69`, margins 0, `preferCssPageSize=true`, `printBackground=true`, `emulatedMediaType=print`, `failOnConsoleExceptions=true`, `failOnHttpStatusCodes=[499,599]`, `failOnResourceHttpStatusCodes=[499,599]`, `metadata={"Title":…,"Producer":"Engineering Tracker","Creator":"Engineering Tracker"}`, `footer.html`.
4. Chromium loads `/export/{route}?token=…` → `GET /api/exports/data/?token=…` → Django consumes the ticket, re-checks, returns JSON (`Cache-Control: no-store`).
5. React renders, awaits fonts + charts → `window.__REPORT_READY__ = true` → Gotenberg prints → Django validates and streams with `Content-Disposition` (already exposed, `config/settings.py:332`) → audit `export_pdf_rendered` with byte size and duration.

### Token and ticket (`core/utils/export_token.py`, modelled on `core/utils/protected_download.py`)

- `django.core.signing`, salt `core.export-render`, payload exactly `{ticket_id, nonce}`; extra keys rejected (same strict-keys rule as `read_download_token`).
- Model `ExportRenderTicket` in `apps/reports/models.py`: `id` UUID, `user` FK `CASCADE` **nullable**, `system` bool, `kind`, `params` JSON, `nonce` char(32), `created_at`, `expires_at`, `consumed_at` null. Check constraint: `system = (user IS NULL)`. Added to `HOUSEKEEPING_MODELS` (`apps/users/services/user_deletion.py`, item 83). DB row, not cache: mint and fetch hit different workers and Redis may be off.
- Single use: `filter(pk, nonce, consumed_at__isnull=True, expires_at__gt=now).update(consumed_at=now)` must return 1, else 403. The data response is built after the consume; a failed build after consume still burns the ticket (Chromium does not retry; the caller re-mints).
- StrictMode / double fetch: the print route keeps a module-level promise keyed by token, so React 19 dev double effects never spend the ticket twice.
- Cleanup: the render call deletes its ticket in `finally` after Gotenberg returns (success or failure). `prune_export_tickets` scheduler job (registered in `core/plugins/scheduler.py`) deletes any row older than 1 day, covering crashes between mint and `finally`.
- Re-check at fetch: user tickets load `ticket.user`, refuse if `not is_active`, then call `build_payload(user, params)`, which runs the same scope logic as the interactive endpoint (`get_team_member_ids`, `_allowed_payroll_user_ids`, HBPR masking, `is_hr_only()`). The ticket proves who asked, never what they may see.

### System tickets (batch, no HTTP request, no JWT)

- Minted only in-process by `core/utils/export_token.py:mint_system_ticket(kind, params)`; `POST /api/exports/pdf/` has no field that can set `system`. Pinned by a test that posts `{"system": true}` and gets a user ticket or 400.
- Allowed only for kinds whose registry entry sets `system_allowed=True`: `payroll.run`, `payroll.payslip`, `analytics.report`. Any other kind → `ValueError` at mint, 403 at fetch.
- `build_payload` is called with `user=None` and the kind's `system_scope` path: payroll kinds require `run.status == 'finalized'` (immutable data, so the archived PDF equals what was finalized); `analytics.report` requires `params.scheduled_report_id` to exist and be active, and builds from that report's `filter_preset` only (params cannot carry filters).
- Audit: `export_pdf_system_rendered` with kind, object id, caller (`year_close` / `analytics.scheduled`).

### Plugin isolation

Core never imports `plugins.*` (`test_core_plugin_isolation.py`). Plugins register kinds through `apps/reports/export_registry.py:register_export_kind(...)`, called from each plugin's `AppConfig.ready()` (Phase 1 confirms this matches how other plugin hooks are wired; if the project already has a registry hook in `core/plugins/`, use it instead). Every plugin kind is wrapped in the plugin enabled check (`PluginEnabledMixin`, `core/mixins/permissions.py:979`): disabled → 404 at mint and fetch. `plugins/year_close` keeps importing `plugins.payroll.services.export_service` behind `payroll_available()` as it does today (`builder.py:433-436`); no new cross-plugin import.

### PDF validation (every render, `core/utils/pdf_render.py`)

Bytes start with `%PDF-`, contain `%%EOF` in the last 1 KiB, `pypdf.PdfReader` opens them with `strict=False` and reports ≥ 1 page, and the first page's text contains the kind's `expected_marker` (payslip: employee code + period; run: period label; others: report title). Any failure raises `RenderFailed`. This is what keeps an error page, a blank print or a truncated stream out of a download and out of a checksummed ZIP.

### Throttle, maintenance, audit

- Mint: existing scope `export` (`20/hour`, `config/settings.py:285`). Data endpoint: new scope `export_render` (`120/min`, anonymous-safe).
- Maintenance: mint refuses (503 + `Retry-After`); `/export/*` sits outside `MaintenanceGate` because it has no session, the backend already refused. System tickets during maintenance: the batch caller checks maintenance first and fails closed (Year Close file `failed`, report retried next tick).
- Audit (`core/utils/admin_logs.py` style): mint, consume outcome, render outcome. Tokens never logged.

### Negative tests (C4 floor, `apps/reports/test_export_render.py`)

Expired, reused, forged, wrong salt, extra keys, inactive user, scope lost between mint and fetch, plugin disabled between mint and fetch, maintenance on, HR-only user minting a non-HR kind, employee minting a team kind, HBPR minting HR/payroll kinds, `system:true` over HTTP, system ticket for a non-system kind, system payroll ticket for a draft run, renderer down → 503, busy → 503 + `Retry-After`, timeout → 504, page exception → 502, invalid PDF bytes → 502.

## 3. Inventory: every PDF, before → after

All Django paths are under the core `apps/reports` URLConf; route = React print route under `/export/`.

| # | Surface | Before | Kind / route | Data source (payload builder reuses) | Permission at mint and fetch |
|---|---|---|---|---|---|
| 1 | Admin Dashboard | `DashboardActionsMenu.tsx:49` → `useDashboardPdfExport.ts` → `captureChartsToPdf` | `admin_dashboard` / `/export/admin-dashboard` | `admin_overview`, `admin_trends`, `admin_people` services | `IsAdminUser` |
| 2 | Engagement report | `…/engagement/metrics/export/?file_format=pdf` → `plugins/engagement/pdf_export.py` | `engagement.report` / `/export/engagement-report` | `plugins/engagement/viewsets.py:257` snapshot | same as viewset |
| 3 | Engagement visuals | `EngagementVisualizationPage.tsx:96-117` raster | `engagement.visual` / `/export/engagement-visual` | same | same |
| 4 | TL Scorecard report | `…/scorecard/export/?file_format=pdf` → `plugins/tl_scorecard/pdf_export.py` | `tl_scorecard.report` / `/export/tl-scorecard-report` | `plugins/tl_scorecard/viewsets/scorecard.py:422` | same |
| 5 | TL Scorecard visuals | `TLScorecardVisualizationPage.tsx:124-148` raster | `tl_scorecard.visual` / `/export/tl-scorecard-visual` | same | same |
| 6 | Evidence Pack | `EvidencePackDialog.tsx:253` `window.print()` | `tl_scorecard.evidence` / `/export/tl-scorecard-evidence` | evidence service | HBPR rules, `docs/hbpr-and-scorecard.md` |
| 7 | Performance Year Pack `pdf` **and** `zip` | `plugins/ticket_kpi/year_pack.py:103` → `apps/dashboard/year_pack.py:508 _build_pdf` (also `summary.pdf` in the ZIP, `:843`) | `ticket_kpi.year_pack` / `/export/performance-year` | `_collect_year` data (`apps/dashboard/year_pack.py`) | `test_year_pack_access.py` rules (item 96) |
| 8 | **Payroll run PDF** | `plugins/payroll/viewsets.py:1481` `export_pdf` → `generate_payroll_pdf` | `payroll.run` / `/export/payroll-run` | run + all lines (`_run_summary_metrics`, `_overtime_rows`, `_standby_rows`, `_overtime_block_rows`, `run_branding` in `export_service.py`) | plugin perm + `_allowed_payroll_user_ids(user) is None` (= `_ensure_unrestricted`, `viewsets.py:1439`) + `run.status == 'finalized'` (else 409 at mint) |
| 9 | **Payslip** | `viewsets.py:1511` `payslip?line_id=` → `generate_payslip_pdf` | `payroll.payslip` / `/export/payslip` | one line, same row helpers | plugin perm + finalized + line inside `_scoped_lines(run)` (`viewsets.py:1350`); not found → 404 |
| 10 | **Year Close archives** | `plugins/year_close/services/builder.py:436,482` | `payroll.payslip`, `payroll.run` via system tickets | as 8-9 | system scope: finalized only |
| 11 | Organigrama PDF **and PNG** | `OrganigramaBuilderPage.tsx:428-450` (html2canvas + jsPDF); `viewerHelpers.ts:114 exportCanvasToPng` (html2canvas, used by `OrgChartPage.tsx:20`, builder `:71`) | `organigrama.chart` / `/export/organigrama` (PDF); PNG through Gotenberg `/forms/chromium/screenshot/url` on the same route (`format=png`, `width` from the tree) | live chart / builder chart | live chart scope |
| 12 | **Analytics report** (download + scheduled email) | `plugins/analytics/viewsets.py:622,916` + `scheduled_reports.py:28` → `reports.py:581` stub canvas | `analytics.report` / `/export/analytics-report` | `AnalyticsReportGenerator._build_filtered_data` | plugin `analytics:export` (`viewsets.py:561`); scheduled: system ticket |
| 13 | **Hours Logs** (Overtime, Standby, Leave pages) | `HoursLogExportButtons.tsx` CSV/JSON only | `hours_log.report` / `/export/hours-log` | the page list queryset: overtime `/overtime/logs/` + export action, standby `standbyService.ts:57` export, leave list (`LeavePage.tsx:126` currently client-side) | the list viewset's `get_queryset()` scope (team confidentiality, `test_row_ownership_matrix.py`), `MonthlyLockMixin` irrelevant (read-only) |
| 14 | **HR Reports** | `HRReportsPage.tsx` XLSX only | `hr.report` / `/export/hr-report` | `SummaryReportView`, `InsightsView`, `TopTeamLeadersView` (`apps/reports/viewsets.py:220,1037,1117`) | `CanViewReports` + `HbprBlockedMixin` (HBPR refused) |

Frontend: one `exportService.renderPdf(kind, params)` in `frontend/src/services/exportService.ts` (blob, `timeout: 60000`, file name from `Content-Disposition`, maps 503/504/502 to the toast copy "PDF service is busy or unavailable, try again in a minute"; Excel/CSV untouched). Existing service functions `payrollService.exportRunPdf` / `downloadPayslip` (`payrollService.ts:374-385`), engagement/scorecard `file_format=pdf` and `yearPackService` switch to it; their signatures stay so `PayrollRunDetailPage.tsx:156,162` and `PayrollRunActions.tsx` change only if a loading state needs the longer timeout.

Backward compatibility: the old GET endpoints (`export_pdf`, `payslip`, `file_format=pdf`, `file=pdf`, analytics `format=pdf`) stay as URLs and internally mint a user ticket and render, so `frontend/e2e/role-workflows.spec.ts:613` and any bookmark keep working. They are thin adapters, not a second generator.

Hours Logs params: `{source: "overtime"|"standby"|"leave", date_from, date_to, status?, workspace_ids?, user?}` mirroring the CSV export params (`overtimeService.ts:151`). The payload builder calls a scope function shared with the list viewset; if the scope lives only in `get_queryset()`, extract it unchanged into the app's `services/` first (pure move, pinned by the existing ownership matrix test). Row cap 5 000; above it the mint answers 400 "Narrow the date range" (prevents a 200-page render inside the 45 s budget).

HR Report params: the page filters `{start_date, end_date, italian_tl_ids?, albanian_tl_ids?, workspace_ids?, team_ids?}` (`HRReportsPage.tsx:83-95`). Payload = summary + insights + top leaders + trend, each from the same function its view calls.

## 4. Visual and print design system

### Print shell (core)

- `frontend/src/export/ExportRoute.tsx`, mounted in `AppRoutes.tsx` beside the public routes (`AppRoutes.tsx:135-139`), outside `ProtectedRoute`, `AppShell`, `MaintenanceGate`. Reads route + token, fetches data once (React Query `retry: false`, `staleTime: Infinity`, module-level promise guard).
- Body resolution: core kinds from a core map; plugin kinds through `getPluginComponent(plugin, component)` (`frontend/src/plugins/index.ts:267`, static registry, no authenticated metadata call). Plugin route metadata union (`pluginService.ts:10-16`) stays `"app" | "admin"`.
- `PrintDocument` wraps children in `.print-doc` and `MotionConfig reducedMotion="always"` (every `motion.*` resolves instantly; satisfies the `lib/motion.ts` rule).
- `useReportReady`: waits for `document.fonts.ready`, then for every registered chart (`ReportReadyContext` counter, charts call `register()`/`done()`), then two `requestAnimationFrame`s, then sets `window.__REPORT_READY__ = true`. Data error → `window.__REPORT_ERROR__` + throw, so `failOnConsoleExceptions` turns it into a 502 instead of a printed error page. A 30 s internal watchdog throws if readiness never arrives (Gotenberg would otherwise wait to its own timeout).
- Recharts: `PrintChartContext` (`frontend/src/components/charts/printMode.ts`), read by `components/ui/chart.tsx` and the shared chart wrappers: `isAnimationActive={false}`, fixed pixel `width`/`height`, no `ResponsiveContainer` at print time.

### CSS contract (`frontend/src/export/print.css`, imported only by `ExportRoute`)

- `@page { size: A4; margin: 14mm 12mm 16mm }`; `@page :first { margin-top: 0 }` for a cover band; named page `landscape` for organigrama and wide payroll tables.
- **Dark-mode isolation:** the export route never adds `.dark` to `<html>`, ignores the stored theme preference, sets `color-scheme: light`, and `.print-doc` re-declares the light tokens (`--background`, `--foreground`, `--card`, `--muted`, `--border`, `--primary`, tone tokens) from the same source `src/theme/tokens.test.ts` pins. A vitest asserts `document.documentElement.classList.contains("dark") === false` with `localStorage.theme = "dark"`.
- **Fonts:** Plus Jakarta Sans for text, JetBrains Mono + `font-variant-numeric: tabular-nums` for every figure; both already in `package.json` (`@fontsource-variable/plus-jakarta-sans`, `@fontsource/jetbrains-mono`) and imported by the shell, served from `'self'`. `useReportReady` also checks `document.fonts.check("12px 'Plus Jakarta Sans'")` and the mono equivalent, and throws if false (no silent fallback font).
- `print-color-adjust: exact`. Stripped inside `.print-doc`: `.surface-lift` shadows, `.admin-canvas` glows, `backdrop-filter`, `bg-clip-text`/`text-transparent` (forced to solid tone colour), `drop-shadow`.
- Overflow: `overflow: visible`; tables `width: 100%`, `table-layout: fixed`, numeric columns right-aligned mono, prose wraps; `thead { display: table-header-group }`; `tr, .print-card, figure, .payslip-block { break-inside: avoid }`; `h2 { break-after: avoid }`; `.print-section { break-before: page }`.
- Footer: Gotenberg `footer.html` from a static template in `core/utils/pdf_render.py` (title left, "Page X of Y" right, `pageNumber`/`totalPages`). The template's only variable is the title, HTML-escaped.

### Building blocks

`PrintCover`, `PrintKpiStrip`, `PrintChartFigure`, `PrintTable` (headers from `tableStyles.ts`), `PrintNote`, `PrintMoney` (locale `sq-AL` grouping, 2 decimals, currency from `run_branding`), `PrintSignatureBlock`.

### Layouts

- **Cover/masthead (all):** product wordmark, title, subject (person/team), period, "Generated {date Europe/Tirane} for {viewer}" (system renders: "Generated by year close" / "Scheduled report"), confidentiality line for HBPR/HR/payroll. Role labels via `apps/permissions/display_names.py` (Manager / Line Manager).
- **KPI strip:** 4-up tiles, 8 pt muted label over 22 pt mono value, 3 px tone accent bar (`toneFillClass`), delta in small mono (fixes P0-1).
- **Engagement, TL Scorecard, Evidence Pack, Year Pack, Admin Dashboard, Organigrama:** as rev 1: monotone trends; solid `var(--color-*)` fills so legend swatches render (P0-4); `YAxis width` from the longest label (P0-3); `allowDecimals={false}` on integer axes; EPR Goals left-aligned wrapping (P0-5); year scope = one 12-month trend + one table, not a page per month; Year Pack keeps item 96 (another account's pack drops My Records); organigrama landscape, split per top-level branch when wider than a page.
- **Payroll Run (executive summary):** page 1 company header (`run_branding` name + logo text), period label, run status "Finalized {date} by {finalized_by}", rule set name and version. KPI strip: headcount, gross total, net total, employer cost (from `_run_summary_metrics`). Composition bar (base / overtime / standby / allowances / deductions as share of gross, `_pct`). Table "Totals by team": team, people, gross, OT amount, standby amount, deductions, net, all mono right-aligned, total row bold with top rule. Rule-set validation warnings (today `_validation_warning_flowable`) as a `PrintNote` tone-warning box. Then one payslip per line, each starting on a new page (`.print-section`), same layout as below. Last page: `PrintSignatureBlock` "Prepared by / Approved by" with finalized_by and date, and a line "Figures are the finalized snapshot of run {id}".
- **Individual Payslip:** header band with company name left, "Payslip" + period right; employee block (name, employee code `profile.code`, team, Line Manager, employment type); two-column **Earnings | Deductions** tables (label left, amount mono right, subtotal rows); **Overtime** table from `_overtime_block_rows` (date, clock range `_clock_range`, reference, paid hours, band, rate, amount) and **Standby** table from `_standby_rows`; tax bracket line from `_format_bracket`; a highlighted **Net pay** tile (largest figure on the page, mono, tone success accent); footer note "Generated from finalized payroll run {id}; amounts in {currency}". Fits on one A4 page for ≤ 25 overtime rows; longer tables continue with repeated headers. No values are recomputed in the browser: the payload carries the exact strings/decimals the Excel export uses (`_dec`, `_money`), so the PDF and `generate_payroll_excel` cannot disagree (pinned by `plugins/payroll/tests/test_export_totals.py`).
- **Analytics report:** cover, KPI strip (leave days, OT hours, standby count, records), trend per category, filtered breakdown table. Replaces a 6-line stub, so the scheduled email gains real content.
- **Hours Log:** cover with source (Overtime / Standby / Leave), range and filters; KPI strip (rows, total hours or days, approved, pending); one table with the CSV's columns and order (`/overtime/logs/export/` column list; leave uses the `LeavePage.tsx:127` headers), landscape when > 7 columns; status as tone text, not colour only.
- **HR Report:** cover; KPI strip from summary; trend chart (`trendReport`); insights section; "Top Managers" ranking table; leave list table. Filters printed on the cover so the reader knows the scope.

## 5. Year Close batch rendering (bug-proof design)

Current behaviour (verified): `build_bundle` renders each payslip with `generate_payslip_pdf(line)` (`builder.py:436-445`) and `build_company` each finalized run with `generate_payroll_pdf(run)` (`:482`), keeps bytes in memory, writes `MANIFEST.json` with a sha256 per member computed **once over those exact bytes** (`_manifest_payload`, `:395-411`), writes the ZIP to `.part` and renames (`_write_zip`, `:386-392`). `closer._build_file` (`closer.py:206-218`) then hashes the finished ZIP into `YearSnapshotFile.sha256`; any exception marks only that file `failed`; `ClosedYear` is written only when every file is `ready` (`closer.py:3`, `:301-303`); `close_year --retry` rebuilds only failed files.

Consequence for checksums: hashes are computed over generated bytes once and never compared with a re-render, so Chromium's non-deterministic `/ID` and timestamps are harmless. Rules: never re-render to "verify"; tests assert hashes match the stored bytes, never that two renders are byte-equal. Gotenberg `metadata` pins `Title/Producer/Creator`; `CreationDate` stays real (it is evidence of when the archive was made).

Design:

1. **Function shapes stay.** `plugins/payroll/services/export_service.py` keeps `generate_payslip_pdf(line) -> BytesIO` and `generate_payroll_pdf(run) -> BytesIO` as names and return types, now implemented as `render_system_pdf(kind, params)` calls. Adds `generate_payslip_pdfs(lines) -> dict[int, bytes]` (batch). `builder.py` changes only to call the batch function; `viewsets.py` interactive actions mint user tickets instead.
2. **Readiness pre-check.** `plugins/year_close/services/readiness.py` adds a blocker `pdf_renderer_unavailable` when `payroll_available()` and the year has finalized lines/runs and `renderer_healthy()` is false. The year stays `blocked` (not `failed`), `notify_attention` names the renderer, the scheduler retries next tick. Also re-checked at the start of each bundle so a renderer that dies mid-build fails fast.
3. **Bounded pool.** `generate_payslip_pdfs` uses `concurrent.futures.ThreadPoolExecutor(max_workers=EXPORT_RENDER_CONCURRENCY)` (default 2). Each worker: mint system ticket → render (timeout `PDF_BATCH_RENDER_TIMEOUT_SECONDS`) → validate (§2) → delete ticket. DB access in threads: each worker calls `django.db.close_old_connections()` at the end; ticket mint/delete are single autocommit queries (no shared transaction). Results are collected and **ordered by line id** before entering `files`, so ZIP member order and MANIFEST are stable regardless of completion order.
4. **Retry.** Only `RendererBusy`, `RendererUnavailable`, `RendererTimeout` retry, up to `PDF_RENDER_RETRIES` (2) with backoff 2 s, 8 s (+ jitter), each with a fresh ticket. `RenderFailed` (page error, invalid PDF, wrong marker) never retries: it is a data or code bug.
5. **Fail closed, atomically.** The first non-retryable failure or exhausted retry cancels pending futures (`executor.shutdown(cancel_futures=True)`) and raises `YearCloseRenderError(line_id, reason)`. Because `files` is only written by `_write_zip` after every member exists, no ZIP is produced; `_build_file` marks the file `failed` with the reason; `ClosedYear` is not written. Fix `_write_zip` to delete the `.part` file in a `finally` when writing raises (today a half-written `.part` can be left behind). No partial or unvalidated PDF can reach a checksummed ZIP.
6. **Throughput budget.** 200 payslips × ~2 s at concurrency 2 ≈ 200 s per large bundle; bundles are already per Line Manager, so each is smaller. `close_year` runs in the scheduler/CLI, not gunicorn, so no 120 s limit applies. Phase 0 measures real per-payslip time on 1 CPU and records it here; if a 200-line bundle exceeds 15 min, raise concurrency to 3 only if Gotenberg memory stays < 800 MB.
7. **Company ZIP.** `generate_payroll_pdf(run)` per finalized month, sequential (≤ 12 renders), with the same retry/validation; uses the chunk-and-merge path if the run has > 50 lines (pypdf merge of validated chunks; the merged file is validated again).
8. **Tests** (`plugins/year_close/test_year_close.py`): renderer patched to (a) succeed → ZIP members, MANIFEST hashes equal `sha256(member bytes)`; (b) raise busy twice then succeed → ready, 3 calls; (c) raise `RenderFailed` on line 3 of 5 → file `failed`, no ZIP and no `.part` on disk, `ClosedYear` absent, other bundles still built; (d) `renderer_healthy` false → `blocked` with `pdf_renderer_unavailable`; (e) `--retry` after (c) rebuilds only that file; (f) `YearCloseDressRehearsalTests` stays green with the patched renderer; (g) completion order shuffled → identical MANIFEST `files` keys order.

## 6. Phased roadmap and file touch list

Each phase: TDD (test → fail → implement → pass), own commit set, `test_core_plugin_isolation.py` + the phase's checklist row in §7.

### Phase 0 — Renderer spike (throwaway)
Gotenberg locally against a static `/export/ping` and a 200-payslip mock page. Confirm `waitForExpression`, `pdffonts`, `@page`, footer numbers, `/forms/chromium/screenshot/url` PNG, `metadata`, health JSON shape, queue-full status code (429 vs 503) and per-page timings on 1 CPU. Record numbers here; any failed check → stop and re-decide §1.

### Phase 1 — Core plumbing (backend)
- Create: `core/utils/export_token.py`, `core/utils/pdf_render.py`, tests `core/utils/test_export_token.py`, `core/utils/test_pdf_render.py` (multipart body, error mapping, validation, health), `apps/reports/export_registry.py`, `apps/reports/export_views.py` (`ExportPdfView`, `ExportDataView`, `ExportPngView`), `apps/reports/test_export_render.py` (all §2 negatives), migration `apps/reports/migrations/00xx_exportrenderticket.py`.
- Edit: `apps/reports/models.py`, `apps/reports/urls.py`, `config/settings.py` + `settings_production.py`, system check for `EXPORT_RENDER_CONCURRENCY`, `apps/users/services/user_deletion.py`, `core/plugins/scheduler.py` (`prune_export_tickets`), `docker-compose.yml`, `.env.example`, runbook, `frontend/docker/nginx.conf.template`.
- Gate: `py -3.14 manage.py check`; `makemigrations --check`; `migrate` + `showmigrations reports` has no `[ ]`; `py -3.14 manage.py test core.utils.test_export_token core.utils.test_pdf_render apps.reports.test_export_render`; ruff on changed files.

### Phase 2 — Print shell (frontend)
- Create: `frontend/src/export/` (`ExportRoute.tsx`, `PrintDocument.tsx`, `useReportReady.ts`, `print.css`, `components/Print*.tsx`), `frontend/src/components/charts/printMode.ts`, `frontend/src/services/exportService.ts`, tests beside each.
- Edit: `AppRoutes.tsx` (public `/export/:route`), `components/ui/chart.tsx` + shared chart wrappers.
- Gate: `cd frontend; npx vitest run src/export src/components/charts src/services/exportService; npx eslint src/export; npx tsc --noEmit`; `node scripts/table-header-audit.mjs`; `node scripts/surface-audit.mjs`; `node scripts/control-audit.mjs`.

### Phase 3 — Engagement + TL Scorecard (rows 2-6)
- Create: `plugins/engagement/export_kinds.py`, `plugins/tl_scorecard/export_kinds.py`, tests (row ownership: employee/TL/Manager/HBPR/HR); print bodies under `frontend/src/plugins/{engagement,tl_scorecard}/export/`; register in `frontend/src/plugins/index.ts`.
- Edit: `plugins/engagement/viewsets.py:257`, `plugins/tl_scorecard/viewsets/scorecard.py:422` (adapters), services, visualization pages, `EvidencePackDialog.tsx`, `AgingBucketChart.tsx`.
- Gate: plugin tests, `apps/reports/test_export_integrity.py`, vitest/eslint on touched paths, Playwright `frontend/e2e/pdf-export.spec.ts` (first cases).

### Phase 4 — Payroll run + payslip (rows 8-9)
- Create: `plugins/payroll/export_kinds.py` (`payroll.run`, `payroll.payslip`, `system_allowed=True`, payload builders over the existing row helpers), `plugins/payroll/tests/test_export_kinds.py` (scoped `manage` user refused run, allowed own-team payslip, other-team payslip 404, draft run 409, HR/staff allowed, HBPR refused, system ticket finalized-only), `frontend/src/plugins/payroll/export/PayrollRunPrint.tsx`, `PayslipPrint.tsx`.
- Edit: `plugins/payroll/services/export_service.py` (PDF functions → render calls, ReportLab helpers `_payslip_styles` … `_build_cover_flowables` deleted, Excel untouched), `plugins/payroll/viewsets.py:1481-1550` (adapters keep `_ensure_unrestricted`, finalized check, `_scoped_lines`; the line-scope logic of `_scoped_lines` moves unchanged into a module function `scoped_lines(user, run)` the payload builder also calls, `_log_audit` actions `payroll_export_pdf` / `payroll_payslip_pdf`), `payrollService.ts:374-385`.
- Gate: `plugins/payroll/tests/test_export_totals.py` (PDF payload totals = Excel totals = source rows), payroll suite, `frontend/e2e/role-workflows.spec.ts` payslip case, Playwright click on Run detail → Export PDF and a row's Payslip as admin and as a scoped Line Manager.

### Phase 5 — Year Close batch (row 10)
- Edit: `plugins/payroll/services/export_service.py` (`generate_payslip_pdfs`), `plugins/year_close/services/builder.py` (batch call, `.part` cleanup), `plugins/year_close/services/readiness.py` (renderer blocker), `plugins/year_close/test_year_close.py` (§5 cases a-g), runbook Year-start checklist.
- Gate: `plugins/year_close/test_year_close.py` incl. `YearCloseDressRehearsalTests`, `plugins/payroll/tests/test_year_2027_simulation.py`, one real `close_year` on the e2e DB with the container running (then `reopen_year`), `unzip -t` + MANIFEST hash check on the output.

### Phase 6 — Performance Year Pack (row 7, `pdf` and `zip`)
- Create: `plugins/ticket_kpi/export_kinds.py`, test, `frontend/src/plugins/ticket_kpi/export/YearPackPrint.tsx`.
- Edit: `apps/dashboard/year_pack.py` (`build_year_pack` takes an injected `render_pdf` callable from the plugin, so core does not import the plugin; `_build_pdf` and every ReportLab import deleted; zip writes the rendered `summary.pdf`), `plugins/ticket_kpi/year_pack.py:103`, `yearPackService.ts` (timeout 60 s), `plugins/ticket_kpi/test_year_pack.py` (drop `reportlab` `stringWidth`/`mm` assertions at `:692,911,937`; assert via pypdf text + payload instead).
- Gate: `test_year_pack_access.py`, `test_year_pack.py`, text diff old vs new on the e2e DB (same sections and totals) before the delete commit.

### Phase 7 — Admin Dashboard, Organigrama PDF + PNG, Analytics (rows 1, 11, 12)
- Create: `apps/dashboard/export_kinds.py`, `frontend/src/export/bodies/AdminDashboardPrint.tsx`, `plugins/organigrama/export_kinds.py`, `OrganigramaPrint.tsx`, `plugins/analytics/export_kinds.py` (`system_allowed=True`), `AnalyticsReportPrint.tsx`, tests.
- Edit: `useDashboardPdfExport.ts`, `DashboardActionsMenu.tsx` (+ its test), `OrganigramaBuilderPage.tsx:428-450`, `viewerHelpers.ts:114` (`exportCanvasToPng` → `exportService.renderPng`), `OrgChartPage.tsx`, `plugins/analytics/reports.py` (`generate_pdf_report` → render call; returns bytes or raises, never the `b"PDF generation requires…"` text body), `plugins/analytics/viewsets.py:622,916`, `plugins/analytics/scheduled_reports.py:_render` (system ticket; failure leaves `next_run_at` unchanged).
- Gate: dashboard/organigrama/analytics tests, scheduled-report test with renderer down (not sent, retried), Playwright clicks.

### Phase 8 — Hours Logs + HR Reports (rows 13-14)
- Create: `apps/reports/export_kinds.py` (`hours_log.report`, `hr.report`; core apps, no plugin), any scope extraction in `apps/overtime|standby|leave_management/services/` (pure move), tests (employee sees own rows only, TL team only, HR company, HBPR refused for `hr.report`, 5 001 rows → 400), `frontend/src/export/bodies/HoursLogPrint.tsx`, `HrReportPrint.tsx`.
- Edit: `HoursLogExportButtons.tsx` (third item "PDF" in both `responsive` and `menu` variants, new required prop `pdfParams`), `OvertimePage.tsx:272`, `StandbyPage.tsx:372`, `LeavePage.tsx:148`, `HRReportsPage.tsx` (export dialog gains "PDF report" beside XLSX), `docs/workflow-invariants.md` item 87(v) list of exports.
- Gate: `test_row_ownership_matrix.py`, `apps/reports/test_export_integrity.py` (PDF payload totals = CSV/XLSX totals = source rows, boundary leave via `leave_days_in_window`), `test_balance_reconciliation.py`, Playwright as employee, Line Manager, HR.

### Phase 9 — Legacy removal and docs
- Delete: `core/utils/pdf_report.py`, `core/utils/test_pdf_report.py`, `plugins/engagement/pdf_export.py`, `plugins/tl_scorecard/pdf_export.py`, ReportLab code left in `plugins/payroll/services/export_service.py` (incl. `_check_reportlab_available`), `frontend/src/components/visualization/pdfExport.ts` + test, the `data-chart-section` comment in `ChartSection.tsx:21` (attribute kept only if still used).
- `plugins/tl_scorecard/test_epr_goal_import.py:7-8` builds fixture PDFs with ReportLab for the pypdf importer: before removal, generate those PDFs once and commit them as `plugins/tl_scorecard/test_fixtures/*.pdf` (or build them with `pypdf` `PdfWriter` + a raw content stream); the importer tests must stay green unchanged in their assertions.
- Dependencies: remove `reportlab==5.0.1` (`requirements.txt:19`); `npm uninstall html2canvas-pro jspdf svg2pdf.js` (`frontend/package.json:47,48,57`); remove them from `optimizeDeps.include` in `vite.config.ts` if listed; rebuild the production image to confirm no import error (`plugins.E001`).
- Proof of removal: the grep in §0.3 returns nothing; `trace find_usages` / `fallow` report no consumer.
- Docs: `docs/workflow-invariants.md` new item "Browser-rendered PDFs" (ticket rules, system tickets, ready flag, no fallback, batch rules, validation, dark-mode isolation); `CLAUDE.md` Task Router row `export ticket, print route, __REPORT_READY__, Gotenberg, payslip PDF, year close render`; runbook; `AGENTS.md` log.
- Final full pass once: `py -3.14 manage.py makemigrations --check`; `py -3.14 manage.py test`; ruff on changed files; `cd frontend; npx tsc --noEmit; npx vitest run; npx eslint src; npm run build`; fresh `db.e2e.sqlite3` → `migrate` → `prepare_e2e_db` → `npx playwright test e2e/pdf-export.spec.ts e2e/role-workflows.spec.ts` with the container running; manual click-through of every PDF button (14 rows), each PDF opened page by page.

## 7. Bug-proofing checklist (per phase; a phase is not done until its row is true)

| Item | Rule | Proven by | Phases |
|---|---|---|---|
| Concurrency | Interactive: one render per request, Gotenberg queue is the global limiter. Batch: `EXPORT_RENDER_CONCURRENCY` (default 2, max 4, system check) ≤ queue − 2 | settings check test; §5 tests | 1, 5, 7 |
| Renderer 503/busy/timeout | Typed errors → 503 + `Retry-After` / 504 / 502; batch retries busy/unavailable/timeout only | `test_pdf_render.py`, `test_export_render.py`, §5 (b)(c) | 1 + every kind |
| Ticket single-use + cleanup | Conditional `update` = 1; `finally` delete; `prune_export_tickets`; `HOUSEKEEPING_MODELS` entry; system tickets in-process only | negatives in §2; user-delete test | 1, 4, 5, 7 |
| Plugin isolation | Kinds registered by plugins; core never imports `plugins.*`; year pack takes an injected renderer | `test_core_plugin_isolation.py` | all |
| Dark-mode isolation | No `.dark`, light tokens pinned in `.print-doc`, `color-scheme: light` | vitest with `localStorage.theme="dark"`; Playwright PDF rendered while the user's theme is dark, sample pixel of page background is white | 2 + every body |
| Font loading | `document.fonts.ready` + `fonts.check` for both families, throw if missing | `useReportReady.test.ts`; `pdffonts` in Playwright | 2 + every body |
| Chart animation off | `PrintChartContext` → `isAnimationActive={false}`, fixed size; `MotionConfig reducedMotion="always"` | vitest renders each chart in print mode and asserts no animation props; PDF shows full bars (no half-drawn frame) | 2, 3, 6, 7, 8 |
| PDF validity | `%PDF-`, `%%EOF`, pypdf opens, ≥ 1 page, expected marker | `test_pdf_render.py`; §5 (c) | 1, 4, 5 |
| Atomic archive | ZIP written only with all members; `.part` removed on error; `ClosedYear` only when all ready | §5 (c)(e) | 5 |
| Checksums | Hash once over generated bytes; no re-render comparisons | §5 (a)(g) | 5 |
| Figures parity | PDF payload totals = JSON/Excel/CSV = source rows | `test_export_integrity.py`, `test_export_totals.py` | 3, 4, 6, 7, 8 |
| Confidentiality | Payload built with live user scope; HBPR/HR rules; employee self-only | `test_row_ownership_matrix.py` + kind tests | 3, 4, 6, 7, 8 |
| Visual verification | Playwright `pdf-export.spec.ts`: click each button as the relevant roles, assert download, page count, `pdffonts`, key text, and a PNG capture of page 1 per kind compared to the committed baseline | Playwright run on fresh e2e DB | 3-8 |
| Frontend gate | Buttons clicked in a real browser on dummy data, not only rendered (CLAUDE.md, 2026-11-16 incident) | manual click-through recorded in the PR | 3-9 |

## 8. Owner decisions

- **D1 (resolved 2026-12-09):** payroll, payslips and Year Close archives move to Gotenberg.
- **D2 (resolved 2026-12-09):** Hours Logs and HR Reports get PDFs in this overhaul.
- **D3 (open, recommendation: accept):** Gotenberg is a required service. If it is down, PDF downloads return 503, Year Close stays `blocked` until it is back, and scheduled PDF reports are retried next tick. Excel/CSV keep working.
- **D4 (open, recommendation: accept):** Organigrama PNG export moves to Gotenberg's screenshot route, because removing `html2canvas-pro` (owner ruling) otherwise removes PNG export.
- **D5 (open, recommendation: accept):** Year Close archives built after this change contain Chromium payslips; archives already closed keep their ReportLab PDFs untouched (no rebuild of closed years).

## 9. Risks

- Chromium cannot reach Vite on Windows dev without `host.docker.internal`; documented in Phase 0.
- A 200-line payroll run in one interactive request may approach 45 s; Phase 0 measures, chunk-and-merge is the planned answer, not a longer gunicorn timeout.
- Year Close now depends on the SPA build being deployed and reachable by the renderer: a broken frontend deploy blocks the close (readiness blocker makes it visible, `--retry` recovers).
- New persisted state (ticket table): pruning job and `HOUSEKEEPING_MODELS` entry are required before merge.
- `pypdf` becomes load-bearing for validation and merge; its version is pinned in `requirements.txt:21`.
