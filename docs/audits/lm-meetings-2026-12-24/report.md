# LM meetings refactor: report (2026-12-24)

Read-only, at db34c93e. Second review the same day: owner rulings applied, sections f and g rewritten, h and i added. `TS/` = `plugins/tl_scorecard/`, `FE/` = `frontend/src/plugins/tl_scorecard/`. F1-F18 are findings in `round-1.md`; F19 is new here. LM = Line Manager.

## a. Current state

**The weekly "TL Sync with the Italian TL" is the existing type `tl_sync`, shown as "Manager meeting"** (`TS/models.py:47-51`). The three wanted families match the three stored types, so no type is added or renamed.

| Area | Today |
| - | - |
| Records | `Meeting` (one table, three types), `MeetingAttendee`. Free text only: `notes` (private), `shared_summary`, `pm_note` |
| Schedules | `OneOnOnePlan` per employee; `MeetingPlan` per squad or Manager. Weekly, biweekly or monthly, replaceable at any time by the LM (`TS/meeting_plans.py:57-84`). A plan never creates a meeting |
| API | `meetings/` (create, edit, delete, `share`, `project-manager`), `meeting-attendees/`, `meeting-plans/`, 1-on-1 plan actions on the scorecard |
| Screens | One `LogMeetingDialog` for every type, opened from three places; schedules on the Team tab; history on the Records tab; readers use My Records, HBPR and PM pages |
| Missing | Template, live editing, autosave, conflict check, action items, pulse, structured load, attendance entry, minutes document |
| Dev database | 223 meetings, all with private notes, none shared; 0 attendee rows; 7 one-on-one plans, 0 meeting plans. Production was not checked |

**F19 (HIGH, new): private notes leave through downloads today.**
- The Records CSV "Focus" column falls back to `notes` when no summary is shared (`FE/components/records/recordKinds.tsx`, `focus`; `recordsCsv.ts:39-46`).
- The server CSV writes the `notes` column for the organizer and staff (`TS/csv_export.py`, `TS/serializers.py:204`).
- `test_record_csv.py:44-69` expects this for the organizer, so it was deliberate. The new "never in any export" rule overrides it; Phase 0 changes it.

**Second leak path:** anyone listed as an attendee can read the LM's private `notes` (`TS/serializers.py:240-248`). Inviting an HBPR or PM through that table without changing the rule would expose them.

## b. Gap table

| Requirement | Current | Target | Verdict |
| - | - | - | - |
| Three families | One mixed dialog and list | Meetings tab with Squad, 1:1 and Manager meeting views | Refactor |
| Cadence set by the LM | Works for all three | Same rules; defaults: Squad weekly, 1:1 monthly, Manager weekly | Keep |
| Late meeting keeps its weekday | Loses a slot (F5) | Next planned weekday | Refactor |
| HBPR / PM attending | No screen | Attendance entry only; it opens nothing | New |
| HBPR / PM reading a 1:1 | PM reads by pairing; HBPR never | Explicit share by the LM, can be stopped | Refactor |
| Attendance and absences | Table exists, no screen | Present or absent with a general reason | Extend |
| One-page live template | None | Typed fields plus short bullet sections | New |
| Autosave, no data loss | Manual save | Debounced saves with a revision check | New |
| Action items with carry-over | None on meetings | One row per item until Closed | New |
| Confidential 1:1 block | Free `notes` | Separate table and endpoint | New |
| Pulse, allocation, load | None (the only pulse is a survey) | Typed columns | New |
| 24-hour deadline | Measures typing, not sending (F3) | First share against start time + 24 working-day hours | Refactor |
| Share | Retyped summary | Built from the template, no rewriting | Refactor |
| Copy and PDF | None for a meeting | Copy as formatted text; PDF through the existing renderer | Extend |
| Question guide | None | Collapsible, UI only, odd/even month | New |
| History of old meetings | Records tab | Unchanged, read as "legacy" | Keep |

## c. Remove list

**Remove first (Phase 0).** Little is truly unused.

| Item | Proof | Data and migration |
| - | - | - |
| `meeting-attendees/` endpoint and its `notes` action (step 0.5) | No frontend caller; only backend tests and `frontend/e2e/hbpr-governance.spec.ts:514-544`. An attendee cannot reach the action (existing tests expect 403/404) | No data loss. Its privacy tests become "this door is gone" |
| `MeetingAttendee.notes` | Only writers are the endpoint above | Step 5.7, one release later, only with zero rows in production. Dropping it together with the code would break the old version still running during a deploy |
| Role `observer` | No application writer | Step 5.7; stop if production has rows |
| "Attendees read private notes" rule | `TS/serializers.py:240-248` | None. Documented rule changes |
| Private notes in CSV files (F19) | Section a | None |

