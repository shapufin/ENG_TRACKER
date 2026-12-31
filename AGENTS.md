# Project Instructions

## Sources of truth
- `CLAUDE.md` (task router, hot invariants, verification), `docs/workflow-invariants.md` (index of domain rules in `docs/invariants/`; read only the topic you need), `DESIGN.md`, `docs/table-header-contract.md`.
- `docs/lm-meetings.md`: read first for anything about a Line Manager, Manager, Project Manager, HBPR, a new role, a meeting or a cadence.
- `docs/context/`: area notes, chosen by the router in `CLAUDE.md`. New PC: `docs/new-machine-setup.md`.
- `.devin/` is local-only and partly outdated: plans and history, not rules. The repository is public: nothing private in tracked files.

## Scope & git safety
- Read relevant code before editing; keep edits strictly in scope and preserve existing API contracts.
- Never expose secrets, tokens, cookies, or personal data; stop and ask before changing auth, authorization, migrations, or production config.
- Never commit or push unless explicitly requested. Never `git add -A`, and never `git checkout --`, `git stash`, or `git clean` paths you did not author (shared tree). Stage explicit paths only and check `git status` before/after git ops.

## Verify
- **Always use `py -3.14`, never bare `python`** (see `CLAUDE.md` §Verification Commands).
- Backend: `py -3.14 manage.py check`, `py -3.14 manage.py makemigrations --check`, targeted `py -3.14 manage.py test apps.<app>`, Ruff on changed `.py` files.
- Frontend: targeted Vitest, `npx tsc -b`, ESLint & Prettier on touched files, `npm run build`; UI changes pass the Frontend gate in `docs/workflow-invariants.md`.

## Shell & process hygiene
- On Windows use PowerShell syntax: no `&&` (use `;`), double quotes for variable expansion, backslashes for native paths. On Linux use bash; `py -3.14` means `venv/bin/python`.
- Close browsers and kill servers you started (try/finally); report orphaned `node` counts instead of killing processes you did not spawn.

## Graphify & context
- Rules: `CLAUDE.md` §graphify. Query narrow symbols: `graphify query "<topic>" --budget 2000`, `graphify explain "<Symbol>"`.
- Load a context file only when the router selects it; never append dated session logs here (gate: `node scripts/check_agent_docs.mjs`).

## Delegation & completion
- Define checkable success criteria before non-trivial tasks; clarify ambiguous requirements instead of guessing.
- Delegate heavy read-only discovery to a low-cost agent returning compact summaries, implement in the main chat, run senior review on finished phases.
- Report summary, modified files, exact commands/results, and any failed, skipped, or `NOT RUN:` checks. Never claim a check passed unless freshly run.
