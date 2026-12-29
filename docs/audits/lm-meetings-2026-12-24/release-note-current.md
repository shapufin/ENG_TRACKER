# Release note: meetings (current, 2026-12-29)

Full rules: [docs/lm-meetings.md](../../lm-meetings.md). [Earlier release note](release-note.md).

- **Separate tabs:** Line Managers, and Managers with direct reports, run 1-on-1s on **Meetings** and squad meetings on
  **Squad Meeting**.
- **Past entry:** a meeting can be entered up to 7 days back.
- **Employee copy:** a 1-on-1 gives the employee the done tasks and next action points only, with date and leader.
- **Word downloads:** shared 1-on-1 and squad minutes download as Word, to the same readers and in the same version as
  the PDF. Only the author can add their private notes, and only to Word.
- **Release at the deadline:** the last complete squad report goes to the HBPR and the paired PM at the deadline and is
  locked. The squad still gets it only on Share.
- **Counting:** a meeting is held once shared or released; drafts count for nothing. Old-form records count as before
  (the squad schedule needs a share or release). Frozen months and closed years do not change.
- **Deploy:** migrations up to `tl_scorecard` 0029 and `notifications` 0013. Run Site Backup before and after. The hourly
  `release_squad_minutes` job is in `docs/deploy/production-runbook.md`.
