# LM meetings: data rules

Squad, 1-on-1 and Manager meetings of a Line Manager (LM). Plugin `tl_scorecard`, models in
`plugins/tl_scorecard/models.py`, migrations 0015-0019. 1-on-1 and squad meetings are held on a page of
their own; the old "Log meeting" form stays for Manager meetings and old rows. Plan and rulings: `docs/audits/lm-meetings-2026-12-24/`.

## Tables (`tl_scorecard_` prefix)

| Model | Holds | Who may read |
| - | - | - |
| `Meeting` | One meeting. `template_version` 0 = old free-text form | By meeting type, `docs/hbpr-and-scorecard.md` |
| `MeetingAttendee` | Role, `attended` (empty = not recorded), absence reason | With the meeting |
| `MeetingShare` | Minutes the LM shared by hand: a 1-on-1 with the PM or HBPR, a squad meeting with the PM | `meeting_access.py` decides |
| `OneOnOneDetail` | Allocation, pulses 1-5, standby load, calls | The author; readers through the minutes |
| `TeamMeetingDetail` | Rotating topic, team pulse, next presenter and topic | The author; readers through the minutes |
| `MeetingConfidential` | Attrition risk, key signals, escalation | **Only the LM who wrote it**: not staff, HBPR, PM, Manager or a new LM |
| `MeetingActionItem` | One row per item, however many meetings list it | The LM who wrote it; readers through the minutes |

Never add `MeetingConfidential` to a meeting serializer, export, alert, audit log or the Django admin.
Absence reasons are general: sick leave is recorded as "Leave".

## Template texts

Headings, hints and the question guide are code (`meeting_template.py`), worded as in the owner's two Word
files with the names used on screen (item 52). `live-meetings/{id}/` returns them read-only as `template`:
`sections` (`key`, `heading`, `hint`) and `guide` (`core`, `odd`, `even`; null for a squad meeting). Hints and
questions never enter the minutes. A squad meeting starts with the topic its last meeting (same LM and
team, earlier date) planned as the next: `topic_type`, and `topic_title` as "presenter: topic".

## Screens

| Where | What |
| - | - |
| TL Scorecard, tab Meetings (`?tab=meetings`) | Due list (overdue to 7 days ahead: start, log, skip one or all overdue), all meetings with the filter `family`, schedules |
| `/tl-scorecard/meetings/:id` (`LiveMeetingPage`) | One meeting, for its author; anybody else sees "not available" |
| Records tab | A template row opens its page and has no edit, share or delete there. Staff get the read-only dialog |

Code: `frontend/src/plugins/tl_scorecard/components/meetings/`. `MeetingEditor` owns saving, sharing and
leaving; `OneOnOneFields` and `TeamFields` are only inputs.

- Nothing is chosen at the start; clicking a chosen value clears it. Workload is the only scale where 5 is bad
  ("too much"), and the page and the minutes say so.
- **The PM gets nothing by itself.** The note for the PM waits for "Send note"; minutes wait for "Share with
  Project Manager". Saving as you type sends neither.
- Private notes, an unsent note for the PM and action texts are never in browser storage. Every way out saves
  first and asks only when that failed: links, navigation by code, Back and Forward, a chosen sign-out
  (`useLeaveGuard`). Closing or reloading asks while anything is unsaved. A session that ended holds nothing back.
- `lib/leaveGuard.ts` must load before the router (`main.tsx`): Chrome calls `popstate` listeners on `window` in
  the order they were added, also with capture. jsdom does not show this, so test it in a browser.
- Action items are not part of the autosave (`useActionItems`): one write at a time, words stay on the page when
  one fails. One still being sent counts as unsaved; sharing waits for it and stops when it fails.
- `discard-preview/` names the actions a discard deletes, keeps and reopens. `read_only` says why a closed year
  cannot be edited.

## Doors

| Door | For | Rule |
| - | - | - |
| `meetings/` | Old rows (`template_version` 0) | On a template row PATCH, PUT, `share/` and DELETE answer 409; `share-with/`, `stop-sharing/` and reading work |
| `live-meetings/` | Template rows | **Only the organizer**, no staff or superuser bypass. `start/`, GET, PATCH, `confidential/`, `share/`, `discard-preview/`, DELETE |
| `action-items/` | Items | Only `leader`. List, create, PATCH, `close/`, `reopen/`, DELETE for a typing mistake |

Rules in `meeting_live.py` and `meeting_actions.py`; `viewsets_live.py` only parses and answers.
Everything saves in one transaction with the row locked: the meeting first, then its items.

- **Revision.** Every save sends the `revision` it last read. A stale one answers 409
  `{detail, current}` and saves nothing. The confidential block and each item have their own.
- **Closed year** (of `occurred_on`): saving, sharing, adding, closing and reopening are refused.
  An open item stays editable.
- **Minutes.** `share/` takes no text: it stores `build_minutes()` in `published_minutes` and its text
  in `shared_summary` (employee or squad: no escalation, and never the allocation, so nobody reads "IDLE risk"
  about themselves). `partner_summary` adds both and is only for the PM and HBPR doors of a hand-shared meeting;
  the HBPR of a squad meeting reads the squad text. Search and export use the same column. An edit is unseen until shared again
  (`edited_since_share`). `published_minutes` holds the escalation flag: never return it, use
  `for_reader()`. Nothing written and no action item: 400 (a topic title alone is not something written).
  `sections` in the copy is an ordered list of `{key, heading, bullets}`, so a later wording change never
  alters old minutes; PostgreSQL would not keep the order of an object.

