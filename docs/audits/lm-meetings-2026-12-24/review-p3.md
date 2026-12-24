# Senior review: Phase 3, API and figures (2026-12-24)

Uncommitted diff on `feat/LM-MEETINGS-REFACTOR` (1594fe3e). `TS/` = `plugins/tl_scorecard/`.

**Verdict: one blocking finding, fixed here test first. None open. Phase 3 can go to the owner for commit and PR.**

## Blocking, fixed

**A closed action item disappeared from the minutes it was agreed in** (`items_for`, `TS/meeting_actions.py`). It listed only items not closed, or closed in that same meeting. So:
- sharing an earlier meeting again removed the item from `shared_summary`, the only copy the employee and the year archive have;
- an earlier meeting first shared after the closing never showed it;
- an item closed with `meeting: null` was in no meeting at all, not even the one that opened it.

Now an item closed after the meeting's date stays listed there, shown as Closed; later meetings still leave it out. This changes the rule of plan 3.8. Two new tests and one corrected expectation in `test_meeting_live.py` failed before the fix. `docs/lm-meetings.md` updated.

## Checked by reading, no defect found

| Area | Result |
| - | - |
| Author-only door | Organizer plus version 1 or more, no staff bypass. The old door answers 409 to edit, share and delete |
| Confidential notes | Own table, serializer, revision and `no-store`; not in minutes, lists, search, CSV, alerts, audit log or archive |
| `published_minutes` | No endpoint returns it. Readers get `shared_summary`, without the escalation flag |
| Locking, revision | Meeting before item; no nullable join under a lock; a stale revision saves nothing |
| Discard | Shared, frozen month and closed year refused on both doors; items reopen or go as N3 says |
| KPI | New rule only for squad rows of version 1 or more; old formula unchanged; month and trend share one function; snapshots not rewritten |
| Cadence | Backend and preview function use the same rule; the next slot is always after the held date |
| Alerts, plugin removal | Start, autosave and sharing again tell nobody. No new import of this plugin from `apps/` or `core/` |

## Not blocking

1. Closing or editing an item turns `edited_since_share` on in every earlier shared meeting that lists it. Phase 4 should word this mildly, not as unsaved work.
2. Discarding a meeting deletes the items it opened even when a later meeting already lists them. This is N3 as written; the dialog should name the items.
3. An item closed with `meeting: null` can still be edited or reopened after the year of `closed_on` is closed (`_refuse_closed_with_the_year` looks only at `closed_in`).
4. The screen should offer `meeting: null` only when no meeting can be named; the API always accepts it.
5. An item whose opening meeting was discarded has no opening date, so earlier meetings list it too. Rare.
6. The first "For the reviewer" point in `progress.md` describes the behaviour before this fix.

**`ticket_kpi/test_sla_evidence.py`:** older defect, also on main. Alone, 15 of 17 tests fail on a clean export of main (db34c93e) and on this branch. Cause: `SimpleTestCase` classes reach `business_tz()` (`core/utils/timezone_local.py:48`), which reads the database when its cache is cold; a warm cache probably explains only 7 in the full run. Fix separately with `TestCase`.

**Runs:** `manage.py test plugins.tl_scorecard --parallel 4`: 967 OK, 1 skipped; ruff on the two changed files and `check_agent_docs` pass. NOT RUN: full backend after the fix, frontend suites, PostgreSQL, two real requests at once, browser. Frontend source changes were read; both cadence dialogs pass the held-meeting flag correctly.
