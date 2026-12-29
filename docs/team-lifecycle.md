# Team lifecycle and metric durability

Source of truth for how a team is retired, what survives it, and when a month's metrics stop
changing. Rules also summarised in `docs/workflow-invariants.md` item 36. Plan and decision log:
`.devin/plans/plan-9588553cf8e6c2e9.md` (local). Written 2026-10-27.

## 1. Retire by archive, delete only when nothing depends on it

A team is retired by **archiving** it, the same idea as a Client (`docs/workflow-invariants.md` item 30).

| Step | What happens | Code |
|---|---|---|
| Archive `POST users/teams/{id}/archive/` (admin) | Writes `TeamMembershipHistory` for every member, removes the memberships, sets `is_active=False`, `archived_at`, `archived_by`, audits. Records of those members are untouched. `team_leader` is kept. | `apps/users/services/team_lifecycle.py` |
| Unarchive `POST .../unarchive/` | Reactivates. The reviewed `{"restore_user_ids": [...]}` selection re-adds only active accounts whose latest membership history row belongs to the current archive. Memberships keep their saved join date. A former primary is restored only if the profile has no current primary. Invalid selections return 400. An archived parent blocks restoration with 409. | same |
| Lifecycle `GET .../lifecycle/` | Counts, blockers (incl. `unarchive_blockers`), `restore_candidates` (+`restore_candidates_available`), `workspace_sharing` (calendar group, workspace id, public flag, allowed-user count), last activity, purge date for the dialog. | same |
| Delete `DELETE users/teams/{id}/` | `409 {detail, blockers, counts, cascade_counts}` unless allowed (below). An archived team also waits out the same **365-day restore window** as a purge (`archive_retention_blockers`, fail-closed on a missing `archived_at`). Never a 500. | `TeamViewSet.destroy` |
| Purge | `purge_team(team, request)` requires **365 days** since archive and since the last team activity, the same retained-dependency checks as direct delete (`protected_record_counts`), and a closed archive year (`ClosedYear`). When the year-close plugin is disabled, the archive year must have ended. `manage.py purge_archived_teams [--dry-run]` reports skipped teams and their blockers and also handles expired detached workspaces. | `team_lifecycle.purge_team` |

**Archive is refused (409 `blockers`) when:** the team has active sub-teams (`parent_team` drives
Manager-to-Line Manager inheritance), a member would be left with no other active team and no
`italian_tl`/`albanian_tl` while having a pending leave/overtime/standby request, or the team leader has an
open HBPR assignment.

An unused active team can be deleted if it has no retained dependents. A used team must first be
archived. Direct deletion, scheduled purge and Site Backup's `delete_missing` refuse to remove
archived teams until 365 days after `archived_at`. A missing archive date blocks deletion.
Direct deletion and scheduled purge also check for every child team, workspace holidays,
engagement metrics with `team_size > 0`, retained evidence and CASCADE dependents such as
Control Room scopes. Labeled membership history can survive as detached rows.

**Archived teams** are hidden from the default team list (`?is_active=false` shows only archived, `all` both),
from `list_for_reports`, `root_teams` and the parent-team picker. They reject new members on every entry
point: `UserProfileSerializer.validate_teams`, `create_user_with_profile`, `update_user_profile`,
`update_user` (both `teams` and legacy `team`), `bulk_update`, and the users importer. Name and code stay
reserved (both are unique) until the team is purged.

**An archived team keeps its leader but confers no TL status:** `UserProfile.is_team_leader` and
`get_calendar_member_ids()` only count `led_teams` with `is_active=True`, while internal TL scope
(`get_team_member_ids()`) is link-only since 2026-11-10 (section 3). A leader of one archived and
one active team stays a TL.

## 2. What survives a team delete

All of these become `SET_NULL` with a stored label, so history stays readable:

- `TLApprovalMetric` (`team_name`, `team_code`) and `AnalyticsMetric` (`team_name`): a row whose team is gone
  is history only, never stale and never recomputed. Serializers show the live name while the team exists,
  the stored label after. A `pre_delete(Team)` receiver in each app refreshes the labels at delete time (so
  a rename after the snapshot is not lost); core never imports a plugin. Copy this pattern for any new model.
