# TL Engagement Metrics (tracked source of truth)

Plugin: `plugins/engagement`. Pages: `/engagement/metrics`, `/engagement/visualize`.
Keep this file in sync with `.devin/context/PLUGINS/09-engagement.md` and the
`CLAUDE.md` engagement entry when the rules change.

## What it measures

How quickly and reliably a team leader (TL) decides the leave, overtime and
standby requests of the people they manage. It does not measure how much work
staff submit.

## Scope

- A TL sees every active team that contains at least one active user they manage. A
  managed user is one linked through the `italian_tl`/`albanian_tl` field
  (`Team.team_leader` and shared `TeamMembership` are calendar-only and grant no
  engagement scope).
- A TL linked to only a subset (e.g., 1 member) of a multi-member team sees that
  team scoped strictly to their own linked member(s), never teammates under
  another TL.
- A person in several teams counts in each team (overtime is billed per team).
- Managed users with no team are excluded. Deactivated users are excluded.
  The TL's own requests are excluded: a leader never scores their own
  decision, and a Line Manager's self-approved leave stays out too.
- Staff/admin see every TL. Each TL sees only their own rows. HBPR has no access.

## Deadlines (Albania local time, end of day)

Local time is the business timezone, `GlobalSettings.business_timezone`
(Admin > Global Settings), default IANA `Europe/Tirane` (the current canonical
name for Albania; `Europe/Tirana` is no longer in tzdata). Read it through
`core.utils.timezone_local.business_tz()`. Months already computed are not
recalculated when the zone changes.

Working day = Monday to Friday, not a public holiday.

| Request | Deadline |
|---|---|
| Leave | End of the same working day it was submitted. Submitted on a weekend or holiday: end of the next working day. |
| Overtime | End of the 2nd working day after the submission date. |
| Standby | End of the 5th working day after the submission date. |

Public holidays are the global holidays plus holidays of calendars the TL has
active (`UserCalendarPreference.is_active`). Deadlines do not pause during the
TL's own vacation.

Resubmission (2026-10-30): when an owner edits an approved leave, overtime or
standby record it goes back to `pending` and `submitted_at` is reset to now, so
the deadline restarts. Without the reset the record kept its original
`submitted_at`, came back already past its deadline and was counted as a breach
against the TL. Editing a record that is still pending does not touch
`submitted_at`. Pinned by `apps/overtime/test_sim_adversarial.py`.

## Judgement per request

- Decided (approved or rejected) on or before the deadline: on time.
- Decided after the deadline: breach.
- Still pending after the deadline: breach, immediately, without anyone
  touching the record.
- Pending before the deadline: not judged yet.
- Soft-deleted requests are ignored.

Each snapshot stores `judgeable`, `on_time`, `breaches`, `pending_past_deadline`
per request type. It also stores `next_deadline_at`: the earliest deadline among
pending requests not yet due. When that time passes, the snapshot is stale and
is recomputed on the next read.

## Score (0-100)

| Component | Weight | Definition |
|---|---|---|
| Within deadline (`score_speed`) | 40% | on time / judgeable across leave, overtime and standby |
| Approval rate (`score_approval_rate`) | 20% | approved / decided |
| Responsiveness (`score_responsiveness`) | 20% | Median share of the deadline window used to decide. Full credit within the first 25% of the window, falling linearly to 0 at the deadline. Weighted by decided count per type. |
| Consistency (`score_consistency`) | 20% | 1 - (stdev / mean) of the window fractions, computed within each request type (types with at least 2 decisions) and weighted by decided count. Pooling the types was wrong: their windows differ (same day, 2 and 5 working days), so uniform 2-hour decisions scored about 17% (fixed 2026-11-26). |

Components without data are dropped and the rest renormalised.

**Late month closure (-15 points).** After the month cutoff (day 2 of the next month, moved to the next working day) a leader whose scope the system had to close, or who closed it after the cutoff, loses 15 points from the composite (`late_closure_penalty`, `closure_on_time`; floor 0; a score with no data stays empty). Either the Line Manager or the Manager closing on time covers the scope. Superusers and inactive users are never expected to be closed. Shown on the team breakdown next to the score.

## Evidence (shown, not scored)

- Decisions made while the TL was on their own approved leave.
- Decisions made on public holidays.

## Freshness

The scheduler service is not used for this (it only runs plugin-declared jobs). A snapshot is recomputed on read when any of these hold:
it was never computed, its metrics lack the SLA fields (any snapshot written
before 2026-10-08, so the migration heals itself), a pending deadline has passed,
team membership changed, or a domain row changed after `computed_at`. The response reports
`refreshed_on_read`. A TL's first read of a new month creates that month's
snapshots for every team pair; this is not counted as a refresh.

Backfill after a rule change: `python manage.py recompute_tl_metrics --all-months`.

