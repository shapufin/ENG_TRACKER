# Handover: Team Overview parity with the mockup (2026-11-29)

Branch: `fix/team-overview-density` (uncommitted; nothing committed or pushed).
Mockup: `team-overview-design/` served at `http://localhost:3000/`.
Live app: `http://127.0.0.1:5173/login` (use `127.0.0.1`, not `localhost`).

## Where it stands

**Done and verified by tests (not yet by a live browser pass after the last changes):**

- Table: one table with in-table month group rows (checkbox, chevron, summary), no per-month card.
- Columns: one page-level Columns control in the Team toolbar, styled to the mockup. Sorting is off on Team.
- Approve, reject and view are always visible on Team and on user pages (owner ruling 2026-11-29). Admin is unchanged.
- Status: icon and coloured text, not a pill (Team only).
- Width: columns fit by `meta.priority`. Status and Actions stay visible at 1280 px and 1440 px.
- Empty state with "Reset filters"; footer totals from the filtered rows (overtime, standby, leave).
- Leave footer: request count and day total follow different rules on purpose (see the comment in `TeamManagementPage.tsx`).
- Segmented grouping control (`TeamGroupControl.tsx`) and Team-only dropdown class (`TEAM_SELECT_CONTENT_CLASS`).
- Dead helper `createViewApproveRejectActionsColumn` deleted with its tests.

**Finished after the first draft of this handover:**

- Pass 6 (Devin): hours and block-times cell (`TeamOvertimeHoursCell.tsx`), monospace dates, footer hint, Client column hidden by default on the overtime tab. 408 tests pass; `tsc` and `eslint` clean. The Client column keeps priority 2 because `columnPriorityRules.test.tsx` pins it; it is hidden by default instead.
- Cross-page sweep (read-only, DeepSeek). Results:
  - Columns control: one shared primitive; Team has its own instance; Admin Teams uses the raw primitive with no reset.
  - Grouping control: only Team uses `TeamGroupControl`. Control Room and HR Reports use other controls.
  - Dropdown class: only Team uses `TEAM_SELECT_CONTENT_CLASS`. The other 116 `SelectContent` sites pass no class.
  - Row actions: 20 pages use `RowActions`. Team's approve and reject are hand-rolled in `useTeamColumns.tsx` and do not use it. Moving them onto `RowActions` would give one shared implementation.
  - Empty state with reset: only Team passes an action. The shared `DataTable` empty state has no action slot, so 19 pages cannot add one yet.
  - Footer: `DataTable` shows "N results · Page X of Y" on 21 pages. Team's footer is its own.
  - Status: 13 pages use the pill `StatusBadge`. Team uses plain coloured text with an icon. Changing the other 12 is an app-wide visual change and needs an owner ruling.

**Decided by the owner:**

- Columns menu stays, as one control per page, not per accordion.
- Log request is skipped.
- The em-dash in the lock message stays (pinned by a test).
- Team page first, then a survey of shared DataTable consumers, then one sweep.
- Agent split: DeepSeek or Devin for read-only surveys, Antigravity or Devin for implementation, Claude Opus 5.5 for review. Claude's weekly quota was nearly used up on 2026-11-29, so use Opus only for final reviews.

**Still open:**

1. Live browser check of the Team page after the last changes. Blocked by WMI (see below).
2. Keyboard and screen-reader check of the grouping control.
3. Mockup items deferred: range view, inline same-day block sub-rows (with a conflict marker), leave columns, group-by-team as in-table rows, the header "Export" dropdown.
4. The one-sweep fix across pages, once the sweep report is read.
5. Full suite: the last run had 12 files time out at 5 s under load. They pass on their own. Consider a longer `testTimeout` in the vitest config (owner decision).
6. Opus review of pass 6 and of the sweep.

## Blocker: WMI is wedged on this machine

- Symptom: `py -3.14 manage.py runserver` and `manage.py check` hang. `tasklist` and `Get-CimInstance` hang too.
- Cause: Django imports pandas. pandas calls `platform.uname()`, which calls WMI on Windows. With WMI wedged, every Django start blocks. Evidence: `C:\Users\EDEMNUSHIW\AppData\Local\Temp\uig\final4\check.log`.
- Fix (owner, elevated shell): `Restart-Service winmgmt -Force`, or reboot. Then start the backend again.
- Do not restart it from an agent.

## Restart commands (repo root unless noted)

```
py -3.14 manage.py runserver 127.0.0.1:8000        # background, timeout 7200000
cd frontend && npm run dev -- --host 127.0.0.1 --port 5173   # background, timeout 7200000
cd team-overview-design && npx vite --port=3000 --host=127.0.0.1   # background, timeout 7200000
```

A plain `&` job dies when the shell moves on. Use the background runner with the 2-hour timeout.

## Verify before claiming done

1. Targeted: `cd frontend && node node_modules/vitest/vitest.mjs run src/pages/team src/components/ui`
2. `npx tsc --noEmit` and `npx eslint <changed files>`, both exit 0.
3. Full suite once at the end. A load timeout is not a failure: re-run the file alone.
4. Live click pass on `/team` (fresh login): one Columns button, grouping control, approve and reject visible at rest, footer text, empty state with Reset filters. Screenshots at 1280 px and 1440 px.

## Next steps, in order

1. Restore WMI (owner), start the three servers, and run the live click pass.
2. Owner rulings needed before the one-sweep fix:
   - Status: plain coloured text (mockup) on all 13 pill pages, or Team only?
   - Team approve and reject: move onto `RowActions` so all 20 row-action pages share one implementation (no visual change intended)?
   - Empty-state reset: add an opt-in action slot to `DataTable` and adopt it per page?
   - Admin Teams toolbar: adopt the Team Columns control style?
3. Opus review of the sweep fix (within quota).
4. Decide the mockup deferrals with the owner.
5. Commit only when the owner asks.