**Remove at cutover (step 5.6).** These are the only way to log a meeting until the new screen works, so removing them first would leave LMs with nothing.

| Item | Replaced by | Data |
| - | - | - |
| Squad and 1:1 branches of `LogMeetingDialog`, their edit and share dialogs | Live template | None |
| Writing `notes` and `reference_url` for Squad and 1:1; writing `pm_note` for 1:1 | Template, confidential block, explicit share. **Squad keeps its PM note**: it is the PM's only view of a squad meeting | Columns stay; old text stays readable under its old rules |
| `notes_published_at` stamping on new meetings | First-share time | Column stays for old rows |
| Schedule cards on the Team tab | Meetings tab | None |

**Keep, against the inventory's suggestion:** the `is_deleted=False` filters in year close (harmless, and the archive and purge counts must match); `RECORDS_CSV_COLUMNS` export (its test imports it); `summary_open_to_participants` (keeps old summaries closed).

## d. Schema and compatibility

| Option | For | Against |
| - | - | - |
| All typed columns | Easy reports | A migration for every wording change |
| All JSON | Flexible | No database checks; weak reports |
| **Hybrid (recommended)** | Reports and rules on typed fields, flexible bullets | Section keys need a validator |

- **`Meeting`, additive:** `template_version` (0 = legacy), `started_at`, `minutes_due_at` (worked out once at the start, so later holiday edits and yearly charts do not recalculate it), `first_shared_at`, `revision`, `frequency`, `header` (names as they were at the start), `sections` (fixed keys, lists of short bullets), `published_minutes` (copy taken at share).
- **One per day:** two partial unique limits for `template_version` 1 and up (LM + employee + date, LM + team + date). They make a double start safe. Old rows are exempt.
- **`MeetingShare`** (Phase 1): meeting, reader (`SET_NULL`), role (`project_manager` or `hbpr`), shared by, shared at, stopped at. One active row per meeting and role, so sharing with a successor ends the former reader's share. Rows are kept after stopping, as history.
- **`OneOnOneDetail`** (one per 1:1): allocation status, three pulse scores limited to 1-5, load, number of calls.
- **`TeamMeetingDetail`** (one per squad meeting): rotating topic type, optional team pulse, next type, presenter, topic.
- **`MeetingConfidential`** (one per 1:1): attrition risk, key signals, escalation needed, topic, date. A separate table means no meeting serializer or export can include it by accident. No link to a user: the author is the meeting's LM.
- **`MeetingActionItem`:** LM, employee or team, text, owner, due date, status, escalate, opened in, closed in, revision. **One row per item, never a copy per meeting:** a new meeting lists what is still open, so carry-over cannot duplicate or drift. The published copy keeps history. Links: LM `CASCADE` (already blocks deletion through the meeting), employee, owner, team, opened in and closed in `SET_NULL`.
- **`MeetingAttendee`:** add role `project_manager`, `attended` yes/no/empty (empty = not recorded, so old rows keep counting as today) and absence reason.
- **Old records:** no backfill and no conversion of free text. Version 0 rows keep their fields, screens and reader rules.
- **Sharing** also writes plain text to `shared_summary`, so My Records and the year archive keep working.
- **Site Backup:** any migration changes its version check. Old archives restore only with their own code version, so take a backup before and after release. New tables need no registration: the backup dumps every model not excluded (`plugins/site_backup/services/backup.py:30-52`). A full backup therefore contains the confidential block, like any database copy.

### Exact fields (Phase 2)

Values come from the owner's template brief. Stored value first, label in brackets. Every choice field may be blank until filled in.

**Rules for all of them**
- New columns on `Meeting` and `MeetingAttendee` are nullable, or have both `default` and `db_default`. During a deploy the old version still inserts rows without them; `default` alone would make those inserts fail on PostgreSQL.
- New tables use plain `models.Model` with `created_at` and `updated_at`, like `OneOnOnePlan`, not `BaseModel`: soft-delete columns are unused and add a user link to every table. Table names start with `tl_scorecard_`.

