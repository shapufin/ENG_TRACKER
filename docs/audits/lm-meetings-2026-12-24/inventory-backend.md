# LM meetings: backend inventory (2026-12-24)

Read-only. Branch feat/LM-MEETINGS-REFACTOR = main db34c93e. `TS/` = `plugins/tl_scorecard/`. Nothing run: no tests, servers, migrations or production data.

## 0. Delta since round-1 (40cd9a5c)

- `git diff 40cd9a5c..HEAD -- plugins/tl_scorecard` touches only `TS/viewsets_pm.py` and its test. The change drops promotion decision notes from PM output (`TS/viewsets_pm.py:296-297`, `:636`, `:667`). Meeting queries are unchanged.
- `core/utils/cadence.py`, `apps/users/services/hbpr_assignments.py`, `plugins/year_close`: no changes in range.
- Latest TS migration is `0013_meeting_plans.py`. No meeting migration since round-1.

## 1. Models (TS/models.py)

Meeting (`:37-87`, table `tl_scorecard_meetings`): TrackedFieldsMixin, BaseModel (soft-delete fields, `core/models/abstract.py:81`), DocumentedEventMixin (notes, reference_url, recorded_by, recorded_at, `:21-34`).
- meeting_type: one_on_one, tl_sync ("Manager meeting"), team_meeting ("Squad meeting") (`:47-51`).
- organizer FK CASCADE (`:54`); counterparty FK SET_NULL, used for one_on_one and tl_sync (`:55-58`); team FK SET_NULL, used for team_meeting (`:59-62`).
- occurred_on (`:63`), onboarding_discussed (`:64`), notes_published_at (`:65`), shared_summary and shared_at (`:68-69`), summary_open_to_participants (`:73`), pm_note (`:76`).
- Tracked: occurred_on, shared_summary, shared_at (`:46`). Indexes (`:81-84`). No uniqueness, so several meetings per day per pair are allowed.

MeetingAttendee (`:90-111`): meeting FK CASCADE, user FK CASCADE (`:100-101`); role member, hrbp, observer (`:94-98`); notes (`:104`); unique (meeting, user) (`:108-110`).

OneOnOnePlan (`:517-552`, plain model, no soft delete): leader and employee FKs CASCADE (`:526-527`); cadence weekly, biweekly, monthly (`:524`); day, nth week, effective_from (`:529-531`); unique (leader, employee) (`:538-540`); clean() calls `core.utils.cadence.schedule_errors` (`:542-549`).

OneOnOneSkip (`:555-580`): leader, employee FKs; slot_date; reason required; recorded_by SET_NULL (`:561-568`); unique (leader, employee, slot_date) (`:573-577`).

MeetingPlan (`:583-626`): leader FK CASCADE (`:591`); meeting_type tl_sync or team_meeting (`:589-592`); team FK CASCADE (`:593`); counterparty FK CASCADE (`:594-596`); cadence fields (`:597-600`). CheckConstraint meeting_plan_one_target: squad needs team and no counterparty; Manager needs counterparty and no team (`:607-614`). Unique squad per (leader, team) (`:615-618`); unique Manager per (leader, counterparty) (`:619-622`).

MeetingPlanSkip (`:629-648`): leader FK CASCADE; meeting_type; team and counterparty FKs SET_NULL (`:635-638`); slot_date; reason required (`:639-640`). No unique constraint; double skips are stopped only by a row lock (`TS/meeting_plans.py:150`).

Related, not meeting tables:
- HbprGovernanceEvidence (`:390-489`, BaseModel): kind includes cadence_meeting (`:409-413`); assignment FK PROTECT (`:416-419`); status held or cancelled; shared_summary; action_items (`:429`); recorded_by PROTECT. Constraints `:443-470`.
- EngagementSurveyResponse (`:176-207`): the pulse score, 0-10, one per respondent per period. No FK to Meeting.
- Follow-ups and action items: only HbprGovernanceEvidence.action_items (`:429`). Meeting has none.

## 2. Migrations (TS/migrations)

