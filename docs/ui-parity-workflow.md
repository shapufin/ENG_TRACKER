# UI parity workflow (mockup to app)

Use when a page must match a design mockup, or when one shared component changes for the whole site.
Tools live in `.agents/skills/ui-style-graph/` (gitignored, local). This doc is the tracked contract.

## 1. Capture both sides

- Mockup: `team-overview-design/` served on `http://localhost:3000/`.
- App: log in through the form right before probing (stored refresh tokens rotate and go stale). Use `http://127.0.0.1:5173/login`, the e2e test user from `frontend/e2e/helpers.ts`, then dismiss the MFA reminder with "Remind me later". Use `127.0.0.1`, not `localhost`.
- Probe with `dissect_ui.mjs` (`--storage-state` for the app), link sources with `link_sources.mjs` (mockup against `team-overview-design/src`, app against `frontend/src`), then `diff_ui_graphs.mjs`.

## 2. Read the delta report

- `structural`: computed style differences (fonts, padding, colour, radius, shadow, transitions) and hover, focus and expanded state values.
- `layout`: height, offsets from a shared heading, and width as a share of the page. Offsets accumulate: fix the first shifted element, then re-diff.
- `content`: instance counts. Ignore data differences (numbers and names come from different fixtures).
- `Modern touches`: presence only (mockup has a shadow, ring or transition the app lacks). Verify each one before changing it.

## 3. Find every consumer before changing a shared component

Run the map once per diff:

```
node component_map.mjs --diff <ui-diff.json> --src frontend/src --out <md>
```

It names the owning component of every difference (a shared wrapper such as `GlassCard` is skipped for the next owner in the React chain) and lists its consumers. For one component on its own, use `usage_graph.mjs --component <file> --src frontend/src --out <md>`.

It lists each importing file, the import line and how many times the file renders it. A change to a shared component is made once, in the component, and then checked on every consumer. Do not patch one page with a per-page class if the component is shared.

### Delegated work (how a parity pass was split, 2026-11-29)

- Read-only surveys go to cheap agents (Devin `swe-2-flash-medium`, OpenCode `deepseek-v4.1-flash-free`): one survey of the page's differences with file:line, one survey of every importer of a shared component. The lead merges them, then decides the scope.
- Implementation goes to one implementer at a time in the same checkout, with a TDD brief. Brief it: never `git checkout` or revert files in the uncommitted set; list the files you touch; prefer opt-in props with the old default over changing shared defaults.
- After every implementer run, check that owner-approved changes still exist (the approve/reject `alwaysVisible` flag, the radius token). A run that failed on quota can leave partial edits, and a retry can revert them.
- Review: Opus 5.5 reads the diff of shared components and the Team change before it is reported done.

### One sweep across pages (2026-11-29)

A shared control (Columns menu, grouping control, dropdown, row actions, empty state,
footer) usually appears on several pages. Fix it once, everywhere, in one pass:

1. List every usage: `usage_graph.mjs --component <file>` for each shared component,
   plus a read-only survey by element type (DeepSeek or Devin, see above).
2. Group the usages by page: toolbar, row, footer, dialog.
3. Decide per page: same fix, or a page-level opt-in prop. Never change a shared default
   for every page without listing all of them first.
4. Apply the change, then re-run the parity diff on each page that was touched.

### Before a live check

- The backend must start. Run `py -3.14 manage.py check` first. If it hangs, Windows WMI
  is wedged (see `docs/agent-process-hygiene.md`); a live browser check is blocked until
  an elevated `Restart-Service winmgmt -Force` or a reboot.
- Capture full-page screenshots of both sides (`fullPage: true`), not just the first
  viewport. Compare the table body, the footer and the toolbar, not only the header.

## 4. Change, then gate

1. Failing test first where a behaviour is pinned (TDD). Update a test only when the mockup or an owner ruling proves the old pin wrong, and say so in the commit.
2. `npx tsc --noEmit` (exit 0 unpiped), `npx eslint <changed files>`, `npx vitest run` (full, once at the end).
3. `node scripts/surface-audit.mjs --strict --exclude=src/plugins/engagement` and `node scripts/control-audit.mjs --strict --exclude=src/plugins/engagement`.
4. Click, do not only render: log in fresh, toggle the changed controls (expand, collapse, select, filter, bulk action), and screenshot both states.
5. Re-run the diff. The changed deltas must be gone and no new ones may appear.

### Layout & Tailwind v4 pitfalls to check after `npm run build`

- **Container query cascade ordering:** In Tailwind v4, never mix an arbitrary pixel container query (e.g. `@[760px]:grid-cols-4`) with a named rem query (`@sm:grid-cols-2`). `prettier-plugin-tailwindcss` and the CSS output can emit `@[760px]` before `@sm`, causing `@sm` to override the wider rule. Keep all container breakpoints on the named rem scale (`@sm:`, `@3xl:`, etc.) and confirm rule order in the built `dist/assets/index-*.css` when changing `@container` grids.
- **Fixed `DataTable` cells + `nowrap` badges:** `DataTable` applies `style={{ width: size, maxWidth: size }}` on fixed columns with visible cell overflow. Budget `size` for rendered badge width plus ~`32px` horizontal cell padding so badges cannot visually overlap the adjacent column.

## 5. Scope rules

- Backend changes (API, model, permissions) are out of scope for a visual pass. List them as follow-ups.
- Changes to row actions (RowActionsPill), table header contract and column menus need an owner ruling first (see CLAUDE.md).
- A reviewed change goes to an Opus advisor review before it is reported done.
