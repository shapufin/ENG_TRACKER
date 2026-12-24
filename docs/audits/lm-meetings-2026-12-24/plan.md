# LM meetings refactor plan (2026-12-24, rulings applied)

**Goal:** three clear meeting families, live one-page templates, safe minutes, no change to old records or frozen figures. Rules live in `report.md`; this file only orders the work.
**Paths:** `TS/` = `plugins/tl_scorecard/`, `FE/` = `frontend/src/plugins/tl_scorecard/`, `C/` = `FE/components/`.
**By:** `H` Haiku 5.5 (mechanical), `L` Sonnet low, `S` senior model (privacy or figures), `O` owner.

**Rules for every step**
1. Read this row and the `report.md` section it names. Write the check, see it fail, change only the listed files, run that check, record evidence in `checks.md`.
2. A test that must change is named in `report.md` section h. Any other test that turns red is a bug in the step, not in the test. Stop after 3 failed attempts and hand back.
3. **Click** = do it in the browser on dummy data, light and dark, desktop and 390 px phone, no console error. A screenshot alone is not a pass.
4. Never store, log or send confidential text. Never add a dependency.
5. Steps run in number order unless "After" says otherwise. One step, one writer.
6. One PR per phase. Every phase must be safe to deploy alone: old meeting forms keep working until 5.6.

## Phase 0: safety on today's screens

| Step | Do | Files | Check | By |
| - | - | - | - | - |
| 0.1 | Count in production: attendee rows by role, attendee rows with notes, future-dated meetings, `tl_sync` rows whose other side is not a Manager, 1:1s with a PM note, 1:1s shared. Blocks only 5.7 | `progress.md` | Six numbers written down, read-only queries | O |
| 0.2 | Remove `notes` from the meetings server CSV only. JSON and other record types stay as they are | `TS/viewsets/records.py`, `TS/csv_export.py` | `test_record_csv.py`: marker in `notes` absent for LM and staff; other columns unchanged | L |
| 0.3 | "Focus" column of the browser CSV never falls back to `notes`; the on-screen table is unchanged | `C/records/recordKinds.tsx`, `recordsCsv.ts` | `recordsCsv.test.ts` marker test. Click: download Records CSV as LM | H |
| 0.4 | Being an attendee no longer opens `notes` or `reference_url`: LM and staff only | `TS/serializers.py` (`MeetingSerializer.to_representation`) | `test_tl_scorecard_actions.py`: HBPR attendee gets blanks | L |
| 0.5 | Remove the `meeting-attendees/` route, viewset and `notes` action; drop `notes` from the nested attendee output. **No migration, no column drop** | `TS/urls.py`, `viewsets/__init__.py`, `viewsets/records.py`, `serializers.py`, `C/records/recordDetails.tsx`, `FE/types/tlScorecard.ts`, `frontend/e2e/hbpr-governance.spec.ts` | Route is 404 for LM, HBPR and staff. Click: open a meeting record | L |
| 0.6 | API refuses `occurred_on` after `business_today()` on create, and on edit only when the date changes, so old future rows can still be edited | `TS/serializers.py` | `test_tl_scorecard_events.py` with `pin_clock` | L |
| 0.7 | "Log" fills in the due date only when it is today or earlier, else today; date field has a maximum | `C/team/TeamTab.tsx`, `C/team/meetingPlanMeta.ts`, `C/LogMeetingDialog.tsx` | `OneOnOnePlans.test.tsx`. Click: log from an upcoming 1:1 | L |
| 0.8 | Docs: attendee row of the reader table, CSV rule, future-date rule | `docs/hbpr-and-scorecard.md`, `docs/workflow-invariants.md` item 91 | `check_agent_docs.mjs` passes | H |

## Phase 1: 1:1s reach the PM or HBPR only by an explicit share (Q1)

Works on existing meetings, so no PM loses access without the LM having the button. One PR for the whole phase; 1.5 to 1.9 are never released apart. Rules: report f. Why the rows changed: `review-p0.md` B. Do the rows in number order. Backend tests: `py -3.14 manage.py test plugins.tl_scorecard.<file>`. Fixtures: `HbprScorecardBase` (`test_tl_scorecard_hbpr.py`) for the HBPR, `setUp` of `test_meeting_pm_note.py` for the PM.

