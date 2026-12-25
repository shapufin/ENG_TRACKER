# Design and DRY review: LM meetings (2026-12-25)

Read-only review of the working tree on `feat/LM-MEETINGS-REFACTOR` (3eef2435 plus uncommitted) against db34c93e. No code changed.

`M/` = `frontend/src/plugins/tl_scorecard/components/meetings/`, `F/` = `frontend/src/plugins/tl_scorecard/`, `B/` = `plugins/tl_scorecard/`.

**Verdict:** the screens follow the kit: tokens only, two surfaces, one clear primary per meeting page. No blocking design defect. Fix P1 before release; P2 is small. The best DRY gains are D1-D4.

## How it was checked

Rendered in Playwright Chromium on a scratch e2e database, 1440 and 390 px, light and dark: meetings tab, past-meeting dialog, 1:1 (empty, filled, read-only, refused save, conflict, menu, share dialog), squad (filled, read-only), templates (normal, error), My Records, HBPR view, PM list and panel. Read-only, refused and conflict states used altered API answers.

| Check | Result |
| - | - |
| Sideways page scroll at 390 and 1440 px | None on any screen |
| Same at 320 px (1:1, squad, meetings tab) | No page scroll; one control overflows (P2-6) |
| Text contrast, resting state | No miss in the new screens. Misses are in the app shell: search placeholder 3.32 light, 4.49 dark; notification count 4.38 dark |
| Controls without a name | None found |
| Sticky header on a phone | 87 px; 107 px with an error |
| `control`, `surface`, `modal`, `table-header` audits | Pass, 0 violations |

The contrast script reads solid and translucent backgrounds, not gradients, and skips disabled controls.

## Design findings

### P1

| # | Where | Finding | Smallest fix |
| - | - | - | - |
| P1-1 | `M/ActionItems.tsx:113-121`, `hooks/useActionItems.ts:140` | Delete removes an action at once: no question, no undo, next to Close. Clicked: gone, no dialog. Typed changes go too. The server refuses only items in a shared meeting | Ask with `ConfirmDialog` (`variant="destructive"`), naming the action |
| P1-2 | `M/ActionItems.tsx:118`, `M/AttendanceField.tsx:83-95` | Keyboard focus falls to `<body>` after deleting the last action and after "Add HBPR". Both measured. "Mark the rest present" (`:44-58`) also removes itself; not measured | Move focus to the "New action" box; after a guest is added, to that person's button |
| P1-3 | `hooks/useMeetingAutosave.ts:108-109,216-224`, `M/fields.tsx:104-114` | A refused value shows "Not saved: ..." only in the header. The field is not marked (`aria-invalid` stays null, measured), so in a long form the writer cannot see which one | The store already knows the refused fields: add them to the snapshot, name them with `fieldLabel`, set `aria-invalid` |
| P1-4 | `M/MeetingEditor.tsx:282-287,338-351,359`, `components/ui/SegmentedSwitch.tsx:44` | Read-only meeting. (a) `SegmentedSwitch` looks enabled: opacity 1, normal cursor, while fields beside it are at 0.5. (b) The text to be read is at 50% opacity, about 3.4:1 on white by calculation. (c) The page still says "Saves as you type", "until you share again" and offers an empty "Add an action" box | (a) Add the `disabled:` classes `Chip` has. (b, c) Hide the save status, share hint and add box; use `readOnly` on text boxes so they keep full contrast |

### P2