- 0001: Meeting and MeetingAttendee, with labels "TL Sync" and "Team Meeting" (`0001_initial.py:67-105`), indexes and unique (`:161-170`).
- 0003: shared_at, shared_summary (`0003_...py:17-23`); attendee notes (`:27-30`).
- 0009: OneOnOnePlan and OneOnOneSkip (`0009_one_on_one_plans.py:18-50`).
- 0010: onboarding_discussed (`0010:14-15`). 0011: pm_note (`0011:14-18`), summary_open_to_participants (`0011:19-22`).
- 0012: labels only, "Manager meeting" and "Squad meeting" (`0012:14-16`). Stored values unchanged.
- 0013: MeetingPlan and MeetingPlanSkip with checks and uniques (`0013_meeting_plans.py:19-53`).
- No RunPython data migration for meetings.

## 3. Serializers (TS/serializers.py)

- MeetingAttendeeSerializer (`:163-191`): notes writable (`:168`). Notes blanked unless staff or the attendee (`:185-191`). Role hrbp needs an HBPR, HR or staff user (`:174-183`).
- MeetingSerializer (`:194-262`): read-only id, organizer, recorded_by, recorded_at, shared_summary, shared_at, notes_published_at (`:209-212`). validate: onboarding flag only for one_on_one (`:219-222`); pm_note needs a paired PM (`:223-231`). No occurred_on check (F1).
- to_representation: notes and reference_url blanked unless organizer, staff or attendee (`:240-248`); pm_note blanked unless organizer or staff (`:251-252`).
- TeamMeetingsSerializer (`:725`) and TeamOneOnOnePlanSerializer (`:714`): nested in TeamMemberSummarySerializer (`:730-741`), used at `viewsets/scorecard.py:257`.

## 4. ViewSets, URLs, validation, permissions

URLs (`TS/urls.py:30-32`): meetings, meeting-plans, meeting-attendees. 1-on-1 plan endpoints sit on TLScorecardViewSet (`viewsets/scorecard.py:279-335`).

MeetingViewSet (`viewsets/records.py:43-122`): CsvExportMixin, HbprScopedQuerysetMixin, PluginPermissionMixin.
- hbpr_exclude one_on_one (`:56`). Search includes notes and pm_note as private fields (`:58-61`).
- perform_create (`:71-85`): counterparty required for one_on_one and tl_sync (`:75-76`); team required for team_meeting (`:77-78`); non-staff one_on_one only with scoreable members (`:79-81`); notes stamp notes_published_at (`:83-84`); organizer forced (`:85`).
- Missing on create: Manager is an active Manager (F8), team is the leader's own (F9), date not in the future (F1).
- perform_update (`:87-98`): meeting_type, counterparty, team fixed (`:91-93`); notes stamp once (`:95-97`).
- share action (`:100-113`): POST `meetings/{id}/share/`; sets shared_summary, shared_at, summary_open_to_participants (`:109-112`).
- project_manager action (`:115-121`): GET, the caller's paired PM name.
- No destroy override: default ModelViewSet hard delete (F12).

MeetingAttendeeViewSet (`records.py:124-162`): create and update only by the meeting's organizer or staff (`:142-152`). notes action (`:154-162`), attendee only. Organizer can still PATCH notes through the serializer (F13).

MeetingPlanViewSet (`viewsets_meeting_plans.py:27-74`): list, create, destroy (schedule only), skip (`:42-71`). meeting_plans.set_plan (`TS/meeting_plans.py:57-84`) checks: leader is a Line Manager (`:58-59`); squad team is the leader's own active team (`:62-63`); Manager is an active Manager, not the leader (`:65-70`). These checks are not repeated in MeetingViewSet.

Scorecard 1-on-1 actions (`viewsets/scorecard.py`): one-on-one-plans POST (`:279-302`), one-on-one-plans/clear (`:305-312`), one-on-one-plans/skip, single or all due (`:314-335`).

Visibility by role:
- LM: own rows (organizer) and own plans.
- HBPR: `_mask_one_on_one` blanks 1-on-1 compliance (`scorecard.py:147-157`).
- Employee: `_one_on_ones` shows shared summaries to the counterparty (`TS/viewsets_my_records.py:22-36`); `_team_meetings` shows shared squad summaries from current leaders (`:39-62`); `_tl_sync` shows shared Manager summaries to the Manager (`:65-73`); `_next_one_on_one` shows the next date only (`:76-`).
- PM: whitelist. 1-on-1s of the paired LM's team (`viewsets_pm.py:165`); Manager meetings with an active Manager (`:166-169`); squad meetings only with pm_note (`:170`).
- Staff: all of the above.

