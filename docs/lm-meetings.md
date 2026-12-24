# LM meetings: data rules

Squad, 1-on-1 and Manager meetings of a Line Manager (LM). Plugin `tl_scorecard`, models in
`plugins/tl_scorecard/models.py`. The template meetings (migrations 0015-0017) have an API but no
screen yet, so in the app every meeting is still logged with the old form. Plan and rulings: `docs/audits/lm-meetings-2026-12-24/`.

## Tables (`tl_scorecard_` prefix)

| Model | Holds | Who may read |
| - | - | - |
| `Meeting` | One meeting. `template_version` 0 = old free-text form | By meeting type, `docs/hbpr-and-scorecard.md` |
| `MeetingAttendee` | Role, `attended` (empty = not recorded), absence reason | With the meeting |
| `MeetingShare` | 1-on-1 minutes the LM shared with the PM or HBPR by hand | `meeting_access.py` decides |
| `OneOnOneDetail` | Allocation, pulses 1-5, standby load, calls | The author; readers through the minutes |
| `TeamMeetingDetail` | Rotating topic, team pulse, next presenter and topic | The author; readers through the minutes |
| `MeetingConfidential` | Attrition risk, key signals, escalation | **Only the LM who wrote it**: not staff, HBPR, PM, Manager or a new LM |
| `MeetingActionItem` | One row per item, however many meetings list it | The LM who wrote it; readers through the minutes |

Never add `MeetingConfidential` to a meeting serializer, export, alert, audit log or the Django admin.
Absence reasons are general: sick leave is recorded as "Leave".

## Doors

| Door | For | Rule |
| - | - | - |
| `meetings/` | Old rows (`template_version` 0) | On a template row PATCH, PUT, `share/` and DELETE answer 409; `share-with/`, `stop-sharing/` and reading work |
| `live-meetings/` | Template rows | **Only the organizer**, no staff or superuser bypass. `start/`, GET, PATCH, `confidential/`, `share/`, DELETE |
| `action-items/` | Items | Only `leader`. List, create, PATCH, `close/`, `reopen/`; no DELETE |

Rules in `meeting_live.py` and `meeting_actions.py`; `viewsets_live.py` only parses and answers.
Everything saves in one transaction with the row locked: the meeting first, then its items.

- **Revision.** Every save sends the `revision` it last read. A stale one answers 409
  `{detail, current}` and saves nothing. The confidential block and each item have their own.
- **Closed year** (of `occurred_on`): saving, sharing, adding, closing and reopening are refused.
  An open item stays editable.
- **Minutes.** `share/` takes no text: it stores `build_minutes()` in `published_minutes` and its text
  in `shared_summary`, which every reader door already shows. An edit is unseen until shared again
  (`edited_since_share`). `published_minutes` holds the escalation flag: never return it, use
  `for_reader()`. Nothing written and no action item: 400.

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
- Owner: the LM, the employee, or a current squad member; empty is allowed.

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
  added in it are deleted, unless another meeting closed them. The yearly purge is different: there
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
`plugins/year_close/test_archive_sets.py`, `test_retention.py`.

## Release note (phase 3)

- "Minutes within 24 working-day hours" replaces the 24-hour label. Meetings logged with the old form
  keep the old formula, and frozen months keep their value.
- After a meeting held early or late, the next one returns to the planned weekday. Some due dates and
  reminders move once, for 1-on-1s, squad, Manager and HBPR meetings.
- Squad members are told when minutes are shared; a Manager gets their own wording; the HBPR is now
  told about Manager meetings.
- A shared meeting can no longer be deleted, nor one in a frozen month or closed year.
- In the old form a Manager meeting needs an active Manager and a squad meeting one of the LM's teams.