## Verification

    py -3.14 manage.py test plugins.engagement
    py -3.14 manage.py makemigrations --check
    py -3.14 -m ruff check plugins/engagement
    cd frontend; npx vitest run src/plugins/engagement
    cd frontend; npx tsc -b --noEmit

## Scope and query cost (2026-10-08, review pass 3)

- One scope definition: `services._managed_map`. It resolves scope for many
  leaders in a fixed number of queries, ignores soft-deleted memberships, and
  excludes the leader and deactivated users. `team_member_ids`, `leader_team_pairs`
  and staleness all use it. Do not add a second definition (the old
  `UserProfile.get_team_member_ids()` path was dropped for this reason).
- Freshness is batched: `services.stale_snapshot_ids` checks a whole page of rows
  with one query per request type. Staff team-breakdown queries are constant:
  53 queries with 3 TLs and 197 with 12 before the fix; equal after it. Guarded by
  `StaffReadScalingTests`.
- Deactivated TLs are hidden from every read surface (`_base_queryset` filters
  `leader__is_active`). Their snapshots stop being refreshed, so showing them
  would present numbers that silently age.

## Performance (2026-10-08, pass 4)

Measured on the SQLite test database with 10 TLs, 40 staff and 1,440 requests
for the current month. Production runs on other hardware and a larger dataset,
so re-measure there before relying on the timings. Query counts are exact.

| Path | Before | After |
|---|---|---|
| Warm staff team-breakdown | 22 queries | 21 |
| Warm staff summary / trend | 22 | 21 |
| Warm TL summary / trend | 25 | 25 |
| Warm TL export, month scope | 35 | 25 |
| Cold: create every missing snapshot (10 pairs) | 242 | 241 |
| Cold: one TL pair | 21 | 21 |

Other changes:
- Candidate leaders are one SQL query on `User` (team leaders, FK targets, legacy
  flags, active TL role assignments). It no longer loads every profile per staff
  read, so the cost does not grow with the headcount in Python.
- Freshness scans only requests submitted in the snapshots' months
  (`submitted_at` is indexed), not each member's full history.
- Month export fetches and refreshes the trend window once, not twice.

Pass 5 (2026-10-08, plan `.devin/plans/plan-engagement-read-path-2026-10-08.md`):
- One scope per request: `services.ReadScope` is created once per request by the
  viewset and passed to every scope and freshness function. Warm TL summary 25 → 20,
  warm staff team-breakdown 21 → 16.
- Dashboard endpoint: `GET /api/plugins/engagement/metrics/dashboard/?month=`
  returns `{summary, trend, team_breakdown}`, each identical to its own endpoint.
  Measured 75 queries for the three requests versus 24 in one. The frontend does
  NOT use it: the user reverted the hook to three requests on 2026-10-08, so the
  page still makes three requests and pays the 75-query cost. The endpoint is
  kept for a future switch.
- Snapshot creation pre-warms team membership for all pairs, so its membership
  reads no longer grow with the team count.

Remaining cost, accepted:
- Every read computes scope twice (once to create missing snapshots, once for the
  freshness check). About 6 of the 21–25 queries. A per-request memo would remove
  it; not done because it couples the two functions.
- Each read still makes about 16–20 queries, which is the scope, the freshness check
  and the data. Scope is computed once per request now.
- Timings are noisy on SQLite (roughly 20–50 ms per read). Query counts are the
  stable signal.

## PDF export (2026-10-11)

`GET /api/plugins/engagement/metrics/export/?month=YYYY-MM-DD&scope=month|year&file_format=xlsx|pdf`.
`xlsx` is the default; an unknown `scope` or `file_format` is a 400. `scope=month`
covers the selected month, with the six-month trend window ending there. `scope=year`
covers the calendar year of `month`. The PDF and the XLSX read the same rows: headline
figures come from `aggregate_rows` and the monthly trend from `monthly_rollup`
(`plugins/engagement/services.py`), so the two files cannot disagree. The PDF names the
single leader in scope, or "All team leaders in scope" when there are several. The
filename is `engagement_<scope>_<username>_<period>.<ext>`. The engagement metrics page's
Export menu offers Excel and PDF for this month and for the full year.

## Metrics guide (2026-10-30)

The metrics page explains itself: a "Metrics guide" button in the header, and a
"What counts as a breach?" button on the overdue banner, open one dialog with the
four score parts and weights (within deadline 40%, approval rate 20%,
responsiveness 20%, consistency 20%), the deadlines above, what a breach is
(decided after the deadline, or still pending past it; deciding a pending request
ends its pending count but a late decision stays late), time to approve (TTA),
the aging buckets and the evidence-only signals. The weights are duplicated in
`frontend/src/plugins/engagement/components/scoreParts.ts`; keep it equal to
`COMPONENT_WEIGHTS` in `services.py`.

## Known limits (accepted, not fixed)