| Step | Do | Files | Check | By |
| - | - | - | - | - |
| 1.1 | Pin today's readers in one table test: reader (LM, other LM, employee, HBPR, PM, staff) x type (1:1, squad, Manager) x door (`meetings/` list, detail, `?q=`, CSV; `my-records/`; `hbpr/records/`; `pm/overview/`, `pm/records/`, its search, detail and `export/`). A different marker in each of `notes`, `shared_summary`, `pm_note` | new `TS/test_meeting_visibility.py` | Green on unchanged code (a pin, so it does not fail first) | S |
| 1.2 | `MeetingShare(BaseModel)`: `meeting` CASCADE; `reader` and `shared_by` nullable, SET_NULL; `role` (`project_manager`, `hbpr`); `shared_at`; `stopped_at` nullable. Partial unique (meeting, role) while `stopped_at` is null | `TS/models.py`, migration 0014 (`makemigrations tl_scorecard -n meeting_share`) | In `test_meeting_visibility.py`: second active share for a meeting and role raises `IntegrityError`, allowed once the first is stopped; no rows for old meetings. `plugins.year_close` tests green. Then `migrate` the dev DB | L |
| 1.3 | One rule, as subqueries: `active_share_ids(user_id, role)`, `hbpr_shared_one_on_ones(user)`, and `can_read_shared_one_on_one(user, meeting)` for both roles. All need an active share and `shared_at` set. **PM:** organizer paired and employee in that LM's members (`get_pm_scope(user).member_to_lm_ids`). **HBPR:** `is_hbpr(user)`, organizer in `get_hbpr_scope(user).tl_ids`, employee in **that LM's** entry of `managed_member_ids_bulk(tl_ids, active_only=True)`; not `scope.member_ids`, which mixes all LMs. No staff bypass | new `TS/meeting_access.py` | Table test, both roles: not shared, shared, stopped, pairing ended, successor, employee moved to another LM **of the same reader**, not yet given to the employee, a share for one role does not open it for the other | S |
| 1.4 | On `MeetingViewSet`: `GET {id}/readers/` returns `{project_manager, hbpr}`, each null (nobody paired) or `{name, shared_at}` (`name` = who would get it now; `shared_at` = null unless that person can read it). `POST {id}/share-with/` and `{id}/stop-sharing/`, body `{role}`. PM from `current_pm_id(organizer)`, HBPR from `hbpr_user_ids_for(counterparty, organizer_id)`. In `transaction.atomic()` lock the meeting row, end an active share held by someone else, then create. Stopping works even when nobody is paired any more | `TS/viewsets/records.py` | All three: 403 for staff who are not the organizer (they pass `get_object`, so check `organizer_id` by hand), 404 for HBPR and other LMs, 400 for squad and Manager meetings. Sharing: 400 for an unknown role, nobody paired or no employee; 409 while `shared_at` is empty; repeat gives 200 and still one row. Stop twice gives 200 | L |
| 1.5 | Add `pm_user_id` to `PmScope` (both constructors in `get_pm_scope`). In `_scoped_record_querysets`, AND the 1:1 branch with `Q(pk__in=active_share_ids(scope.pm_user_id, 'project_manager'), shared_at__isnull=False)`. That function feeds list, search, detail, Excel and overview counts, so change nothing else but the module docstring | `apps/users/services/pm_scope.py`, `TS/viewsets_pm.py` | First flip the PM x 1:1 cells of 1.1 and see them fail. Then add shares to the tests named in report h; no other assertion changes. Search for hidden text returns nothing; query counts unchanged | S |
| 1.6 | HBPR read-only `shared-one-on-ones/`: `PluginPermissionMixin` + `ReadOnlyModelViewSet`, `get_queryset()` = `hbpr_shared_one_on_ones(request.user)` so the route walker visits it; 403 unless `is_hbpr`. Own serializer with exactly `id, occurred_on, line_manager_name, employee_name, minutes` (= `shared_summary`). Order `-occurred_on, -id`; no CSV | new `TS/viewsets_shared.py`, `TS/urls.py` | `test_hbpr_invariants.py` green without edits. New, in `test_meeting_visibility.py`: shared row readable with exactly those five keys, 404 by id once stopped, 405 on POST | S |
| 1.7 | Alert the reader when a `MeetingShare` is created, by a `post_save` receiver, **not** the 1.4 action (notifications is an optional plugin). Two types: PM (link `/pm/scorecard?tab=records`) and HBPR (link `/hbpr?view=shared`, group `HBPR_MEETINGS`). Dedupe on the share id. Add both to `ALL_TYPES`, the receiver to `_RECEIVERS`. No name, no text | `TS/notification_types.py`, `TS/signals.py` | `test_tl_scorecard_notifications.py`: one alert, right person; none on repeat, stop or `raw` save; a new one after stop and share again | L |
| 1.8 | 1:1 record, organizer only: who can read it now (from `readers/`), "Share with Project Manager / HBPR", "Stop sharing" in a `ConfirmDialog` that says downloads cannot be recalled. **Fix copy that becomes false for a 1:1:** the summary helper no longer names the PM; the PM note says "Your Project Manager sees this only after you share this 1:1 with them". Squad and Manager copy unchanged | `C/records/RecordDetailDialog.tsx`, `recordDetails.tsx`, `meetingShareCopy.ts`, `C/LogMeetingDialog.tsx`, `FE/services/tlScorecardService.ts`, `FE/types/tlScorecard.ts` | First `meetingShareCopy.test.ts`, `RecordDetailDialog.test.tsx`, `LogMeetingDialog.test.tsx`: new copy; button disabled with the reason; dialog closes in `onSuccess`, stays open with the error on failure. Click: share, see it as PM, stop, gone as PM | L |
| 1.9 | HBPR page: new view `shared` ("Shared 1:1s"), list plus detail. PM records, 1:1 filter empty: "A 1:1 appears here when the Line Manager shares it with you" | `FE/pages/HbprWorkspacePage.tsx`, new `C/hbpr/SharedOneOnOnes.tsx`, `C/hbpr/HbprWorkspaceHeader.tsx`, `FE/services/tlScorecardService.ts`, `frontend/src/pages/pm/PmScorecardRecords.tsx`, `PmRecordDetailDrawer.tsx` | First `HbprWorkspacePage.test.tsx`, `PmScorecardPage.test.tsx`: empty, error, filled. Click as HBPR and PM, before and after sharing, and open both alert links | L |
| 1.10 | Docs that become false: reader table (`pm_note` and 1-on-1 `shared_summary` rows); "`pm_note` is shared by saving it" (not on a 1:1); "Employee one-on-ones: never through any door" (except 1.6); "one-on-ones never notify" (except 1.7); item 103(i) "excludes team meetings" (F18). Release note: PMs stop seeing earlier 1:1s and their PM notes until shared | `docs/hbpr-and-scorecard.md`, `docs/workflow-invariants.md` | `check_agent_docs.mjs` | H |

