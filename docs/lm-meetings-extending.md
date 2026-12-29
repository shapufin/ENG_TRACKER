# Meetings: developer extension recipes

Companion to `docs/lm-meetings.md`. The rulings, reader matrix and lifecycle stay there; the owner decides fields, readers and KPI before any step here. Moved from that file on 2026-12-29. `TS/` = `plugins/tl_scorecard/`, `FE/` = `frontend/src/plugins/tl_scorecard/`.

## Adding or changing a meeting template or cadence

**One definition per type:** `MEETING_TYPES` in `TS/meeting_types.py` (sections, hints, guide, detail table and fields,
who it is held with, hand share, private notes) and its screen side in `FE/components/meetings/meetingTypes.ts`. Look a
type up with `definition_of()` or `meetingType()`: both raise on an unknown one. Never write "1-on-1, else squad".

**B. A field or a section in an existing type**
1. Section: add the key to `sections` and `hints` of the type. Screen, admin page, autosave and minutes list it by
   themselves. A meeting keeps the sections it started with (the keys of `Meeting.sections`), so older ones do not change.
   Published wording that lacks the key uses the original words for it (`texts_in_use()`); the stored row never changes.
2. Typed field: `OneOnOneDetail` or `TeamMeetingDetail` (nullable or `db_default`) and a migration; its serializer in
   `serializers_live.py`; a `DetailField` in `details` of the type; `types/meetings.ts`; `OneOnOneFields.tsx` or
   `TeamFields.tsx`; `DETAIL_LABELS` and any options in `meetingMeta.ts`. Autosave needs nothing.
3. **Who reads it:** without a `DetailField` nobody; with one, only the PM; with `public=True` the author's copy and
   the squad too (the employee of a 1-on-1 still gets tasks only). What only the author may read goes in `MeetingConfidential` and nowhere else.
4. A new `DetailField` makes `edited_since_share` true on every shared meeting of that type. Handle it.

**C. A new template type** (next: Manager meeting, stored as `tl_sync`; the type, its schedule and its KPI exist)
1. Rulings: sections, fields, private notes or not, who reads (today the Manager, HBPR and PM read a shared one
   without a hand share), and who may start it.
2. `models.py`: detail table, `MeetingTemplateText.MEETING_TYPE_CHOICES`, a unique limit per day on `Meeting`; migration.
3. A `MeetingType` in `MEETING_TYPES` (no field has a default) and its serializer in `DETAIL_SERIALIZERS`. A new
   `held_with` also needs an entry in `AUDIENCES`, in `_TARGET_CHECKS` (`meeting_live.py`) and in `covers_meeting()`,
   and `_planned_frequency()` must read its schedule. `test_meeting_types.py` uses `tl_sync` as its unknown type.
4. Readers, which name the types because they also serve old rows: `minutes_audience()` in `meeting_access.py`,
   `viewsets_my_records.py` (`_manager_syncs` has no `minutes`), `viewsets_pm.py`, `signals.py`, the subject in
   `export_kinds.py`. `share()` always fills `partner_summary`, and the PM list prefers it: check what it would show.
   Check the release path too (`meeting_release.py`: its own stored copy and texts).
5. Screens: `LiveMeetingType` in `types/meetings.ts` and `types/meetingMinutes.ts` (core); TypeScript then asks for the
   entries in `meetingTypes.ts`, `FIELDS` (`MeetingEditor.tsx`) and `StartMeetingDialog.tsx`. By hand: the picker in
   that dialog, the "Log" button in `DueMeetings.tsx`, the toast in `MeetingSharing.tsx`.
6. Keep the old form for old rows, and remove it for new ones only after the live page is released.

**D. A new cadence** (say quarterly; choosing weekly, biweekly or monthly needs no code)
1. `raw_next_due()` and `schedule_errors()` in `core/utils/cadence.py`. An unknown value is counted as monthly.
2. `FREQUENCY_CHOICES` (10 characters at most), `OneOnOnePlan.CADENCE_CHOICES`, and `CADENCE_CHOICES` in
   `apps/users/models/hbpr.py`, which the 1-on-1 plan API reads too; migrations in both apps.
