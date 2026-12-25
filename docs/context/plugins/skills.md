# Skills Matrix Plugin (`skills`) — Invariants

Progression chart: `docs/workflow-invariants.md` item 99. Two scales that never mix: a **Tech** has a grade, a **Skill** a level 1-5.

## Purpose

Employee skill self-assessment (1-5 proficiency) from an admin-managed
catalog. TLs view, search, filter, chart, gap-analyze, and re-rate their
team's skills. HR/Admins get a company-wide view. All rating changes are
audit-logged via `SkillRatingHistory`.

## Models (`plugins/skills/models.py`)

- `SkillCategory` — admin-managed grouping. `is_active` = visibility flag.
  PROTECT prevents deletion while skills reference it.
- `Skill` — admin-managed catalog item. `target_level` (1-5, nullable) for
  gap reporting. `is_active` = visibility flag. CASCADE to `UserSkill` on
  deletion (admin should soft-delete via `is_active` instead).
- `UserSkill` — one rating per user per skill (1-5). `UniqueConstraint(user,
  skill)`. `last_updated_by` = who changed the level (SET_NULL).
- `SkillRatingHistory` — audit log. `user_skill` FK is `on_delete=SET_NULL`
  so prior history rows survive `UserSkill` deletion (the full create →
  update → delete trail remains queryable via the denormalized
  `user`/`skill` fields). CASCADE would erase all but the final deletion
  row — never use CASCADE here. Denormalized `user`/`skill` also
  SET_NULL for the same reason.

All models use plain `models.Model` + explicit `created_at`/`updated_at`
(matches all 8 existing plugins; no `BaseModel`, no soft-delete on
transactional records).

## Permission Design

- `view` = `public: True` (all authenticated users, including legacy users
  without `UserRole` rows). Matches organigrama pattern.
- `manage` = HR-only (`public: False`). Catalog CRUD only.
- `UserSkillViewSet` maps ALL actions (`create`/`update`/`partial_update`/
  `destroy`/`rate`) to `view` via `permission_action_map`. Since `view` is
  public, all authenticated users can access UserSkill endpoints. Actual
  scoping (self/TL/HR) is enforced at the queryset + object level.
- `UserSkillCreateSerializer` is **self-only**: `user` is read-only and
  always set to `request.user` in `perform_create`. Cross-user admin
  creation is not supported via this endpoint. Duplicate
  (user, skill) POSTs return a clean 400 (uniqueness checked in
  `perform_create`, not via `UniqueTogetherValidator` — the validator
  requires `user` in the input, which conflicts with read-only).
- `SkillCategoryViewSet` and `SkillViewSet` use default mapping (writes →
  `manage`, HR-only). They do NOT inherit `HRReadOnlyMixin` (HR manages
  the catalog; that mixin is for core domain data only).
- `export` action is declared in `get_permission_actions()` but is
  redundant — `SkillExportViewSet.export` is GET → maps to `view` (safe
  method). Kept for future fine-grained control.

## Level labels are admin-renamable — resolve them, never hardcode

`SkillLevelLabels` is a singleton model (`skill_level_labels_singleton`
constraint) holding `level_1_label` .. `level_5_label`. Anything that renders a
level **name** must go through `resolveLevelLabel(level, labels)` in
`utils/proficiencyLevels.ts`, with `labels` from `useSkillLevelLabels()` (or
`useLevelLabel(level)` for a single one). It is deliberately pure so it works
inside a `.map()` and inside non-React code, and it fails open: a blank or
missing custom name falls back to the `PROFICIENCY_LEVELS` default, never blank.

`PROFICIENCY_LEVELS[].label` is only the default; reading it directly shows the old name after a rename. Colours are not renamable.

## Export (team matrix)

`SkillExportViewSet.export` → `GET /api/plugins/skills/export/export/`
(`services/export.py`), streaming CSV, `throttle_scope = 'export'`, scoped by
`visible_user_ids`, accepts `?category=<code>` and `?search=`. **Long format**:
one row per `UserSkill`, columns `Username, Skill, Category, Level, Notes`, with
`Level` as the raw integer. Wired to the Team page button via
`skillExportService.export` + `useExportMatrix`.

`export_xlsx` → `GET /api/plugins/skills/export/export-xlsx/` is the **wide**
format, added alongside — the CSV stays because it is the shape any existing
script consumes. Same scoping and same `?category=`/`?search=` filters, but one
row per person and one column per skill, mirroring the spreadsheet the business
keeps by hand: row 1 is a category band (label written once, over its group's
first column), row 2 the skill names, leading columns
`Surname, Name, Username, Grade`. `Grade` is the **Tech** grade from
`format_assignments` ("Infrastructure L3"), not a skill level — the two scales
are unrelated. Cells hold
the level's resolved display name, blank when unrated, and **every** visible
active person gets a row even with no ratings at all, so gaps stay visible.
Not streamed — openpyxl writes a zip and has no row-wise generator form; the row
count is bounded by the caller's visible team. Ratings are read in one pass into
a `(user_id, skill_id) -> level` dict, guarded by
`test_query_count_is_flat_in_the_number_of_people` (warm the label singleton
before measuring, its first `get_or_create` writes a row).

