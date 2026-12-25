# Senior review: Phase 4 screens (2026-12-25)

Uncommitted work over 5b791a35: steps 4.4-4.13, 4.15, 4.16, migration 0019. `TS/` = `plugins/tl_scorecard/`, `FE/` = `frontend/src/plugins/tl_scorecard/`, `M/` = `FE/components/meetings/`. No code changed by this review.

**Verdict: two blocking findings, both lost text on the live page. No privacy leak and no permission defect found.** Findings marked "probe" were reproduced with component tests kept outside the repo.

## Blocking

**B1. Leaving by anything except a link loses typed words without a question** (`M/useLeaveGuard.tsx:25-35`, `M/MeetingEditor.tsx:154-162`).
- The guard catches clicks on links only. These exits go round it: the browser's Back button (also the phone's Back gesture), the command palette (`CommandPalette.tsx:157`), header search (`HeaderSearch.tsx:23`), the profile menu (`SidebarProfileMenu.tsx:125`) and an opened notification (`NotificationBell.tsx:62`).
- Lost, also when online: an unsent note for the PM, always; the text of a new or edited action when its box still has the focus (Back). Probe: page left, nothing sent, no dialog.
- `progress.md:163` says only an offline private note can be lost. That is not correct, and it names only the Back button.
- Fix direction: keep these words in the session copy as the public text does (not the private notes), and send action drafts on unmount. The in-app exits can use the `leave` that the guard already returns and nobody calls.

**B2. An action that is still being created does not count as unsaved** (`FE/hooks/useActionItems.ts:91`, `:126`, `:130`).
- `add()` empties the box before the server answers. From then on `unsaved` is false and `flush()` ignores the result of the write it waits for.
- Leave: type an action and click a link. The click blurs the box, which starts the create; the guard is off, the page goes, the create fails, the words are gone (probe).
- Share: type an action and click Share, then confirm while the create is under way. The create fails and the minutes are shared without the action (probe: `share` called once). This breaks "refused if one failed" (4.10).
- Fix direction: count writes under way as unsaved, and let `flush()` return false when one of them failed.

## Not blocking

| # | Finding | Where |
| - | - | - |
| N1 | Fix with B2. An action deleted or closed in another tab while this tab has a draft of it: the row disappears, the draft stays, `newest(id).text` throws. Every link on the page then does nothing and Share always fails until a reload (probe) | `FE/hooks/useActionItems.ts:82` |
| N2 | The page says "Piro can read this note." as soon as Send is clicked, also when the save was refused or offline (probe). After "Remove note" it looks removed while the PM still reads it. Only the header says "Not saved". Show it from the stored row | `M/TeamFields.tsx:151-154`, `M/MeetingEditor.tsx:333` |
| N3 | Leaving by link with public text that is refused, too long or in conflict asks nothing. The session copy brings it back in this tab; closing the tab loses it | `M/MeetingEditor.tsx:158-161` |
| N4 | Attendance: the detail dialog of staff and the HBPR lists everybody in a template squad meeting as "attendee", absent people too, because `attended` is not in that serializer | `TS/serializers.py` (`MeetingAttendeeSerializer`), `FE/components/records/recordDetails.tsx:58` |
| N5 | "Escalate to PM/HBPR" on a squad action never reaches the HBPR, who reads the squad text. `progress.md` lists the choice, but the button and the help text promise the opposite. Change the words on squad pages or ask the owner | `M/ActionItems.tsx:177`, `:212` |
| N6 | "Share again" also gives the PM or HBPR with an active share the new allocation and escalations. The dialog only says they read it "when you share it by hand". Say that current readers get the new version | `M/MeetingEditor.tsx`, share dialog |
| N7 | "Enter a past meeting" on a day that already has one opens it and drops the typed time without a word | `TS/meeting_live.py:183`, `M/useStartMeeting.ts` |
| N8 | An HBPR or PM added by mistake cannot be taken off, only marked absent, and then appears so in the minutes | `M/AttendanceField.tsx:83` |
| N9 | An old-form squad meeting can be shared with the PM by the API but no screen offers it; the old form stays until 5.6 | `FE/components/records/RecordDetailDialog.tsx:135` |
| N10 | Keep out of the commit: `e2e/zz-p0-click.spec.ts` ("Never commit"), `PM_MOCKUp-UPDATED/`, the two Word files | repo root, `frontend/e2e/` |

## Do the tests prove their claim?

Each rule was removed in memory and 57 tests run (share, discard, delete, visibility pins, plans).

| Rule removed | Result |
| - | - |
| PM needs a hand share for squad minutes | red (21) |
| Employee text without allocation | red (1) |
| Only the organizer shares by hand | red (1) |
| Discard keeps items a shared meeting lists | red (3) |
| Item delete refused once shared | red (5) |
| Discard reasons | red (2) |
| HBPR reads the partner text of a 1:1 | red (1) |
| Skip all | red (1) |
| Squad listed for the PM only when `shared_at` is set | **green: not proven.** The pin test clears `shared_at` while a PM note still lists the meeting. Not reachable today (nothing clears `shared_at`); add the case without a note. `TS/viewsets_pm.py:157` |
| `covers_meeting` for squad in `share-with` | green, but the PM is already looked up from the same pairing |

So the backend tests are sound although not written first. Frontend gaps: no test for any exit other than a link, for a create under way, or for a refused PM note. `MeetingEditor.test.tsx` "shares only after everything typed is saved" uses a server that answers at once, so it misses B2.

## Checked, no defect found

| Area | Result |
| - | - |
| PM doors | List, search, detail and Excel use one rule (`_meeting_minutes`); unshared, stopped or unpaired shows nothing, a note alone shows no minutes |
| Employee and squad | `shared_summary` only; no allocation, escalation, PM note or hint. `partner_summary` is read by the PM door and the HBPR 1:1 door only |
| Private notes | Own endpoint, `no-store`, `gcTime: 0`, no storage key, not in the main answer or the discard preview |
| Endpoints | `discard-preview`, item delete, `readers`, `share-with`, `stop-sharing`: author only, staff included in the refusal; `skip` with `all_due` goes through the owner's plan |
| review-p4a.md | B1, B2, N1, N5, N6, N8 fixed, no regression; their tests are green |
| Removed behaviour | Old form, Manager meeting log, Team tab schedules and old rows' Edit, Share, Delete are still there |
| Migration 0019 | One column with `db_default`, additive; no pending model change; applied in the dev DB |

## Commands

- `test_meeting_live`, `test_meeting_visibility`, `test_meeting_plans`, `test_meeting_template_models`: 162 OK.
- Vitest, 17 files (meetings, hooks, services, records, drafts, PM drawer, schedules): 213 passed. Own probes: 7 of 7 fail as described (B1 three, B2 two, N1, N2).
- `makemigrations --check`, eslint on the new folders, modal, control and surface audits: clean.

NOT RUN: any browser click (B1 and B2 are proven in jsdom, not in a real browser), the implementer's Playwright flows, full suites, `tsc -b`, `npm run build`, ruff, table-header audit, PostgreSQL locks. The frontend gate still needs its full vitest and build once after the fixes.