| # | Where | Finding | Smallest fix |
| - | - | - | - |
| P2-1 | `M/ConfidentialPanel.tsx:98-107`, `M/OneOnOneFields.tsx:61-73` | On touch the row is 44 px but only the label reacts: 216x16 and 121x28 px | Move `pointer-coarse:min-h-11` to the `Label`, with `flex items-center` |
| P2-2 | `F/components/team/RecurringMeetings.tsx:66-76,154-174` | Touch height 40 px, beside `OneOnOneSchedules` at 44 px on the same tab | D3 |
| P2-3 | `F/components/myRecords/OneOnOneTimeline.tsx:90` | The date of a meeting is a `<p>`, but its minutes have `<h3>`s. With several meetings, heading navigation reads "Action items, Action items" without a date | Make the date line an `<h3>` and the parts `<h4>` (a `level` prop on `MeetingMinutes`) |
| P2-4 | `M/RailCard.tsx:14-16`, `M/QuestionGuide.tsx:23` | "Question guide" is not a heading, so its `<h3>`s hang under the previous section | Wrap the title in `<h2>` inside `summary` |
| P2-5 | `M/MeetingsTab.tsx:63`, `M/MeetingEditor.tsx:272`, `M/DueMeetings.tsx:162` | The same person has another avatar colour in the list (amber) and on the meeting page (red): one uses the name, the others the id | `avatarSeed(name)` everywhere, as its own comment asks |
| P2-6 | `M/TeamFields.tsx:66,96` | At 320 px (400% zoom) the two topic buttons need 265 px in 252 px | Let the labels wrap in this `ChoiceField` |
| P2-7 | `M/MeetingEditor.tsx:213-231,402-406` | After sharing, a phone keeps a full-width bar with a disabled "Shared" button. With the header and bottom nav, about a third of the screen is chrome | Render the bar only while there is something to share |
| P2-8 | `F/components/records/MeetingSharing.tsx:76-80` | "once you share them with the squad" also shows after sharing | Text by `shared_at`: "can read the minutes" |
| P2-9 | `M/MeetingEditor.tsx:326-329` | "Discard meeting" looks like "Copy minutes" | `text-destructive`, as in `SidebarProfileMenu.tsx:129` |
| P2-10 | `M/SaveStatus.tsx:55-58` | `aria-live` changes from `off` to `polite` together with the text, and back on recovery. Screen readers may miss the failure and never hear "Saved" after it | Keep a constant `polite` region that holds text only for problems and the recovery |

### P3

- **Three spellings.** "1:1", "1-on-1" and "One-on-one" meet on one tab (`M/MeetingsTab.tsx:34`, `M/OneOnOneSchedules.tsx:46`) and in the PM panel, which says it three times but not with whom (`pages/pm/PmRecordDetailDrawer.tsx:99-110`). Pick one; see D4.
- **Page labels differ from the minutes.** "Workload" / "Workload pulse", "Calls this month, about" / "Approximate number of calls", "B · Improvement" / "Improvement and engagement". `B/meeting_minutes.py:95-112`, `M/meetingMeta.ts:40-43,81-94`.
- **Similar names in a row.** "Topic", "Topic and presenter", "Rotating Topic"; the first two labels also sit 2 px apart (`M/fields.tsx:33`, `M/TeamFields.tsx:66-72`). Suggest "Topic type" and `Label` in `ChoiceField`.
- **Two filled buttons on the Meetings tab:** "Visualize" (page header, existing) and "Start meeting". Make "Visualize" outline on this tab.
- **Loading skeleton** is `max-w-5xl`, the page 1360 px, so it jumps on wide screens (`F/pages/LiveMeetingPage.tsx:54`).
- **Text version of the minutes** prints due dates as `2027-01-15`; every screen uses `15/01/2027` (`B/meeting_minutes.py:145`). New shares only; stored text stays.
- **PM panel:** the "Shared summary" heading is smaller than the `<h3>`s inside it (`PmRecordDetailDrawer.tsx:180`).

## Duplication

Each extraction keeps behaviour unless the row says otherwise. Ordered by value.