- `ApprovalPeriodCloseMember` (`source_team_name`, `source_team_code`).
- `TeamMembershipHistory` (team, user, remover all `SET_NULL`; `team_name`, `team_code`, `username` copied).
- The team's `CalendarWorkspace` is **never deleted with the team**. It is detached (`team` NULL,
  `detached_at` stamped) with its holidays and user preferences.
  `apps/dashboard/services/workspace_retention.purge_detached_workspaces()` removes one only after 365 days,
  with **no** holiday rows (soft-deleted ones count) and no active `UserCalendarPreference`. Re-creating the
  team with the same code reattaches the workspace and clears `detached_at`. Workspaces of an archived team
  are closed to non-staff (even an explicitly allowed user or a calendar-group peer), and so are detached
  workspaces, public or shared (`get_accessible_for_user` excludes `detached_at`, not "team is NULL": company
  calendars have no team); staff still see them, `?detached=true` lists the orphans.

## 3. Membership changes

Every writer goes through `apps/users/services/team_membership.change_user_teams` (user form, bulk edit,
create, importer, `_assign_team_to_profile`):

- It diffs **sets**, so leaving team A never touches team B, its calendar access or TL scope.
- It writes `TeamMembershipHistory` for removed teams and an audit row per add/remove
  (`model_name='team'`, `operation` `member_add` / `member_remove`, `extra_data` has `user_id`, `username`).
- Nothing changed means nothing written. Overtime, standby, leave and KPI records are never touched.
- `italian_tl` / `albanian_tl` are the **only** source of `get_team_member_ids()` (link-only since 2026-11-10,
  workflow-invariants item 64): team membership never grants a leader internal data, so removing a user from a
  team does not remove their TL and adding one grants nothing. `tl_link_followup` returns `warnings` (shape
  `{code:'tl_link_remains', field, user_id, leader_username, member_id, member_username, teams, message}`) and
  `removed_team_leaders` for links that still point at a leader of a removed team. Send
  `unassign_removed_tl: true` (update_user, bulk_update) to clear exactly those links in the same save
  (audited as `tl_link_cleared`). A leader who still leads a team the user keeps, or whom another member of a
  kept team points at, is never flagged or cleared. The user's own link is not evidence of leadership.

## 4. Metrics freeze

HR reports that filter by team use current membership even for historical date ranges.
Archiving or restoring a member can change which rows appear under a team filter for
an earlier period. Membership history supports the restore review.

Month M's engagement and scorecard metrics are provisional until **00:00 on `METRICS_FREEZE_DAY` (default 10)
of M+1, Europe/Tirane** (`core/utils/metrics_freeze.py`), then immutable. Why the 10th: OT/standby work dates
can be created until 00:00 on the 2nd of M+1 (`work_date_cutoff`) and approvals are exempt from the monthly
lock, so the approval queue needs days to settle. The freeze covers **metrics only**; record locks, payroll
finalize and the closed-year lock are unchanged. A decision made after the freeze never reaches the metric
(accepted).

**A row is final iff it was computed at or after the freeze moment** (`is_frozen(month, computed_at)`).
A row computed earlier gets exactly one last recompute, then stops.

- **Engagement** (`plugins/engagement/services.py` `stale_snapshot_ids`): never-computed or old-shape rows are
  always stale; past the freeze a row is stale only if not final; before the freeze the live checks apply
  (deadline passed, member set changed, member record touched). Reads do the final recompute lazily.
  `manage.py finalize_frozen_metrics [--dry-run]` does it in bulk: run it **once at deploy** and optionally
  from cron. `recompute_tl_metrics` skips final rows unless `--include-frozen`. Serializer exposes `frozen`.
  `leader_team_pairs` / `candidate_leader_ids` ignore archived teams (no empty monthly rows).
- **Scorecard** (`plugins/tl_scorecard`): `ScorecardMonthSnapshot(leader, month)` stores only the
  month-bound blocks (`team_size`, `leave`, `overtime`, `meetings`), unmasked (HBPR masking is applied on the
  returned copy). Year-to-date and current-state blocks stay live. Snapshots are written **by the scheduler
  job `freeze_scorecard_months` (hourly) or `manage.py freeze_scorecard_months [--month]`, never on read**, because a
  snapshot first computed months later would reflect today's membership. A snapshot written before the
  freeze moment is not trusted. `build_scorecard`, `scorecard_trend` and the exports all go through the same
  `snapshot_blocks`, so they agree; the payload carries `frozen`. Months before this shipped have no true
  snapshot: they are computed live, and a command backfill reflects **today's** membership.
- Governance records (PIPs, EPR, meetings, evidence) are decisions, not metrics, and stay live.

## 5. Operations

| Job | Command | When |
|---|---|---|
| Final recompute of engagement snapshots | `finalize_frozen_metrics` | once after deploying the freeze; optional daily cron |
| Scorecard month freeze | scheduler job `freeze_scorecard_months` (needs the `scheduler` service) | hourly, no-op once the latest frozen month is done |
| Archived team + detached workspace purge | `purge_archived_teams [--dry-run]` | monthly cron; opt-in, never at boot (workflow-invariants item 17); skips any team with blockers |

