# LM meetings

1-on-1, squad and Manager meetings of a Line Manager (LM) or a Manager with direct reports. This file owns the rules; other documents link here.
Plugin `tl_scorecard` (`TS/` = `plugins/tl_scorecard/`, `FE/` = `frontend/src/plugins/tl_scorecard/`), migrations
0014-0021. Plan, rulings and evidence: `docs/audits/lm-meetings-2026-12-24/`.

- **1-on-1 and squad:** held on a page of their own (`template_version` 1). **Manager meeting:** the simple form, until
  the owner designs a template. **Old rows** (version 0) stay readable, editable and shareable with the old dialog.
- **Managers (owner ruling, 2026-12-25):** the `italian_tl` role plus at least one direct report opens the same page
  for a 1-on-1 with a direct report and for a squad with a direct report in it; a link without the role, or a Project
  Manager, is refused. Everything below about "the LM who wrote it" holds for them. They plan 1-on-1s, not squad or
  Manager meetings, and have no PM or HBPR, so nobody can be given their minutes by hand. The header names them as
  Manager, never as Line Manager. A Manager who leads nobody keeps the simple form.
- **Who can be met:** active people only, for an LM too; older meetings stay readable. **A Project Manager in a squad is
  not a squad member:** not listed, not alerted, and no squad minutes on My Records, stored meetings included. They read
  only by hand share. A squad whose only direct report is a PM cannot be started by a Manager.
- **Spelling:** "1-on-1", plural "1-on-1s", in every text a user reads. Codes, URLs and stored wording keep theirs.

## Tables (`tl_scorecard_` prefix)

| Model | Holds | Who may read |
| - | - | - |
| `Meeting` | One meeting | By meeting type, `docs/hbpr-and-scorecard.md` |
| `MeetingAttendee` | Role, `attended` (empty = not recorded), general absence reason (sick leave is "Leave") | With the meeting |
| `MeetingShare` | Minutes the LM shared by hand: 1-on-1 with the PM or HBPR, squad meeting with the PM | `meeting_access.py` decides |
| `OneOnOneDetail`, `TeamMeetingDetail` | Typed fields: allocation, pulses, load; topic, team pulse, next rotation | The author; readers through the minutes |
| `MeetingConfidential` | Attrition risk, key signals, escalation | **Only the LM who wrote it**: not staff, HBPR, PM, Manager or a new LM |
| `MeetingActionItem` | One row per item, however many meetings list it | The LM who wrote it; readers through the minutes |
| `MeetingTemplateText` | One published wording per row | Admins; LMs through their meeting |

Never put `MeetingConfidential` in a meeting serializer, export, alert, audit log or the Django admin, and never tell
a reader that private notes exist.

## Doors

| Door | For | Rule |
| - | - | - |
| `meetings/` | Old rows | On a template row PATCH, PUT, `share/` and DELETE answer 409; reading, `readers/`, `share-with/`, `stop-sharing/` work |
| `live-meetings/` | Template rows | `start/`: an LM, or a Manager with direct reports. The rest: **only the organizer**, no staff bypass: `start-options/`, `start/`, GET, PATCH, `confidential/`, `share/`, `minutes/`, `discard-preview/`, DELETE |
| `action-items/` | Items | Only `leader`: list, create, PATCH, `close/`, `reopen/`, DELETE |
| `meeting-templates/` | Wording | `IsAdminUser`: GET, POST. Not HR. Never the plugin action `configure`: it is public |

Rules live in `meeting_live.py`, `meeting_actions.py` and `meeting_template.py`; the viewsets only parse and answer.
Every write is one transaction with the meeting locked first, then its items.

- **Revision:** a save sends the `revision` it last read; a stale one answers 409 `{detail, current}` and saves nothing.
- **Closed year** (of `occurred_on`): nothing can be saved, shared, added or closed; an open item stays editable.
- **One per day** from version 1: one 1-on-1 per LM, employee and day; one squad meeting per LM, team and day.
  A second start opens the first.
- **`start-options/`** gives the dialogs the squads an LM leads or belongs to (never `user.teams`: memberships only) and
  the final months: a meeting may be entered there, but never deleted, so the dialog says it first.
- **Deadline:** `minutes_due_at` is set once at the start: same clock time on the next working day, or the end of it
  when started on a weekend or holiday (Europe/Tirane). `first_shared_at` never moves and is what counts.

## Wording

