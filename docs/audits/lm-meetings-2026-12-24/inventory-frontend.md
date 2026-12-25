# Frontend meeting inventory (2026-12-24)

Read-only. Branch feat/LM-MEETINGS-REFACTOR (= main db34c93e). Nothing was run: no tests, no servers, no browser. Findings come from reading code and from reference searches. `FE/` = `frontend/src/plugins/tl_scorecard/`. Paths are relative to the repo root. The earlier round-1.md was skimmed for orientation only; its claims were not re-checked.

Scope note: "pulse" in this frontend means the engagement or annual pulse survey, not a meeting metric. See section 8.

## 1. Types (the data shape the UI reads)

- `FE/types/tlScorecard.ts:181` MeetingKind = one_on_one | tl_sync | team_meeting. `:183` MeetingAttendeeRole. `:185` MeetingAttendee, `:195` Meeting (fields: occurred_on :203, notes :204, shared_summary :205, shared_at :206, pm_note :208, attendees :209, notes_published_at :210, reference_url :211, recorded_by :212, onboarding_discussed about :215).
- `FE/types/tlScorecard.ts:622` MeetingPlanType (team_meeting | tl_sync), `:624` MeetingPlanStatus (overdue | due | upcoming | inactive), `:627` MeetingPlan, `:649` MeetingPlanPayload.
- `FE/types/tlScorecard.ts:594` meetings block in the scorecard payload; `:380` YearEndPackEvidenceRow.meetings.
- `FE/types/myRecords.ts:44` MyNextOneOnOne, `:53` next_one_on_one on the my-records payload.
- `action_items` string fields exist at `FE/types/tlScorecard.ts:357`, `:484` and `:547`. A grep for action_items across FE found no consumer outside the types file. Action items have no UI in the frontend.
- No type or field for "pulse score" on a meeting. The only pulse data is the engagement survey, shown in `FE/components/scorecard/ScorecardOverview.tsx:257-330`.

## 2. API client (FE/services/tlScorecardService.ts, base `/tl-scorecard` via BASE)

- `:126-135` createMeeting (POST meetings/). Called from `FE/pages/TLScorecardPage.tsx:321` and `FE/components/team/TeamTab.tsx:463`, `FE/components/team/RecurringMeetings.tsx:289`.
- `:138-141` getMyProjectManager (GET meetings/project-manager/). Called from `FE/components/LogMeetingDialog.tsx:99` and `FE/components/records/useRecordActions.tsx:99`.
- `:180` listMeetingPlans, `:183-184` saveMeetingPlan, `:187` removeMeetingPlan, `:190-191` skipMeetingPlan (all used by `FE/components/team/RecurringMeetings.tsx`).
- `:176` skipOneOnOne (used by `FE/components/team/TeamTab.tsx:285`).
- `:208` listMeetings (GET meetings). Used by `FE/components/records/recordKinds.tsx:158`.
- `:218` shareMeeting (POST meetings/{id}/share/). Used by `FE/components/records/useRecordActions.tsx:31`.
- `:152` createIdleStatusUpdate is not meeting-related; it is only reached from `useRecordActions.tsx:167`.
- setOneOnOnePlans and clearOneOnOnePlans are used by `FE/components/team/TeamTab.tsx:267` and `:275`.
- No meeting-specific client function edits a meeting's notes after creation. The edit path uses the generic `updateRecord` PATCH in the same service file, reached from `FE/components/records/EditRecordDialog.tsx` via `useRecordActions.tsx:177`.

## 3. Pages, tabs, dialogs, forms, tables (who sees what)

Routes and sidebar (backend manifest, then frontend map):
- `plugins/tl_scorecard/plugin.py:65-93` routes: /tl-scorecard (:67), /tl-scorecard/visualize (:72), /my-records (:77), /hbpr (:89).
- `plugins/tl_scorecard/plugin.py:96-107` sidebar-nav slots: TLScorecardSidebarLink, HbprSidebarLink, MyRecordsSidebarLink.
- `frontend/src/plugins/index.ts:267-279` maps those component names. `frontend/src/plugins/tlScorecardRoute.tsx:17` and `:117` mount TLScorecardPage.

