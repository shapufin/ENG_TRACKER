# Task harness template

For large multi-step changes. Copy it, fill the `{{...}}` fields, and agree the plan before editing. Used for `docs/audits/pm-integrations-2026-12-23/`.

## Inputs

- Goal: `{{GOAL}}`
- Scope (files and systems that may change): `{{SCOPE}}`
- Out of scope: `{{OUT_OF_SCOPE}}`
- Reference of the wanted result: `{{REFERENCE}}`
- Models: implementation `{{IMPLEMENTER}}`, review `{{REVIEWER}}`, effort medium

## Rules

1. Plan first. Each step has one output and one check.
2. Keep `plan.md`, `checks.md` (step, requirement, verdict, evidence; `pass`, `fail` or `unresolved`) and `progress.md` in `docs/audits/{{SLUG}}-{{DATE}}/`.
3. Verify with real signals: tests that failed first, audits, a browser click, CI. Never weaken a check to get a pass.
4. At most 3 correction attempts per failure, then report it.
5. A mistake that can recur becomes a short rule in `CLAUDE.md`; a deterministic rule becomes a test, hook or script.
6. One writer per file. Commit a recoverable version before risky changes, by path.
7. Ask before publishing, sending or spending. A denied command is reported, not worked around.
8. Delegate surveys to a low-cost model; if it is out of quota, say so and do the narrow version yourself.

## Loop per step

Build with a brief (files, rules, checks, "no commit", report limit), re-run the checks yourself, commit, review, fix, click what changed.

## Delivery

Results, `plan.md`, `checks.md`, `progress.md`, the `CLAUDE.md` diff, a `NOT RUN:` line, and measured usage only if it is available.