Section keys, their order, typed fields, scales, the confidential panel and its label are fixed in the code. Admins
change only headings (80), hints (200) and the question guide (8 per group, 300) at `/admin/meeting-templates`.
- Publishing adds a row; none is edited or deleted. A newer version published meanwhile: 409. "Restore the
  original" publishes the built-in texts of `meeting_template.py` (item 52 words).
- A meeting keeps the wording it started with (`Meeting.template_text`, PROTECT; empty = built-in), and shared
  minutes carry their headings. Hints and questions never enter the minutes.

## Minutes and readers

- `share/` takes no text. It stores `build_minutes()` in `published_minutes` and its text in `shared_summary`
  (employee or squad) and `partner_summary` (PM, HBPR). An edit is unseen until shared again.
- **Two versions.** Only the partner version has the allocation and what is escalated: an employee never reads
  "IDLE risk" about themselves. The HBPR of a squad meeting reads the squad text.
- **Never return `published_minutes`**: it holds the escalations. Every page, copy and PDF uses
  `shared_view(meeting, audience)`: the shared copy in words, so the browser has no labels and never builds
  minutes from live text. Doors answer it as `minutes` beside the text; null for an old row.
- **Nothing reaches the PM by itself:** the note waits for "Send note", the minutes for "Share with Project Manager".

| Reader | Page | Version |
| - | - | - |
| Employee, current squad member | My Records | Own |
| Author | `live-meetings/{id}/minutes/` (copy), PDF | Own, never the partner version |
| PM, while hand-shared and paired | PM record detail | Partner |
| HBPR, while a 1-on-1 is hand-shared and they are assigned | `shared-one-on-ones/` | Partner |

- **PDF:** kind `tl_scorecard.meeting`, route `meeting-minutes` (item 101). `minutes_audience()` applies the rules of the
  table again when the data is read; everybody else, staff included, gets 403. No PDF for an old row.
- **Copy:** formatted text with a plain version, only from the author's menu. No `.md`, `.txt` or `.docx`.

## Action items and discarding

- A meeting lists what was open for the same employee or squad on its date, plus what was closed in it or later.
- `closed` is set only by `close/`, naming a meeting that lists the item, or null when the person or squad is gone.
- DELETE is for an open item nobody has read; 409 when a meeting that lists it was shared. Close it instead.
- Discarding is refused (409, staff too) once shared, in a frozen scorecard month or a closed year. Items it closed
  reopen; items added in it go, unless a shared meeting lists them or another meeting closed them.

## Screens (`FE/components/meetings/`)

- `MeetingEditor` owns saving, sharing and leaving. Nothing is chosen at the start. 5 is bad only for workload.
- **Autosave** (`useMeetingAutosave`): 0.8 s after the last key, one request at a time, only changed fields. A 409 merges
  other fields and asks about the same one. Too long text is reported and held back, never cut. `flush()` false =
  do not share.
- Unsaved public text has a copy in session storage, cleared on save, discard and sign-out. **Private notes, an
  unsent PM note and action texts never do:** every way out saves first and asks when that failed (`useLeaveGuard`).
- `lib/leaveGuard.ts` must load before the router (`main.tsx`): Chrome runs `popstate` listeners in the order they were
  added. jsdom does not show this; test it in a browser.
- **Closed year:** text boxes are `readOnly`, not disabled (disabled text is too pale); choices sit in `Choices`.
- A dialog opened from state returns the keyboard with `useDialogFocus`; Radix does it only for its own trigger.
- **Action rows** are memoized (`ItemRow`): give them `state.rowActions` and kept `owners`, never a new function or
  array per render, or every key in the minutes draws them all. One line per action needs a list of 56rem
  (`@4xl`), as at 1920 px; at 1280 and 1440 px with the sidebar open the text has its own line.
- **Who to pick** in a dialog about a team member comes from `team-members/` (`useTeamMemberOptions`), as the API checks.
- After a meeting is held, logged or discarded call `refreshAfterMeeting()`: the due dates come from held meetings.
- What is due and the squad and Manager schedules are on the Meetings tab only; a 1-on-1 schedule also opens from
  the Team tab. Core PM pages use `components/meetings/`, never the plugin.

## Alerts (no name, no text)

First share: the employee, or the current squad members and the HBPR. Hand share: the PM or HBPR. Manager meeting:
the Manager when shared, the HBPR when logged or changed. Start, autosave, share again: nobody.

## Archive, purge, backup

- The year archive has the shared text, the team and skipped slots (reason given: Yes or No), never notes, private
  notes or unshared items. Text longer than a cell goes on in the next row ("continued"), never cut. The purge removes meetings and items **closed** that year; open items stay (item 77).