Line Manager (LM) workspace, `FE/pages/TLScorecardPage.tsx`:
- Team tab mounts TeamTab at `:389`. Records tab mounts RecordsTab at `:396`. LogMeetingDialog mounted at `:317`, with onCreate at `:321` calling createMeetingMutation (defined `:155`).
- `FE/components/team/TeamTab.tsx`: `:244` component; `:70` NextOneOnOne cell; `:111` TEAM_CARD; `:327` and `:397` RecurringMeetings (two mounts in exclusive branches: empty-team early return vs main view, so not a duplicate render). OneOnOnePlanDialog at `:444`, LogMeetingDialog at `:455`, SkipOneOnOneDialog at `:468`.
- `FE/components/team/RecurringMeetings.tsx:39` component. Plan list, add/edit/skip/remove, log-from-plan (LogMeetingDialog at `:278`). Dialogs: RecurringMeetingPlanDialog (`:250`), SkipOneOnOneDialog (`:262`).
- `FE/components/team/TeamMemberDetailPanel.tsx:75` shows a member's meeting plan status, moved note (`:355`), and skip button gated by canSkip (`:362`).
- `FE/components/team/OneOnOnePlanDialog.tsx:23`, `SkipOneOnOneDialog.tsx:24`, `RecurringMeetingPlanDialog.tsx:53`.
- LogMeetingDialog (`FE/components/LogMeetingDialog.tsx:52`): the one form for all meeting types. Fields: meeting type select, counterparty, team, occurred_on, notes (Textarea `:315`, label "Notes" in FieldLabel), reference_url, onboarding checkbox (`:290`, one_on_one only), pm_note (Textarea `:327`), read-only pm_note (`:344`). Submit label at `:192`. Save is manual: handleSubmit at `:154`, canSubmit at ~`:147-152`, calls `onCreate` (prop at `:28`). No autosave.
- `FE/components/records/RecordsTab.tsx:44` page size 8, `:69` component. Lists meetings through RecordListPanel and RecordStrip. Create labels at `:49`.
- `FE/components/records/RecordListPanel.tsx:109` table; row actions at `:70-98`, with approve and reject always visible (`:98`).
- `FE/components/records/RecordDetailDialog.tsx:93` shows detail. Meeting detail block in `FE/components/records/recordDetails.tsx:130-146` (shared summary `:133-137`, PM-note `:144-145`, attendees, notes).
- `FE/components/records/useRecordActions.tsx:25-31` "share" action: title "Share a summary", calls shareMeeting. Share copy from `FE/components/records/meetingShareCopy.ts:13` used at `useRecordActions.tsx:106-108`. Share dialog mounted via NoteActionDialog at `:217`.
- `FE/components/records/NoteActionDialog.tsx:20` component; one free-text Textarea at `:63`; used for share summary and other state actions. Manual submit.
- `FE/components/records/EditRecordDialog.tsx:26` edit dialog, generic (not meeting-specific); mounted at `useRecordActions.tsx:177`.
- `FE/components/records/recordKinds.tsx:111` MEETING_LABELS; `:158` the meetings RECORD_CONFIG (fetch listMeetings).
- `FE/components/records/recordsCsv.ts:5` RECORDS_CSV_COLUMNS, `:27` recordsToCsv. Used for CSV export of record lists.

My Records (employee view), `FE/pages/MyRecordsPage.tsx`:
- Tabs: reviews (`:89`), one-on-ones (`:92`), squad-meetings (`:96`), manager-syncs (`:101`), coaching (`:106`).
- `:121`, `:125`, `:134` render `FE/components/myRecords/OneOnOneTimeline.tsx:30` with items; `TimelineEntry` at `:12`.
- Read-only for employees; no meeting create or edit controls found on this page.

