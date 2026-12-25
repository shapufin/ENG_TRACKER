# Full audit: LM meetings against main db34c93e (2026-12-25)

Audit only: no code changed, nothing committed. HEAD 3eef2435 plus the uncommitted work. `TS/` = `plugins/tl_scorecard/`, `FE/` = `frontend/src/plugins/tl_scorecard/`.
"Probe" = a test kept outside the repo that showed the behaviour. Known open points of `review-p*.md` are not repeated.

**Verdict: no blocking finding in the code. No privacy or permission leak found.** Before release, decide M1 (a schedule can skip a month) and run the suites on PostgreSQL in CI: that is still not proven here.

## The 500 on saving an action item

**Most likely cause: a SQLite lock in the test setup, not a defect of the endpoint.** Reproduced by probe with `config/settings_e2e.py`: autosave, a new action and a private note sent at once. 26 of 75 requests answered 500 `database is locked`, within 2 seconds.

- Why the 30 s `timeout` does not help: each write reads the meeting first and writes later, in one transaction. In WAL mode, if another request commits in between, SQLite refuses the write at once instead of waiting.
- Proof of the fix: the same probe with `'transaction_mode': 'IMMEDIATE'` gives 75 of 75 answers 200 or 201.
- PostgreSQL 16 (production engine), same probe: 75 of 75 answers 200 or 201. The row lock makes the requests wait.
- The original error text was not available, so this is a reproduction, not proof that it was the same event.
- Nothing typed is lost: autosave tries again; the action goes back to its box with an error.
- **Fix (T1, low, not blocking):** add `transaction_mode: IMMEDIATE` to `OPTIONS` in `config/settings_e2e.py:19-22`. The dev settings (`config/settings.py:171`) have the same weakness.

## Findings, none blocking

| # | Severity | Finding | Where | Fix |
| - | - | - | - | - |
| M1 | Medium, wrong due date; owner decides | **A monthly meeting held about two weeks late or more skips the next month.** Plan "first Monday": December's slot (7 Dec) held on 22 Dec is nearer to 4 January, so the next one is due **1 February**. On main it was 4 January. January then has no due slot, but the 1-on-1 figure counts per calendar month, so an LM who follows the schedule gets a miss. The rule is step 3.14 as written, but report A2 speaks of a late weekly meeting only. HBPR cadences use the same function | `core/utils/cadence.py:66-72`; `FE` preview in `frontend/src/types/hbprAssignment.ts`; figure in `TS/services.py` (`meeting_compliance_metrics`) | Monthly: a meeting counts for the slot of its own month, except when it is held a few days before or after a month change (the case 3.14 wanted). Same change in the preview; add 22 December to both tests |
| M2 | Medium, cannot be undone | **A past meeting can be started in a month whose scorecard is final, and then never deleted.** Probe: start in November with a November snapshot gives 201, discard gives 409. A wrong person or date stays for good, and it moves the schedule. The dialog says nothing | `TS/meeting_live.py:179` (only the year is checked), `:301` | Keep late entry possible, but say it first: "This month is final, so the meeting cannot be deleted later." Or allow discard while nothing was shared; that changes ruling Q5, so ask the owner |
| M3 | Medium, some LMs blocked on screen | **An LM who leads a squad without being its member cannot start a squad meeting from the dialog.** The API accepts it (probe: 201), the dialog lists `user.teams` (memberships only) and says "You are not assigned to a squad." Main had the same list, but its form is no longer offered to LMs. The schedule dialog has the same list | `FE/components/meetings/StartMeetingDialog.tsx:27,74`, `FE/components/team/RecurringMeetingPlanDialog.tsx:61`; rule in `TS/meeting_plans.py:29` | Offer the teams of `_leader_teams()` from the API in both dialogs |
| L1 | Low | A new action whose answer is lost is created twice when the user presses Enter again (probe: 2 rows). An unshared one can be deleted by hand | `TS/viewsets_live.py:191`, `FE/hooks/useActionItems.ts:111` | After a failure without an answer, reload the items before the words go back to the box; or send a client key |
| L2 | Low | "Frequency" on the squad page changes nothing: not the schedule, not the minutes. It reads like the setting for how often the squad meets | `FE/components/meetings/TeamFields.tsx:55` | Show it as text from the schedule, with a link to change it |
| L3 | Low | The delete button of an action removes it at once, without a question or undo, right beside "Close". Shared ones are safe (409) | `FE/components/meetings/ActionItems.tsx`, delete button | Undo in the toast, or a `ConfirmDialog` |
| L4 | Low | The year archive cuts a text at 32,000 characters without a mark, and the purge then deletes the original. Action items come last, so they go first. Needs a very full meeting (all points at full length plus about 25 long actions) | `plugins/year_close/services/archive_sets.py:22`, `_record_rows` | Continue in a second row, or write "cut" at the end |
| L5 | Low | If sharing stops in the moment between the check and the file name of a PDF, the answer is 500 instead of 403. No data leaves (by reading) | `TS/export_kinds.py:170` | Raise `PermissionDenied` when `_minutes()` returns None, as `_minutes_payload` does |

