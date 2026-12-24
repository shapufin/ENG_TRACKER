# Plan: PM integration fixes, mockup look app-wide, doc slimming

Branch `fix/pm-integrations` (from main 40cd9a5c). Status: AWAITING APPROVAL.
Evidence: `round-1.md`, `component-comparison.md`, `docs-cleanup.md` (this folder).

## Inputs
- Goal: fix the audit findings; give every role the `PM_MOCKUP` look; remove bloat.
- Scope: `frontend/`, the SLA source for A1 (`apps/users/viewsets_pm_workspace.py`), docs. No API contract breaks, no migrations. `PM_MOCKUP/` is read-only.
- Limit: 3 correction attempts per step, then report it as unresolved. No push or PR without a request.
- Lanes: one writer per file (Sonnet 5.6 medium); SWE-2 Flash for sweeps; review by Opus 5.6 medium at S2 and S8.

## Steps (in order; each is its own local commit)

| Step | Work | Files | Check |
| --- | --- | --- | --- |
| S0 | Baseline: full backend, Vitest, tsc, build, 4 UI audits; screenshots per role at 1440 and 393, light and dark | reads all; writes `checks.md` | counts recorded; old failures marked pre-existing |
| S1 | Audit A1, A2, A3, B1-B7, C1, C5, test first | `pages/pm/`, `lib/pmLeaveUtils.ts`, PM viewset, nav hook, tracker | each test fails then passes; PM pages clicked at 1440 and 393 |
| S2 | Global tokens: cobalt primary, neutrals, shadows, dialog radius | `src/index.css`, `theme/tokens.test.ts` | token tests; contrast measured; before/after shots; review |
| S3 | Tables: header height and type | `tableStyles.ts`, `DataTable` | table-header audit; select, sort, bulk, export clicked |
| S4 | Primitives: badge, card, dialog, popover, tooltip, toast, tabs, inputs, motion | `components/ui/` | control, surface, modal audits; component tests; reduced motion |
| S5 | Uppercase mono labels and leftover raw colours, area by area | shared labels, then pages and plugin UI | audits; shots per area; no layout overflow |
| S6 | Missing shared elements from comparison section 3 (only those with 2+ real users) | `components/ui/`, consumers | tests; consumers listed with usage graph |
| S7 | Docs and junk (may run alongside S1-S6): apply `docs-cleanup.md`; slim CLAUDE.md to rules and pointers; fix dead links; tidy AGENTS.md | docs, root files | link check returns 0 dead; `config/test_deployment.py` passes; every removed rule exists in a linked doc |
| S8 | Full verification, final review, CLAUDE.md rules learned, reusable harness template | all | S0 counts met or exceeded; e2e on fresh `db.e2e.sqlite3`; `checks.md` complete |

## Rules that win over the mockup
- Manager / Line Manager names, real data only, approve and reject stay visible.
- Keep `meta.priority` table fitting (no horizontal scroll), Radix dialogs, bottom nav, 44px touch targets, self-hosted fonts.
- Do not copy the pale slate-400 captions or 9-10px text.

## Decisions for you (the default applies if you just approve)
1. Borders: **keep contrast floor** (slightly darker than the mockup), or lower it to match exactly.
2. Dark mode: **move to cobalt**, or stay violet.
3. PM sees leave type including "Sick leave": **hide it, show "Leave"**, or keep.
4. Promotion decision note shown to the PM: **hide it**, or keep.
5. `scorecard/` (about 229 MB tracked): **keep**, or delete from git.

Approving also approves deleting the ignored root junk listed in `docs-cleanup.md`
(old `.bak` database dumps cannot be recovered) and making local commits.