HBPR workspace, `FE/pages/HbprWorkspacePage.tsx`:
- AssignedLeadersTable (`FE/components/hbpr/AssignedLeadersTable.tsx`) uses nextMeetingSlot from `FE/components/hbpr/hbprMeta.ts:56` and CADENCE_STATUS_TONE (`hbprMeta.ts:27`).
- HbprRecordExplorer (`FE/components/hbpr/HbprRecordExplorer.tsx:73`) with filters (`:43`), CSV button (`HbprRecordsCsvButton.tsx:21`).
- HbprEvidenceTimeline (`FE/components/hbpr/HbprEvidenceTimeline.tsx`) lists cadence_meeting evidence; ExportButton at `:17` import.
- Scorecard HBPR section `FE/components/scorecard/HbprPartnershipSection.tsx`: HbprEvidenceDialog mount `:545`, HbprCadenceDialog mount `:560`.
- `FE/components/scorecard/HbprEvidenceDialog.tsx:42`, KINDS `:17` (cadence_meeting, epr_mid_year, epr_year_end). `FE/components/scorecard/HbprCadenceDialog.tsx:27` (cadence form). `FE/components/partnership/GroupedEvidenceList.tsx`, `FE/components/partnership/AttendedEmployees.tsx:8`, `FE/components/hbpr/LeaderEprNotes.tsx:31`.
- `FE/components/hbpr/hbprMeta.ts:56` nextMeetingSlot (tested by `FE/components/hbpr/nextMeetingSlot.test.ts`).
- `frontend/src/components/hbpr/CadenceScheduleFields.tsx` (shared cadence form, outside FE) exists; its consumers were not traced.

Project Manager (PM), `frontend/src/pages/pm/`:
- `PmRecordDetailDrawer.tsx:62` isSquadMeeting; `:158` squad-meeting branch in the drawer.
- `PmScorecardRecords.tsx:85` meeting icon, `:204` "Meeting" filter option, `:408` and `:441` show "Shared" for a meeting with a note.
- `PmLineManagerDetailPage.tsx:128-130` loads latest shared meeting note via `pmLatestSharedNote.ts:3` (loadLatestSharedNote, type "meeting").
- PM is read-only for meetings: no create, edit or share control found in `frontend/src/pages/pm/`.

Admin: `frontend/src/pages/admin/components/HbprAssignmentDialog.tsx` and `HbprStatsCards.tsx` mention meetings (cadence); not inspected in depth.

## 4. Save behaviour

- All meeting saves are manual: LogMeetingDialog submit (`LogMeetingDialog.tsx:154`), NoteActionDialog submit, RecurringMeetingPlanDialog and OneOnOnePlanDialog submit. No autosave or draft save exists for meeting notes.
- Error handling: handleSubmit (`LogMeetingDialog.tsx:154`) has a catch that leaves the dialog open for retry; the caller reports the error. Success closes the dialog. The create mutation is `TLScorecardPage.tsx:155`; its cache invalidation was not read.
- `FE/components/records/useRecordActions.tsx:84` INVALIDATED = records, scorecard, escalations.

## 5. Reusable pieces (for a meeting minutes document)

