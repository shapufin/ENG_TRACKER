# Handover: Team Overview parity with the mockup (2026-11-29)

Branch: `fix/team-overview-density` — **pushed, PR #380 open** (squash commit
`8298c481` + CI-fix commits `668b17db`, `b0fe2f36`, `c4a3b891`). Everything
below marked "Still open" was completed in later rounds; see
`NEXT-SESSION.md` for current state.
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

**Still open (historical — all resolved in later rounds, see NEXT-SESSION.md):**

1. Live browser check of the Team page after the last changes. ~~Blocked by WMI~~ — done via Playwright.
2. Keyboard check of the grouping control — done (screen-reader pass still open).
3. Mockup deferrals — all implemented in round 3 (range view, block sub-rows + conflict marker, leave Reason column, in-table group rows, header Export dropdown).
4. The one-sweep fix — done (owner-approved all 4 items).
5. Full suite timeouts — known flake, `testTimeout` still an owner decision.
6. Opus reviews — three rounds done, final review fixes applied.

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

## Next steps, in order (superseded — see NEXT-SESSION.md)

All owner rulings were granted and implemented; the branch is pushed as PR
#380. Remaining work is tracked in `NEXT-SESSION.md`.
