/**
 * Single source of truth for table header and body surfaces.
 *
 * Every table — `DataTable` and the hand-rolled ones — must consume these. Do NOT
 * write header typography or a header fill inline in a `<thead>`: that is how this
 * codebase accumulated 4 tracking values, 3 font sizes and 5 band variants across
 * 21 files before `scripts/table-header-audit.mjs` existed.
 *
 * Header look and density follow `PM_MOCKUP` (12px, semibold, muted, slate-50
 * tint, ~36px tall, sentence case); the text stays `muted-foreground`, not the
 * mockup's slate-500, for AA contrast. See DESIGN.md ("Table header contract").
 */

/** Header row, non-sticky: light tint plus its bottom border. */
export const TABLE_HEAD_ROW_CLASS = "border-border/70 bg-muted/40 border-b";

/**
 * Header cell. Left-aligned by default; an action column composes it with
 * `cn(TABLE_HEAD_CELL_CLASS, "text-right")` so tailwind-merge resolves the
 * text-align group. Never append the alignment in a template string — both
 * utilities would survive and CSS source order, not the class attribute, decides.
 */
export const TABLE_HEAD_CELL_CLASS =
  "text-muted-foreground px-4 py-2.5 text-left text-xs font-semibold whitespace-nowrap";

/**
 * Touch target for a 16px table checkbox: an invisible 44px hit area on coarse
 * pointers. Declared before the header constant that composes it. Never use
 * `TABLE_HEAD_CELL_CLASS` on the selection cell: its padding fights `w-10`.
 */
export const TABLE_CHECKBOX_HIT_CLASS =
  "pointer-coarse:[&_[role=checkbox]]:relative pointer-coarse:[&_[role=checkbox]]:after:absolute pointer-coarse:[&_[role=checkbox]]:after:-inset-[15px]";

/** Header cell for the selection checkbox. */
export const TABLE_HEAD_CELL_CHECKBOX_CLASS = `w-10 px-4 py-2.5 text-left font-medium ${TABLE_CHECKBOX_HIT_CLASS}`;

/** Body cell. */
export const TABLE_BODY_CELL_CLASS = "px-4 py-2 align-middle text-xs";

/**
 * Horizontal cell gutter `DataTable` composes onto its head and body cells (never
 * the actions or checkbox cells): tighter below 1280px so more columns fit a
 * laptop. Kept out of `TABLE_HEAD_CELL_CLASS`/`TABLE_BODY_CELL_CLASS` on purpose:
 * hand-rolled tables compose their own `px-*`, and tailwind-merge cannot let a
 * base `px-2` cancel an `xl:px-4`, so the wide gutter would leak into them.
 */
export const TABLE_CELL_FIT_PX_CLASS = "px-3 xl:px-4";

/** Body row hover. */
export const TABLE_ROW_HOVER_CLASS = "hover:bg-table-hover transition-colors";

/**
 * Row separators for a hand-rolled `<tbody>`: the same `divide-y` rule `DataTable`
 * uses. Put it on the `<tbody>` and drop any `border-b` / `last:border-0` on the `<tr>`
 * — both together draw a double line.
 */
export const TABLE_BODY_DIVIDER_CLASS = "divide-border/50 divide-y";

/**
 * Header row of a div-grid "table" (no `<table>`, so no `<thead>`): same typography
 * and bottom border as `TABLE_HEAD_CELL_CLASS`. Compose it with the grid template:
 * `cn("grid grid-cols-[...]", TABLE_HEAD_GRID_CLASS)`.
 */
export const TABLE_HEAD_GRID_CLASS =
  "border-border/70 bg-muted/40 text-muted-foreground gap-4 border-b px-6 py-2.5 text-xs font-semibold";

/**
 * Actions column (DataTable column `id === "actions"`): right-aligned and sized
 * by its icons — the AdminGUI mockup treatment.
 *
 * Deliberately NOT a sticky opaque panel. The lift's original version pinned the
 * column with `sticky right-0 bg-card shadow-[inset_1px_0_0_…]`, which read as a
 * permanent white block at the right edge of every row and reserved ~120px of
 * width; it was replaced in the 2026-10-10 refinement because the panel cost
 * more space than the icons it carried. Row actions stay hover/focus/selection
 * revealed (`RowActions`), so an idle row shows nothing there at all.
 *
 * Compose, never replace: `cn(TABLE_HEAD_CELL_CLASS, TABLE_ACTIONS_HEAD_CLASS)`
 * for the header, `cn(TABLE_BODY_CELL_CLASS, TABLE_ACTIONS_CELL_CLASS)` for the
 * cells. The alignment and the tight `px-2` live in the constant so
 * tailwind-merge resolves the `text-left`/`text-right` and `px-*` groups instead
 * of both utilities surviving (the column is icon-width, so it needs none of the
 * generous gutter a text column gets).
 */
export const TABLE_ACTIONS_HEAD_CLASS = "px-2 text-right";

export const TABLE_ACTIONS_CELL_CLASS = "px-2 text-right";
