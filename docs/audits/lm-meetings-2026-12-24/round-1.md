# LM meetings audit, round 1 (2026-12-24)

Read-only review of `survey.md` against the code. Nothing was run: findings come from reading code, and no production data was checked.
Path shorthand: `TS/` = `plugins/tl_scorecard/`, `FE/` = `frontend/src/plugins/tl_scorecard/components/`.
LM = Line Manager (`albanian_tl`), Manager = `italian_tl`, HBPR = HR business partner, PM = Project Manager.

## 1. What meetings exist, in plain words

| Meeting | What it is | Where it is stored | How it is scheduled | What it counts for |
| - | - | - | - | - |
| 1-on-1 | LM with one team member | `Meeting`, type `one_on_one` | `OneOnOnePlan` (per person) | Monthly 1-on-1 compliance, target 100% |
| Onboarding 1-on-1 | A 1-on-1 with a tick box, not a separate type | `Meeting.onboarding_discussed` | None; due 14 days after start | Onboarding percentage |
| Manager meeting | LM with their Manager | `Meeting`, type `tl_sync` | `MeetingPlan` (per Manager) | Year-to-date count, 26 or 45 a year |
| Squad meeting | LM with the whole team | `Meeting`, type `team_meeting` | `MeetingPlan` (per team) | Meetings held, "with HRBP", "notes within 24h" |
| HBPR partnership meeting | LM with their HBPR | `HbprGovernanceEvidence`, kind `cadence_meeting` | Cadence on the HBPR assignment | Held against expected, in the year-end pack |
| EPR stage review | LM with an employee: goals, mid-year, final | `EPRStageRecord` | Fixed due dates | EPR progress, not meeting figures |

- A plan never creates a meeting. It works out the next date; the LM then logs the meeting or skips it with a reason.
- PIPs, promotions and management reviews are records, not meetings. The engagement survey is not a meeting either.
- No meeting or plan creates a calendar event. No other app reads meetings except year close (archive and purge).
- Four hourly jobs run in the plugin: month freeze, HBPR cadence, 1-on-1 and squad/Manager reminders (`TS/plugin.py:15-18`).

## 2. How LM, HBPR and PM connect

- **LM is the only author.** The LM logs meetings, writes the notes and decides what to share. HBPR and PM are read-only on all of it.
- **HBPR link:** a dated assignment (`HbprAlbanianTlAssignment`), one open per LM. **PM link:** a separate dated pairing (`PmLineManagerAssignment`), one open per LM.
- HBPR and PM do not connect to each other. They meet only through the same LM, and each has its own page, API and rules.
- The HBPR has a meeting of their own with the LM. The PM has none; the PM only reads.
- When the HBPR attends a mid-year or final EPR, completing the stage also creates the partnership entry automatically (`TS/viewsets/epr.py:211-212`, `TS/hbpr_evidence.py:14`).

| Text or record | Employee | Manager | HBPR | PM |
| - | - | - | - | - |
| 1-on-1 exists | Once shared | No | Never | Yes, for the LM's current members |
| 1-on-1 shared summary | Yes | No | Never | Yes |
| Manager meeting shared summary | No | Yes | Yes | Yes |
| Squad meeting shared summary | Squad members | No | Yes | Never |
| Note for the PM (`pm_note`) | No | No | No | Yes, this is the PM's only view of a squad meeting |
| LM's private notes | No | No | Only if listed as an attendee | Never |
| HBPR partnership meeting | No | No | Yes | No |
| Recurring plans and skips | Next 1-on-1 date only | No | No | No |

## 3. Verified findings: wrong numbers and high impact

No data-loss or security finding. The two CRITICAL items are wrong numbers.