## Deadline

`minutes_due_at` is worked out once, at the start (`meeting_deadline.py`): the same clock time on the
next working day; from a weekend or public holiday, the end of the next working day. Dates are
Europe/Tirane. The first share (`first_shared_at`) never moves and is what counts.

## Action items

- A meeting lists what was open for the same employee or squad on its date, plus what it closed
  (`items_for`). So an item moves on to the next meeting until it is closed. Earlier meetings keep it,
  now shown as closed, so sharing their minutes again does not drop it.
- `closed` is set only by `close/`, which names a meeting that lists the item. `meeting: null` closes
  it outside a meeting, for a person or squad that is gone. `reopen/` empties both closing fields.
- DELETE is for an open or ongoing item nobody else has read. 409 with the reason when it is closed, when any
  meeting that lists it was shared, when its first meeting, person or squad is gone, or when the year of
  its first meeting is closed. Then close it instead.
- Owner: the LM, the employee, or a current squad member; empty is allowed.

## Autosave in the browser

`useMeetingAutosave` (`frontend/src/plugins/tl_scorecard/hooks/`) saves 0.8 s after the last key and when a
field is left, one request at a time, only changed fields. Mount it with a `key` per meeting.

- **Stale save (409):** other fields merge and go again; a field changed on both sides waits for "mine" or
  "theirs". No answer, 408, 429 or 5xx: it tries again by itself. Any other refusal waits for the next change.
- **Refused value (400):** the fields go again one by one, so only the bad value stays unsaved. It is sent again
  when it changes or on `flush()`.
- The text on the page is never replaced while it is typed. A section over 12 points or 500 characters is
  reported and held back, never cut; the other fields still save.
- `flush()` answers false when something is not on the server: do not share then.
- **Copy for a reload:** unsaved public text is in the session storage only when `storageKey` is given; for the
  confidential block the hook ignores the key. Removed on save, `discard()` and sign-out
  (`lib/sessionDrafts.ts`), in every open tab; a page still open after a sign-out writes no copy. The key holds
  the user id.

## Alerts

| When | Who |
| - | - |
| Start, autosave, share again | Nobody |
| First share of a 1-on-1 | The employee |
| Squad minutes opened (old and new rows) | Current active squad members, once |
| Manager meeting shared | The Manager, once |
| Template squad meeting: first share. Old squad or Manager meeting: logged or changed | The HBPR of the LM. Never for a 1-on-1 (item 81), except a share by hand |

No name or text in any of them.

## One per day

From `template_version` 1: one 1-on-1 per LM, employee and day, and one squad meeting per LM, team
and day (partial unique constraints). Old rows are exempt and may share a date with a new one.

## Deletion and accounts

- A meeting, old or new, can be deleted until it is shared, its month's scorecard is frozen
  (`ScorecardMonthSnapshot`) or its year is closed; then 409 with the reason (`discard_error`). Staff too.
- Deleting it deletes its attendees, shares and three detail rows. Items it closed reopen. Items first
  added in it are deleted, unless another meeting closed them or a shared meeting lists them; those move to
  the next meeting that lists them. The yearly purge is different: there
  items stay, with `opened_in` / `closed_in` empty.
- Deleting an employee, owner or team empties that link on an item; the text stays with the LM.
  Erasing the LM deletes their items.
- A user with attendance, meetings or action items is deactivated, not deleted (item 83).

## Year archive and purge

- "Leader records" lists meetings with their shared minutes and team name.
- "Skipped meetings" lists skips with "Reason given" Yes or No, never the reason.
- `notes`, confidential blocks and unshared action items are not archived.
- The `records` purge removes meetings of the year and action items **closed** that year
  (`closed_on`, set by the server). Open and ongoing items stay. Skips are never purged (item 77).

## Site Backup

Every table is dumped, the confidential block included: a backup file is as sensitive as the
database. Timestamps keep milliseconds. A migration changes the version check, so take a backup
before and after a release.

## Tests

`plugins/tl_scorecard/test_meeting_live.py`, `test_meeting_template_models.py`, `test_meeting_visibility.py`,
`plugins/year_close/test_archive_sets.py`, `test_retention.py`. Frontend: `useMeetingAutosave.test.ts`,
`meetingBullets.test.ts`, `meetingsService.test.ts`, `lib/sessionDrafts.test.ts`, `components/meetings/*.test.ts(x)`.
Browser: `frontend/e2e/live-meetings.spec.ts` (LM, employee and PM; light and dark; desktop and 390 px).

## Release note (phase 3)

- "Minutes within 24 working-day hours" replaces the 24-hour label. Meetings logged with the old form
  keep the old formula, and frozen months keep their value.
- After a meeting held early or late, the next one returns to the planned weekday. Some due dates and
  reminders move once, for 1-on-1s, squad, Manager and HBPR meetings.
- Squad members are told when minutes are shared; a Manager gets their own wording; the HBPR is now
  told about Manager meetings.
- A shared meeting can no longer be deleted, nor one in a frozen month or closed year.
- In the old form a Manager meeting needs an active Manager and a squad meeting one of the LM's teams.

## Release note (phase 4)

- Line Managers hold 1-on-1s and squad meetings on a live page and find everything in the new Meetings tab.
- A Project Manager can read squad minutes, only while the Line Manager shares them by hand.
- Several overdue squad or Manager slots can be skipped at once with one reason.
