# Line Manager KPI calculation contract

What the TL Scorecard measures for a Line Manager, and how. Rules in full: `docs/workflow-invariants.md` item 91.
Meeting states (held, counted, visible, on time): `docs/lm-meetings.md` §Cadences and KPIs.

Implemented 2026-11-21 (PR #365, `afde5507`), follow-ups 2026-11-22. Decisions were locked by the KPI owner (the Line
Manager) with their Manager.

Code: `plugins/tl_scorecard/services.py` (`build_scorecard`, `SCORECARD_TARGETS_BY_ROLE`), `report_kpis.py` (`kpi_rows`,
`TARGETS`, `status_for`), `viewsets/scorecard.py` (masking), `snapshots.py`, `plugins/engagement/sla.py`.

## Common rules

- **Cohort** (`scope.scoreable_member_ids(leader)`): the leader's team members minus Managers, Line Managers and Project
  Managers. Link-based, keeps deactivated users.
- **Months** are Europe/Tirane months. Decision times are counted on Tirane dates.
- **Business days** elapsed: Monday to Friday from submission to decision, minus global public holidays, minus one, never
  below 0. A same-day decision is 0.
- **Status** (`status_for`, and `scorecardMeta.ts` on the cards): on track at the target or above, watch from
  `WATCH_SHARE` (0.8) of it, else off track. A target of 0 is lower-is-better. A missing value is `—`, never `0%`.
- **Targets** come from the first role in `SCORECARD_TARGETS_BY_ROLE`; only `albanian_tl` has an entry and every other
  viewer gets it. `onboarding_pct`, absences, PIPs and escalations use the static `TARGETS`. A target missing from the
  payload falls back to `TARGETS`. Editing the numbers needs an owner ruling.
- **Year scope** (`year_summary`): counts are summed over the months, percentages recomputed from those sums,
  point-in-time values taken from the last month.
- **Freeze:** month M freezes at 00:00 on day 10 of M+1 (`METRICS_FREEZE_DAY`, `core/utils/metrics_freeze.py`). Stored:
  team size, leave, overtime and meetings (with onboarding). Always live: reviews, promotion and Manager-sync
  year-to-date figures, targets, and the current idle, seniority, absence, PIP and escalation figures.
- Months frozen before 2026-11-21 lack `within_sla`, `pct_within_sla` and `onboarding_*`: every reader uses `.get()`,
  serializers declare them `required=False`, and the UI shows the request count or `—`. A new key must do the same.

## KPIs

| KPI (field) | Numerator / denominator | Target |
| - | - | - |
| Leave decided within 2 business days (`leave.pct_within_2_days`) | Decided at or under 2 business days / leave requests of the cohort submitted in the month and approved or rejected | None |
| Pending leave at month-end (`leave.pending_at_month_end`) | Still `pending` today, submitted before the month's end | None (a second line on the leave card) |
| OT approval turnaround (`overtime.avg_turnaround_days`) | Average business days of decided rows | None: context, never judged |
| OT decided within 2 working days (`overtime.pct_within_sla`) | Decided rows at or under 2 / decided rows of that month's submissions that the leader owns (`owned_by_leader_q`) | 100% |
| 1-on-1 compliance (`meetings.one_on_one_compliance_pct`) | Members with a counting 1-on-1 in the month / cohort, minus members skipped with a reason or on approved whole-day leave all month who had none | 100% |
| Manager syncs (`meetings.tl_sync_count`, `tl_sync_ytd`) | Counting Manager meetings; pace `ceil(26 x month / 12)` | 26 a year (biweekly); 45 (weekly) shown, never paced. The export row is a count with no target |
| Onboarding 1-on-1s within 14 days (`meetings.onboarding_pct`) | See below | 100% |
| Squad meetings with HBPR (`meetings.team_meetings_with_hrbp`) | Counting squad meetings with an HBPR attendee (template rows: marked present) | None |
| Minutes within 24 working-day hours (`meetings.team_meeting_notes_within_24h`) | Squad meetings on time (`docs/lm-meetings.md`) | None |
| Management reviews YTD (`review_deliveries_ytd`) | Reviews delivered up to the month's end | 12 a year, pro rata; none from January 2027 |
| Open idle flags (`idle.open_count`) | Current | None |
| Absences unaddressed over 5 working days (`absences.breached_5_day_sla`) | Current | 0 |
| PIPs pending HR approval (`pip.pending_approval_count`) | Current | 0 (a breach reads Watch) |
| Promotion ratio (`promotion.promoted_pct`) | Promoted in the year (`decided_on`) / team size. A promoted person the leader nominated who then left the team counts once and joins the size (2026-11-26); another leader's nominee outside the team does not | 3% |
| Escalation risks (`escalation_count`) | Current | 0 |
| EPR stages on time (`epr.stages[].pct_on_time`) | By stage due date | 31 March / 30 September / 31 December |
| Members with 5+ EPR goals, EPR stages with evidence (`epr`) | Counts | None |
| Junior/senior mix (`seniority`) | Counts | None defined |
| Team engagement (`EngagementSurveyResponse` average) | Monthly and annual privacy rules below | None |