## 5. How updates persist

- Create and update write the caller as organizer and recorded_by (`records.py:85`). Notes stamp notes_published_at once (`:83-84`, `:95-97`).
- Share writes three fields in one save with update_fields (`records.py:109-112`).
- Signal `_on_meeting_saved` (`TS/signals.py:46-58`): non-1-on-1 creates, or changes to occurred_on or shared_summary, send HbprMeetingChanged (`:49-53`). First share with a counterparty sends RecordShared (`:54-57`).
- Plans never create meetings. Skips write skip rows only (`one_on_one.py:136-162`, `meeting_plans.py:144-161`).

## 6. Scheduled jobs and notifications

Hourly jobs (`TS/plugin.py:14-17`): cadence_reminders (HBPR, `reminders.py:14`); one_on_one_reminders (`one_on_one.py:219-247`, dispatches OneOnOneDue); meeting_plan_reminders (`meeting_plans.py:193-217`, dispatches PlannedMeetingDue).

Notification types (`TS/notification_types.py`): RecordShared (`:71`); HbprMeetingChanged (`:475-504`), no recipients for one_on_one (`:487-488`), otherwise subject is counterparty or organizer through `hbpr_user_ids_for` (`:489-492`), so a Manager meeting reaches no HBPR (F4); OneOnOneDue (`:507`); PlannedMeetingDue (`:535`).

## 7. Scorecard, SLA and KPI counting

`meeting_compliance_metrics` (`TS/services.py:280-336`):
- 1-on-1 compliance: members with a 1-on-1 in the month over eligible members; skipped and away members leave the denominator (`:296-318`).
- tl_sync_count (`:310`); team_meetings_held (`:332`).
- team_meetings_with_hrbp: attendee role hrbp (`:321`). Always 0 for app-logged meetings (F2).
- team_meeting_notes_within_24h: notes_published_at minus created_at (`:322-325`) (F3).
- TrendWindow loads meetings once (`:133-203`). Onboarding: `:888-958`. Year pack tl_sync_dates (`:1009-1012`).
- HBPR cadence expected count (`services.py:566-583`); weekly uses ceil(days/7) (`:579`).
- Schedule date maths: `core/utils/cadence.py:32-50`; next due after last meeting at `:42-43` (F5).
- Report and export: `TS/report_kpis.py:110`; `TS/excel_export.py:174-208`.

## 8. Exports, backup, deletion, year close

- Meetings CSV via CsvExportMixin, filename `meetings` (`records.py:48`); columns from the first serialized row (`serializers.py:249-250`).
- HBPR record kind `meetings`: team_meeting and tl_sync only (`TS/hbpr_records.py:55-57`).
- PM export: `viewsets_pm.py:165-170`. `TS/export_kinds.py` has no meeting entry.
- Year close: Meeting rows for the year (`plugins/year_close/services/archive_view.py:88`, `archive_sets.py:170-192`); label `Meeting (<type>)` (`:190`); skips omitted (F16).
- Soft delete: Meeting inherits is_deleted (`core/models/abstract.py:81`), but nothing in TS calls soft_delete() or sets is_deleted on a Meeting. The year-close filters `is_deleted=False` (`archive_view.py:88`, `archive_sets.py:188`) match every row.
- User deletion: MeetingPlan and OneOnOnePlan removed, skips kept (`apps/users/services/user_deletion.py:38-39`). Meeting listed as a blocker (`apps/users/tests_app/test_user_delete_blockers.py:102`).
- Site backup: no meeting registration in non-test code. 1-on-1 restore covered at `plugins/site_backup/tests/test_restore.py:621-654`.
- Snapshots freeze scorecard values (`TS/snapshots.py:60-96`); old months keep stored numbers.

## 9. Tests

