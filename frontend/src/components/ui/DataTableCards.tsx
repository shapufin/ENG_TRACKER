import React, { type KeyboardEvent } from "react";
import { flexRender } from "@tanstack/react-table";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { Checkbox } from "./checkbox";
import { EmptyState } from "./EmptyState";
import type { AppRow } from "./tableTypes";

/** One below Tailwind's `md` (768px): phones and small tablets in portrait get cards. */
export const MOBILE_CARD_QUERY = "(max-width: 767px)"; // ds-allow-hardcode: must match Tailwind md

/** Which columns fill which part of a card. Ids are column ids (`accessorKey` or `id`). */
export interface DataTableCardSpec {
  /** Main line, e.g. the client or project. */
  title: string;
  /** Large right-aligned figure, e.g. hours or days. */
  hero?: string;
  /** Status badge shown beside the title block. */
  status?: string;
  /** Secondary "label: value" lines, in order. Labels come from the column header. */
  meta?: string[];
  /** Action column rendered as the card footer. Defaults to "actions". */
  actions?: string;
}

interface DataTableCardsProps<TData extends object> {
  rows: AppRow<TData>[];
  spec: DataTableCardSpec;
  emptyMessage: string;
  /** Optional CTA rendered inside the empty state (e.g. a "clear filters" Button). */
  emptyStateAction?: React.ReactNode;
  enableRowSelection?: boolean;
  rowSelectionDisabled?: boolean;
  allSelected?: boolean;
  onToggleAll?: (value: boolean) => void;
  onRowClick?: (row: TData) => void;
  /** Row may expand to reveal inline sub-content (e.g. same-day blocks). */
  canExpandRow?: (row: TData) => boolean;
  renderExpandedRow?: (row: TData) => React.ReactNode;
  /** Controlled expanded row id. */
  expandedRowId?: string | null;
  onToggleExpand?: (rowId: string) => void;
}

const headerText = (header: unknown, fallback: string) =>
  typeof header === "string" ? header : fallback;

/**
 * Phone layout for a DataTable: every row becomes a card whose parts are the
 * SAME cell renderers the table uses (badges, hours blocks, row actions), so
 * permissions, locks and formatting cannot drift between the two layouts.
 */
export const DataTableCards = <TData extends object>({
  rows,
  spec,
  emptyMessage,
  emptyStateAction,
  enableRowSelection,
  rowSelectionDisabled = false,
  allSelected,
  onToggleAll,
  onRowClick,
  canExpandRow,
  renderExpandedRow,
  expandedRowId,
  onToggleExpand,
}: DataTableCardsProps<TData>) => {
  if (!rows.length)
    return <EmptyState icon={Search} title={emptyMessage} action={emptyStateAction} />;

  const actionsId = spec.actions ?? "actions";

  return (
    <div>
      {enableRowSelection && onToggleAll && (
        <label className="border-line-subtle flex min-h-11 items-center gap-3 border-b px-4 text-sm">
          <Checkbox
            checked={allSelected}
            onCheckedChange={(value) => onToggleAll(Boolean(value))}
            aria-label="Select all rows on this page"
            disabled={rowSelectionDisabled}
          />
          Select all
        </label>
      )}
      <ul className="divide-line-subtle divide-y">
        {rows.map((row) => {
          // All cells, not only visible ones: the card spec names its columns
          // explicitly, so a column hidden on desktop — by default (Team's
          // client_name) or by the user's Columns menu — still reaches the
          // phone card. Never hide a column for a permission reason and expect
          // cards to obey: permissions must gate the data, not the column.
          const cells = row.getAllCells();
          const render = (id: string | undefined) => {
            const cell = id ? cells.find((c) => c.column.id === id) : undefined;
            return cell ? flexRender(cell.column.columnDef.cell, cell.getContext()) : null;
          };
          // Accessor columns with a nested key ("user.username") are not fields of the row.
          const titleValue =
            (row.original as Record<string, unknown>)[spec.title] ??
            (cells.some((c) => c.column.id === spec.title) ? row.getValue(spec.title) : undefined);
          const titleText = String(titleValue ?? "row");
          const actions = render(actionsId);
          const rowExpandable =
            Boolean(canExpandRow && renderExpandedRow && onToggleExpand) &&
            canExpandRow!(row.original);
          const isExpanded = rowExpandable && row.id === expandedRowId;
          return (
            <li
              key={row.id}
              data-state={row.getIsSelected() ? "selected" : undefined}
              className="data-[state=selected]:bg-muted/40 flex gap-3 px-4 py-3"
              onClick={onRowClick ? () => onRowClick(row.original) : undefined}
              {...(onRowClick && {
                role: "button",
                tabIndex: 0,
                onKeyDown: (e: KeyboardEvent<HTMLLIElement>) => {
                  if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
                  e.preventDefault();
                  onRowClick(row.original);
                },
              })}
            >
              {enableRowSelection && (
                <Checkbox
                  className="relative mt-1 shrink-0 after:absolute after:-inset-3.5"
                  checked={row.getIsSelected()}
                  onCheckedChange={(value) => row.toggleSelected(Boolean(value))}
                  onClick={(e) => e.stopPropagation()}
                  aria-label={`Select ${titleText}`}
                  disabled={rowSelectionDisabled}
                />
              )}
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  {rowExpandable && (
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-label={
                        isExpanded
                          ? `Collapse blocks for ${titleText}`
                          : `Expand blocks for ${titleText}`
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleExpand!(row.id);
                      }}
                      className="text-muted-foreground hover:text-foreground relative mt-0.5 -ml-1 inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded transition-colors after:absolute after:-inset-2.5"
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                  <div className="min-w-0 flex-1 text-sm font-medium break-words">
                    {render(spec.title)}
                  </div>
                  <div className="shrink-0">{render(spec.hero)}</div>
                </div>
                {spec.status && <div>{render(spec.status)}</div>}
                {spec.meta && (
                  <dl className="text-muted-foreground space-y-0.5 text-xs">
                    {spec.meta.map((id) => {
                      const cell = cells.find((c) => c.column.id === id);
                      if (!cell) return null;
                      return (
                        <div key={id} className="flex gap-2">
                          <dt className="shrink-0">
                            {headerText(cell.column.columnDef.header, id)}
                          </dt>
                          <dd className="text-foreground min-w-0 break-words">{render(id)}</dd>
                        </div>
                      );
                    })}
                  </dl>
                )}
                {actions && (
                  // No hover state on touch: keep icon buttons visible and 44px.
                  <div
                    className="flex items-center justify-end [&_button]:min-h-11 [&_button]:min-w-11 [&_div]:opacity-100 [&_span]:opacity-100"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {actions}
                  </div>
                )}
                {isExpanded && renderExpandedRow && (
                  <div
                    className="[&_button]:min-h-11 [&_button]:min-w-11"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {renderExpandedRow(row.original)}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