| Model | Field | Type and values |
| - | - | - |
| `Meeting` | `template_version`, `revision` | Whole numbers, default 0 |
| | `started_at`, `minutes_due_at`, `first_shared_at` | Date and time, nullable |
| | `frequency` | `weekly`, `biweekly`, `monthly`; blank default |
| | `header`, `sections`, `published_minutes` | JSON, nullable; null on old rows |
| | limits | `unique_template_one_on_one_per_day` (organizer, counterparty, occurred_on; one_on_one) and `unique_template_squad_per_day` (organizer, team, occurred_on; team_meeting), both only where `template_version` is 1 or more |
| `MeetingAttendee` | `role` | Add `project_manager` (Project Manager) |
| | `attended` | Yes, no or null; null = not recorded |
| | `absence_reason` | `leave` (Leave), `shift` (Shift or standby), `client_work` (Client work), `other` (Other); blank default |
| `OneOnOneDetail` | `meeting` | One to one, CASCADE, `related_name='one_on_one_detail'` |
| | `allocation_status` | `active` (Active), `idle_risk` (IDLE risk) |
| | `pulse_workload`, `pulse_autonomy`, `pulse_motivation` | 1 to 5, nullable; validators and a database check |
| | `standby_load` (Standby and overtime load) | `normal`, `high`, `critical` |
| | `call_count` (approximate number of calls) | Whole number, nullable |
| `TeamMeetingDetail` | `meeting` | One to one, CASCADE, `related_name='team_detail'` |
| | `topic_type`, `next_topic_type` | `knowledge` (Knowledge sharing, type A), `improvement` (Improvement and engagement, type B) |
| | `team_pulse` | 1 to 5, nullable, with database check |
| | `next_presenter`, `next_topic` | Short text, 255. The presenter is text, not a user link |
| `MeetingConfidential` | `meeting` | One to one, CASCADE, `related_name='confidential'` |
| | `attrition_risk` | `low`, `medium`, `high` |
| | `key_signals` | Text |
| | `escalation_needed`, `escalation_topic`, `escalation_date` | Yes/no default no; short text 255; date, nullable |
| | `revision` | Whole number, default 0 (its own, step 3.7) |
| `MeetingActionItem` | `leader` | User, CASCADE, `related_name='meeting_action_items'` |
| | `employee`, `owner`, `team` | SET_NULL, nullable, `related_name='+'`. Employee for a 1:1, team for a squad: checked by the API (3.8), not the database, because either link can become empty later |
| | `opened_in`, `closed_in` | `Meeting`, SET_NULL, nullable, `related_name` `items_opened`, `items_closed` |
| | `text`, `due_date` | Text; date, nullable |
| | `status` | `open`, `ongoing`, `closed`; default `open` |
| | `closed_on` | Date, nullable. Set by the server to `business_today()` on close and emptied on reopen (3.8). The yearly purge needs it, because `closed_in` is empty once the meeting is gone |
| | `escalate`, `revision` | Yes/no default no; whole number default 0 |
| | index | (`leader`, `status`) |

**Deletion and archive**
- The archive holds shared minutes as text (`shared_summary`), including their action items. Items and confidential blocks of a meeting that was never shared are not archived, like private notes today, and go at the purge.
- Skips: the archive says that a reason was given, not the reason. No endpoint returns the text today, and archive readers are a wider group than the LM. Skips are never purged.
- Erasing an employee or removing an owner empties the link; the item text stays with the LM. Erasing the LM deletes their items.

## e. Live editing

| | Debounced PATCH (recommended) | WebSockets |
| - | - | - |
| Fits | One author per meeting | Several people typing together |
| Needs | Existing API and React Query | New server type, dependency and proxy work |
| Failure | Retry queue; page keeps the text | Same queue, plus reconnect logic |

- Save about 0.8 s after typing stops and when leaving a field. One request at a time; only changed fields are sent.
- Every save carries the revision last read. A stale one gets 409 with the current version. Different fields merge silently; the same field asks "keep mine or theirs". Action items have their own revision.
- Status shows Saving, Saved at, Offline/retrying or Conflict. Server replies never overwrite a field being typed in.
- Unsaved public text is mirrored in session storage and restored after a reload. **Confidential text is never stored in the browser**; the page warns before leaving. A crash can lose only the last unsaved confidential words.
- Share waits for pending saves and is refused if one failed.
- Autosaves send no notifications: alerts depend on tracked fields only.
- About 6,000 requests an hour are allowed per user (`config/settings.py:285`), enough for this.

## f. Visibility

"Minutes" is the published copy; only the LM reads live text. **Bold** changes today's rule.