3. `cadence_label()` in `one_on_one.py` ("else Biweekly") and the expected HBPR meetings in `services.py` ("else monthly").
4. Frontend: `HbprCadence`, `CADENCE_LABELS` and `calculateNextCadenceOccurrence()` in `src/types/hbprAssignment.ts`,
   `CadenceScheduleFields.tsx`, `FREQUENCIES`, `expectedAnnualFromCadence`, the unions in `types/tlScorecard.ts`. The
   HBPR dialog shares this list, so it offers the new value too.
5. **KPI:** 1-on-1 compliance is per calendar month and Manager meetings have yearly targets
   (`SCORECARD_TARGETS_BY_ROLE`), whatever the schedule says. A quarterly 1-on-1 reads as missed: ask the owner first.

## Adding a role

| Place | What to decide |
| - | - |
| `apps/permissions/migrations/` | Seed the `Role` row. Copy `0009_seed_project_manager_role.py`: its reverse refuses while grants exist. No code containing `hr` |
| `MANAGED_ROLE_CODES` in `apps/users/services/user_creation.py` | Without it the admin form cannot give it. Every saved `roles` list must carry it, or it is revoked |
| `TL_ROLE_CODES` in `leader_ownership.py`, `SIDES` in `team_leaders.py` | Only for a real leader with a link on `UserProfile`. The PM and HBPR are not in it |
| `NON_TEAM_ROLES` in `non_team_roles.py`, `TS/scope.py` | Is it outside every team? May it be scored or met 1-on-1? |
| A pairing | Dated and with one reader, like `pm_scope.py` or `hbpr_scope.py`. Never a second copy of the rule |
| `core/mixins/permissions.py` | An "only this role" predicate if it must be blocked somewhere (`is_hbpr_only`) |
| `apps/permissions/services/permission_service.py` | `can_approve`: nothing by default |
| `get_permission_manifest()` of every plugin | `TS/plugin.py` lists who may `view` and `manage`. Never `configure`: it is public there |
| Holding: `_is_line_manager`, `_is_manager_with_reports`, `_header`, `_TARGET_CHECKS` in `TS/meeting_live.py`; `set_plan` in `TS/meeting_plans.py` | Who may start and schedule, with whom, and the name in the header |
| Attending: `MeetingAttendee.ROLE_CHOICES`, `current_partner_ids`, `squad_members` | Guest or member. The code of the HBPR here is `hrbp` |
| Reading: `hand_share_roles` in `TS/meeting_types.py`, `MeetingShare` roles, `covers_meeting`, `minutes_audience`, `for_reader` | Which version. The partner version has allocation and escalations |
| Other doors to the same text | `TS/viewsets_my_records.py`, `TS/viewsets_pm.py`, `TS/viewsets_shared.py`, `TS/viewsets/records.py`, `TS/export_kinds.py`, year archive (`plugins/year_close/services/archive_sets.py`) |
| `TS/notification_types.py`, `TS/signals.py`, `plugins/notifications/viewsets.py` | Who is told, without name or text |
| `SCORECARD_TARGETS_BY_ROLE` in `TS/services.py` | A role without an entry gets the LM's targets |
| Names on screen | `ROLE_DISPLAY_NAMES` in `apps/permissions/display_names.py`; `docs/workflow-invariants.md` item 52 |
| `frontend/src/context/computePermissions.ts` | The flag, `isEmployee`, the dashboards |
| Routes and menus | A guard like `components/auth/PMRoute.tsx`, `HomeRedirect.tsx`, `useVisibleNavItems.ts`, `paletteItems.ts`, `AppShell.tsx` |
| Admin forms | `UserFormCore.tsx`, `UserFilterTabs.tsx`, `UserBulkCommandDrawer.tsx`, `useUserColumns.tsx` |
| Screens | `shareRoles` in `meetingTypes.ts`, `MeetingSharing.tsx`, `minutesFacts.ts` |
| Org chart, payroll, control room, skills, Ticket KPI, engagement, importer | Search for `project_manager`: each decided it on purpose |
| Leaving | Revoking and deactivating while a pairing is open (`role_service.py`, `user_deactivation.py`) |

Tests to extend: `apps/permissions/test_row_ownership_matrix.py`, `TS/test_meeting_visibility.py` (every type, as a reader and as
a refused role), a role test like `apps/permissions/test_project_manager_role.py`, `seed_e2e_data.py` with
`frontend/e2e/role-workflows.spec.ts`. Then add the role to both tables in [Who does what](lm-meetings.md#who-does-what).
