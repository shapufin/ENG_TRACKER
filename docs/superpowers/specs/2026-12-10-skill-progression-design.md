# Skill progression on the TL scorecard - design

Status: owner defaults applied (Opus-recommended options 1A, 2A, 3C, 4A, 5A; longest selectable period 12 months). Awaiting final approval. Not committed (project rule: commit only when asked).
Date: 2026-12-10. Branch: feat/performance-year-pack (worktree feature-leave-hr-worksp-c42c2a3e804f4370).

## Goal

A team leader opens the TL scorecard and sees how each team member's skill levels changed over the selected period, without leaving the scorecard.

## Decisions (made by the author, owner may override)

1. **Chart shape: team summary leads, per-person rows follow.** The headline shows both figures side by side ("12 gained, 3 dropped"), with text labels, never colour alone. Below it, one compact row per team member with a step line of their overall level (average of rated skills) across the period. Clicking a row opens that person's per-skill chart. One chart per person on the scorecard would be forty identical charts; the summary keeps one thing leading.
2. **Certifications are shown as their own count, not mixed into levels.** The count is "currently certified, certified date inside the period". Label it that way. It is not progression history until certification history exists (a later spec).
3. **Display-only.** Progression does not change any scorecard score or threshold.
4. **Source of truth: existing history, no backfill.** Series are computed from `SkillRatingHistory` (plugins/skills) with no new table and no migration in this phase. A line starts at the first recorded rating for that skill. If the selected period starts earlier, the line shows "History starts <date>" and nothing is invented. Current levels are not used to fill gaps.
5. **Delete rows are "no rating".** A history row with `new_level=None` ends the series for that skill; the level is never carried forward past it.

## Architecture

- **Backend (plugins/skills only).** One read-only endpoint, `progression`, taking `tl_id`, `period_start`, `period_end`. It returns per-member monthly levels, per-member levels gained, and the certification count. It never imports `plugins.tl_scorecard`.
- **Scope.** The subject is the TL named in `tl_id`. The viewer must be able to see the subject's scorecard (same rule as the scorecard itself). Returned members are the subject's team members that the viewer can see via `visible_user_ids`, minus Managers via `matrix_user_ids`. A Manager, or an HBPR who is not HR, receives only members inside their own visibility, never the whole team.
- **Plugin isolation.** The skills plugin registers a component for the TL scorecard slot. The scorecard frontend renders it through `PluginSlot` / `getPluginComponent` with props `tlId`, `period`. When skills is disabled or the viewer lacks skills view rights (403), the slot renders nothing and the scorecard shows no empty card.
- **Replaces** the placeholder at `frontend/src/plugins/tl_scorecard/components/scorecard/ScorecardOverview.tsx:288-296`.

## Visual design

Built on the existing project theme, not new styles.

- Colours: chart lines use `--chart-1` (the single accent). Other series, grid and axis use neutral tokens. No rainbow per-person palette. Dark and light themes both use the same tokens.
- Type: the headline number uses the display size from the type scale (at least 2.5x body). Labels use body and caption tokens.
- Surfaces: the card uses the existing card surface with a full hairline border on all sides. No one-sided accent border. Status (gain, loss, no change) carries an icon and text, never colour alone.
- Controls: the period selector reuses the existing control kit (`docs/ui-control-kit.md`). No native `<select>`.
- Layout: mobile-first. On a phone the summary stacks above the member list; the wider layout only adds columns with `min-width` breakpoints.
- Empty states: "No skill ratings in this period" with the one action that helps ("Rate skills on the Skills Matrix").
- Motion: none beyond existing row hover. Respect reduced motion.
- Element states: member rows and the period control ship default, hover, focus, active, disabled, loading and selected states.

## Error handling

- Endpoint error: the card shows the error text and a retry button; the rest of the scorecard still loads.
- Subject TL has no team: empty state above, no chart.

## Testing

Behavior tests only:
- Step function at month boundaries (a change on the last day of a month counts in that month).
- Delete row (`new_level=None`) ends the series; no carry-forward.
- Restore case: a level set without a history row is not invented; the line shows "History starts <date>" from the first recorded rating.
- Period cap: a period longer than 12 months is rejected by the endpoint.
- Scope: employee, own TL, other TL, Manager and HBPR without HR each get only the members they may see.
- Permission: a viewer without skills view rights gets 403; the frontend renders nothing.
- Frontend: summary number equals the sum of per-member gains; rows sort by gain; keyboard opens the per-skill view.

## Open items

1. Certification history: a later spec, needed before certifications can count as progression over time.
2. HR view across teams: out of scope for this phase; HR sees one team at a time, as the scorecard already does.

## Process notes

- The design-doctrine kit (`tokens/`, `scripts/`) is not installed on this machine (step 0 check failed), so the design follows the project's own theme and control kit instead. The runnable gates (verify_states, verify_responsive, lint_native_select, slop_tells) were not run because the kit is missing; they must run before any UI is claimed done.
- Full-audit Gate 1 (scope and plan) is still pending owner approval; nothing is implemented.
