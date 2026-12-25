# Senior review: Phase 4 group A (2026-12-24)

Uncommitted diff over 5b791a35, steps 4.0a-4.0d, 4.2, 4.3. `TS/` = `plugins/tl_scorecard/`, `FE/` = `frontend/src/plugins/tl_scorecard/`. No code changed by this review.

**Verdict: two blocking findings, both in the autosave hook (4.3). The backend steps and 4.2 have none.** No screen uses the hook yet, so no user is affected today.

## Blocking

**B1. An undo can be lost while the page says "saved"** (`FE/hooks/useMeetingAutosave.ts:146`, `:252`).
1. "One" is saved, so `accepted` is "One". The field stays focused.
2. "One two" is sent and stored, but the answer is lost.
3. The user goes back to "One". The retry gets a 409 whose row holds "One two"; line 252 empties `sent`.
4. `isUnsaved` compares with the old `accepted` and answers false, so "One" is never sent.

Probe result: server "One two", page "One", status `saved`, `flush()` true, no draft left. A share after that `flush()` publishes text the user removed. Fix direction: forget `accepted` when a row from elsewhere is taken. The existing test (`useMeetingAutosave.test.ts:261`) starts from an empty field with nothing accepted, so it misses this.

**B2. A forced sign-out leaves the draft in the browser** (`FE/hooks/useMeetingAutosave.ts:165`, `:318`; `frontend/src/lib/api.ts:183`).
When the session has ended, the autosave request itself triggers `clearAuthAndRedirect()`, which clears the drafts. Its promise then rejects, the hook is still mounted, and `publish()` writes the text back. Probe result (save simulated as `clearOfflineUserData()` followed by a 401): the text is in `sessionStorage` afterwards. Session storage survives the redirect and the next login in that tab, and the key holds no user id. This breaks "cleared on sign-out" (plan 4.3, `docs/lm-meetings.md`). Fix direction: a sign-out must also stop the open hooks from writing. The existing test (`useMeetingAutosave.test.ts:388`) unmounts straight after the clear, so it misses this.

## Not blocking

| # | Finding | Where | When |
| - | - | - | - |
| N1 | Discard goes round the 4.0d rule. Item opened in unshared meeting A, listed in shared meeting B: DELETE of the item answers 409, discard of A answers 204 and deletes it. Sharing B again would then drop it from the minutes. Already in 5b791a35 and allowed by plan 3.9, but 4.0d now says the opposite: needs a ruling | `TS/meeting_live.py:302` | Before 4.10 |
| N2 | Minutes in the Phase 3 shape (`sections` as an object) make `as_text()` raise `TypeError`. Not reachable now: only `share()` calls it, on a fresh build; GET answers 200. The dev DB has no template meeting. Safe only if 5b791a35 is never released without this diff | `TS/meeting_minutes.py:135` | Release: same PR |
| N3 | A heading changed in code turns `edited_since_share` true on every shared meeting that has it, with no edit | `TS/serializers_live.py:106` | First wording change, or 4.14 |
| N4 | One refused value blocks every other field in the request: `canSend` checks sections only. `call_count` -1 with a good section answers 400 and nothing is saved. Same for a title over 255 or a PM note without a PM | `FE/hooks/useMeetingAutosave.ts:63`, `:69` | 4.4-4.9: limit the inputs or extend `canSend` |
| N5 | `change()` after `discard()` writes a new draft (probe) and never sends it | `FE/hooks/useMeetingAutosave.ts:356` | With B2 |
| N6 | Nothing but a comment stops a `storageKey` on the confidential block | `FE/hooks/useMeetingAutosave.ts:89` | 4.8, or refuse it by type now |
| N7 | Unsaved confidential text is lost without a warning when the page closes offline. Right for privacy; the panel must warn | same hook | 4.8 |
| N8 | Drafts in another open tab are not cleared by this tab's sign-out: `sessionStorage` is per tab | `frontend/src/lib/sessionDrafts.ts:4` | Decide with B2 |

## Tests that prove less than they claim

- "never puts confidential text in the browser's storage" (`useMeetingAutosave.test.ts:410`) passes no `storageKey`, so it proves the default only. The real panel needs its own test in 4.8.
- `sessionDrafts.test.ts` clears with no hook mounted; see B2.
- `DeleteActionItemTests` runs on SQLite, where row locks do nothing. `checks.md` already says so.
- `checks.md` 4.3 "No typed text lost: pass" should go back to unresolved until B1 is fixed.

## Checked, no defect found

| Area | Result |
| - | - |
| Confidential notes | Not in minutes, meeting answer or template texts. The offline API cache allows three other paths only; the service worker skips `/api/` |
| Hints and questions | Only in `template`, on the author's door. `template` in a PATCH is refused with 400 |
| Delete against share | By reading, not run on PostgreSQL. Meetings are locked before the item, as in share and discard; the check runs again after the lock. Left open: a new meeting started and shared between check and commit, a very short gap |
| Migration 0018 | One added column with `db_default`. `makemigrations --check` clean, applied in the dev DB |
| Year archive | Takes `shared_summary`, which now holds the topic line |
| Site backup | Dumps by model, with no exclusion for this plugin. By reading: no restore of an older backup was run |
| Carried topic | Same LM, same team, earlier date, template meetings only |
| Template wording | Compared by eye with both Word files: same text apart from the agreed names |

## Commands

- `test_meeting_live`: 87 OK. `test_meeting_template_models`, `test_meeting_visibility`, `year_close.test_archive_sets`: 61 OK.
- Vitest, hooks, services, `sessionDrafts`, `lib/offline`: 86 passed.
- Own probes, kept outside the repo: the three frontend probes failed as described (B1, B2, N5); the backend probe showed N1-N4.

NOT RUN: full test suites, `tsc`, eslint, ruff, PostgreSQL concurrency, backup restore, any browser click.