## Phase 2: data, additive only

| Step | Do | Files | Check | By |
| - | - | - | - | - |
| 2.1 | New `Meeting` columns and one-per-day limits for template rows (report d) | `TS/models.py`, migration 0015 | New `TS/test_meeting_template_models.py`: old row loads with version 0; two old meetings on one day still allowed | L |
| 2.2 | `OneOnOneDetail`, `TeamMeetingDetail`, `MeetingConfidential`; attendee role `project_manager`, `attended` (empty = not recorded), absence reason | same, migration 0016 | Pulse limits; old attendee rows have `attended` empty | L |
| 2.3 | `MeetingActionItem` | same, migration 0017 | Deleting the opening or closing meeting keeps the item | L |
| 2.4 | Year archive: display names and team name on meeting rows; skips on **their own sheet**, outside `leader_records` | `plugins/year_close/services/archive_sets.py` | `leader_records` count equals `live_count`; an archive built before this change can still be purged; confidential marker absent | S |
| 2.5 | Purge removes closed items of the purged year after the meetings; open items stay; items are not counted | `plugins/year_close/services/retention.py` | `test_retention.py` new case; dry run and real run agree | L |
| 2.6 | Prove deletion and backup: no code expected | tests only | User who attended is blocked from deletion with a clear message; erase preview shows counts, no text; `dumpdata`/`loaddata` round trip keeps all new tables and sends no alerts | L |
| 2.7 | Docs: new `docs/lm-meetings.md` with data and deletion rules | that file, `docs/workflow-invariants.md` items 77, 83 | `check_agent_docs.mjs` | H |

## Phase 3: API and figures

