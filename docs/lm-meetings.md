# LM meetings: data rules

Squad, 1-on-1 and Manager meetings of a Line Manager (LM). Plugin `tl_scorecard`, models in
`plugins/tl_scorecard/models.py`. The template tables and columns exist (migrations 0015-0017)
but no screen or endpoint writes them yet. Plan and rulings: `docs/audits/lm-meetings-2026-12-24/`.

## Tables (`tl_scorecard_` prefix)

| Model | Holds | Who may read |
| - | - | - |
| `Meeting` | One meeting. `template_version` 0 = old free-text form | By meeting type, `docs/hbpr-and-scorecard.md` |
| `MeetingAttendee` | Role, `attended` (empty = not recorded), absence reason | With the meeting |
| `MeetingShare` | 1-on-1 minutes the LM shared with the PM or HBPR by hand | `meeting_access.py` decides |
| `OneOnOneDetail` | Allocation, pulses 1-5, standby load, calls | No API yet |
| `TeamMeetingDetail` | Rotating topic, team pulse, next presenter and topic | No API yet |
| `MeetingConfidential` | Attrition risk, key signals, escalation | **Only the LM who wrote it**: not staff, HBPR, PM, Manager or a new LM |
| `MeetingActionItem` | One row per item, however many meetings list it | No API yet |

Never add `MeetingConfidential` to a meeting serializer, export, alert, audit log or the Django admin.
Absence reasons are general: sick leave is recorded as "Leave".

## One per day

From `template_version` 1: one 1-on-1 per LM, employee and day, and one squad meeting per LM, team
and day (partial unique constraints). Old rows are exempt and may share a date with a new one.

## Deletion and accounts

- Deleting a meeting deletes its attendees, shares and three detail rows. Action items stay, with
  `opened_in` / `closed_in` empty.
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

`plugins/tl_scorecard/test_meeting_template_models.py`, `test_meeting_visibility.py`,
`plugins/year_close/test_archive_sets.py`, `test_retention.py`.
