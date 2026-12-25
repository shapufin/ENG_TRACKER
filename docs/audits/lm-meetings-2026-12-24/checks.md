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
| 4.0a | Shared copy keeps wording and order | - | pass | `test_meeting_live`: 2 red (sections were an object; text followed the code's heading), then OK; marker tests unchanged |
| 4.0b | Planned topic is carried forward | - | pass | `test_meeting_live`: 8 red (no `topic_title`), then OK. Migration 0018, `makemigrations --check` clean, dev DB migrated |
| 4.0c | Template texts served, never in the minutes | - | pass | `test_meeting_live`: red (import), then OK: every key has heading and hint; hints and questions absent from three audiences, the text, `my-records/`, HBPR and PM doors |
| 4.0d | Only an unread item can be deleted | - | pass | `DeleteActionItemTests`: 7 red (405), then OK. The "405" line of `test_nobody_else` was replaced by this class. Lock not tested with real concurrency (SQLite) |
| 4.1 | Owner approved the mockup | - | pass | Q1 ruling in `plan.md`: updated mockup layout with the corrections of `design-review.md` |
| 4.2 | Client matches the API | - | pass | `meetingsService.test.ts`: red (module missing), then OK; `tsc` clean |
| 4.3 | No typed text lost | - | pass, after fixes | Was wrongly "pass" until `review-p4a.md` B1, B2, N4, N5, N6 were fixed. Each has a test that was red first: undo after a lost answer with an earlier save; own save ends the session; one refused value; typing after discard; `storageKey` on confidential fields. N1 (backend): `DiscardTests`, 2 red, then OK. Second review not done. First round: `useMeetingAutosave.test.ts` (now 30), `meetingBullets.test.ts`, `sessionDrafts.test.ts`: red (modules missing), then OK. Two defects found on the way, each with a red test: own late save shown as a conflict; undo after a lost answer not saved. Not used by a screen yet, so not clicked |
| 4.4 | Header, status, deadline | with 4.7 | pass | `meetingMeta.test.ts` (deadline, Tirane time) and `MeetingEditor.test.tsx`: red (modules missing), then OK. Browser: `e2e/live-meetings.spec.ts`, scratch e2e DB, light and dark, 1440 and 390 px: phone header under 120 px, conflict state included; no sideways scroll |
| 4.5 | Bullet editor by keyboard | with 4.7 | pass | One line = one point; pasted list marks go; limit message tied to the box. Growing box needs `field-sizing`; other browsers scroll and drag |
| 4.6 | Action table and phone cards | with 4.7 | pass, after fixes (N1, N5 below) | Add, edit, owner, ongoing, escalate, close, reopen, delete, refusal shown, words kept when a save fails. Rows wrap into cards on a phone. A new row is created by Enter or by leaving the box |
| 4.7 | 1:1 page live | yes | pass | Browser: `e2e/live-meetings.spec.ts`, scratch e2e DB, light and dark, 1440 and 390 px: nothing chosen at the start, reload restores typed text, second tab merges another field and asks on the same field |
| 4.8 | Confidential panel and guide | yes | pass, after fixes | Browser: `e2e/live-meetings.spec.ts`, scratch e2e DB, light and dark, 1440 and 390 px: marker in neither storage; offline leave asks, online leave saves. That run covered page close and links only; Back and the other exits lost text until review-p4b.md B1 was fixed (below) |
| 4.9 | Squad page | yes | pass, after fixes (N2 below) | Browser: `e2e/live-meetings.spec.ts`, scratch e2e DB, light and dark, 1440 and 390 px: each absence reason, guests, both topics keep their text, note sent only by "Send note". Carry-forward of the topic is covered by ML, not clicked |
| 4.10 | Share, stop and discard buttons | yes | pass, after fixes | Browser: `e2e/live-meetings.spec.ts`, scratch e2e DB, light and dark, 1440 and 390 px: share, share again, PM share and stop, read back as employee and PM; discard names items; refusal reason shown. "Refused if one failed" was not true for an action still being created until review-p4b.md B2 was fixed (below). HBPR share button not clicked here (1.8 did) |
| 4.11 | Meetings tab | yes | pass | `MeetingsTab.test.tsx`. Browser: `e2e/live-meetings.spec.ts`, scratch e2e DB, light and dark, 1440 and 390 px: start, past meeting, 1:1 filter. All filters and old rows by component test only |
| 4.12 | Due list, schedules, skip all | yes | pass | `test_meeting_plans.py` skip-all; `RecurringMeetings.test.tsx`. Browser: `e2e/live-meetings.spec.ts`, scratch e2e DB, light and dark, 1440 and 390 px: three cadences, skip every overdue slot |
| 4.13 | Docs updated | - | pass | `docs/lm-meetings.md`, `docs/hbpr-and-scorecard.md`, item 103(i); `check_agent_docs.mjs` PASS |
| 4.14 | Admin wording: versioned, admins only | yes | pass | `test_meeting_templates.py` (first red: module missing), `MeetingTemplatesPage.test.tsx`. Clicked: edit, preview, leave question, publish, old meeting keeps its words, restore; HR has no page and gets 403. The click found that the menu link was missing (fixed, test failed first) |
| 5.0 | One structured version per reader | - | pass | `test_meeting_minutes_doors.py`, failed first: reader x door, gone after "Stop sharing", never live or private text |
| 4.15 | PM reads squad minutes only when shared by hand | yes | pass | Migration 0019 `partner_summary`. PM x squad cells in `test_meeting_visibility.py`, `LiveShareTests`. Tests and code were written together, so no red run first; instead a scratch copy with the rule removed made 25 tests fail. Clicked as LM and PM |
| 4.16 | Workload 5 = too much; employee never reads the allocation | yes | pass | `test_the_employee_never_reads_the_allocation`, same scratch copy proof. Clicked: employee minutes have no "IDLE", PM minutes do |
| 5.1 | Copy is mail ready | yes | pass | `copyMinutes.test.ts`; clipboard read back in the browser as HTML and plain text, no private, live or escalated words. Not pasted into a real mail program |
| 5.2 | PDF access and content | yes | pass | Same backend file: 403 for everybody else, after a stop, without the role, pairing or plugin right. PDFs of author, employee, PM and HBPR downloaded and searched |
| 5.3 | PDF looks good | yes | pass | Five-page PDF viewed (dev renderer, not Gotenberg) |
| 5.4 | My Records minutes | yes | pass | Employee, 1-on-1 and squad; old text rows unchanged. Manager meetings keep the text: not clicked |
| 5.5 | HBPR and PM minutes | yes | pass | Shared, read, stopped, gone after reload. The click found invalid HTML (fixed) |
| 5.6 | Old forms gone, every type can be logged | yes | pass | Line Manager: all three types, one on a past date, an old record opened. **Partly:** Managers keep the form (owner input, `progress.md`) |
| 5.7 | Empty column and role dropped | - | unresolved | |
| 5.8 | One owning document; CLAUDE.md does not grow | - | partly | `docs/lm-meetings.md` 112 lines, `check_agent_docs.mjs` PASS. `CLAUDE.md` row waits for approval |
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

## review-p4a.md in the browser (2026-12-25)

"a lost answer and a sign-out" in `live-meetings.spec.ts`, desktop, light: B1 (words taken back after a lost answer reach the server), B2 (an ended session leaves no draft) and N8 (a sign-out in another tab clears this tab's draft) hold with the real page.

## Final runs, Phase 4 screens (2026-12-25)

- Browser: `live-meetings.spec.ts`, 5 flows x light and dark x 1440 and 390 px: 20 of 20 passed on the final code (scratch SQLite, not the dev DB). An earlier run was cut off by a restart and does not count.
- Whole vitest 795 files, 5491 tests; `plugins.tl_scorecard` 995 OK, 1 skipped; year close, site backup, notifications, plugins, row ownership, delete budget and PM workspace 531 OK.
- `tsc`, eslint and prettier on changed files, ruff, `makemigrations --check`, control, surface, modal and table-header audits, `check_agent_docs`: clean.

NOT RUN: full backend suite, PostgreSQL, `npm run build`, the rest of the Playwright suite, screen reader, Safari and Firefox, HBPR view of a template meeting by click.

## review-p4b.md fixes (2026-12-25)

| Finding | Red first | Now |
| - | - | - |
| B1 every way out | `MeetingEditor.test.tsx` "leaving the page": Back, navigation and replace by code, log out x note, action text, private notes | pass. Clicked: Back, command palette, header search, Settings, alert, log out |
| B2 action still being created | same file, "an action that is still being created": leave and share | pass. Clicked with a create that fails after 1.5 s: words kept, no share request sent |
| N1 action closed or deleted in another tab | same file, both cases | pass: the words move to the empty row, links and Share work. Not clicked |
| N2 note called readable too early | same file, refused note and failed removal | pass. Not clicked |
| N5 squad label "Escalate to PM" | same file | pass. HBPR behaviour unchanged. Not clicked |
| N6 "Share again" names current readers | same file | pass |
| `shared_at` not proven for the squad list | - | test added; red when the rule is removed from `viewsets_pm.py` |

Found only in the browser, each fixed: Chrome runs the router's `popstate` listener before one added later, also with capture (jsdom does not), so Back went through; Enter in the header search also pressed Cancel in the question (`HeaderSearch.test.tsx`, red first).

- Browser: `live-meetings.spec.ts`, 7 flows x light and dark x 1440 and 390 px, scratch SQLite: 24 passed, 4 skipped (schedules: the backlog was used up in that database). Schedules then passed on a fresh database (desktop, light).
- Whole vitest 795 files, 5515 tests; `plugins.tl_scorecard` 995 OK, 1 skipped; `tsc`, eslint and prettier on changed files, ruff, `makemigrations --check`, `check_agent_docs`: clean.

NOT RUN: full backend suite, PostgreSQL, `npm run build`, the rest of the Playwright suite, Safari and Firefox (Back relies on the order of listeners), screen reader.

## Final runs, 4.14 and Phase 5 (2026-12-25)

- Browser, `live-meetings.spec.ts`, 10 flows x light and dark x desktop and 390 px, scratch databases: every flow passed, over several runs because test selectors were corrected; `one-on-one-plan.spec.ts` (desktop) 3 passed. Schedules: phone, light only; elsewhere skipped (backlog used up). One 500 on saving an action during a loaded run did not come back; cause not established.
- Whole vitest 799 files, 5543 tests; `tsc`, eslint, prettier, ruff, `makemigrations --check`, control, surface, modal and table-header audits: clean.
- Full backend suite once: 6279 tests, 5 skipped, 1 failure: the list of export kinds in `test_export_render.py` lacked the new one. Added, then `apps.reports`, `tl_scorecard`, year close, site backup, plugins, permissions and user-delete tests rerun: OK.

NOT RUN: PostgreSQL (row locks, two real requests at once), real Gotenberg, `npm run build`, the rest of the Playwright suite, Safari and Firefox, screen reader, pasting into a mail program, senior review.

## Fix pass on full-audit.md and design-dry-review.md (2026-12-25)

- Red first: tests for the SQLite option, M2, M3, L1-L5, P1-1 to P1-4, the refresh after a logged meeting. D12 is a guard, green from the start. Written after the fix, so never seen red: the refresh after a log on the Team tab, `OptionSelect`, and focus after Cancel and share in jsdom (Cancel was red in the browser first).
- Browser, scratch SQLite, light and dark, desktop and 390 px: `live-meetings.spec.ts` in full 37 passed, 3 skipped, 4 failed; the 4 were the new flow, whose delete was rightly refused after another flow had shared a later meeting. Flow corrected, then 4 of 4; "two tabs" (delete and focus) again on both sizes. After that full run only the header, attendance and Discard colours changed. `one-on-one-plan.spec.ts` (desktop) 3 passed. No server error in any run.
- One extra script on real rows: a squad led without membership in both dialogs, a frozen October (warning, then discard refused), a stored action whose answer was cut (listed once), touch height of 44 px.
- Keyboard: focus after delete, cancel, close, reopen, "Mark the rest present", "Add", share.
- Whole vitest 800 files, 5565 tests; `tsc`, eslint, prettier, ruff, `makemigrations --check`, control, surface, modal and table-header audits, `check_agent_docs`: clean.
- Full backend suite once: 6285 tests, 5 skipped, 1 failure: the new route was missing in `test_row_ownership_matrix.py`. Added; that file and `tl_scorecard` rerun: OK.

NOT RUN: PostgreSQL, real Gotenberg, `npm run build`, the rest of the Playwright suite, screen reader (the live region is tested in jsdom only), axe, Safari and Firefox, contrast of hover states, a year archive opened in Excel.
