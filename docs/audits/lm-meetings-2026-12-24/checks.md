# LM meetings refactor: checks

Verdicts: `pass`, `fail` or `unresolved`. Evidence is a fresh command result, a click note (role, screen, result) or a recorded approval, never "looks right". The check itself is in the `plan.md` row. Steps marked "click" also need the browser pass.

| Step | Requirement | Click | Verdict | Evidence |
| - | - | - | - | - |
| 0.1 | Production counts recorded | - | unresolved | |
| 0.2 | No private notes in the server CSV | - | pass | `test_record_csv.py`, failed first |
| 0.3 | No private notes in the browser CSV | yes | pass | `recordsCsv.test.ts` failed first; CSV downloaded at desktop and phone size, light theme only |
| 0.4 | Attending does not open private notes | - | pass | `test_tl_scorecard_actions.py`, failed first |
| 0.5 | Attendee route gone, no data dropped | yes | pass | Route 404 test failed first; record dialog opened, light only; e2e spec edited, not run |
| 0.6 | Future dates refused; old rows still editable | - | pass | `test_tl_scorecard_events.py`, failed first |
| 0.7 | Log never prefills a future date | yes | pass | `OneOnOnePlans.test.tsx` failed first; logged from the Team tab, light only |
| 0.8 | Docs updated | - | pass | `check_agent_docs.mjs` |
| 1.1 | Current readers pinned | - | pass | `test_meeting_visibility.py::MeetingReadersPinTests` (6 readers x 3 types x 11 doors) green on unchanged code; fails when the serializer redaction is removed (scratch copy) |
| 1.2 | Share table added, no grants invented | - | pass | `MeetingShareTests` failed first (model missing); `plugins.year_close` 111 OK; `makemigrations --check` clean; dev DB migrated to 0014; backup, user delete/erase and ownership tests 116 OK |
| 1.3 | One access rule for shared 1:1s | - | pass | `SharedOneOnOneRuleTests` failed first (module missing); `plugins.tl_scorecard` 845 OK, 1 skipped; ruff clean |
| 1.4 | Only the author shares, stops and lists readers; staff refused | - | pass | `MeetingShareApiTests` failed first (HBPR writes get 403, not 404: read-only rule). Reviewed: three defects fixed test-first (share for a reader who could not open it; 500 on a malformed `role`; conditions checked before the row lock). Lock not tested with real concurrency (SQLite) |
| 1.5 | PM sees shared 1:1s only, through every door | - | pass | PM x 1:1 cells of `MeetingReadersPinTests` flipped, failed on list, search, detail, Excel and count, then green; `test_pm_scorecard_api.py` and `test_meeting_pm_note.py` got shares, no assertion changed |
| 1.6 | HBPR sees shared 1:1s only | - | pass | `HbprSharedOneOnOnesApiTests` failed first: five keys, 404 once stopped, 405 on writes, 403 for staff and superuser, no query per row; `test_hbpr_invariants.py` green without edits for this step; route added to `test_row_ownership_matrix.py` (12 OK) |
| 1.7 | Reader alerted once | - | pass | `MeetingShareNotificationTests` failed first; final run after 1.7: `plugins.tl_scorecard` 869 OK, 1 skipped; notifications, PM workspace and `apps.plugins` 309 OK; `makemigrations --check` and ruff clean |
| 1.8 | LM can share and stop; no text says a PM reads an unshared 1:1 | yes | pass | 9 tests in `meetingShareCopy`, `RecordDetailDialog`, `LogMeetingDialog` failed first, then green. Click (temporary `e2e/zz-p0-click.spec.ts`, e2e DB): LM disabled reason, log-dialog copy, share PM and HBPR, stop both with confirm, record stays open; desktop and 390 px, light and dark, 4/4 |
| 1.9 | HBPR and PM screens correct | yes | pass | 6 tests in `HbprWorkspacePage` and `PmScorecardPage` failed first. Same 4/4 click run: both alert links opened from the bell, PM and HBPR see the minutes (HBPR without the PM note), gone for both after stop, no sideways overflow, no console error except the expected signed-out refresh probe between users |
| 1.10 | Docs updated | - | pass | Reader table, `pm_note`, 1:1 door, 1:1 alert, item 103(i), release note; `check_agent_docs.mjs` PASS |
| 2.1 | Old meetings unchanged; one template meeting per day | - | pass | test_meeting_template_models: red (no columns), then 5 OK. Migration 0015, `makemigrations --check` clean, dev DB migrated |
| 2.2 | Detail tables and attendance; limits enforced; no new API key | - | pass | test_meeting_template_models: red (import), then 10 OK. Migration 0016, check clean, dev DB migrated |
| 2.3 | Action items outlive their meetings; delete budget 228 | - | pass | test_meeting_template_models and delete-blocker test red; budget failed at 228 > 224; then 24 OK. Migration 0017, check clean, dev DB migrated |
| 2.4 | Archive correct; counts unchanged; no confidential text, notes or skip reason | - | pass | `plugins.year_close.test_archive_sets`: 3 red (label, team, sheet), then 11 OK |
| 2.5 | Purge removes only items closed that year; dry run agrees | - | pass | New `PurgeTests` case red (no row label), then `plugins.year_close` 117 OK |
| 2.6 | Deletion, erase and backup round trip proven; no alerts on load | - | pass | test_meeting_template_models 15 OK, `plugins.site_backup` 88 OK. No production code change. Timestamps compared to milliseconds (JSON serializer) |
| 2.7 | Docs updated | - | pass | `check_agent_docs.mjs` PASS; `docs/lm-meetings.md` 52 lines |
| 3.1 | Only known sections accepted | - | pass | `test_meeting_live.CleanSectionsTests`: red (module missing), then OK. Limit of 12 counted after empty bullets are dropped |
| 3.2 | Deadline skips weekends and holidays | - | pass | `MinutesDeadlineTests`: red (module missing), then OK: 8 examples, 23:30 UTC, October clock change |
| 3.3 | Public minutes never confidential | - | pass | `MinutesTests`: red (module missing), then OK. Unknown audience raises; readers get a whitelist of keys |
| 3.4 | Wrong Manager or squad refused | yes | pass | `test_tl_scorecard_events.py`: 2 red (201, not 400), then OK; old outsider row still editable. Click (2026-12-24, e2e database): LM logged all three types with the old form, light and dark, desktop and 390 px |
| 3.5 | Start is safe to repeat | - | pass | `LiveStartTests`: red (module missing), then OK, race included (lookup patched to miss, SQLite); `test_hbpr_invariants.py` green without edits |
| 3.6 | Stale saves refused | - | pass | `LivePatchTests`: red (405; old door 200), then OK. `test_meeting_template_models` updated for `template_version`; `test_record_csv.py` unchanged and green |
| 3.7 | Confidential block: author only | - | pass | `LiveConfidentialTests`: red (404), then OK: 7 strangers, new LM, 12 other doors, `Notification`, audit log and server log |
| 3.8 | Items carry until Closed | - | pass | `ActionItemTests`: red (404, no `action_items`), then 11 OK. `_items()` moved to `meeting_actions.items_for` |
| 3.9 | Discard guard | yes | pass | `DiscardTests`: red, then OK for old and template rows. Click: deleting a shared meeting on the Records tab shows the reason in a toast; 4 looks |
| 3.10 | Share from the template | - | pass | `LiveShareTests`: red, then OK: employee, squad, HBPR and PM doors |
| 3.11 | Right people alerted once | - | pass | `test_tl_scorecard_notifications.py`: red, then OK; `test_team_meeting_share_has_no_one_to_tell` replaced as planned |
| 3.12 | Figures correct; old and frozen values unchanged | - | pass | New case in `test_tl_scorecard.py`: red, then OK, month equals trend. `test_trend_budget`, `test_freeze` untouched and green |
| 3.13 | New label everywhere | yes | pass | 3 test files red, then OK. Click: tile, tooltip, guide, chart in 4 looks, no overflow; label read back from the exported PDF |
| 3.14 | Late meeting keeps its weekday | - | pass | `HeldOffPlanTests`: red, then OK, including 400 held days x 7 weekdays. No existing test had to change |
| 3.15 | Preview agrees with the server | yes | pass | `hbprAssignment.test.ts`: red, then OK, same dates as 3.14. Click: both dialogs, preview equals the saved date (held 22 Dec: weekly Monday gives 28 Dec, biweekly Friday gives 8 Jan) |
| 3.16 | Docs updated | - | pass | `check_agent_docs.mjs` PASS |
| 4.1 | Owner approved the mockup | - | unresolved | |
| 4.2 | Client matches the API | - | unresolved | |
| 4.3 | No typed text lost | - | unresolved | |
| 4.4 | Header, status, deadline | with 4.7 | unresolved | |
| 4.5 | Bullet editor by keyboard | with 4.7 | unresolved | |
| 4.6 | Action table and phone cards | with 4.7 | unresolved | |
| 4.7 | 1:1 page live | yes | unresolved | |
| 4.8 | Confidential panel and guide | yes | unresolved | |
| 4.9 | Squad page | yes | unresolved | |
| 4.10 | Share, stop and discard buttons | yes | unresolved | |
| 4.11 | Meetings tab | yes | unresolved | |
| 4.12 | Due list, schedules, skip all | yes | unresolved | |
| 4.13 | Docs updated | - | unresolved | |
| 5.1 | Copy is mail ready | yes | unresolved | |
| 5.2 | PDF access and content | - | unresolved | |
| 5.3 | PDF looks good | yes | unresolved | |
| 5.4 | My Records minutes | yes | unresolved | |
| 5.5 | HBPR and PM minutes | yes | unresolved | |
| 5.6 | Old forms gone, every type can be logged | yes | unresolved | |
| 5.7 | Empty column and role dropped | - | unresolved | |
| 5.8 | One owning document; CLAUDE.md does not grow | - | unresolved | |
| 6 | Manager meeting template, after its design | yes | unresolved | |

