# HBPR and scorecard review log (archived 2026-12-29)

Moved unchanged from `docs/hbpr-and-scorecard.md` section "Review log". Dated review evidence, not current instructions. Current rules: `docs/hbpr-and-scorecard.md` and `docs/lm-meetings.md`.

## Review log

- **2026-10-02, phases 1–5 (backend):** attendee rows of a one-on-one leaked to an HBPR;
  scorecard exposed the one-on-one compliance %; an HBPR export included the
  predecessor's evidence; staff could author evidence; notifications fired only on
  creation. All fixed test-first (`HbprOneOnOneLeakTests`, `EvidenceStaffReadOnlyTests`,
  `EvidenceExportTenureTests`, `test_tl_scorecard_notifications_coverage.py`).
  Deliberate deviation: no `hbpr_policy.py` module (policy lives in each viewset's
  `hbpr_exclude` + serializer redaction; every new related viewset must repeat it).
- **2026-10-02, phases 6–10 (frontend/E2E/docs):** admin page uses native date inputs and
  local dates; notification preference saves merge only the saved row (no stale-response
  clobbering); E2E gained the one-on-one "every door" test and the staff-cannot-author
  test; the lifecycle test skips with a reseed instruction instead of corrupting the
  fixture. `Signal.receivers` unpack in `plugins/notifications/test_push.py` made
  Django 5/6 agnostic; OpenAPI type hints added to the assignment serializer.

- **2026-10-02, hardening pass (branch `refactor/hbpr-hardening`):** fail-closed
  declarative scoping + route-walking invariant test; `viewsets.py` (803 lines) split
  into a package; 35 duplicated staff-bypass checks -> 1; seven per-save `SELECT`
  trackers -> zero (`TrackedFieldsMixin`); server-side paged `hbpr/records/` and evidence
  (previously every page of 7 resources was fetched and filtered in the browser); HBPR
  revocation guard extracted from `update_user`; **entrypoint now reconciles plugin
  permissions** (a fresh/upgraded DB could previously keep HBPR un-denied on
  Skills/Ticket KPI until a plugin was enabled); `CLAUDE.md` HBPR/scorecard bullets
  trimmed (42 KB -> 34 KB); future-date validator uses the app calendar day
  (`timezone.localdate()`), not the host's.