| Block | LM | Employee / squad | HBPR | PM | Manager | Admin |
| - | - | - | - | - | - | - |
| 1:1 minutes | Edit | Employee, once given | **Only if the LM shared it** | **Only if the LM shared it** | Never | Read |
| 1:1 exists, date | Yes | Once given | As above | **As above** | Never | Read |
| 1:1 confidential | Edit, author only | Never | Never | Never | Never | **Never** |
| Squad minutes | Edit | Squad, once shared | Read once shared, as today | Never (N2) | Never | Read |
| Squad PM note | Edit | Never | Never | Read, as today | Never | Read |
| "Escalate to PM/HR" flag | Edit | **Hidden** | In minutes they may read | In 1:1s shared with them | Never | Read |
| Manager meeting summary | Edit | Never | Read, as today | Read, as today | Read, once shared | Read |
| Schedules and skips | Edit | Next 1:1 date only | Never | Never | Never | As today |
| Old `notes` | Read | Never | Never, **also as attendee** | Never | Never | Read, as today (N1) |

**Sharing a 1:1 with the PM or HBPR (Q1)**
- It is a separate action per meeting and per reader, used when they ask for it outside the app. Attendance, pairing or assignment opens nothing.
- **Precondition:** the employee already has the minutes. Otherwise 409 "Give the minutes to the employee first".
- **The reader sees** the published minutes with date, LM and employee; never live text, the confidential block, `notes`, the onboarding flag or schedules. "Share again" after an edit updates them too.
- **Access holds while all are true:** the share is active, that person is still this LM's current PM or HBPR, and the employee is still in the LM's current team (today's PM rule, `TS/viewsets_pm.py:153-165`). A successor sees nothing until the LM shares with them.
- **Stop sharing:** any time, by the LM. The meeting leaves the reader's list, detail, search, counts, exports and PDF at once. Files already downloaded and alerts already sent cannot be recalled; the dialog says so. Stopping does not affect the employee. Sharing again is allowed and alerts again.

**What changes for the PM on release of Phase 1**
- Today the PM lists every 1:1 of current members, shared or not, and reads its summary and PM note. After it, all earlier 1:1s disappear from the PM's list, search, detail and Excel until the LM shares each one. No share is created for old records, because pairing was never a decision to share.
- New 1:1s too: saving a PM note no longer shows it to the PM until that 1:1 is shared, so the help texts change in 1.8.
- A PM note on an old 1:1 is hidden with it. Nothing is deleted; sharing the 1:1 shows the note again.
- The PM keeps percentages on the scorecard (1:1 compliance is a figure, not a meeting), Manager meetings and squad PM notes.
- The HBPR sees no 1:1 today, so nothing disappears. The existing exclusion (`TS/viewsets/records.py:56`) stays; shared 1:1s use one new read-only endpoint.

**Absence reasons** are a fixed list: Leave, Shift or standby, Client work, Other. Sick leave shows as "Leave", in line with the 24 December colleague rule.

**Wording conflicts (WI 52: no "Italian TL" on screen):**

| Owner's word | On screen |
| - | - |
| Italian TL | Manager |
| TL Sync | Manager meeting |
| HR / HRBP | HBPR |
| LM | Line Manager |

## g. Decisions and edge cases

**Owner rulings, 2026-12-24 (final):**

| ID | Ruling | Built as |
| - | - | - |
| Q1 | The employee always gets the minutes; PM or HBPR only by the LM's manual share | Section f, Phase 1. "Always" means the page keeps "Minutes not sent" visible and in the due list; it never sends unfinished text by itself |
| Q2 | Only the LM who wrote them reads confidential notes | Separate table and endpoint; staff and superusers refused. When the LM leaves, nobody can open them; they go with the meeting at the yearly purge. Someone with direct database or backup access is outside this protection |
| Q3 | General absence reasons, no escalation flag for the squad | Section f |
| Q4 | 24 hours without weekends and public holidays | Below |
| Q5 | Started means held | Counts at once. Discard until the minutes are shared, the month is frozen or the year is closed |

**24-hour deadline (Q4), exact rule**
- Times are in the business time zone (`business_tz()`, Europe/Tirane). A working day is Monday to Friday and not a global public holiday: `next_working_day()` in `core/utils/working_days.py`, the same source as leave and payroll. Personal leave does not extend it. All 24 hours of a working day count, not office hours.
- **Start on a working day:** due at the same clock time on the next working day.
- **Start on a weekend or holiday:** the clock starts at 00:00 on the next working day, so it is due when that day ends (stored as 00:00 of the following date, shown as "end of Monday").
- **Met** when the first share is at or before that moment. Copying or a PDF does not count. The first share time never moves.

| Meeting starts | Minutes due |
| - | - |
| Tuesday 10:00 | Wednesday 10:00 |
| Friday 15:00 | Monday 15:00 |
| Friday 15:00, Monday is a holiday | Tuesday 15:00 |
| Wednesday 16:00, Thursday is a holiday | Friday 16:00 |
| Thursday 16:00, Friday is a holiday | Monday 16:00 |
| Saturday 11:00 | End of Monday |
| Saturday 11:00, Monday is a holiday | End of Tuesday |
| On a Wednesday holiday, 09:00 | End of Thursday |

- The scorecard counts it for squad meetings only, as today; the 1:1 page shows the deadline without a KPI.
- Meetings logged the old way keep the old formula and frozen months keep their stored value, so earlier and later months are not directly comparable. The release note says so.
- A meeting entered later with a past start gets the deadline of its real start, so it may already be late.

**Defaults used unless the owner objects:**

| ID | Case | Default |
| - | - | - |
| A1 | Employee changes LM | Open items stay with the old LM, who can close them; the new LM starts clean. This narrows "same employee" to protect leader-owned records |
| A2 | Late weekly meeting | Next one returns to the planned weekday, for all schedules (F5) |
| A3 | Meeting held earlier | Can be entered with a past date and time; never a future one (F1) |
| A4 | Double click or second device | Opens the meeting already started for that person or squad that day |
| A5 | Edit after sharing | Allowed; readers keep the old copy until "Share again". The first share time never moves |
| A6 | Delete | Allowed only before sharing, before the month freezes (F12) and while the year is open. Items it closed reopen. Old rows follow the same rule |
| A7 | Closed year | Meetings become read-only; open items stay editable |
| A8 | Item closed by mistake | Can be reopened |
| A9 | No client, Manager, HBPR or PM | Header shows a dash; the attendance and share options are disabled with the reason |
| A10 | Long meeting | Document flows to a second page; nothing is cut |
| A11 | Odd or even guide | Uses the meeting date's month |
| A12 | EPR evidence bullet | Stays in the minutes; not written to the EPR record |
| A13 | Manager meeting other side | Must be an active Manager; squad must be the LM's own (F8, F9) |

**Word files:** no DOCX library is installed and none is needed. Copy keeps headings and tables when pasted into email or Word, and PDF uses the current renderer. A real .docx download would need a new library such as python-docx and the owner's approval.

## h. What could break, and the answer

| Area | Risk found in the second review | Answer |
| - | - | - |
| Logging meetings | Phases merge one by one, yet the old plan expected 2-4 to be released together | Every phase deploys alone; old forms go in a separate PR (5.6) |
| PM access | Hiding 1:1s before the share button exists would leave no way back | Phase 1 ships both together, on existing records |
| Squad PM note | The old plan stopped writing it, removing the PM's only squad view | Kept |
| Deploy | Dropping a column with the code that used it | Split: 0.5 now, 5.7 later |
| Year purge | Adding skips to `leader_records` would make every existing archive disagree with the live count and block its purge (`retention.py`, `_count_mismatch`) | Skips on their own sheet, uncounted (2.4) |
| Year purge | An item tied by `CASCADE` to a purged meeting would vanish while open | `SET_NULL` (2.3, 2.5) |
| User deletion | Attendance rows are `CASCADE` to the person, so anyone who attended a squad meeting is deactivated, not deleted | Accepted, matches WI 83; tested in 2.6 |
| Year purge | Closed items cannot be found through `closed_in` after the meetings are deleted | Own `closed_on` date (2.3, 2.5) |
| Year archive | Skip reasons would become readable by every archive reader | Only "Reason given" is written (2.4) |
| Deploy | A required column without a database default breaks inserts by the version still running | Nullable or `db_default` (2.1, 2.2) |
| Tests without a database file | Alerts are connected at startup only for plugins enabled in `db.sqlite3`; CI has none, so an alert test can depend on which test ran before it | `signals.connect()` in `setUpClass` (plan rule 6) |
| Closed years | Meeting endpoints never check them today | New saves, start and discard use `is_year_closed` (3.5, 3.6, 3.9) |
| Alerts | Creating a squad meeting alerts the HBPR, so "Start" would alert before anything is written, even if discarded | Template rows alert on first share (3.11) |
| KPI | An invited but absent HBPR would count as present | Template rows need `attended`; old rows count as today (3.12) |
| Frozen snapshots, year pack, Excel | Renamed keys would break stored JSON | Keys never change, only labels (3.13) |
| Hourly jobs | The weekday fix (3.14) moves live due dates in all four schedules, so some reminders arrive earlier once | Release note; dedupe keys unchanged |
| Old edit endpoint | PATCH or old `share` on a template meeting would bypass revisions | Refused (3.6) |
| Old future-dated rows | A strict date check would make them impossible to edit | Checked only when the date changes (0.6) |
| Plugin removal | Core PM pages importing the plugin's minutes view | View lives in core components (5.5) |

**Existing tests that must change, and why**

| Test | Step | Reason |
| - | - | - |
| `test_record_csv.py` `test_csv_download`; `recordsCsv.test.ts` if it expects notes | 0.2, 0.3 | Notes leave the CSV |
| `test_tl_scorecard_actions.py`: attendee-note tests (287-346) and `test_meeting_attendees_list_is_ordered_and_warns_none`; `test_tl_scorecard_events.py:102-130`; `test_tl_scorecard_hbpr.py:427`; `test_hbpr_invariants.py:40,55`; `test_row_ownership_matrix.py` where it calls the route; `hbpr-governance.spec.ts:514-544` | 0.5 | The route is gone. Keep each privacy assertion on the meeting itself; the invariants test must keep walking all routes |
| `meetingShareCopy.test.ts`, `LogMeetingDialog.test.tsx`, `RecordDetailDialog.test.tsx`, 1:1 copy only | 1.8 | The PM no longer reads a 1:1 on save |
| `test_pm_scorecard_api.py`: `setUp` creates two 1:1s (63, 69), so add their shares there; also cases that create their own (246, 254, 268, and any of 380-553); `test_meeting_pm_note.py:137`, and 81 and 143 if they use a 1:1; `test_pm_records_export.py` if it lists a 1:1; `PmRecordDetailDrawer.test.tsx` | 1.5, 1.9 | Q1: add a share first, plus a "not shared, not visible" case |
| `test_bulk_delete_budget.py` (224 to 228) and `kept` in `test_user_delete_blockers.py` | 2.3 | One more table that belongs to a user |
| `test_tl_scorecard_events.py:68` | 3.4 | Any person as Manager was allowed on purpose (F8) |
| `test_tl_scorecard_notifications.py:179` | 3.11 | A squad share now has readers to tell |
| `test_cadence_reminders.py`, `test_one_on_one_plans.py`, `test_meeting_plans.py`, only cases with a late meeting | 3.14 | A2 |
| `LogMeetingDialog.test.tsx`, `RecurringMeetings.test.tsx`, `OneOnOnePlans.test.tsx` | 0.7, 4.12, 5.6 | Dates and moved screens |

**Must stay unchanged:** `test_freeze`, `test_trend_budget`, `test_tl_scorecard.py:271-279`, `test_scorecard_export_formats`, `test_phase6_findings`, and `test_meeting_pm_note` for squad and Manager meetings. Line numbers are from reading, not from a test run.

## i. Look of the template

Very modern and polished, built only from the existing design system (`docs/ui-control-kit.md`, `docs/ui-parity-workflow.md`, shared `components/ui`).

- **Desktop:** one calm document column with a narrow side rail for deadline, carried-over items and the question guide. **Phone:** one column, the rail becomes collapsed sections, and the main action stays in a bottom bar clear of the mobile navigation.
- **Sticky header:** person or squad, date, type, quiet save status, deadline chip (on time, due soon, late) and one primary button.
- **Sections:** `SectionHeading` and generous spacing, not a card around every field; at most two surfaces. Bullets look like text and show controls on focus or hover, always on touch.
- **Quick inputs:** pulse scores with `OptionPills`, topic A/B with `SegmentedSwitch`, attendance as a compact list with reason chips, `DatePicker`, `FormField`, `ConfirmDialog` for discard and stop sharing.
- **Confidential panel:** clearly different surface from tokens, lock icon, text "Only you can read this. Never shared or exported."
- **Minutes preview:** the same view the reader, the copy and the PDF use, so the LM sees exactly what leaves.
- **States designed, not left over:** empty, loading, saving, offline, conflict, shared, edited since sharing, read-only.
- **Quality bar:** contrast fixes in tokens only, full keyboard use, visible focus, reduced motion respected, touch targets of 44 px, no emoji, no hard-coded colours. Conformance is checked in light and dark by click and by the audit scripts.

NOT RUN: tests, builds, servers, browser checks, production queries.