Monthly engagement averages require at least three responses. Annual averages additionally require a frozen December
roster matching today's authorized roster and every contributing month's frozen roster, with at least three responses in
each contributing month. Otherwise the annual result and its count are suppressed.

## Locked decisions

- **D1, Manager syncs (2026-11-21):** either cadence is acceptable. The floor is 26; 45 is the upper option. The card names
  both and counts either as on track.
- **D2, onboarding:** a checkbox on the existing 1-on-1, visible in the record list, record detail, Visualize and every
  export (XLSX, PDF, both CSVs). Not available on `tl_sync` or `team_meeting`: the serializer rejects it, also on a PATCH
  that changes the type while the stored flag is true.
- **D3, not built (do not revisit):** turnover, female headcount, certification counts, onboarding plan approval and
  unauthorized-overtime pre-approval. They are HRIS data or new product surface.
- **D4, overtime:** 2 working days, one number for scorecard and engagement. Standby stays 5: the goal covers overtime only.
- **D5, onboarding eligibility** comes from the hire date, never from today.

## Onboarding

- Start = `profile.hire_date`, else the Tirane date of `date_joined`. `hire_date` is the real employment date (editable, and
  the users importer maps "start date" onto it); `date_joined` is only when the account was made, and old profiles were
  backfilled with `hire_date = date_joined`.
- Starts before `ONBOARDING_TRACKING_START` (2026-01-01, owner ruling 2026-11-26; it was 2026-12-01) are not counted. The
  date relies on real `hire_date` values for 2026 accounts.
- Due = start + `ONBOARDING_WINDOW_DAYS` (14 calendar days; working days would be an owner change).
- The obligation belongs to the month the due date falls in, not the hire month, so it cannot freeze before its deadline.
- Done = a counting `one_on_one` with that joiner, `onboarding_discussed=True`, `occurred_on` on or before the due date.
  No organizer filter: a meeting logged by the previous leader counts, so a transfer invents no miss.
- A leaver still counts (no `is_active` filter). No skip and no leave excuse: a conversation that did not happen is a miss.
- `onboarding_due == 0`: `onboarding_pct` is `None`. Judge the percentage, not the count.
- Never anchor eligibility on today (a miss would disappear) and never add `meeting_type='onboarding'` (two records for one
  conversation, and it would stop counting toward 1-on-1 compliance).
- `onboarding_discussed` is not in `tracked_fields`: a toggle notifies nobody.
- The joiner list (names, due, met on, held by) feeds the Excel Governance sheet and the report PDF and is computed separately from the frozen aggregate.
- The trend reads hire dates and onboarding meetings once (`TrendWindow`), separately from its organizer-filtered meetings.

## Overtime

- `OT_SLA_WORKING_DAYS` (`tl_scorecard/services.py`) and `SLA_WORKING_DAYS['overtime']` (`engagement/sla.py`) are both 2,
  each with a comment naming the other. Plugins never import each other, not even in tests; each suite pins its own.
  Standby is 5: do not harmonise them.
- Both the average and the share exclude global public holidays. The trend reuses `window.leave_holidays`.
- Do not judge the average: the goal says all overtime, and `status_for` has no lower-is-better branch for a non-zero value.
- A change to the engagement number moves live-month engagement scores for every leader; frozen months do not move.

## Privacy and exports

- A viewer who is not the leader or staff gets no 1-on-1 compliance or onboarding values (`_mask_one_on_one`). An HBPR-only
  viewer also gets no leave or overtime blocks, and no leave escalations.