- TS test files mentioning meetings or 1-on-1s: 33 (count only).
- test_meeting_plans.py (13 tests); test_one_on_one_plans.py (32); test_one_on_one_api.py (13); test_one_on_one_leader_move.py (5); test_one_on_one_reminders.py (5); test_meeting_pm_note.py (14); test_cadence_reminders.py (7).
- test_tl_scorecard_events.py:68 keeps an old test that allows the LM as Manager counterparty (round-1 F8).
- apps/permissions/test_row_ownership_matrix.py:653-667 builds meetings and attendees.
- Missing: future-date rejection, API path for HRBP attendees to the scorecard, HBPR alert for Manager meetings.

## 10. Round-1 findings re-checked at HEAD

- F1 future date accepted: holds (`serializers.py:214-236`, `records.py:71-85`).
- F2 HRBP count always 0: holds (`services.py:321`).
- F3 notes-in-24h measures entry, not sending: holds (`services.py:322-325`).
- F4 no HBPR alert for Manager meetings: holds (`notification_types.py:489-492`).
- F5 late meeting loses a slot: holds (`cadence.py:42-43`).
- F8 any counterparty: holds (`records.py:75-76`). F9 any team: holds (`records.py:77-78`).
- F10 PM loses past Manager meetings: holds (`viewsets_pm.py:166-169`).
- F12 shared meeting deletable: holds (`records.py:43-122`, default destroy).
- F13 organizer overwrites attendee notes: holds (`serializers.py:168`, `records.py:148-152`).
- F16 archive label and skips: holds (`archive_sets.py:188-192`).

## 11. Removal candidates

R1. MeetingAttendeeViewSet.notes action (`records.py:154-162`, route `urls.py:32`). Referenced by: no frontend caller under `frontend/src/plugins/tl_scorecard`. Verdict: unsure. Check API consumers first.

R2. MeetingAttendeeViewSet as a whole (`records.py:124-162`). Referenced by: no frontend caller. It is the only backend writer of role hrbp and attendee notes. Verdict: unsure. Removing it blocks the F2 fix path (decision D2).

R3. is_deleted=False filters in year close (`archive_view.py:88`, `archive_sets.py:188`). Referenced by: nothing sets is_deleted on Meeting. Verdict: safe to drop, a no-op that implies a soft-delete contract that does not exist. Pair with the F12 decision.

R4. MeetingAttendee role observer (`models.py:94-98`). Referenced by: model and migration 0001 only; no writer. Verdict: needs-data-migration. Count rows with role observer first.

R5. team_meetings_with_hrbp (`services.py:321`, `report_kpis.py:110`, `excel_export.py:208`). Referenced by: scorecard, Excel, PDF. Verdict: unsure. Always 0 for app-logged meetings (F2); changes live figures (decision D2).

R6. Notes-within-24h KPI (`services.py:322-325`, `models.py:65`). Referenced by: `services.py:334` and the team governance UI (round-1 `TeamGovernanceSection.tsx:183-186`). Verdict: unsure. Measures typing, not sending (F3); decision D3. Field removal needs a data check.

R7. Duplicate slot engines: `one_on_one.next_slots` (`one_on_one.py:74-131`) and `meeting_plans.next_slots` (`meeting_plans.py:87-143`). Referenced by: both live. Verdict: not removable; a merge candidate needing behaviour tests first.

R8. MeetingComplianceSerializer (`serializers.py:51`) and TeamMeetingsSerializer (`:725`). Referenced by: `serializers.py:121`, `:741`, `viewsets/scorecard.py:257`. Verdict: live.

R9. MeetingPlan and OneOnOnePlan reminders and payloads (`TS/plugin.py:14-17`, viewsets). Verdict: live.

R10. Meeting.reference_url (`models.py` via DocumentedEventMixin; `serializers.py:204`). Referenced by: serializer and frontend types file; component use not traced. Verdict: unsure.

R11. HbprGovernanceEvidence.action_items (`models.py:429`). Referenced by: frontend HBPR evidence timeline and types. Verdict: live.

NOT RUN: tests, migration check, production counts (observer rows, future-dated meetings, Manager meetings with no Manager), frontend component tracing beyond grep, site backup registry internals.
