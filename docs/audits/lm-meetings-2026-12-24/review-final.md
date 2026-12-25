# Final pre-commit review (2026-12-25)

All uncommitted work over 3eef2435 on `feat/LM-MEETINGS-REFACTOR`: Phase 5, admin wording, and the fixes for `full-audit.md` and `design-dry-review.md`. No code changed by this review.
`TS/` = `plugins/tl_scorecard/`, `FE/` = `frontend/src/plugins/tl_scorecard/`, `M/` = `FE/components/meetings/`.

**Verdict: COMMIT. No blocking finding.** Commit by path, never `git add -A` (N1).

## Not blocking

| # | Finding | Where | Fix |
| - | - | - | - |
| N1 | Untracked files that must stay out of the commit: two temporary browser specs (one says "Never commit"; the Playwright run would pick both up), `PM_MOCKUp-UPDATED/`, two `Template … .docx`. `mockup.html` in this folder: owner decides | `frontend/e2e/tmp-back.spec.ts`, `frontend/e2e/zz-p0-click.spec.ts:5`, repo root | Stage by path |
| N2 | D2 changed one behaviour. The old `invalidateEprCycles` returned its promise, so starting a cycle or completing a stage stayed pending until the list was read again. `refreshScorecard` returns nothing, so the dialog can close while the old stage still shows for a moment. Data is not affected | `FE/pages/TLScorecardPage.tsx:150,195,206`, `FE/hooks/refreshScorecard.ts:14` | Return `Promise.all(...)` there, or keep the promise for this one |
| N3 | Deleting or editing a record refreshes `records`, `scorecard`, `escalations`, not `meeting-plans` or `team-members`. After an old or Manager meeting is deleted, its due date can stay wrong for up to 5 minutes. Older than this work, but the same defect as the one D2 fixed | `FE/components/records/useRecordActions.tsx:86` | Call `refreshAfterMeeting` for meetings |
| N4 | Item 84 still says every Team tab row has "Log meeting", which opens `LogMeetingDialog`. For a Line Manager it is now "Start 1-on-1" and the start dialog | `docs/workflow-invariants.md:300`, `FE/components/team/TeamTab.tsx:226` | One sentence |
| N5 | `start-options/` also answers people who cannot start a meeting (a Manager gets their squads, then `start/` refuses). Only the caller's own squads and months, so no leak | `TS/meeting_live.py:298` | None needed |

## Fixes of `full-audit.md`

| # | Real? | Evidence |
| - | - | - |
| 500 / T1 | Yes | `config/settings_e2e.py:22`, pinned by `config/test_settings_e2e.py` |
| M1 | Skipped, as stated | Owner decides; `core/utils/cadence.py` is unchanged |
| M2 | Yes | Warning before the start; the button waits for the months: `M/StartMeetingDialog.tsx:49-51,148`. Same rule as discard: `final_months`, `TS/meeting_live.py:293,307` |
| M3 | Yes | Both dialogs: `M/StartMeetingDialog.tsx:35`, `FE/components/team/RecurringMeetingPlanDialog.tsx:62`. Same `_leader_teams` as `check_own_team`: `TS/meeting_plans.py:30,58` |
| L1 | Yes | `FE/hooks/useActionItems.ts:118-143`. If the words are changed before the second try, both versions can be listed: acceptable |
| L2 | Yes | Text with a link: `M/TeamFields.tsx:48` |
| L3 | Yes | `M/ActionItems.tsx:279` |
| L4 | Yes | `plugins/year_close/services/archive_sets.py:193,249`; the count still equals the live count (tested) |
| L5 | Yes | `_open_minutes`, `TS/export_kinds.py:161,177` |

## Fixes of `design-dry-review.md`

- **P1-1 to P1-4: real.** Question before delete and focus after it (`M/ActionItems.tsx:212-279`), focus after "Add" and "Mark the rest present" (`M/AttendanceField.tsx:36-63`), refused fields marked (`FE/hooks/useMeetingAutosave.ts:225`), read-only text at full contrast and choices disabled (`M/fields.tsx:31`). The outer disabled `fieldset` is gone; each control in it is now `readOnly`, disabled or hidden.
- **P2-1 to P2-10: real**, by reading the code. The P3 items named as fixed are real too; the skipped ones are listed as skipped.
- **D1-D15: as stated**, with one difference in D2 (N2).

## Did the extractions keep behaviour?

| Area | Result |
| - | - |
| Names (D1) | Same result everywhere. My Records and the PM pages keep `''` for nobody (`TS/viewsets_my_records.py:21`, `TS/viewsets_pm.py:73`), and the "Manager" fallback stays (`TS/viewsets_pm.py:481`) |
| Refresh lists (D2) | Same keys, plus the additions meant as a fix and `team-members` after a Manager meeting. Timing: N2 |
| Schedule hook (D5) | Same calls, texts and keys. Each tab still closes its own dialog |
| `put_back` (D14) | Same: open, no closing meeting or date, revision + 1. Discard still goes without the closed-year check of `reopen`, as before |
| `current_leader_ids` (D15) | Same order, Line Manager first |
| `archive_sets` | Short minutes give the same row as before. Private notes stay out (tested) |
| Row ownership | The new route is listed with its reason (`apps/permissions/test_row_ownership_matrix.py:219`); it returns no person |

## Permissions and privacy

- **`start-options/`**: needs sign-in and the plugin right `view`; read-only. It uses only `request.user` and takes no parameter, so nobody can ask for another leader. Other leaders' squads and months, and inactive squads, are left out (tested).
- **Minutes:** the structured version always comes from `shared_view` and the fixed key lists (`TS/meeting_minutes.py:23,164`). Allocation and escalation are only in the partner version. No door returns `published_minutes`, and the minutes hold no private notes and no PM note.
- **Copy:** only the author's own meetings, in the version of the employee or squad. It asks the server, never the typed text, and escapes text in the HTML.
- **PDF:** `minutes_audience` (`TS/meeting_access.py:94`) follows the pages and is asked again for the data and the file name. Staff, other leaders and stopped shares get 403 (tested).
- **One deliberate tightening:** a hand share now also needs the reader to still have the PM role (`TS/meeting_access.py:64`).
- **Wording:** admins only (`IsAdminUser`), a stale version is refused. Migration 0020 is additive.

## Runs

- Django, 10 affected test modules, `--parallel 4`: 239 tests OK. `makemigrations --check`: no changes.
- Vitest (`tl_scorecard`, `components/meetings`, `pages/pm`, `SegmentedSwitch`): 79 files, 749 passed.
- `tsc`, eslint and prettier on changed files, ruff on the two plugins and `config`, the control, surface, modal and table-header audits: clean.

**NOT RUN:** full backend and vitest suites (as asked), PostgreSQL, a real PDF through Gotenberg, `npm run build`, any browser or Playwright flow. Focus, contrast and touch sizes were checked by reading and jsdom only; the browser results in `checks.md` are the author's.
