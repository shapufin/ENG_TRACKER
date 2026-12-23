# Skill progression on the TL scorecard - implementation plan (rev 2)

> For agentic workers: steps use `- [ ]` checkboxes. Spec: `docs/superpowers/specs/2026-12-10-skill-progression-design.md`. Revised after GPT-6.2 Sol review (verdict was REVISE; all five blocking defects addressed below).

**Goal:** TL scorecard shows team skill progression (gains and drops, per-person rows, per-skill drill-down) and a current certification count. Display only.

**Defaults applied (owner gave no letters):** 1A visibility follows the scorecard; 2A certifications as current count; 3C gains and drops side by side; 4A display only; 5A no backfill; longest period 12 months.

**Global constraints:** no migration; `plugins/tl_scorecard` never imports `plugins.skills`; no native `<select>`; no one-sided coloured borders; no emoji; design tokens only; no commit without owner approval.

**Execution:** native, single writer, one reviewer pass at the end. Owner to confirm.

## Review focus (each pinned by a test)

- Delete row (`new_level` null) ends a series; no carry-forward.
- Period starting before first rating shows "History starts <date>"; no invented points.
- Subject access: viewer must pass the scorecard's own access rule for the requested leader.
- Viewer without skills view grant gets 403; the card hides; other errors show retry.
- Period longer than 12 months is rejected.

## Blocking fixes from review

1. **Authorization.** The endpoint first applies the scorecard's subject rule (the same check as `_resolve_leader` in `plugins/tl_scorecard/viewsets/scorecard.py`), then the skills view grant, then intersects the leader's roster with `visible_user_ids` and `matrix_user_ids`. Non-HR HBPR with a skills grant through another role gets scoped data; HBPR-only gets 403.
2. **Slot wiring.** `PluginSlot` renders its component with no props (`frontend/src/components/plugins/PluginSlot.tsx:26-35`). Add an optional `props` pass-through to `PluginSlot` (small core change, tested). The scorecard passes `tlId` and `period`. The skills plugin declares its `injection_slots` entry in `plugins/skills/plugin.py`.
3. **Placeholder replacement.** Replace the whole block at `ScorecardOverview.tsx:287-298` (the certification paragraph and the link row) with the slot; keep the enclosing seniority card intact.
4. **Response contract.** Returns `summary` {gains, drops, certified_current, member_count} and `members[]` {user_id, name, monthly rated-skill average, gains, drops, skills[] with per-skill monthly levels}. Certified count = `certified_on` set and inside the period, labelled "current certificates". Test: summary equals the sum of member rows.
5. **Gates.** The design-doctrine kit (`tokens/`, `scripts/`) is not installed here, so its gates cannot run. Use the project's own audits from `docs/ui-control-kit.md`, plus browser checks at 280px and 1440px in both themes. Anything not run is reported as NOT RUN.

## Tasks

**Task 1 - step series service**
- Create `plugins/skills/services/progression.py`; test `plugins/skills/tests/test_progression.py`.
- Reads `SkillRatingHistory` via denormalised `user_id` and `skill_id` (rows keep them after the rating is deleted).
- Produces `build_progression(member_ids, start, end)` with per-member, per-skill monthly levels, gains, drops, first-rating date; certified count from `UserSkill.certified_on`.
- Verify: `py -3.14 manage.py test plugins.skills.tests.test_progression` passes.

**Task 2 - endpoint, access and scope**
- Modify `plugins/skills/viewsets.py`, `plugins/skills/urls.py`; test `plugins/skills/tests/test_progression_api.py`.
- Consumes Task 1. Params `tl_id`, `period_start`, `period_end`. Applies blocking fix 1.
- Verify: skills test module passes; `py -3.14 manage.py check`.

**Task 3 - optional props on PluginSlot**
- Modify `frontend/src/components/plugins/PluginSlot.tsx`; test beside it.
- Produces `props` pass-through; no change when omitted.
- Verify: `cd frontend && npx vitest run src/components/plugins`.

**Task 4 - frontend data layer**
- Modify `frontend/src/plugins/skills/services/skillsService.ts` and `frontend/src/plugins/skills/hooks/useSkillsQueries.ts`; tests alongside.
- Produces `useProgression(tlId, start, end)`; query key includes all params.
- Verify: `cd frontend && npx vitest run src/plugins/skills/hooks`.

**Task 5 - progression card**
- Create `frontend/src/plugins/skills/components/ProgressionCard.tsx` and `ProgressionCard.test.tsx`.
- Headline "N gained, M dropped" with text labels; member rows sorted by gain; keyboard opens per-skill view; empty and error states (403 hides, other errors retry); period control from the existing control kit; mobile-first; tokens only; `--chart-1` for lines.
- Verify: `cd frontend && npx vitest run src/plugins/skills/components/ProgressionCard`; `npx tsc --noEmit`; `npx eslint` on touched files.

**Task 6 - scorecard placement**
- Modify `frontend/src/plugins/index.ts`; `plugins/skills/plugin.py` declares the slot; `frontend/src/plugins/tl_scorecard/components/scorecard/ScorecardOverview.tsx` replaces lines 287-298 with the slot, passing `tlId` and `period`.
- Test: scorecard renders no card when skills is disabled.
- Verify: scorecard vitest suite passes.

**Task 7 - browser verification and docs**
- Playwright on dummy data: change period, open a row, drill down, keyboard only; 280px and 1440px; both themes.
- Doc sync: `docs/workflow-invariants.md` new item; `CLAUDE.md` router row for skill progression.
- Full pass once: `py -3.14 manage.py test`, `cd frontend && npx vitest run`, `npm run build`. Report NOT RUN for anything skipped.

## Not in this plan

Certification history, HR cross-team view, scoring use, snapshot tables.