- HBPR-only exports (`include_restricted=False`) drop the Leave, Overtime and Onboarding rows, and the PDF cover names
  neither the overtime nor the onboarding target. A new restricted KPI joins both places.
- Anything derived from 1-on-1s (the joiner list) is gated on owner-or-staff, never on `is_hbpr_only`: an HBPR who also
  holds HR or a leader role must not see it.
- Leader and staff exports carry the Summary rows, the Trend column, the Governance section, the PDF Meetings series and
  column, and "Onboarding discussed" in both CSVs (server: serializer keys; browser: `records/recordsCsv.ts`).
- Owner and staff exports include the onboarding aggregate. Excel Governance lists employee, meeting date and organizer.
  The report PDF lists employee, due date and completion date. Excel Trend includes onboarding as a percentage column and
  a percentage-chart series when the trend has at least two points and non-null onboarding data. The visual PDF includes
  the series when data exists.
- Run `plugins/tl_scorecard/test_hbpr_invariants.py` after any change here.

## Screen rules

- Cards judge against the payload's target (`slaTone`/`slaWell`/`slaBar`); onboarding and leave use 100.
- A cleared picker passes `""`, never `undefined` (`OptionSelect`, `MemberSelectField.tsx`).
- The record detail dialog separates its blocks with rules and shows the onboarding row for 1-on-1s only.
- Tone tokens only, no `dark:`; dialog width comes from `size`; no inline `<thead>` styling.

## Outside this contract

- **Frozen 26-person months (owner decision 2026-11-21):** the team changed on 9 November and October froze on 10 November,
  so October was scored against 7; September and earlier are frozen at 26. The owner corrects those in production. No
  backfill (it would use today's roster), no "team size override", no special month number. A correction script, if needed,
  is written and run separately with the affected months listed.
- **Not measured:** regretted turnover below 7% and 34% female headcount (Workday); certifications (Workday or a new Skills
  field); onboarding plan approval (D3); unauthorized overtime (no pre-approval concept); psychological safety (narrative);
  AI tool, pilots, idea surfaced (EPR evidence or `KPIEvidence`).
- **AI scripts** can be uploaded as `KPIEvidence` (`plugins/ticket_kpi/models.py`): one file per person per month, approval
  workflow, in year-end reports. `.py` and `.js` are not allowed; upload PDF, DOCX, TXT or a screenshot.
- **Goal document wording still to fix (owner's job):** "Zero unauthorized overtime" to "All overtime approved within 2
  working days"; "0 escalations due to administrative delays" to "0 open escalation risks at month-end"; "at least 45 TL
  syncs" plus "weekly/biweekly" to "at least 26 (biweekly) or 45 (weekly)"; "Balanced junior/senior ratio" to two explicit
  percentages; "Engagement at least 8.5/10" to "at least 8.5 where there are at least 3 responses"; "Promotion 3%/year" to
  "at least 1 promotion a year, or 3% where the team is 34 or more"; "12/12 team meetings" to "at least 12 a year, weekly =
  48"; "100% onboarding sign-offs" to "every new joiner has an onboarding 1-on-1 within 14 days"; "Turnover below 7%" and
  "34% female" to "contribute to"; "1 AI tool by mid-year" to a 30 September date (the EPR mid-year).

## Tests

Backend: `plugins/tl_scorecard/test_tl_scorecard*.py`, `test_scorecard_export_formats.py`, `test_meeting_counting.py`,
`test_hbpr_invariants.py`, `plugins/engagement/test_engagement_sla.py`. Frontend: `scorecardMeta.test.ts`,
`MemberSelectField.test.tsx`, `recordsCsv.test.ts`, `LogMeetingDialog.test.tsx`.

The 80–99% card band has only been checked by `scorecardMeta.test.ts`, never on a live month (2026-11-22).

```bash
py -3.14 manage.py makemigrations tl_scorecard
py -3.14 manage.py migrate
py -3.14 manage.py check
py -3.14 manage.py test plugins.tl_scorecard plugins.engagement
py -3.14 -m ruff check plugins/tl_scorecard plugins/engagement
cd frontend
npx vitest run src/plugins/tl_scorecard
npx tsc -b
npx eslint src/plugins/tl_scorecard
npx prettier --check "src/plugins/tl_scorecard/**/*.{ts,tsx}"
node scripts/table-header-audit.mjs
node scripts/modal-audit.mjs
npm run build
```
