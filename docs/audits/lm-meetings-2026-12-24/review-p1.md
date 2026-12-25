# Senior review: Phase 1, with a glance back at Phase 0 (2026-12-24)

Read-only review of the uncommitted diff on `feat/LM-MEETINGS-REFACTOR` (db34c93e). `TS/` = `plugins/tl_scorecard/`, `FE/` = `frontend/src/plugins/tl_scorecard/`.

**Verdict: no blocking findings.** The code passes this gate; the full backend suite must still finish green.

## Doors checked

| Reader and door | Result |
| - | - |
| PM: list, search, detail, Excel, overview counts | All use `_scoped_record_querysets`: active share for this PM, minutes given, pair and team current (`TS/viewsets_pm.py:154-190`) |
| HBPR: `meetings/`, search, CSV, `hbpr/records/` | 1:1s excluded (`TS/viewsets/records.py:56`, `TS/hbpr_records.py:55-57`) |
| HBPR: `shared-one-on-ones/` | Five fixed fields, read-only, no staff bypass, employee checked per Line Manager (`TS/meeting_access.py:31-45`, `TS/viewsets_shared.py`) |
| HBPR: scorecard, trend, Excel, PDF, team list | 1:1 figures nulled; joiner names and dates for leader and staff only (`TS/viewsets/scorecard.py:147-160,255,498-500`) |
| Attendee | Own route removed; `notes`, `reference_url`, `pm_note` blank unless organizer or staff (`TS/serializers.py`, `to_representation`); cannot probe by search (`core/mixins/viewer_scope.py:125-130`) |
| Staff | Read 1:1s as before (report f). Cannot share, stop or list readers (`TS/viewsets/records.py`, `_own_one_on_one`) |
| Employee | Gets given minutes, independent of any share (`TS/viewsets_my_records.py:22-37`) |
| Alerts | Fixed text, no name or minutes; one per share row |
| Year archive | Unchanged: `shared_summary` only (`plugins/year_close/services/archive_sets.py:188-192`) |

**Plugin removal:** safe. Receivers connect only when notifications is importable (`TS/signals.py:1-5`); `pm_scope.py` imports nothing from plugins; year close does not need the new table. **Migration 0014** only adds a table.
**Phase 0:** no regression seen. Findings N-1 to N-4 of `review-p0.md` are fixed.

## Non-blocking

Fix 1 and 2 before the PR; the rest can follow.

| # | Finding | Fix |
| - | - | - |
| 1 | After "Stop sharing", a PM with the records list still loaded can open the row: detail answers 404, but the drawer falls back to the list copy, shows the minutes and says "Showing the latest loaded summary" (`frontend/src/pages/pm/PmRecordDetailDrawer.tsx:47,87-93`). The server is closed; only the browser copy remains, but report f says it leaves at once | On a 404, hide the body, say "This record is no longer available to you" and invalidate the PM record queries. Add a test |
| 2 | Sharing with the PM also opens the "Note for your Project Manager", and the share section does not say so (`FE/components/records/RecordDetailDialog.tsx:103-238`). The HBPR does not get it | Under Project Manager, when `meeting.pm_note` is set: "They also read your note for them." |
| 3 | Editing an already shared 1:1 still says the PM sees the note "only after you share this 1:1" (`FE/components/LogMeetingDialog.tsx:337`); a saved change is visible at once | "Your Project Manager sees this only while you share this 1:1 with them." Update its test |
| 4 | A failed share (409, or the pairing just ended) leaves the old reader state and an active button (`RecordDetailDialog.tsx`, `share` mutation) | Invalidate the `meeting-readers` query in `onError`, for `stop` too |
| 5 | If stops shrink the list below the open page (over 50 shared 1:1s), the API answers 404 and "Retry" can never work (`FE/components/hbpr/SharedOneOnOnes.tsx:45-56`) | On a 404 with `page > 1`, call `onPageChange(1)` |
| 6 | The alert says "A team leader shared" (`TS/notification_types.py:520`); everywhere else it is Line Manager | "A Line Manager shared the minutes of a 1-on-1 with you." |
| 7 | Two docs still say HBPRs never see 1:1s: `docs/line-manager-kpi-measurement.md:36`, `docs/role-movement-checklist.md:59` | Add "unless the Line Manager shares one by hand" |
| 8 | `frontend/e2e/zz-p0-click.spec.ts` is temporary | Delete before committing |

**Known behaviour, as planned:** a share works again if the same person is paired again and nobody else got one in between. PMs lose earlier 1:1s on release until each is shared; the release note says so.

NOT RUN: tests, builds, servers, browser, PostgreSQL locking. Green results are taken from `checks.md`. The PDF bodies were not opened.