| Step | Do | Files | Check | By |
| - | - | - | - | - |
| 3.1 | Section keys, bullet limits, validator | new `TS/meeting_template.py` | Unknown key, wrong type, overlong bullet refused | H |
| 3.2 | `minutes_due_at(start)` (report g, Q4), using `next_working_day` and `business_tz` | new `TS/meeting_deadline.py` | All eight worked examples of report g | L |
| 3.3 | Public minutes builder: employee, squad and partner versions, plus plain text | new `TS/meeting_minutes.py` | Confidential marker and `notes` absent from all; escalation flag only in partner version | S |
| 3.4 | Target checks (F8, F9): active Manager; a squad the LM leads or belongs to. New rows only; staff exempt | `TS/viewsets/records.py`, reuse `_leader_teams` | Old rows still editable; every LM can still log all three types with the old form | L |
| 3.5 | `start` for 1:1 and squad: header, attendance rows, `started_at`, `minutes_due_at` | new `TS/meeting_live.py`, `viewsets/records.py` | Second start, or two at once, returns the same meeting; past start allowed, future refused; leave shows only "Leave"; no alert sent | S |
| 3.6 | Autosave with revision for public fields. Old edit and old `share` body refused (409) on template rows | `TS/meeting_live.py`, `viewsets/records.py`, `serializers.py` | Stale save 409 and nothing changed; no alerts; closed year refused through `is_year_closed` | S |
| 3.7 | Confidential endpoint: author only, own revision | same | 403 for staff, superuser, HBPR, PM, Manager and a new LM; not in Django admin or audit log | S |
| 3.8 | Action items: add, edit, close, reopen; carry-over list | new `TS/meeting_actions.py`, `urls.py` | Open and Ongoing listed once in the next meeting; Closed not; other LM refused | L |
| 3.9 | Discard guard (F12, A6), old rows included | `TS/viewsets/records.py` | 409 once shared, month frozen or year closed; items it closed reopen | L |
| 3.10 | Share minutes from the template: publish copy, plain text to `shared_summary`, `first_shared_at` set once; `summary_open_to_participants` set. Old rows keep the old body | `TS/viewsets/records.py` | Empty minutes refused; share again updates readers, first time never moves | S |
| 3.11 | Alerts: squad members on first share (F11), HBPR on first share of a template squad meeting rather than on start, HBPR for Manager meetings (F4), Manager wording (F17) | `TS/signals.py`, `notification_types.py` | Each allowed reader once; nobody else; 1:1 never alerts the HBPR except through 1.7 | S |
| 3.12 | Squad figures: template rows use attendance and `first_shared_at <= minutes_due_at`; version 0 rows keep today's formula. Same JSON keys | `TS/services.py` | `test_tl_scorecard.py` old case unchanged; month and trend agree; `test_trend_budget` and `test_freeze` unchanged | S |
| 3.13 | Label "Minutes within 24 working-day hours", one tooltip | `C/scorecard/TeamGovernanceSection.tsx`, `FE/pages/TLScorecardVisualizationPage.tsx`, `FE/export/TLScorecardVisualPrint.tsx`, `ScorecardGuideDialog.tsx` | Affected snapshot tests. Click: scorecard, charts, PDF | H |
| 3.14 | Late meeting keeps its weekday (F5, A2): count from the planned weekday nearest to the held date | `core/utils/cadence.py` | `test_cadence.py`: early, late, biweekly, monthly, holiday, skip; the four schedule test files green | S |
| 3.15 | Same rule in the preview (F6) | `frontend/src/types/hbprAssignment.ts`, `HbprCadenceDialog.tsx`, `HbprAssignmentDialog.tsx` | Same cases as 3.14. Click: change a cadence, see the date | L |
| 3.16 | Docs: KPI definition, cadence rule, alerts | `docs/lm-meetings.md`, `docs/line-manager-kpi-measurement.md`, `docs/hbpr-and-scorecard.md`, items 84 and 91; `docs/engagement-metrics.md`: one line saying meetings do not feed engagement | `check_agent_docs.mjs` | H |

## Phase 4: live screens (look and components: report i)

