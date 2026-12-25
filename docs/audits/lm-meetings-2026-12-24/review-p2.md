# Senior review: Phase 2, data only (2026-12-24)

Read-only review of the uncommitted diff on `feat/LM-MEETINGS-REFACTOR` (8fca6a82). `TS/` = `plugins/tl_scorecard/`, `YC/` = `plugins/year_close/services/`. Compared with the owner's template text as recorded in the planning brief, not only `report.md`.

**Verdict: no blocking findings. Phase 2 can be committed.**

## Checked

| Area | Result |
| - | - |
| 1:1 and squad templates | Every structured field the owner asked for has a column; bullets go in `sections`. Client, Manager and names go in `header` |
| Existing writes | New `Meeting` and attendee columns are nullable or have `db_default` (`TS/migrations/0015`, `0016`). Both one-per-day limits need version 1 or more, so no old row or old form can hit them |
| Rolling deploy | Additive. The old version still inserts and deletes, because no row exists yet in the new tables |
| Confidential block | No serializer, no admin module in the plugin, no user link, not in the archive. `MeetingSerializer` has a fixed field list (`TS/serializers.py:185`) |
| Site Backup | Dumped, and documented as sensitive. `team`, `owner` and `employee` on items are hidden relations, which the restore graph skips (`plugins/site_backup/services/dependency_graph.py:23`), but `leader`, `opened_in` and `Meeting.team` still give the right order |
| User deletion | Attendance, meetings and items block it; `SET_NULL` elsewhere |
| Year archive and purge | Skips uncounted, so old archives still match; reason text never written (`YC/archive_sets.py:200-218`); closed items found by `closed_on` (`YC/retention.py:399-402`) |

## Findings, none blocking

1. **Closed without a date.** Nothing in the database links `status='closed'` to `closed_on` (`TS/models.py`, `MeetingActionItem`). Such a row would never be purged. Answer: only `close/` may set the status (3.8).
2. **One copy of the minutes, three audiences.** `published_minutes` must hold the escalation flag for partners, so returning it raw would show the flag to the squad (against Q3). Answer: shared rule and `for_reader()` (3.3).
3. **Names outlive an erase.** `header` and `published_minutes` keep the employee's name after the link is emptied. Same as notes today, but new places. Owner default N4.
4. **The purge dry run does not list confidential blocks** (or attendees, as before). They go with "Meetings" (`YC/retention.py:397`) and are not archived. Accepted in report d; optional later: a counted line like "EPR stage records" (`:381`).
5. **Going back to old code after Phase 3 is in use:** it does not know the new tables, so deleting a meeting that has detail rows would fail in the database. Put it in the Phase 3 release note.

## Stale or missing in the old Phase 3, fixed in `plan.md`

- Refusing the old edit on template rows left nobody able to write the squad PM note or the onboarding flag: PM view empty, onboarding KPI zero after cutover. Now in 3.6.
- Start (3.5) would have alerted the HBPR until 3.11. It now saves with `_skip_notifications`.
- Template endpoints sat on `MeetingViewSet`, where staff and HBPR pass `get_object`. They now have their own door, limited to the author.
- 3.6 and 3.10 disagreed about `share`: the old one is refused, the new one lives on the new door.
- Discarding a meeting left the items it had opened behind. Now in 3.9 (N3).

NOT RUN: tests, servers, PostgreSQL, restore, browser. The green full run (6137, 5 skipped) is the implementer's report, not repeated here.