Frontend:
- Debounce hook: `frontend/src/hooks/useDebouncedValue.ts` (used by about 12 files, for example `frontend/src/pages/team/TeamManagementPage.tsx`). No `useAutosave` hook exists in frontend/src.
- Rich text: none. No tiptap, quill, lexical, slate, draft-js or prosemirror in `frontend/package.json`. Notes are plain Textarea (LogMeetingDialog `:315`, NoteActionDialog `:63`).
- Clipboard: `navigator.clipboard.writeText` at `frontend/src/components/auth/BackupCodesPanel.tsx:30`. Meeting copy/share text uses meetingShareCopy (`FE/components/records/meetingShareCopy.ts:13`), not a clipboard button.
- Email / mailto: none found in meeting code. `mailto:` does not appear under frontend/src.
- Print pipeline: `frontend/src/export/` (ExportRoute.tsx, PrintDocument.tsx, printBodies.ts, print.css, components/PrintTable.tsx:18, components/PrintCover.tsx:7). Registry `frontend/src/export/printBodies.ts:18-20` maps tl-scorecard-report, tl-scorecard-visual, tl-scorecard-evidence to `FE/export/` bodies. A minutes page would add one entry here plus one body component.
- Existing printable bodies in FE: `FE/export/TLScorecardReportPrint.tsx`, `FE/export/TLScorecardVisualPrint.tsx`, `FE/export/EvidencePackPrint.tsx:26` (uses PrintCover, PrintKpiStrip, PrintTable).
- Export button: `FE/components/ExportButton.tsx:37`. Calls `exportService.renderPdf("tl_scorecard.report", ...)` at `:51` and `tlScorecardService.exportSummary` at `:59`. Download helper `@/lib/download`.
- Excel/CSV: `plugins/tl_scorecard/excel_export.py` (XlsxWriter) and `FE/components/records/recordsCsv.ts:27`.
- OnlyOffice: `frontend/src/plugins/onboarding/lib/officeFiles.ts:3` isEditableOffice, `frontend/src/plugins/onboarding/pages/DocumentEditorPage.tsx`, backend `plugins/onboarding/office_integration.py`. Not used by tl_scorecard. Could be reused for an editable DOCX only if the minutes are stored as files; not evaluated further.

Backend (for context; not inventoried in depth, see inventory-backend.md):
- PDF via Gotenberg: `core/utils/pdf_render.py:115` render_url_to_pdf (takes a URL and expects a print route), `:158` render_url_to_png. Callers: `apps/reports/export_views.py:115`, `plugins/payroll/services/export_service.py:587`, `plugins/analytics/reports.py:604`.
- Export kinds: `plugins/tl_scorecard/export_kinds.py:8` imports the registry (`apps/reports/export_registry.py`). Registration calls were not found by name in that file; not verified.
- DOCX: no DOCX library in `requirements.txt`. Grep for docx, reportlab, weasy found no match in apps/ or plugins/. Creating DOCX would add a dependency (needs approval per CLAUDE.md).
- Spreadsheet: `requirements.txt:18` openpyxl, `:21` XlsxWriter.

## 6. Frontend tests (by file name; contents not read)

Present for meeting code:
- components/LogMeetingDialog.test.tsx; components/records/meetingShareCopy.test.ts; components/records/RecordDetailDialog.test.tsx; components/records/RecordsTab.test.tsx; components/records/EditRecordDialog.test.tsx; components/records/recordsCsv.test.ts; components/records/recordKinds.test.ts
- components/team/TeamTab.test.tsx; components/team/RecurringMeetings.test.tsx; components/team/TeamMemberDetailPanel.test.tsx; components/team/OneOnOnePlans.test.tsx (tests TeamTab, name is misleading: see section 7)
- components/hbpr/nextMeetingSlot.test.ts; components/hbpr/AssignedLeadersTable.test.tsx; components/hbpr/LeaderEprNotes.test.tsx; components/hbpr/HbprRecordsCsvButton.test.tsx
- components/partnership/AttendedEmployees.test.tsx; components/partnership/GroupedEvidenceList.test.tsx
- components/scorecard/HbprPartnershipSection.test.tsx; components/scorecard/EvidencePackDialog.test.tsx
- pages/MyRecordsPage.test.tsx; pages/TLScorecardPage.test.tsx; pages/HbprWorkspacePage.test.tsx; export/TLScorecardPrint.test.tsx; components/ExportButton.test.tsx