## TL Scoping

`services/team_query.py` `visible_user_ids(user)` reuses
`profile.get_team_member_ids()` (link-only `italian_tl` / `albanian_tl` FKs
since 2026-11-10). Admin/staff/HR see all active users; TL sees linked team + self;
employee sees only self.

`can_edit_user_skill(actor, user_skill)` — self/TL/HR/admin can re-rate.
`can_delete_user_skill(actor, user_skill)` — self/HR/admin only (TLs
cannot add/remove, only re-rate via the `rate` action).

## Signal Pattern

- `pre_save` (`skills.track_rating_state`): captures `_original_level` for
  post_save comparison.
- `post_save` (`skills.log_rating_change`): logs create (null→level) or
  update (old→new, only if level changed). Skips non-level field edits.
- **`pre_delete`** (`skills.log_rating_delete`): logs delete (level→null).
  Uses `pre_delete` so the skill FK
  is still valid during cascade deletions. The new deletion row has
  `user_skill=None`. Prior history rows survive with `user_skill=None`
  (SET_NULL) — the full audit trail is preserved.
- All three connect with `dispatch_uid`; `plugin.py disable()` disconnects
  by the same UIDs. Signals connect at module import time
  (`signals.connect()` at bottom of `signals.py`); `plugin.py ready()`
  imports the module; `disable()` calls `disconnect()`.

## Matrix Row Shape

`services/matrix.py build_matrix_rows()` returns one row per user with
embedded skills. Each skill dict includes:
`{user_skill_id, skill_id, skill_name, category_name, level, target_level}`.
`user_skill_id` is the **UserSkill PK** — the frontend `rate` action is
`detail=True` on `UserSkillViewSet` and needs this, NOT the `skill_id`.

## Multi-Skill Filter

`SkillMatrixViewSet.matrix` splits the `skill_id` query param on comma
(`skill_id=1,2,3` → `[1, 2, 3]`). The frontend joins arrays with commas;
`getlist` alone returns `["1,2,3"]` which matches nothing.

## Payload Limit

`coverage` and `gap-report/gaps` endpoints accept an optional
`?top_n=N` query param to truncate the response:
- `coverage?top_n=N` → first N skills by display order.
- `gaps?top_n=N` → N worst gaps (lowest `coverage_pct` first) — the
  primary use case for TL gap dashboards.
- Non-integer `top_n` → 400 (`_parse_top_n` helper in `viewsets.py`).
- Non-positive `top_n` → ignored (no limit).
- Backward compatible: omit the param for the full list.

Truncation happens after computing all stats (services
`build_coverage_stats` / `build_gap_report` take a `top_n=None` kwarg).
Fine at <100 skills; add a SQL-level limit if scale exceeds ~500.
**Matrix pagination IS implemented** — `MatrixPagination`
(`page_size=25`, `page_size_query_param`, `max_page_size=100`) in
`services/matrix.py`. Frontend sends `page` + `page_size: 25`.

## Catalog Deletion

`SkillCategoryViewSet.perform_destroy` catches `ProtectedError` → 400
("Cannot delete this category because it has skills."). `SkillViewSet.
perform_destroy` rejects deletion when active `UserSkill` rows reference
the skill → 400 ("Cannot delete a skill that has active ratings.
Deactivate it (set is_active=false) instead.") — prevents accidental
mass rating loss via cascade. A Skill with no ratings can be
deleted normally. Admins should soft-delete via `is_active=False` by
default.

## Frontend

- Everything is under `frontend/src/plugins/skills/`; routes come from `get_frontend_metadata()`. The service uses
  `BASE = "/plugins/skills"`.
- The figures on `SkillsKpiCards` are computed in the browser (`utils/skillKpis.ts`) from data already loaded.
- Four desktop views: Matrix, Dense, Heatmap, List. Phones always get `SkillsMemberCard`.
- **Shared grid parts, do not copy them into a view:** `useSkillsColumnWidth`, `useSkillsGridVirtualizer`, `SkillsMemberColumn`,
  `useSkillsGridActivation` (arrow keys, Enter opens the rate dialog for rated cells).
- **Virtual columns:** place them at `index * skillColWidth`, never at `virtualItem.start`: the virtualizer keeps its first size and
  columns then overlap. Call `measure()` when the width changes. The header and the member column stay outside the virtualizer,
  because `sticky` breaks inside a transformed element.
- Hover highlighting is for the mouse only and never touches `focusedCell`, `tabIndex` or ARIA.
- Text cells use `levelColor()`, colour-only cells `levelHeat()`: white text on the heat colours fails contrast.
- `SkillsScaleHint` shows only on a desktop Matrix with more than 30 skills, and its dismissal is not stored.

## Removed / Do Not Reference

- No `SkillType` model (proficiency is a numeric field, not a model).
- No `SkillAssignment` model (`UserSkill` is the rating record).
- `Tech` (organigrama grouping) ≠ `Skill` (proficiency tracking).