- **2026-10-03, follow-up review (PRs #2–#6):** paged records now break date ties on pk
  and reject an out-of-range `?offset=` (400, not 500); the EPR-stage notification finds
  the covering HBPR through shared-team membership, not only the direct FK
  (`hbpr_user_ids_covering`); the Records tab counts an open absence in working days like
  the backend SLA; `services_hbpr` uses the app day helper.

- **2026-10-03, admin Users/HBPR UX (PRs #11–#13) + review follow-ups:** the Users page role
  tabs are now Employees (default) | Manager | Line Manager | HBPR | HR | CR Admin (CR
  gated on the control_room plugin) — no All/No TL tab. `Employees` means "no elevated
  **role**" (no Manager/Line Manager, HR, HBPR or CR admin) and deliberately still lists Django
  staff/superusers and users who only lead a `Team` row: neither holds an elevated role and
  no other tab can classify them, so excluding them would make them unreachable
  (`viewsets._apply_role_filter`, pinned by
  `test_role_filter_employee_includes_team_leader_without_role`). The HBPR user form hides
  team/tech/TL controls and the TL/CR switches, warns which hidden roles will be revoked,
  and omits hidden assignment keys so stored values survive while the `roles` array drops
  incompatible roles (shared `buildRolePayload`); the bulk drawer mirrors this and gained a
  tri-state `is_hbpr` toggle. `bulk_update` accepts `is_hbpr` behind a batched
  `find_blocked_hbpr_revocations_bulk` pre-check inside the transaction. `/admin/hbpr-assignments`
  uses the shared `DataTable` (sort/search/pagination, effective from/to columns), and
  `DataTable.searchColumn` accepts a path array so a search matches either person. Follow-up
  fixes after review: the single-user HBPR refusal returns the canonical `blocked_revocations`
  key with dialog-shaped entries (`user_id`/`username`/`dependents: []`/`assignment_count`),
  so the edit form opens the same `TlRevokeBlockedDialog` as bulk; `update_user` translates
  `_sync_roles`' unseeded-role `ValueError` into a 400 like `create_user`; and
  `bulk_update`'s in-loop `TechAssignmentError` return calls `transaction.set_rollback(True)`
  so a mid-batch failure writes nothing (the old `return` committed earlier profiles' writes).

- **2026-10-04, HBPR dashboard 403s + assignment archive UX:** `useDashboardData`
  fired the two leave queries (`getRequests`, `getUserBalanceSummary`) gated only
  on `!!userId` while overtime/standby already used `selectedDashboard !==
"hbpr"` — an HBPR-only viewer got console 403s from `HbprBlockedMixin` (the
  denial itself is correct). All self-service queries now share
  `canLoadSelfService`. `/admin/hbpr-assignments` gained Active/Archive tabs
  (split on `is_current` ≡ `unfinished_q`), an Evidence column, and a 6-month
  retention purge for ended **evidence-free** rows
  (`hbpr_assignments.purge_ended_assignments` + `purge_hbpr_archive` command in
  the entrypoint + lazy sweep in `HbprAssignmentViewSet.list`); the PROTECTed
  evidence FK is honoured by filtering, never weakened. Latent bug fixed
  alongside: the admin serializer's `last_meeting_on`/`evidence_count` were never
  annotated (Status showed "Not started" for every open row) — the viewset now
  annotates them, guarded on `plugins.tl_scorecard` being installed.

- **2026-10-04, TL records detail + note capture:** the TL Records tab was a flat table
  whose only preview was one truncated `focus` line, so the notes the models already
  store were effectively invisible. Added `RecordDetailDialog` (read-only, privacy
  chips per block), the idle-flag weekly log UI over the pre-existing
  `idle-status-updates/` endpoint (`LogIdleStatusUpdateDialog`, also reachable from the
  row menu), and closed the capture gaps that made some fields unreachable: review
  deliveries could not store `notes`/`reference_url` at all (the dialog never sent
  them), and meetings / idle flags / absences had no `reference_url` field while PIPs
  had no `shared_notes` field. TypeScript types gained the fields the API already
  returned (`attendees`, `status_updates`, `reference_url`, `recorded_at`,
  `shared_notes`) as **optional**, so existing test fixtures stay valid. Zero backend
  change — every field was already serialized and writable. Backend authorization,
  HBPR redaction and the `_OwnerOnlyNotesMixin` redaction are untouched.

- **2026-10-04, EPR evidence parity + year-end pack:** `EPRCycle` was the only
  record type without evidence fields — a stage completed with one bare PATCH
  click, so the "100% timely EPR" KPI measured clicks, not reviews. Now
  `EPRStageRecord` (unique per cycle+stage) carries the required summary,
  `reference_url`, `recorded_by` and a per-stage `shared_with_employee` flag;
  `complete_stage` writes timestamp+evidence atomically and `*_completed_at`
  is read-only on PATCH (the `addressed_on` rule). My Records returns
  `stage_summaries` for shared rows only; the HBPR embed on `EPRCycleSerializer`
  shows existence metadata, never content. `year-end-pack` packages
  held-vs-expected cadence + both EPR participations per assignment+year —
  its `?year=` had to bypass the viewset's `reporting_year` row filter or it
  dropped every `NULL`-year cadence meeting (`_scoped_queryset` split out for
  it). `epr_metrics` gained `stages_completed`/`stages_with_evidence` so
  pre-change bare completions stay visible. Frontend: `CompleteEprStageDialog`,
  inline stage evidence in `EPRSection`, `EvidencePackDialog` on the
  partnership section, shared summaries in `EprReview`.

- **2026-10-04, audit of the last 21 commits (PRs #9–#25):** two defects in the records
  search/CSV work (#24), fixed test-first. (1) `?q=` matched the private `notes` column, so an HBPR
  could probe a TL's hidden notes by hit/miss — reproduced for idle/absence/PIP/promotion/meeting
  before the fix; `private_search_fields` now restricts `notes` to the owner (staff: all).
  (2) CSV cells were written verbatim, so free text such as `=HYPERLINK(...)` ran as a formula in
  Excel; the server and client writers now prefix `'`. (3) record lists ran one query per meeting attendee / idle update (`attendees__user`,
  `status_updates__recorded_by` now prefetched), which the 2000-row CSV multiplied. Cleared on inspection: `is_current` vs
  `unfinished_q` (both UTC), `reference_url` rendering (`rel=noopener`, `URLField`). Open, not
  changed: the assignment-archive purge deletes on a GET (documented, no audit entry);
  `role_codes__icontains='hr'` in the Users role filters is substring-based.

- **2026-10-05, scorecard tabs + KPI-coverage removal:** `/tl-scorecard` gained a
  third, URL-backed **Evidence** tab (`?tab=evidence`) that owns
  `HbprPartnershipSection` + `EvidenceExportSection`; every page query is now
  `enabled`-gated on its tab (records/evidence no longer fire scorecard/EPR/
  partnership fetches). The static `KPI_COVERAGE` catalog was removed end to
  end — `kpi-coverage` action, `KpiCoverageEntrySerializer`, `KpiCoveragePanel`,
  `KpiCoverageEntry`/`KpiStatus`, `getKpiCoverage`, and the "KPI Coverage"
  workbook sheet — because it shipped developer-facing build status ("Phase 3 /
  planned / needs HR taxonomy") inside what is supposed to be an evidence
  artifact; the workbook is now Summary + Governance + HBPR evidence. The
  hardcoded `Last synced: Just now` header text was removed (it was literal
  fiction). The engagement plugin's `sidebar-nav` slot now declares
  `section: "leadership"` — without a `section` a slot item falls into the
  generic "Plugins" bucket, which is where the engagement link sat.

- **2026-10-06, HBPR dashboard removed:**
  the `hbpr-dashboard` injection slot + `HbprDashboardPage` widget are deleted —
  `/hbpr` (the management workspace) IS the HBPR home. `DashboardPage` redirects
  `isHBPROnly` → `/hbpr` guarded on the `/hbpr` route being registered (an
  unconditional Navigate would loop through the catch-all when the plugin is
  off); `LoginPage` sends HBPR-only logins there (after the CR checks — an
  HBPR+CR user keeps the CR home); `HbprRestrictedRoute` and the nav's core
  "Dashboard" item point at/hide it accordingly. `"hbpr"` survives as a
  `DashboardType` member only as a routing token: it is never pushed into
  `availableDashboards`, but `primaryDashboard = "hbpr"` for HBPR-only feeds
  the redirect and keeps `useDashboardData`'s `!== "hbpr"` self-service fetch
  guard working (their overtime/standby/leave must never be requested — the
  API refuses via `HbprBlockedMixin`).

- **2026-10-06, Line Manager is not scored by a Manager; "Evidence" → "Partnership log":** every
  record write/read and scorecard metric used `get_team_member_ids()`, which includes an
  Line Manager who sits in a Manager's team (direct `italian_tl` FK or shared team), so
  a Manager could open PIPs, EPR cycles, flags and nominations on them and count them in team
  metrics. All of it now goes through `plugins/tl_scorecard/scope.scoreable_member_ids()`
  (team ids minus `albanian_tl` role holders; since 2026-10-30 also Managers, since 2026-11-24
  also Project Managers, item 93); a Line Manager is governed only through the HBPR
  partnership. The `My records` sidebar link is hidden for Line Managers (they are never a subject
  of those records). User-facing copy no longer says "evidence" for the HBPR↔Line Manager surface:
  tab/section = **Partnership log**, entries = _log entries_, the year-end deliverable =
  **Year-end summary**, workbook sheet = "HBPR partnership log". Code identifiers, API
  routes and `?view=evidence` deep links are unchanged on purpose. Pinned by
  `test_al_tl_not_scoreable.py`.

- **2026-10-06, audit follow-ups:** the pulse-survey `team-average` withholds the average
  (`average_score: null`, count still returned) below `MIN_SURVEY_RESPONSES = 3` — with one
  respondent the "aggregate" is that person's score; `period` must be `YYYY-MM`. The trend
  computes the month-independent metrics (`idle`, `seniority`, `absences`, `pip`,
  `escalation_count`) once via `_current_state_metrics` instead of per month. **Accepted,
  not changed:** (1) the TL Records tab loads every kind client-side because the side-tab
  counts and the completion summary need all of them — the real fix is a server-side
  counts endpoint plus per-kind paging (`hbpr/records/` is the model); revisit when a TL
  holds thousands of rows. (2) `?tab=evidence` / `?view=evidence` URL values stay: they are
  baked into stored notification links, and the visible wording is "Squad Meeting".
  (3) HBPR scope (~3 queries per assigned TL per request) is correct and per-request
  memoised; batching it touches the security boundary for a gain that only shows with
  dozens of assignments.

**Assignment dates (2026-10-03).** `effective_to` is the **last day in effect**, not a
switch. An assignment covers a day `d` when `effective_from <= d` and (`effective_to` is
null or `>= d`) — one definition, `in_effect_q()` / `unfinished_q()` in
`apps/users/services/hbpr_assignments.py`, used by scope, notifications, role-revocation
and user-deletion guards, the admin `current` filter and `is_current`. So a future end date
keeps access until that day, and `reassign` with a future `effective_from` hands over
without a gap (old ends the day before). The DB unique constraint and `end`/`reassign`
targeting still key on `effective_to IS NULL` (one _unended_ row per Line Manager). Notifications
still fire when the end date is set, not on the day it passes (no scheduler job watches that date).

**Accepted, not changed:** the assignment model and `/admin/hbpr-assignments` live in
core (`apps/users`) while evidence lives in the plugin (moving a deployed model is the
riskiest option for no user-visible gain); `UserViewSet.bulk_update` (complexity 37) and
`update_user` (25) remain large; repo-wide ESLint/Prettier baseline.