## Completion checklist

- [x] Q1-Q5 answered (2026-12-24, `progress.md`)
- [ ] N1 and N2 answered, or their defaults accepted
- [ ] Every step above is `pass`, or its exception is accepted by the owner
- [ ] Marker test: confidential text and `notes` absent from lists, search, both CSV files, Excel, PDF, copy, alerts, My Records, HBPR, PM and the year archive
- [ ] Unshared 1:1 absent for PM and HBPR through every door, date included; the same after "Stop sharing"
- [ ] Old 1:1, squad and Manager meetings open with the same text; readers changed only by Q1 and step 0.4
- [ ] Frozen month values and existing year archives identical before and after
- [ ] After every phase an LM can log all three meeting types
- [ ] Two-tab test: no typed text lost, conflict shown
- [ ] Browser pass as LM, employee, HBPR, PM, Manager and admin; light, dark, desktop, phone
- [ ] `modal-audit`, `control-audit` and `surface-audit` scripts clean
- [ ] Full backend, frontend, lint, type and build runs green on the final commit
- [ ] Backup taken before and after each release with a migration; release note covers PM access, the 24-hour figure and moved due dates
- [ ] `NOT RUN:` line lists anything skipped

## review-p1.md findings 1-7 (2026-12-24)

Fixed. 1-5 test first (six tests failed for the expected reason, then passed); 6-7 copy and docs. Frontend: `npx vitest run` 787 files, 5392 tests passed; `tsc -b --noEmit`, eslint and prettier on changed `.ts(x)` files clean; `check_agent_docs.mjs` pass.

NOT RUN for these: any Django test or server (a full backend run was already in progress; finding 6 changes one string in `notification_types.py` during it), ruff, build, browser.

## CI risk: alert test without `db.sqlite3` (2026-12-24)

`test_meeting_pm_note.py::test_editing_only_the_note_does_not_alert_the_hbpr` failed on a clean export when its file ran alone ("Called 0 times"). Cause: receivers are connected by `ready()` only for plugins enabled in the database at startup. It passes after other tests that connect them, so a full serial run hides it. Test defect, not an app defect. Fixed with `signals.connect()` in `setUpClass`: same export, 14 tests OK. Uncommitted.

NOT RUN: full backend suite, PostgreSQL.
