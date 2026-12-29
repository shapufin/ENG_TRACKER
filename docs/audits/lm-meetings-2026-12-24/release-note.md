# Release note: Line Manager meetings

> **Superseded 2026-12-29:** this earlier release note is kept as history; read the [current release note](release-note-current.md); full rules are in [docs/lm-meetings.md](../../lm-meetings.md).

**Line Managers**
- 1-on-1s and squad meetings are held on a live page (TL Scorecard, tab Meetings): start, write, share. A past meeting is
  entered the same way. The old form stays for Manager meetings and for old records.
- Squad and Manager schedules moved from the Team tab to the Meetings tab.
- Shared minutes can be copied into a mail or downloaded as PDF. Both hold the shared version, not later edits.
- Several overdue slots can be skipped at once with one reason. After a meeting held early or late the next one
  returns to the planned weekday, so some due dates move once.
- A shared meeting can no longer be deleted, nor one in a frozen month or closed year. The dialog for a past meeting
  says so before it opens one in a frozen month.

**Managers with direct reports** hold 1-on-1s with them, and squad meetings with a squad they are in, on the same live
page. Their private notes stay theirs, and nothing reaches a Project Manager or HBPR. The old form is left for the Manager
meeting. They still cannot schedule squad or Manager meetings.

**Schedules**: a monthly meeting held late no longer skips the next month (7 December held on the 22nd: next 4 January).

**Wording**: "1-on-1" everywhere, also in the exports and new year archives ("1:1 compliance" is now "1-on-1 compliance").
Shared minutes and headings an admin published keep their words.

**Employees and squads**: My Records shows minutes in sections, with a PDF. Squad members are told when minutes are shared.

**Project Managers and HBPRs**: a 1-on-1, and squad minutes for the PM, appear only while the Line Manager shares them by
hand. **1-on-1s from before this release, and their PM notes, disappear until shared.** The HBPR is told about Manager meetings.
A Project Manager also no longer sees older squad minutes from their time as a squad member unless a Line Manager shares them.

**Admins**: Meeting templates (System menu) changes headings, hints and questions for meetings started later.

**Figures**: "Minutes within 24 working-day hours" replaces the 24-hour label. Meetings logged with the old form keep the
old formula; frozen months keep their value.

**Deploy**: migrations 0014-0021 are additive (0021 changes only a label). Site Backup before and after.