| # | Copies | Smallest shared piece |
| - | - | - |
| D1 | **Display name**, `get_full_name() or username`: `B/meeting_live.py:45`, `meeting_minutes.py:25`, `viewsets_my_records.py:20`, `serializers_live.py:54,73`, `viewsets_shared.py:35,38`, `viewsets_templates.py:47`, `viewsets/records.py:201`, `export_kinds.py:112`; older ones in `meeting_plans.py:183`, `serializers.py:27`, `viewsets_pm.py:75`, `services.py:506` | One `display_name(user)` that returns None for no user. `viewsets_my_records` returns `''` today: use `display_name(u) or ''` there. Leave `viewsets_pm.py:480`, which falls back to "Manager" |
| D2 | **Query refresh lists** after a meeting change: `M/MeetingEditor.tsx:184-185,447-450`, `useStartMeeting.ts:18`, `DueMeetings.tsx:125`, `MeetingsTab.tsx:144`, `OneOnOneSchedules.tsx:19-22`, `team/RecurringMeetings.tsx:40-44`, `team/TeamTab.tsx:267-270`, `pages/TLScorecardPage.tsx:148-151` | `refreshScorecard(client, ...keys)` with typed keys. Keep each list as it is. They differ: a meeting logged from `TLScorecardPage` does not refresh `meeting-plans`, the same action in `MeetingsTab` does. Look at that as a separate fix |
| D3 | **44 px on touch** by hand, 23 lines in 14 of these files (`TOUCH` in `ActionItems.tsx:32` is a local start) | Two constants beside `controlSurface`: `touchTarget` and `touchTargetIcon`. Do not change the shared `Button` sizes: that affects the whole app |
| D4 | **Meeting type names:** `DueMeetings.tsx:42`, `MeetingsTab.tsx:33`, `StartMeetingDialog.tsx:15`, `MeetingEditor.tsx:277`, `copyMinutes.ts:11`, `MeetingTemplatesPage.tsx:24`, `team/meetingPlanMeta.ts:22`, `records/recordKinds.tsx:113`, `export/MeetingMinutesPrint.tsx:43` | `MEETING_NOUN` and `MEETING_SHORT` in `meetingMeta.ts`. Choosing one spelling changes visible text, so do it as a second step |
| D5 | **1-on-1 schedule** save, remove and confirm: `M/OneOnOneSchedules.tsx:19-42,107-116` and `team/TeamTab.tsx:267-287,488-498`. Skip twice: `DueMeetings.tsx:104-130`, `TeamTab.tsx:288-298` | `useOneOnOneSchedule()` with `save`, `remove`, `refresh`. Keep the two confirm texts and the skip toasts, which differ |
| D6 | **Section editor binding** (value, change, leave): `M/OneOnOneFields.tsx:76-85`, `M/TeamFields.tsx:41-50` | `TemplateSection` in `fields.tsx`, given `FieldsProps` and one section |
| D7 | **Inline error line**, `role="alert"` with danger text: 11 places in `M/`, `records/MeetingSharing.tsx`, `pages/MeetingTemplatesPage.tsx` | Move `ErrorText` out of `ActionItems.tsx:34` to `fields.tsx` with `id` and `className` |
| D8 | **Name rows** (Client, Manager, Line Manager, HBPR, PM): `M/MeetingEditor.tsx:95-101`, `export/MeetingMinutesPrint.tsx:30-36` | `headerRows(header)` beside `types/meetingMinutes.ts` |
| D9 | **Attendance and action lines:** `components/meetings/MeetingMinutes.tsx:40-46,70-72`, `M/copyMinutes.ts:22-34`, `export/MeetingMinutesPrint.tsx:60-67` | `actionFacts(item)` returning the list of facts, for the first two. Leave the separators and the print table alone: three layouts are not one component |
| D10 | **Pulsing loading box:** `M/MeetingsTab.tsx:216,266`, `M/ConfidentialPanel.tsx:172`, `pages/LiveMeetingPage.tsx:56`, `hbpr/SharedOneOnOnes.tsx:49` | `LoadingBlock({ label, className })` in the plugin. `SharedOneOnOnes` lacks the reduced-motion class and would gain it |
| D11 | **Error status by cast:** `hbpr/SharedOneOnOnes.tsx:42`, `pages/pm/PmRecordDetailDrawer.tsx:52` | Use `getErrorStatus` from `lib/api`, already used by `LiveMeetingPage` |
| D12 | **Detail field lists:** `B/meeting_minutes.py:13-18` and `B/serializers_live.py:33-43`; the type switch again in `serializers_live.py:99` and `meeting_live.py:205` | Do **not** derive one from the other: the minutes list is a privacy whitelist. Add a test that every serializer field is either in the minutes or named as left out |
| D13 | **Partner text or old text:** `B/viewsets_shared.py:32`, `B/viewsets_pm.py:162-168` | Keep both, one is SQL. A comment in each naming the other is enough |
| D14 | **Closing state of an item** (`open, None, None`, revision + 1): `B/meeting_actions.py:111`, `B/meeting_live.py:338-340` | `meeting_actions.put_back(item)`, without the year check, called by both |
| D15 | **Current leader ids:** `B/meeting_access.py:81`, `B/viewsets_my_records.py:70` | `current_leader_ids(profile)` in `meeting_access.py`, same order (the next 1-on-1 depends on it) |

