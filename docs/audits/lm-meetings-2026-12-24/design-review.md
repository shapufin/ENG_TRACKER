# Design review: Word templates, updated mockup, our API (2026-12-24)

Compared: both `.docx` templates, `PM_MOCKUp-UPDATED/` (all seven `.md` files, meetings source, and the running app at 1440 and 390 px), our `mockup.html`, and the code at 5b791a35. `TS/` = `plugins/tl_scorecard/`.

**Verdict**
- The stored template covers every Word field except one: the current topic and presenter.
- Use the updated mockup's **layout**. Do not copy its **behaviour**: ten points break rulings or defaults (section 2).
- Admin-editable templates: **yes for the wording, no for the structure** (section 4).
- One defect to fix before the first real meeting: the shared copy stores neither headings nor section order (section 3).

## 1. Field by field

"Stored" = models and `meeting_template.py`. "API" = `live-meetings/`, `action-items/`. OK = present and right.

### 1:1

| Word template | Stored | API | Updated mockup | Do |
| - | - | - | - | - |
| Employee, client, Italian TL | `header`, names at start, several clients | Read-only | Client select, Italian TL free text, both editable | Keep ours, read-only. Label "Manager" (WI 52) |
| Date and month | `started_at`, `occurred_on` | Set at start | Editable any time | Keep ours: the date drives deadline and one-per-day. Wrong date: discard, enter again |
| Allocation Active / IDLE risk | OK, may be empty | OK | Preset "Active" | Start empty |
| Workload, autonomy, motivation 1-5 | OK, may be empty | OK | Preset 3, 4, 4; red, amber, blue | Start empty, one neutral colour. Scale meaning: Q4 |
| Standby and overtime load, calls | OK | OK | Preset "Normal", 0; label "(30d)" | Start empty; "this month", as in Word |
| 3 discussion topics, 1-2 bullets | OK, up to 12 bullets | OK | One text box each, with a hint line | Text box, one line = one bullet (section 5) |
| Topic hints and minutes (4 min) | Missing | Missing | Hints reworded, no minutes | Add Word's wording to the template texts |
| Actions: text, owner, due, status | OK, one row carried over | OK | Same, plus a bin icon | Add a narrow delete (step 4.0d) |
| Attrition risk, key signals, escalation topic and date | Own table | Own door, author only | Same block; risk preset "Low" | Start empty |
| Question guide: core, odd, even | Missing | Missing | Different, longer questions | Word's wording; the mockup and our draft both invented some |
| Not in Word | `onboarding_discussed` | OK | Missing | Keep, a KPI needs it |

### Squad meeting

| Word template | Stored | API | Updated mockup | Do |
| - | - | - | - | - |
| Date | OK | Set at start | Date, time and title editable | Keep ours; no title field |
| Weekly / bi-weekly | OK, also monthly | OK | OK | Keep |
| Attendees; absent, reason | Fixed reason list | OK | Free-text reason | Keep the list; take the click-to-toggle names |
| HBPR, PM as guests | OK | OK | Missing | Keep |
| 24-hour deadline | Working-day rule | OK | Plain +24 h | Keep ours |
| Priorities; Standby, blockers | OK | OK | OK, side by side | Take the layout |
| Topic A or B, summary | Own text per type | OK | One shared text | Keep ours |
| **Topic / presenter** | **Missing** | **Missing** | Title field, filled from the last meeting's "next" | **Add `topic_title`** (4.0b) |
| Team pulse 1-5 | OK | OK | Preset 4 for type B | Start empty |
| Actions, "Escalate to PM/HR?" | OK | OK | OK | Label "Escalate to PM/HBPR" |
| Next: type, presenter, topic | OK | OK, not carried forward | Carried forward | Carry forward (4.0b) |
| Not in Word | `pm_note` | OK | Missing | Keep, unless Q2 replaces it |

### Rules in the mockup's `.md` files

| Rule | Decision |
| - | - |
| One card level, hairline dividers, no thick left border, no colour-only status, mono numbers | Take; same as our two-surface rule |
| Plain metadata separated by dots, not pills; sticky header; lock panel; guide beside the page | Take |
| Text of 10-11 px, controls of 28-32 px, `slate`/`blue` classes, light only | Reject: 12 px minimum, 44 px on touch, tokens, light and dark (`docs/ui-control-kit.md`) |
| Phone tables become cards (COMPONENTS 6.2) | Take. The mockup breaks it itself: its action table is 640 px wide |
| Whole table row as `role="button"` | Reject; use our `DataTable` |
| Revision check, carry-over, separate private table (CHANGES section 4) | Already built. Our one row per item is safer than its `latest_meeting_id` |
| `.md` / `.txt` download, role switcher, "Reset demo", `legacy_v0` label | Leave out |

`CHANGES_BEFORE_OVERTIME.md` and the older implementation plan have nothing about these two templates.

## 2. Mockup against the owner's rulings

| # | Mockup | Seen | Ruling or default | Result |
| - | - | - | - | - |
| 1 | "Share Public MoM" on a 1:1 goes straight to the PM; there is no employee share | Run | Employee first; PM or HBPR by hand | Our two steps |
| 2 | Private notes are saved in `localStorage` | Run: marker found | Never in the browser | Our rule |
| 3 | PM drawer says private notes on "attrition risk" are left out, and `hasPrivateNotes` is sent | Run, code | Only the LM reads them; we give no hint that they exist | Remove |
| 4 | "Medical leave (half day)" shown to the PM | Run | General reasons only | Fixed list |
| 5 | Friday 15:00 is due Saturday 15:00 | Run | Weekends and holidays skipped | Server's `minutes_due_at` |
| 6 | Copied squad text prints `[ESCALATE TO PM/HR]` | Code | Never in squad minutes | `for_reader('squad')` |
| 7 | The PM reads full squad minutes | Run | N2 default: no | **Q2.** Word also says "send to Team & PM/HR" |
| 8 | "Unshare" clears the share time; share again resets it | Code | First share never moves | Our rule |
| 9 | Copy and export use live, unshared text | Code | Readers get the shared copy only | Copy after sharing |
| 10 | "Italian TL", "HRBP" on screen | Run | WI 52 | Manager, HBPR |