## Checked, no defect found

| Area | Result |
| - | - |
| Author | Only the organizer opens the live page, private notes and actions; staff and superusers are refused |
| Employee, squad | Own shared version on page and PDF, without allocation and escalation |
| PM, HBPR | Only while shared by hand and still paired; list, search, detail, Excel and PDF use the same rule. Right is checked again when the PDF data is read |
| HR, admin | HR has no door to templates or minutes PDF. Admins edit wording only; publishing adds a version, an older one is refused (409) |
| Private notes | Own table and endpoint, `no-store`, no browser copy, in no minutes, copy, PDF, CSV, archive or alert |
| Lost text | Leaving, sign-out, conflict, failed save and a create under way keep the words or ask. The confidential panel asks too |
| Races (SQLite with IMMEDIATE) | Double start gives one meeting; four hand shares give one share; share against delete, discard and close never publishes an action that is gone; a stale edit gets 409 |
| Deadline and figures | Weekend, holiday and clock change by date and time; old rows and frozen months keep their formula |
| Migrations 0014-0020 | Additive; new columns are nullable or have a database default, so the old release can still write. The whole chain was applied on PostgreSQL 16. No model change without a migration |
| Year archive, purge, delete | Open actions stay, closed ones go with their year; attendance, meetings and actions block a user delete; a published wording survives its author |
| Plugin removal | Core imports nothing from the plugin; the PM drawer uses core components; year close skips a missing plugin |
| Old records | Readable, editable and shareable; Managers with direct reports keep the form |

## Runs

- SQLite: `plugins.tl_scorecard plugins.year_close --parallel 4`: 1138 OK, 1 skipped. `makemigrations --check`: no changes.
- Vitest (tl_scorecard, meetings, pm, lib, layout): 144 files, 1316 passed.
- PostgreSQL 16.16, a throwaway server in the scratch folder: migrations and the autosave race passed. The suite run **does not count**: the server was stopped in the middle, and restarting it was not permitted.

**NOT RUN:** the backend suite and the other races (start, share, discard, close, hand share, publish) on PostgreSQL; two admins publishing at once on any database; upgrading a PostgreSQL copy that holds real data; full backend and full vitest suites; browser clicks and the Playwright flows; a real PDF through Gotenberg; a Site Backup restore; `logs/django.log` (reading it is not permitted); `tsc`, eslint, ruff, build.

## Status after the fix pass (2026-12-25, uncommitted)

| # | Status | What was done, or why not |
| - | - | - |
| 500 / T1 | Fixed | `transaction_mode: IMMEDIATE` in `config/settings_e2e.py`, pinned by `config/test_settings_e2e.py`. No 500 in the browser runs. `config/settings.py` (dev) still has the weakness: not asked for |
| M1 | **Skipped** | The owner decides; `cadence.py` and the preview are untouched |
| M2 | Fixed | The dialog for a past meeting names the final month before the meeting exists, and waits until it knows. Late entry stays possible, discard rules unchanged |
| M3 | Fixed | Both dialogs take the squads from the new `live-meetings/start-options/` (same rule as `start/`), no longer from `user.teams` |
| L1 | Fixed | No answer or a 5xx: the page looks whether the action was stored, at once and again before a second try |
| L2 | Fixed | "Frequency" is text from the squad's schedule, with a link to the schedules. The API field stays |
| L3 | Fixed | `ConfirmDialog` that names the action (P1-1 of the design review) |
| L4 | Fixed | Minutes longer than a cell go on in the next row, marked "continued"; the record count is unchanged. Other record types still cut at 32,000 |
| L5 | Fixed | 403 instead of 500 |