- Team totals sum across teams, so a person in two teams is counted twice in
  Team Size. This follows the per-team billing rule.
- When all active linked members of a team move away from a leader (or are
  deactivated/promoted), unfrozen snapshots for that (leader, team) are pruned
  immediately (`plugins/engagement/signals.py`, `_refresh`, and
  `recompute_tl_metrics`), and zero-size rows are never served. Frozen past
  snapshots (`team_size > 0`) remain as immutable KPI history and record
  `manager_changed_at` (shown as `Changed manager · <date>` in the team
  breakdown table; cleared if a member is later assigned back, and never
  stamped when the team itself was archived).
- Snapshot staleness compares `sorted(member_ids)` as well as `team_size`, so
  a 1-for-1 member swap triggers recomputation immediately.
- `candidate_leader_ids` scans every `UserProfile` once per staff read to find
  leaders (FK targets, TL roles, `role_codes`). A single query, but linear in the
  user count. If that grows, move the role-code check into SQL.
- A rejected request with a null `approved_at` is excluded from scoring, since
  it is neither decided nor pending. All reject paths set `approved_at`
  (`core/mixins/permissions.py` `perform_reject`); legacy rows created outside the
  API could still have it null.

**Leader moves (2026-11-11):** `TLApprovalMetric` rows belong to (leader, team, month) and are never rewritten by a move; provisional months recompute from the current links, frozen months are final. See `docs/team-lifecycle.md` ("Moving a member...").

**Overtime and standby by owner (2026-11-13, item 82).** For overtime and standby, a row is counted for the leader who owns it (the decider for a decided row, else the current leader) and for one of that leader's teams (`owned_row_ids_by_team`, `owner_team_id`). Leave is still counted per team members. A decision therefore stays with its approver after a move, and the same decision is never counted in two teams of one leader. A leader whose team has moved away still sees the team row while they have submitters (`_base_queryset`).

Line Manager meetings (1-on-1, squad, Manager) do not feed the engagement score; they count in the scorecard only (`docs/lm-meetings.md`).

## Visual export redesign (2026-11-25)

- **PDF:** rendered in the browser from a React print route and Gotenberg (`docs/workflow-invariants.md` item 101, `apps/reports/export_registry.py`); the former ReportLab builder `plugins/engagement/pdf_export.py` was removed.
- **Excel (`plugins/engagement/excel_export.py`):** All 4 sheets (`Summary`, `Trend`, `Approval Aging`, `Monthly Volume`) apply A4 landscape print setup and `freeze_panes`. `Trend` adds a numeric `MoM Change` column (`num_format: "+0.0;-0.0;0.0"`, zero Excel formula cells) and two linear (`smooth: False`, `show_blanks_as("gap")`) charts (Combo Score+Avg TTA and 4 sub-score drivers). `Approval Aging` uses stacked columns with `#,##0;;""` to suppress zero labels plus `Total` and `Share %` columns. `Monthly Volume` adds a stacked status chart (`Undecided` + `Submitted`) with dashed `Submitted` line.
- **Visualization UI & Client PDF (`EngagementMetricsPage.tsx`, `EngagementVisualizationPage.tsx`, `TTATrendChart.tsx`, `ScoreCompositionTrendChart.tsx`, `AgingBucketChart.tsx`, `TeamComparisonChart.tsx`, `ChartSection.tsx`, `pdfExport.ts`):** Replaced broken `url(#...)` bar fills with solid color tokens so legend swatches render properly; switched bounded `%`/score splines to `type="linear"` with labeled `80`/`50` `ReferenceLine`s; rendered a transparent placeholder + `"No data"` label on `null` team scores instead of mapping to `0`; closed the Export Report popover on click; tagged the gradient hero score with `data-pdf-solid-text="true"` and stripped `.dark` in `applyPrintStyles` without overriding `src/index.css` `--chart-*` palette tokens; added `pdfSpan="half"` 2-column visual PDF packing.

## Project Manager view (2026-12-22)

`GET /api/plugins/engagement/pm/sla/` (`pm_sla.py`, `viewsets_pm.py`) gives a Project Manager a rolling 30-day view of their paired Line Managers and of their own leave decisions. It is read-only, uses `PluginEnabledMixin` alone (a PM holds no engagement grant) and stores nothing.

- Line Managers use the same deadlines as the score above. Overtime and standby follow the owner rule, so a decision stays counted for the Line Manager who made it after the employee moves (a count only, no identity); leave has none. A pending request past its deadline counts whatever its age, so `waiting` always equals the workspace queue.
- The PM's own leave decisions have 3 working days (`SLA_WORKING_DAYS['pm_leave']`, owner ruling 2026-12-22). Only decisions the PM made count; a self-approved leave is not the PM's decision. The deadline skips the holidays of the PM's own calendars.
- No judged request gives `null`, never 100%. Pinned by `test_pm_sla.py`.