| ID | Severity | Finding | Evidence | Fix sketch |
| - | - | - | - | - |
| F1 | CRITICAL | A future-dated meeting is accepted and counts as held. It also pushes the next due date out, so reminders stop. The Team tab causes this by itself: "Log meeting" on an upcoming 1-on-1 fills in the future slot date, so a December 1-on-1 can be credited to January. HBPR evidence already refuses future dates. | No date check in `TS/serializers.py:214-236`; prefill `FE/team/TeamTab.tsx:458-461`; no `max` at `FE/LogMeetingDialog.tsx:306`; correct versions at `TS/serializers.py:666-672` and `FE/team/meetingPlanMeta.ts` (`meetingPlanLogDate`) | Refuse dates after `business_today()`; prefill the due date only when it is today or earlier |
| F2 | CRITICAL | "Team meetings with HRBP" is always 0 for meetings logged in the app. It counts attendees with the HRBP role, and no screen can add an attendee. The false 0 shows on the scorecard, charts, PDF and Excel. | Count `TS/services.py:321`; shown at `FE/scorecard/TeamGovernanceSection.tsx:183`, `TS/report_kpis.py:110`, `TS/excel_export.py:208`; no attendee call in `tlScorecardService.ts` and no other writer | Add "HBPR attended" to the squad meeting form, or remove the figure (D2) |
| F3 | HIGH | "Notes sent within 24h" does not measure sending. It compares when private notes were typed with when the row was created. A meeting logged three weeks late with notes passes; the squad may have received nothing. | `TS/services.py:322-325`; stamps `TS/viewsets/records.py:83-84,95-97`; label `FE/scorecard/TeamGovernanceSection.tsx:186` | Measure the first share against the meeting date, or rename it (D3) |
| F4 | HIGH | The HBPR is never alerted about Manager meetings, though they may read them and the alert says it covers them. The recipient check requires the other person to be in the LM's team; a Manager is not. No test covers this. | `TS/notification_types.py:491-494`; `apps/users/services/hbpr_scope.py:171` | Pass the organizer as the subject for governance meetings |
| F5 | HIGH | A meeting held one day late loses a whole slot. Weekly on Monday, held Tuesday 8 December: next due is Monday 21, not 14. This affects 1-on-1, squad, Manager and HBPR schedules. The HBPR pack still expects one a week, so coverage falls while the status says on track. | `core/utils/cadence.py:42-43`; expected count `TS/services.py:577-581` | Count from the planned weekday nearest to the actual date (D4) |

## 4. Verified findings: medium and low

| ID | Severity | Finding | Evidence | Fix sketch |
| - | - | - | - | - |
| F6 | MEDIUM | Schedule preview is wrong: after a meeting on the planned weekday, "Next meeting after your last one" shows that same past date. Monthly patterns can do the same. | `frontend/src/types/hbprAssignment.ts:155-169`; callers `FE/scorecard/HbprCadenceDialog.tsx:60`, `HbprAssignmentDialog.tsx:113` | Pass whether the anchor is a held meeting; share cases with the backend tests |
| F7 | MEDIUM | An LM who never met their HBPR is "not started", never "overdue", so the HBPR attention count misses them. The reminder job does send "overdue" for the same LM. | `apps/users/services/hbpr_assignments.py:305`; `TS/services_hbpr.py:236`; `TS/reminders.py:42` | Treat not started and past the first slot as overdue (D5) |
| F8 | MEDIUM | The API accepts anyone, even the LM themself, as the other side of a Manager meeting, and it counts to the 26/45 target. Plans, the form and the PM view all require a Manager. An old test allows it on purpose. | `TS/viewsets/records.py:71-85`; `TS/meeting_plans.py:65-70`; `TS/test_tl_scorecard_events.py:68` | Reuse the plan's rule on create (D6) |
| F9 | MEDIUM | A squad meeting can be logged for any team, not only the LM's own. No summary leaks, because squad readers are checked against their leader. | `TS/viewsets/records.py:77-78`; reader check `TS/viewsets_my_records.py:41-54` | Reuse `_leader_teams` on create |
| F10 | MEDIUM | A PM loses past Manager meetings when that Manager leaves or changes role. The HBPR keeps them. | `TS/viewsets_pm.py:166-169` | Drop the active check for past rows (D7) |
| F11 | MEDIUM | Sharing a squad summary alerts the HBPR but no squad member. Re-sharing a summary closed since before 22 December also alerts nobody. | `TS/signals.py:55-57` | Alert squad readers on first opening (D8) |
| F12 | MEDIUM | An LM can delete a shared or already counted meeting. The frozen month keeps it, the live yearly count drops. HBPR evidence cannot be deleted. | `FE/records/recordKinds.tsx:174`; no `destroy` in `TS/viewsets/records.py:43-121` | Refuse deletion once shared or once the month is frozen (D9) |
| F13 | LOW | Attendee notes: no attendee can save theirs (only the organizer reaches the row), yet the organizer can overwrite them by PATCH. | `TS/viewsets/records.py:139-163`; `TS/serializers.py:166-170` | Make `notes` read-only; remove the dead action |
| F14 | LOW | Correcting "HBPR attended" on a completed EPR stage does not update the partnership log. | `TS/viewsets/epr.py:255-257`; `TS/serializers.py:432-439` | Call the same writer on correction |
| F15 | LOW | Overdue squad/Manager meetings must be skipped one at a time; 1-on-1s can be skipped together. | `FE/team/RecurringMeetings.tsx:267` | Reuse the skip-all path |
| F16 | LOW | Year archive prints "Meeting (tl_sync)", names no team on squad rows, and leaves out skips and their reasons. | `plugins/year_close/services/archive_sets.py:188-192`; `retention.py:397` | Use display names; add skips |
| F17 | LOW | The Manager's alert says "Your team leader added something to your records". | `TS/notification_types.py:68,71` | Separate wording for Manager meetings |
| F18 | LOW | Item 103(i) says PMs see no team meetings; the 22 December ruling shows them when a PM note exists. | `docs/workflow-invariants.md:361`; `docs/hbpr-and-scorecard.md:594-597` | Correct item 103(i) |