No test file by name for: HbprCadenceDialog, HbprEvidenceDialog, OneOnOnePlanDialog, RecurringMeetingPlanDialog, SkipOneOnOneDialog, NoteActionDialog, RecordListPanel, RecordStrip, OneOnOneTimeline, useRecordActions, recordDetails, HbprRecordExplorer, HbprEvidenceTimeline, meetingPlanMeta, oneOnOneMeta, hbprMeta (except nextMeetingSlot).

## 7. Removal candidates

Checked and kept (each has at least one live reference):
- MEETING_PLAN_STATUS_LABEL: defined `FE/components/team/meetingPlanMeta.ts:10`, used `RecurringMeetings.tsx:22` and `:177`.
- ALWAYS_VISIBLE, ACTION_TONES in RecordListPanel.tsx (`:98`, `:85`): each 2 occurrences (definition plus one use).
- ONE_CLICK in useRecordActions.tsx `:69`: 2 occurrences.
- VisibilityChip, DetailFact, DetailBlock in RecordDetailDialog.tsx (`:29`, `:57`, `:64`): 2 occurrences each.
- RECORDS_PAGE_SIZE in RecordsTab.tsx `:44`: used.
- nextMeetingSlot, textToneFor, CADENCE_STATUS_TONE, EVIDENCE_KIND_GROUP_LABELS, HBPR_RESOURCE_NOUNS, cadenceLabel: each has an importer.
- skipMeetingPlan, removeMeetingPlan, saveMeetingPlan, listMeetingPlans: all used by RecurringMeetings.tsx.
- createMeeting, getMyProjectManager, listMeetings, shareMeeting, skipOneOnOne: all used.

Candidates:
1. safe: `FE/components/myRecords/OneOnOneTimeline.tsx:12` `export interface TimelineEntry`. Only that file references it (grep of FE and src: no importer). Drop the `export` keyword.
2. safe (rename, not removal): `FE/components/team/OneOnOnePlans.test.tsx` tests TeamTab.tsx (import at line 6). Renaming to TeamTab.test.tsx would clash with the existing file, so merge its cases into TeamTab.test.tsx instead, or leave it. Nothing is dead.
3. unsure: `FE/components/records/recordsCsv.ts:5` `export const RECORDS_CSV_COLUMNS`. Only used inside recordsCsv.ts (`:28`); an export is not needed unless the test imports it. Not checked whether the test imports it.
4. unsure (duplication): `FE/components/team/TeamTab.tsx:70-80` NextOneOnOne re-maps ONE_ON_ONE_STATUS_LABEL and TONE; `FE/components/team/TeamMemberDetailPanel.tsx:348-351` does the same. Shared helper possible, but both are already reusing oneOnOneMeta. Low value.
5. unsure (dead data): `action_items` at `FE/types/tlScorecard.ts:357`, `:484`, `:547` has no frontend consumer. Probably backend or export-only; removing the type fields would need a backend check first.
6. unsure: `FE/components/records/RecordStrip.tsx` and `recordStripStats.ts` — used by RecordsTab; not meeting-specific, kept.

No file is confirmed dead. Items 1 and 3 are the only safe edits, and both are export-keyword cleanups, not deletions.

## 8. Pulse scores

No meeting pulse score exists in the frontend. The word "pulse" appears in:
- `FE/components/scorecard/ScorecardOverview.tsx:257-263` — "Pulse survey" per survey (average score /10, response count).
- `FE/components/scorecard/ScorecardOverview.tsx:309-330` — "annual pulse" with privacy withholding.
- Engagement pages `frontend/src/plugins/engagement/pages/EngagementMetricsPage.tsx` and `EngagementVisualizationPage.tsx` (engagement survey, not inspected).
- Other `animate-pulse` hits are CSS loading skeletons, not data.

## 9. Gaps and not checked

- Not run: tests, lint, tsc, browser. No claim of pass or fail is made.
- Not traced: which backend endpoint serves each `listResource` call; the body of each test file; HbprAssignmentDialog/HbprStatsCards meeting references; the EvidencePackPrint body in full.
- Pulse and action-item conclusions are from reference searches on the frontend only.
