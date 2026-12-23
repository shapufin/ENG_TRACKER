# Project Instructions

## Sources of truth
- Tracked: `CLAUDE.md` (Hot Invariants), `docs/workflow-invariants.md` (domain rules, test/e2e recipes, cutoff, approvals), `DESIGN.md`, `docs/table-header-contract.md`.
- Local-only (`.devin/` is gitignored): `.devin/rules/CONTEXT.md` (router), `.devin/context/`, `.devin/plans/`, `.devin/tracking/agents-archive-*.md`.

## Scope & git safety
- Read relevant code before editing; keep edits strictly in scope and preserve existing API contracts.
- User-visible role names: **Manager** (`italian_tl`) and **Line Manager** (`albanian_tl`); never "Italian TL"/"Albanian TL" (codes unchanged, item 52).
- Never expose secrets, tokens, cookies, or personal data; stop and ask before changing auth, authorization, migrations, or production config.
- Never commit or push unless explicitly requested. Never `git add -A`, and never `git checkout --`, `git stash`, or `git clean` paths you did not author (shared tree). Stage explicit paths only and check `git status` before/after git ops.

## Backend (Django / Python)
- **Always use `py -3.14` — never bare `python`.** Production/CI is Django 6.1.4; local `python` is 3.11 + Django 5.2 and invalidates test evidence.
- Enforce authorization server-side; preserve role/permission boundaries; use transactions and row locks where required; add migrations for model changes.
- Verify: `py -3.14 manage.py check`, `py -3.14 manage.py makemigrations --check`, targeted `py -3.14 manage.py test apps.<app>`, Ruff on changed `.py` files.

## Frontend (React / TypeScript)
- Use shared UI primitives and semantic tokens (no raw colors when a token exists); preserve responsiveness, keyboard access, and accessible names.
- Client CSV cells use `csvCell` (`lib/csvSafe.ts`); global `keydown` guards use `shouldIgnoreCalendarKey`/`shouldIgnoreNavigationKey`; current month uses `currentBusinessMonthKey()` (`Europe/Tirane`); progress fills use `toneFillClass` (item 38).
- Tables: headers come from `frontend/src/components/ui/tableStyles.ts`, never inline in `<thead>`. Never hide Approve/Reject behind hover (`meta: { actionsDisplay: "column" }` / `alwaysVisible: true`). Gate: `cd frontend; node scripts/table-header-audit.mjs` (exit 0).
- Verify: targeted Vitest, `npx tsc -b`, ESLint & Prettier on touched files only, `npm run build`.

## Windows & process hygiene
- PowerShell syntax only: no `&&` (use `;`), double quotes for variable expansion, backslashes for native paths.
- Close browsers and kill servers you started (try/finally); report orphaned `node` counts instead of silently killing processes you did not spawn.

## Graphify, context & token efficiency
- **NEVER read `graphify-out/GRAPH_REPORT.md` or `graphify-out/graph.json`.**
- Query narrow symbols first: `graphify query "<topic>" --budget 2000`, `graphify explain "<Symbol>"`, or `graphify path "<A>" "<B>"`. Use `trace-mcp` `get_change_impact` for caller impact (`graphify impact` does not exist in this build).
- Main checkout only: never update `graphify-out/` inside temporary worktrees; run `graphify update .` after code changes in main.
- Load `.devin/` context only when selected by the router; keep outputs bounded; never append dated session logs to `AGENTS.md` (gate: `node scripts/check_agent_docs.mjs`).

## Delegation & completion
- Define checkable success criteria before non-trivial tasks; clarify ambiguous requirements instead of guessing.
- Save high-tier tokens: use Graphify + `.devin/` context first, delegate heavy read-only discovery to a low-cost agent (e.g. SWE-2 Flash) returning compact summaries, implement in the main chat, and run senior review on finished phases.
- Report summary, modified files, exact commands/results, and any failed, skipped, or `NOT RUN:` checks. Never claim a check passed unless freshly run.