**Leave as they are:** the limits repeated in `meetingBullets.ts` and `MeetingTemplatesPage.tsx:35-38` (the server checks them too, and comments say so); the `Stale*` serializers (needed for the API schema); `RecordShared`, `SquadMeetingShared` and `ManagerMeetingShared` (separate user preferences).

**Suggested order:** P1-1 to P1-4, then P2 with D3 and D7, then D1, D2, D5. Shared components (`SegmentedSwitch`) need the whole vitest run.

## NOT RUN

- UNMEASURED: hover and focus-ring contrast, axe, screen reader (P2-10 is from reading the code), forced colours, right-to-left, Safari, Firefox, a real phone.
- The skill's own render gates: they take HTML files, not a signed-in app. My scripts replaced them.
- Not looked at: the rendered PDF, clipboard paste, a due list with entries, offline state, the discard dialog, loading states, long names and long lists.
- vitest, Django tests, `tsc`, build, PostgreSQL: no code changed.
- One 500 on `share-with/` was "database is locked": SQLite with three of my runs at once. Not a finding.

## Status after the fix pass (2026-12-25, uncommitted)

**Design.** All P1 and P2 fixed, with these differences:

| # | Note |
| - | - |
| P1-2 | Also: Close and Reopen are one button, so the focus stays; after a share it goes to the name of the meeting; clearing a date goes to its field. Found by clicking: Radix gives the focus back only to a trigger of its own, so cancelling any dialog opened from state lost it. Fixed for delete, share, discard and stop sharing (`useDialogFocus`). **Other dialogs of the app opened this way have the same gap: not touched** |
| P1-3 | Also private notes and the note for the PM. On a phone the header names the field only; the reason is at the field |
| P1-4 | An action of a closed year is text, without controls. Attendance keeps its full contrast |
| P2-9 | `text-tone-danger-text`, not `text-destructive`: that one has 3.2:1 on the focused item in dark and 4.05:1 in light (from the token values); the token has 5.4:1. The profile menu still uses the old one |

**P3.** Fixed: loading width, dates in the text version (`15/01/2027`, new shares only), PM panel headings, "Visualize" outlined on the Meetings tab. Skipped, visible wording the owner should pick: the three spellings, page labels against minutes labels, "Topic" names.

**Duplication**

| # | Status |
| - | - |
| D1 | Done: `names.display_name`, every copy in the plugin. `viewsets_pm.py` keeps its "Manager" fallback |
| D2 | Done: `refreshScorecard`. **Real bug fixed:** a meeting logged from the page did not refresh `meeting-plans` and `team-members`, one logged from the Team tab not `records` and `meeting-plans`. Start, log and discard now share `refreshAfterMeeting` |
| D3 | Done: `touchTarget`, `touchTargetIcon` in `controlSurface.ts` |
| D4 | First step: `MEETING_NOUN`, `MEETING_SHORT`; no text changed. Left: `recordKinds`, `MeetingTemplatesPage` (other words) |
| D5 | Done: `useOneOnOneSchedule`. The two skips stay apart |
| D6, D8, D9, D10, D11, D14, D15 | Done: `TemplateSectionField`, `headerRows`, `actionFacts`, `LoadingBlock` (lists only), `getErrorStatus`, `put_back`, `current_leader_ids` |
| D7 | Partly: `ErrorText` in the meeting components. Left: `MeetingSharing`, `MeetingTemplatesPage` |
| D12 | Test only; the whitelist and the serializer stay two lists |
| D13 | Comments in both places |

Also found: Radix `Select` reports an empty value when a value arrives together with its options, which cleared a squad chosen in advance. `OptionSelect` ignores it.