## 5. Duplication

- **Three schedules:** `OneOnOnePlan`, `MeetingPlan` and the HBPR assignment cadence. The date maths is shared (`core/utils/cadence.py`), which is why F5 affects all three.
- **Two near-copies of the slot engine:** `next_slots` in `TS/one_on_one.py` and `TS/meeting_plans.py` (last held, last skip, holidays, leave, status). Only the leave owner differs.
- **A second copy of the date maths** in the frontend, already wrong (F6).
- **Three schedule dialogs** around one shared field group: `OneOnOnePlanDialog`, `RecurringMeetingPlanDialog`, `HbprCadenceDialog`. Each repeats the same monthly weekday clean-up.
- **Two "which date to log" rules:** one correct, one not (F1).
- **One LM, three places:** 1-on-1 and squad/Manager plans on the Team tab, HBPR meetings on the Evidence tab, history on the Records tab. No single "what is due next" list.
- **HBPR and PM record views are separate code on purpose.** HBPR reuses the LM viewsets; PM has its own whitelist API. Merging them would risk the privacy rules, so leave them apart.

## 6. Survey claims corrected

| Survey claim | Verdict |
| - | - |
| EPR attendance is recorded twice and unlinked | Wrong. Completing a stage creates the partnership row (`TS/hbpr_evidence.py`). Only later corrections drift (F14). |
| 1-on-1s skip the "open to participants" flag by omission | Not a bug. The flag exists because squad and Manager summaries were unreadable before 22 December; employees could always read theirs (`TS/models.py:69-72`). |
| Attendee notes may leak through the nested list | Wrong. The nested serializer blanks them for everyone but the attendee and staff (`TS/serializers.py:184-190`). |
| A new PM reading older notes is a gap | Not a bug. Written ruling, pinned by `test_meeting_pm_note.py`. |
| HBPR evidence and meeting reads follow different freshness rules | Mostly wrong. Both need the LM to be active and the assignment started. Evidence of ended assignments stays readable on purpose; the "moved subject" rule is about employees. |
| Plans are deleted but skips survive | By design: a plan is a setting, a skip is history. |
| PIP has no meeting link | True, but no rule asks for one. A product choice, not a defect. |
| PM pairing keeps Manager meetings only while the Manager is active | Confirmed (F10). |
| Engagement SLA has no meeting types; onboarding tick alerts nobody | Confirmed, both by ruling. |
| PM records export is cut short with a notice | Out of date. The Excel export is complete up to 20,000 rows or refused (`TS/viewsets_pm.py:53`). |

## 7. Unmerged commits (`fix/pm-integrations`, 4 commits)

- Every finding F1-F18 also exists on `origin/main` (40cd9a5c). None was caused by the unmerged commits.
- They touch one backend meeting file, `TS/viewsets_pm.py`: promotion decision notes are hidden from PMs. The meeting query is unchanged.
- They touch no file under `frontend/src/plugins/tl_scorecard`, `core/utils/cadence.py` or the HBPR code.
- They rewrite parts of `docs/workflow-invariants.md` and several `frontend/src/pages/pm/` files. F10, F18 and any PM screen work depend on them.
- The uncommitted leave and table edits in the main checkout belong to another session and do not overlap with meetings.

## 8. Risk ranking for a refactor

1. **Privacy.** 1-on-1s must stay invisible to the HBPR through every door, and squad summaries to the PM. Any merge of tables or APIs puts this at risk.
2. **Numbers.** Fixing F1, F3 or F5 changes live figures. Frozen months keep their stored values, so old and new months will not be comparable.
3. **Production rows.** Count existing future-dated meetings and Manager meetings without a Manager before release. Not checked here.
4. **HBPR evidence.** It is protected from deletion and tied to the assignment. Do not migrate it into `Meeting`.
5. **Shared date maths.** One change to `cadence.py` moves four kinds of schedule at once.
6. **HBPR attendance.** Listing the HBPR as an attendee opens the LM's private notes to them today (`TS/serializers.py:239-248`). Fixing F2 without closing this would leak notes.

NOT RUN: tests, builds, servers, browser checks and production queries (read-only brief).
