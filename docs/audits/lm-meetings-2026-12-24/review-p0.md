# Senior review: Phase 0, and readiness of Phase 1 (2026-12-24)

Read-only review of the uncommitted diff on `feat/LM-MEETINGS-REFACTOR` (db34c93e). `TS/` = `plugins/tl_scorecard/`, `FE/` = `frontend/src/plugins/tl_scorecard/`.

## A. Phase 0

**Verdict: no blocking findings.** Steps 0.2 to 0.8 do what the plan asks.

Doors checked for private meeting `notes`:

| Door | Result |
| - | - |
| Meeting list and detail | Blank unless organizer or staff (`TS/serializers.py`, `MeetingSerializer.to_representation`) |
| Search `?q=` | `notes` and `pm_note` match only on own rows, or for staff (`private_search_fields` in `TS/viewsets/records.py`; `apply_search` in `core/mixins/viewer_scope.py`). An attendee cannot probe |
| Server CSV, browser CSV | Column dropped; focus uses the shared summary only |
| HBPR records | Reuses `MeetingViewSet`, squad and Manager meetings only (`TS/hbpr_records.py:55-57`) |
| PM list, detail, Excel | `notes` never selected (`TS/viewsets_pm.py`, `.only(...)`) |
| My Records | Shared summary only (`TS/viewsets_my_records.py:21-79`) |
| Scorecard Excel | No meeting notes read (`TS/services.py`, `TS/excel_export.py`); the PDF bodies were not opened |
| Alerts | Fixed text, no notes, in the types read (`TS/notification_types.py`) |
| Year archive | Shared summary only (`plugins/year_close/services/archive_sets.py:188-192`) |

Existing users: old future-dated rows stay editable, and no frontend source calls the removed route.

**Non-blocking**

| # | Finding | Fix |
| - | - | - |
| N-1 | `docs/workflow-invariants.md:234` still cites `MeetingAttendeeViewSet` and the deleted test `test_meeting_attendees_list_is_ordered_and_warns_none` as its pin | Name a live viewset, drop the pin |
| N-2 | The comment above `MeetingAttendee.notes` in `TS/models.py` says "visible to that attendee and staff only"; now no API returns them | Change the comment, no migration |
| N-3 | `docs/hbpr-and-scorecard.md:20` lost its grammar: "never approves a PIP, decides a promotion (HR/staff do)" | "never approves a PIP or decides a promotion" |
| N-4 | Item 91(k), `docs/workflow-invariants.md:337`: "attendees included out" is unreadable | "attendees do not read them" |
| N-5 | The server CSV still has `reference_url`, now private like `notes` (`csv_exclude` in `TS/viewsets/records.py`). Only organizer and staff get it, and the ruling names notes only | Owner may add it to `csv_exclude` |
| N-6 | Plan rule 3 wants light and dark clicks; `checks.md` records light only for 0.3, 0.5, 0.7. The edited e2e spec was not run | Do both before the PR |

## B. Phase 1

**The old rows were not safe to hand over.** `plan.md` 1.1-1.10, `report.md` d, f, h and `checks.md` are corrected.

| # | Problem in the old steps | Now |
| - | - | - |
| B-1 | The PM reads a 1:1 `pm_note` on save. After 1.5 that stops, but the form still says "Shared with ... when you save" (`FE/components/LogMeetingDialog.tsx`) and the share helper names the PM (`meetingShareCopy.ts`) | Copy and its tests added to 1.8 |
| B-2 | The LM screen needs "who can read it now", with no API. Adding it to `MeetingSerializer` would also put it in the CSV | Separate `readers/` action in 1.4 |
| B-3 | 1.5 must know which PM asks; `PmScope` does not carry it | `pm_user_id` on `PmScope`; `pm_scope.py` added to the files |
| B-4 | `HbprScope.member_ids` joins all LMs of an HBPR, so an employee moved between two of them would stay readable | 1.3 checks the employee against that LM only |
| B-5 | Staff pass `get_object`, so "only the author" fails without its own check | 403 cases listed in 1.4 |
| B-6 | 1.7 offered to alert from the action; notifications is an optional plugin | Signal receiver only |
| B-7 | One share per reader left a former PM's share active beside the successor's | One active share per role |
| B-8 | `test_pm_scorecard_api.py` builds 1:1s in `setUp`, so more tests change than report h named | List extended |
| B-9 | The route walker skips a viewset without `get_queryset`, so 1.6 could go untested | Viewset shape fixed in 1.6 |

**Behaviour to know:** if a pairing ends and the same PM is paired again with no other share in between, the old share works again. This follows report f; the LM can stop it.

**Ready:** yes. N1, N2 and step 0.1 do not block it. First step: 1.1.
NOT RUN: tests, servers, browser. This review relies on the reported green runs.