After pulling, apply pending migrations and confirm `showmigrations` has no `[ ]`.
The Client migration `overtime.0012_client_archive_restore` uses `updated_at` for legacy
archive dates. Archived clients created before snapshots require manual assignments
after restore.

## 6. Frontend

- **Teams page** (`/admin/teams`): a Status chip row (Active / Archived / All, default Active) over one dataset
  loaded with `?is_active=all`; row actions Edit, Archive, Delete for active teams and Edit, Restore, Data for
  archived ones; an "Archived" badge in the name column. Archive opens `ArchiveTeamDialog` (live member count and
  the server's archive blockers; confirm disabled while any exist). **Data** and **Restore** both open
  `TeamLifecycleDialog` (members, archived on, purge-eligible date, last activity, records kept, what a delete
  would detach, delete blockers, the reviewed member-restore checklist with joined date / primary-team flags,
  the workspace-sharing summary, `unarchive_blockers`, and a delete that needs the typed team code). Restore
  sends only the ticked `restore_user_ids`; an empty selection restores the team alone. Archive follows the row
  to the Archived view and Restore back to Active, like Clients. A 409 on delete or archive shows the server's
  `blockers` in a toast.
  Mutations invalidate `["admin","teams"]`, `["admin","calendar-groups"]`, `["admin","users"]`,
  `["admin","profiles"]` (the Users page rows) and `["admin","user-stats"]`. A 409 on Restore (parent team still
  archived) shows the server's `blockers` too. Client archive invalidates `["admin","profiles"]` for the same reason.
- **Users**: the edit dialog shows "Also clear the Manager/Line Manager link..." only when a team was removed and a
  TL link is set; the bulk drawer has the same checkbox under Teams. Both send `unassign_removed_tl`. After a save
  that left a link, a warning toast carries the server's `warnings[].message`.
- **Frozen**: engagement summary and scorecard subtitles end with " · Frozen" when the month is final
  (`summary.frozen`, `scorecard.frozen`). Calendar workspace options of a deleted/archived team are labelled
  "(team deleted)" / "(team archived)". A dedicated unlinked-workspace page does not exist: use
  `GET calendar-workspaces/?detached=true`.
- Types: `Team.is_active/archived_at/archived_by`, `TeamLifecycle`, `TeamLinkWarning`, `CalendarWorkspace.team_is_active/detached_at`.

## 7. Known gaps and open work

- Several `Team.objects` call sites still see archived teams on purpose or by omission: Control Room scope
  validation and dashboards (`plugins/control_room`; assigning a scope to an archived team is harmless and
  existing scopes must stay editable), `ticket_kpi`, `notifications/signals`, the `teams` and
  `control_room_access` importers. Counts that say "active teams" (admin overview, trends, dashboard widget,
  analytics) now use `Team.objects.active()`.
- Closed 2026-10-28: the admin period-close TL list, the Control Room company-wide coverage rows and the
  organigrama Line Manager employee lookup now ignore archived teams (they showed phantom TLs / empty teams).
  `UserRole.team` is `SET_NULL` but nothing reads it for scope, so a delete cannot widen a role.
- **Deactivating a team leader** changes nothing else (so reactivating restores it all): `Team.team_leader` and
  members' TL links stay. The Users importer adds a row warning naming the active teams they lead and the
  members still linked to them (`user_deactivation.deactivation_warnings`), Django admin shows the same lines as
  warning messages on save (`LeaderAwareUserAdmin`, 2026-10-31), and notification recipients skip
  inactive users. The `update_user` API action cannot deactivate. Revoking a TL *role* is a different path: it is
  refused while members still point at the user, and the admin UI answers with `TlRevokeBlockedDialog`.
- **Leader moves, Ticket KPI (2026-11-11):** moving a member to another Manager or Line Manager needs no repair. KPI data stays with the member and every read is scoped by the member's current links, so the old leader loses the view and the new one gains it immediately (`docs/workflow-invariants.md` item 69, `plugins/ticket_kpi/test_team_moves.py`).
- **Checked 2026-10-31, harmless by construction:** the notification recipient lookup and the Ticket KPI
  team export both resolve members through `Team.members`, which an archive empties, so an archived team's

  leader reaches nobody through them. They still read archived rows; add `is_active=True` only if a path appears
  that does not go through membership.
- **Data check** (`/admin/data-check`, `GET users/teams/orphans/`): people in no active team, active teams without
  an active leader or without active members, active clients with no active assignee (deactivation keeps the FK and
  the membership, so a deactivated person fills no slot). Read-only; see `workflow-invariants.md` item 44.
- Delete stays staff-level (`IsAdminUser`), not superuser-only. No payroll blocker (payroll has no team link).
- Two pre-existing `CONTROL-HEIGHT` control-audit warnings in `plugins/organigrama/components/CustomChartViewer.tsx`
  are not from this work.

## 8. Relationship map and checklist for anything new that touches a team

Generated 2026-10-28 from `Team._meta.related_objects`; regenerate it after adding a relation
(`py -3.14 manage.py shell`, loop `Team._meta.related_objects`, print `field.on_delete`).

| Points at Team | On team delete | On archive | Rule |
|---|---|---|---|
| `users.TeamMembership` / `UserProfile.teams` (M2M) | CASCADE | removed, history written | only `team_membership.change_user_teams` writes it |
| `users.TeamMembershipHistory.team` | SET_NULL + copied label | kept | history is never deleted |
| `users.Team.parent_team` | SET_NULL | blocked while active sub-teams; a child cannot be restored under an archived parent | hierarchy drives TL inheritance |
| `dashboard.CalendarWorkspace.team` | SET_NULL, `detached_at` stamped | closed to non-staff | detached is hidden from non-staff too |
| `analytics.AnalyticsMetric`, `engagement.TLApprovalMetric`, `users.ApprovalPeriodCloseMember` | SET_NULL + copied label | kept as history | a row without a team is never recomputed |
| `tl_scorecard.Meeting`, `tl_scorecard.EngagementSurveyResponse` | SET_NULL, **no label** | kept | so a delete is **refused** while any exist (`KEPT_EVIDENCE` in `team_lifecycle.py`); give a new SET_NULL relation a label or add it there |
| `permissions.UserRole.team` | SET_NULL | kept | nothing reads it for scope, so a delete cannot widen a role |
| `control_room.ControlRoomTeamScope.team` | CASCADE | kept (existing scopes stay editable) | counted as a delete blocker |
| `Team.team_leader` (User) | n/a | kept, confers no TL status | new leaders must be active users; a leader who left may stay on edit |

**Money and clients.** Payroll has no foreign key to `Team` or `Client` (checked 2026-10-28): a payroll run
reads overtime logs, and `PayrollRunEntry` freezes what was paid, so archiving or deleting a team or client cannot
change a payslip. Client relations: `OvertimeLog.client` PROTECT (a client with overtime can never be deleted),
`StandbyLog`, `KPIEvidence`, `TicketImportBatch`, `ExportProfile` M2M (blocked by a `pre_delete(Client)` guard),
`onboarding.Folder/Document` CASCADE (blocked until purged first), `onboarding.ClientExport` SET_NULL,
`UserProfile.clients` (archive unassigns, history of work stays on the records). Archive is the normal retirement.

**Before shipping a feature, plugin or role (PM, etc.) that references a team, answer all of these in the PR:**

1. **Relation:** what is `on_delete`? Prefer `SET_NULL` plus copied `*_name`/`*_code` labels and a `pre_delete(Team)` receiver in the owning app (core never imports a plugin). Add the row to the table above.
2. **Archived:** does every list, picker, count, scope and "who can see" query use `Team.objects.active()` or `is_active=True`? Does an archived team confer nothing (no TL status, no new members, no visibility)?
3. **NULL join trap:** `.exclude(team__is_active=False)` keeps rows whose team is NULL. If a row can outlive its team, exclude it explicitly (as `detached_at` does) and test the detached case.
4. **Scope:** a new role resolves who it covers through `UserProfile.get_team_member_ids()` only, never by filtering teams in the ORM. A role that leads or manages a team follows the TL rules for archived teams.
5. **Hierarchy:** archive, restore and re-parent keep the tree valid (no active team under an archived parent, no cycles).
6. **Membership:** every write goes through `change_user_teams`; an archived team rejects new members at every entry point (form, bulk, importer, create).
7. **Frozen data:** history, metrics and closed years never change because a team was archived or deleted.
8. **Frontend:** the page invalidates every query key that lists the affected rows (Users page = `["admin","profiles"]`, `["admin","user-stats"]`), shows the server's `blockers` on a 409, and has a way to restore.
9. **Tests:** archive, restore, delete and "detached/archived is invisible to a non-staff user" each have a test. `apps/users/tests_app/test_team_lifecycle.py` and `apps/dashboard/tests/test_workspace_retention.py` are the templates.

### Section 8 answers for the Project Manager role (2026-11-24, `docs/workflow-invariants.md` item 103)
The PM role references **users, not teams**: `PmLineManagerAssignment` pairs a PM with a Line Manager
(both `PROTECT`, dated). 1. No `Team` relation, nothing to add to the table above. 2-3. No team join,
so archived teams and NULL joins do not apply. 4. **Deliberate exception:** a PM does not resolve scope
through `get_team_member_ids()` (that would make it a leader of members); it resolves its Line Managers
and their scoped members, by dated pairing, through `apps/users/services/pm_scope.py` only (the old R6 ban on member
data is superseded, item 103). 5-6. No team
hierarchy or membership writes; a pairing gives no right to edit them. 7. Pairings are dated, so frozen months and history keep the pairs of
their day. 8. `/admin/pm-assignments` invalidates `["admin","pm-assignments"]`, shows the server's 400
text, ends or cancels instead of deleting history. 9. Tests: `apps/users/tests_app/test_pm_*.py`,
`apps/permissions/test_pm_revocation_guard.py`, `plugins/organigrama/tests/test_pm_node.py`.

## 9. Tests

`apps/users/tests_app/test_team_durability.py`, `test_team_lifecycle.py`, `test_team_membership.py`,
`apps/users/tests_app/test_team_purge_command.py`, `plugins/year_close/test_archived_team.py`,
`apps/dashboard/tests/test_workspace_retention.py`, `plugins/engagement/test_freeze.py`,
`plugins/tl_scorecard/test_freeze.py`, `core/utils/test_metrics_freeze.py`,
`core/services/test_related_records.py`.
Frontend: `TeamLifecycleDialog.test.tsx`, `UserEditFormDialog.test.tsx`, `UserBulkCommandDrawer.test.tsx`,
`useTeamsPageUI.test.ts`, `useUsersPage.test.ts`; end to end `frontend/e2e/team-archive-lifecycle.spec.ts`
(owns a probe team and member; run with the runbook in the e2e memory/README: `prepare_e2e_db` first).

## Moving a member to another Manager or Line Manager: what stays, what follows (2026-11-11)

A move is one write (`italian_tl`/`albanian_tl` on the member's profile). It never deletes, re-owners or copies a row. After it, each kind of data behaves by its own scope rule, and that rule is the contract: do not "fix" a move by bulk-updating `flagged_by`/`organizer`/`tl`/`leader`, by copying rows, or by adding a cascade on the link.

| Data | Keyed by | After the move |
|---|---|---|
| Ticket KPI documents, import batches, monthly KPIs | the member | follow the **current** link: the old leader loses the view, the new one gains it. No month freeze, so a past month's team totals shift for both leaders (`plugins/ticket_kpi/test_team_moves.py`) |
| Idle flags, absences, PIPs, promotion nominations, meetings, review deliveries | the **author** leader (`flagged_by`, `tl`, `nominated_by`, `organizer`, `leader`) | stay with the author; the new leader does not inherit them; the author can still resolve their own open flag (`plugins/tl_scorecard/test_leader_moves.py`) |
| EPR cycles, goals, stage records | the employee, scoped by the viewer's current team | follow the employee to the new leader; the previous leader keeps no view of them. Stage records keep `recorded_by` (PROTECT) |
| HBPR governance evidence | the Line Manager's HBPR assignment | stays with that assignment; a successor never receives it (`docs/hbpr-and-scorecard.md`) |
| Scorecard month numbers | leader and month | live while provisional, then `ScorecardMonthSnapshot` is final after the freeze (day 10 of M+1); a move mid-month shifts that month's provisional numbers to the new leader, frozen months never change |
| Engagement `TLApprovalMetric` | leader, team, month | same freeze rule; frozen rows are immutable, the old leader's history stays |
| Overtime and standby rows (owner rule, 2026-11-13) | the row's owner: the leader who **decided** it, else the employee's **current** leader | a decided row stays with its approver after a move; a pending row follows the new leader; team queues and the scorecard turnaround use this owner, so no row is listed twice (`apps/users/services/leader_ownership.py`, `apps/overtime/test_lm_reassignment_scope.py`) |

Overtime and standby (owner rule, item 82 of `docs/workflow-invariants.md`): a decided row stays with the leader who decided it, and every other row follows the current leader. Engagement and year-close assign each row to one team of its owner, so the same row is never counted twice. Leave, payroll and user-level bundle files still follow the current link.

Known operational gap, by design today: an **open** item authored by the old leader (idle flag, PIP, absence) is not visible to the new leader and the old leader can no longer open new ones for that member. Hand it over (resolve or recreate) when you move someone; a handover feature is not built.