| Step | Do | Files | Check | By |
| - | - | - | - | - |
| 4.1 | Mockup: Meetings tab, 1:1 page, squad page; light, dark, desktop, phone | `mockup.html` here | Owner approval written in `progress.md` | S |
| 4.2 | Types and client calls | new `FE/types/meetings.ts`, `FE/services/meetingsService.ts` | Request-shape test, `tsc` | H |
| 4.3 | Autosave hook (report e) | new `FE/hooks/useMeetingAutosave.ts` | Slow, failed, offline, conflict, reload; confidential text never in browser storage | S |
| 4.4 | Header, save status and deadline chip | new files in `C/meetings/` | All states tested | L |
| 4.5 | Bullet section editor | same | Add, edit, reorder, delete by keyboard | L |
| 4.6 | Action table; cards on phones | same | Add, close, reopen; carried items marked | L |
| 4.7 | 1:1 page, public part, with route, so it can be opened | `C/meetings/OneOnOneMeeting.tsx`, `FE/pages/`, `TS/plugin.py`, `frontend/src/plugins/index.ts` | Click: start, type, reload, text still there; second tab shows the conflict | L |
| 4.8 | Confidential panel and question guide | `C/meetings/ConfidentialPanel.tsx`, `questionGuide.ts` | Odd and even month. Click: leave with unsaved text gives a warning | S |
| 4.9 | Squad page: attendance, rotating topic | `C/meetings/TeamMeeting.tsx` | Switching topic keeps text. Click: mark absent with each reason | L |
| 4.10 | Share, share again, share with PM/HBPR, stop, discard | `C/meetings/MeetingActionsBar.tsx` | Share waits for saves, refused if one failed. Click every button, then check as the reader | L |
| 4.11 | Meetings tab: three views, history, "Start meeting" and "Enter a past meeting". Old "Log meeting" stays | `C/meetings/MeetingsTab.tsx`, `FE/pages/TLScorecardPage.tsx` | Old reminder links still open. Click all three views | L |
| 4.12 | Due list, schedules and skip-all (F15) inside the tab | `C/team/RecurringMeetings.tsx`, `TS/meeting_plans.py`, `C/meetings/` | Click: change each cadence, skip all with a reason | L |
| 4.13 | Docs: screens and autosave | `docs/lm-meetings.md` | `check_agent_docs.mjs` | H |

## Phase 5: minutes and cutover

| Step | Do | Files | Check | By |
| - | - | - | - | - |
| 5.1 | Copy as formatted text, plain-text fallback, from the 3.3 output only | `C/meetings/CopyMinutes.tsx` | Marker test on clipboard. Click: paste into a mail | L |
| 5.2 | PDF export kind, same access rule as reading | `TS/export_kinds.py` | Marker test; reader without access 403, also after "Stop sharing" | S |
| 5.3 | Print page, registered the way the existing scorecard print bodies are (WI 101) | `FE/export/MeetingMinutesPrint.tsx`, plugin registration | Click: open the PDF, long meeting flows to page 2 | L |
| 5.4 | Minutes view on My Records | `FE/pages/MyRecordsPage.tsx`, `TS/viewsets_my_records.py` | Old text summaries still shown. Click as employee, squad member, Manager | L |
| 5.5 | Minutes view for HBPR and PM. Core PM pages never import from the plugin | `C/hbpr/`, `frontend/src/pages/pm/PmRecordDetailDrawer.tsx`, view in `frontend/src/components/` | Click as both, shared and stopped | L |
| 5.6 | Remove old 1:1 and squad forms, **own PR**, only after 4.7-4.12 and 5.4-5.5 pass their clicks. Manager meeting keeps the simple form; old records stay readable, editable and shareable | `C/LogMeetingDialog.tsx`, `C/records/`, `C/team/` | Click: LM logs all three types, one on a past date; opens an old record. No unused export | L |
| 5.7 | Drop `MeetingAttendee.notes` and role `observer`, one release after 0.5, only if 0.1 shows zero rows; otherwise skip | `TS/models.py`, new migration | Backup taken first; migration up and down on a copy | S |
| 5.8 | Docs: `docs/lm-meetings.md` (max 120 lines) owns all rules, others link to it. `CLAUDE.md`: one router row and one hot-invariant line of about 25 words, each replacing older text (needs the owner's edit approval) | those files | File does not grow; `check_agent_docs.mjs` | H |

## Phase 6: Manager meeting template (blocked: the owner designs it)

Reuses 3.5-3.10 and 4.3-4.6. Until then the simple form stays and nothing is removed.

**Phase gate:** targeted tests while working; then once `makemigrations --check`, full backend tests, ruff, `tsc`, full vitest, prettier, build, and a senior review with zero blocking findings.
**Outside this plan:** F7, F10, F14, bi-monthly reports, merging the schedule engines, .docx, email sending, a "request access" button.
**Before tests or builds:** free disk space.