- Attendance, meetings and items make a user deactivated, not deleted (item 83). Erasing the LM deletes their items.
- A Site Backup holds the private notes: as sensitive as the database. Take one before and after a release.

## Adding or changing a meeting template or cadence

First pick the smallest class. Only A needs no developer. Get the owner's ruling on fields, readers and KPI before B-D.

**A. Wording** (heading, hint, 1-on-1 questions): an admin publishes at `/admin/meeting-templates`. Do not edit `SECTIONS`,
`HINTS` or `QUESTION_GUIDE` in `meeting_template.py` for this: meetings without a `template_text` read them live, so
their headings change, and shared ones say "Changed since you shared it".

**B. A field or a section in an existing type**
1. Section: `SECTIONS` and `HINTS`. The screen, the admin page, autosave and the minutes list it by themselves.
   **Blocker, fix first with a failing test:** a published wording lacks the new key, so `_sections()` in
   `meeting_minutes.py` raises `KeyError` when such a meeting is shared or, once shared, opened; the admin page gets
   400 until "Restore the original". Both the meeting's own wording and `newest()` must cope with old rows.
2. Typed field: `OneOnOneDetail` or `TeamMeetingDetail` (nullable or `db_default`) and a migration; its serializer in
   `serializers_live.py`; `_DETAILS` and `_facts()` in `meeting_minutes.py`; `types/meetings.ts`; `OneOnOneFields.tsx`
   or `TeamFields.tsx`; `DETAIL_LABELS` and any options in `meetingMeta.ts`. Autosave needs nothing.
3. Decide who reads it. `for_reader()` removes only `allocation_status` and `escalate`, so **a new detail reaches the
   employee and the squad by default**. A private field goes in `MeetingConfidential` and nowhere else.
4. A new key in `build_minutes()` makes `edited_since_share` true on every shared meeting of that type. Handle it.

**C. A new template type** (next: Manager meeting, stored as `tl_sync`; the type, its schedule and its KPI exist)
1. Rulings: sections, fields, private notes or not, who reads (today the Manager, HBPR and PM read a shared one
   without a hand share), and who may start it.
2. `models.py`: detail table, `MeetingTemplateText.MEETING_TYPE_CHOICES`, a unique limit per day on `Meeting`; migration.
3. Every `meeting_type` branch in `meeting_template.py`, `meeting_live.py`, `meeting_minutes.py`, `meeting_actions.py`
   and `serializers_live.py`. **Most say "1-on-1, else squad"**, so a third type runs squad rules without an error:
   `_check_target`, `_create`, `_save_details`, `get_details`, `_facts`, `own_audience`. Name each type; refuse unknown ones.
4. Readers: `meeting_access.py` (`minutes_audience`), `viewsets_my_records.py` (`_manager_syncs` has no `minutes`),
   `viewsets_pm.py`, `MeetingViewSet._own_shareable`, `signals.py`, the subject in `export_kinds.py`. `share()` always
   fills `partner_summary`, and the PM list prefers it: check what it would show.
5. Screens: `LiveMeetingType` in `types/meetings.ts`, `types/meetingMinutes.ts` (core), `MeetingEditor.tsx` (`isSquad`),
   `StartMeetingDialog.tsx`, `DueMeetings.tsx`, `ActionItems.tsx`, `MeetingSharing.tsx`, `MeetingTemplatesPage.tsx`
   (`TYPES`), a fields component. Not squad means 1-on-1 there, **private panel included**.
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

**Order for B-D:** ruling, failing test, model and migration (`migrate`, `makemigrations --check`), rules, readers, screens,
this file. Never edit or backfill `published_minutes`, `MeetingTemplateText` rows or frozen snapshots; never rename a stored key.
**Gates:** the files under "Tests", plus `test_meeting_visibility.py` cases for every reader and refused role;
`core/utils/test_cadence.py`, `TS/test_{cadence_reminders,meeting_plans,one_on_one_plans}.py` and `hbprAssignment.test.ts`
for D; then the Test and Frontend gates of `docs/workflow-invariants.md`, with a click through start, autosave,
share, reader, PDF and discard. Take a Site Backup before a release with a migration.

## Tests

`TS/test_meeting_{live,templates,minutes_doors,visibility,template_models}.py`; `components/meetings/*.test.*` in core
and plugin; browser: `frontend/e2e/live-meetings.spec.ts` (all roles, light and dark, desktop and 390 px).