The 1:1 Word template also says Block 1 is "sent directly to PM/HR". The later ruling (manual share) wins.

**Missing in the mockup, kept from our draft:** Manager meetings, due list and schedules, past meetings, discard, "edited since sharing", conflict, offline, closed year, who can read it, dark theme.

**Measured at 390 px:** both live pages are 670 px wide inside a 390 px screen; the 1:1's sticky header is 159 px high; all 41 buttons and inputs on the 1:1 are under 44 px.

## 3. Fix before the first real meeting

1. **Headings are not in the shared copy.** `build_minutes()` stores bullets by key; headings come from the code when shown. A later wording change would alter the structured view of old minutes. (`shared_summary` is text and safe.)
2. **Section order is not kept.** `sections` is a JSON object, and PostgreSQL does not keep key order in `jsonb`. A view reading the stored copy could show Growth first. SQLite hides this.

One change fixes both: store sections as an ordered list of key, heading and bullets. No screen can start a template meeting yet, so no data needs converting if this ships before Phase 4.

## 4. Templates editable by the admin

| Option | Gives | Cost and risk | Choice |
| - | - | - | - |
| A. Wording in code | Stable | A release for each word | First version |
| **B. Admin edits the wording** | Headings, hints, questions without a release | One small table, one link, one page | **Recommended, after the live pages** |
| C. Admin adds, removes or reorders fields | Full freedom | Form builder; figures, privacy, PDF and tests can no longer rely on a field | No |
| D. Upload a `.docx` as template | Familiar | New library, unreliable parsing | No |

**Editable:** the section headings (3 for the 1:1; for the squad meeting 2 plus one per topic type), the hint under each, and the question guide (core, odd and even months). Plain text, with limits: heading 80 characters, hint 200, 8 questions per group of 300.

**Fixed in code**
- Section keys, number and order; every typed field, scale and choice: the API and later figures use them.
- The confidential panel, its label, "Only you can read this", and who can read what. Otherwise an admin could name a shared section "Private notes" and an LM would type secrets into it.
- Absence reasons, deadline rule, share steps, escalation rule.

**Smallest design**
- Table `MeetingTemplateText`: meeting type, texts, who, when. Saving always adds a row; rows are never edited or deleted. "Restore the original" adds a row with the built-in wording.
- `Meeting.template_text`: optional link, set at start to the newest row, protected from deletion. Empty = built-in wording.
- **History stays frozen twice:** a started meeting keeps its own row, and shared minutes carry their headings (section 3). A change affects only meetings started later. `template_version` stays 1; it marks the structure, not the wording.
- One page, `/admin/meeting-templates`: two tabs, live preview, "Publish" with a confirmation. If somebody published meanwhile: 409.
- **Access: `IsAdminUser`.** Do not use the plugin action `configure`: it is public to every signed-in user (`TS/plugin.py`).

**Migration cost:** one additive migration (a table and an empty column), no data conversion. Also check the user-delete query budget (one more user key) and take a Site Backup before and after the release.

**"Make the Word templates a cool design":** the live page and its PDF are that design. A Word download would need a new library and would be a second layout to maintain, so I suggest leaving it out.

## 5. Look to build

- **Page:** the mockup's single document card with hairline sections. Sticky header with name, date, save status, deadline and **one** primary button; Copy, PDF and Discard go in a menu. On a phone the primary button moves to the bottom bar.
- **Side column:** question guide, carried-over items, who can read this. Collapsed sections on a phone.
- **Writing:** auto-growing text box, each line a bullet, count shown near the limit. Faster in a live call than one field per bullet, and cut, paste and undo work without extra buttons. The 12 x 500 limit and the API stay as they are.
- **Scores:** `SegmentedSwitch`, which supports "not set". `OptionPills` does not: with no choice made, no option can be reached with Tab.
- **Meetings tab:** due list first, then one table with the filter All, 1:1, Squad, Manager. No figure cards.
- **Modern feel** comes from type, spacing, short motion (off for reduced motion) and finished states, using existing tokens only.

## 6. Open questions

| # | Question | Until answered |
| - | - | - |
| Q1 | Do you approve this look: the updated mockup's layout with the corrections in sections 2 and 5? | Screens 4.4-4.12 wait |
| Q2 | Should the PM read squad minutes? Your Word template and mockup say yes; today they read only your PM note. If yes: automatically, or by hand as for a 1:1? | No |
| Q3 | Admin editing: wording only, by admins only (not HR)? | Wording in code |
| Q4 | Workload 1-5: does 5 mean "too much" or "fine"? | Numbers without colour or words |
| Q5 | The employee's minutes show "Allocation: IDLE risk". Should they see it, or only the LM, PM and HBPR? | Shown, as built |

**NOT RUN:** our own test suites, screen reader, contrast measurement, Safari or Firefox, PostgreSQL (the `jsonb` point is known PostgreSQL behaviour, not tested here). Mockup dependencies were installed in a scratch copy, not in the repository.
