import { useMemo } from "react";
import type { LucideIcon } from "lucide-react";
import type { RowData } from "@tanstack/react-table";
import type { AppColumnDef } from "./tableTypes";
import { ColumnToggleMenu } from "./ColumnToggleMenu";

export interface ColumnVisibilityMenuProps<TData extends RowData> {
  columns: AppColumnDef<TData, unknown>[];
  visibility: Record<string, boolean>;
  onVisibilityChange: (visibility: Record<string, boolean>) => void;
  onReset?: () => void;
  /** Opt-in trigger styling forwarded to ColumnToggleMenu; defaults unchanged. */
  size?: "control" | "control-sm";
  className?: string;
  icon?: LucideIcon;
}

export function ColumnVisibilityMenu<TData extends RowData>({
  columns,
  visibility,
  onVisibilityChange,
  onReset,
  size,
  className,
  icon,
}: ColumnVisibilityMenuProps<TData>) {
  const hideableColumns = useMemo(
    () =>
      columns.flatMap((col) => {
        const typedCol = col as { id?: string; accessorKey?: string; header?: unknown };
        const id = typedCol.id || typedCol.accessorKey;
        const header = col.header;
        const headerText =
          typeof header === "string" ? header : typedCol.accessorKey || typedCol.id;

        if (
          !id ||
          id === "select" ||
          id === "actions" ||
          header === undefined ||
          !headerText ||
          typeof headerText !== "string"
        )
          return [];
        return [{ id, label: headerText }];
      }),
    [columns]
  );

  return (
    <ColumnToggleMenu
      columns={hideableColumns}
      visibility={visibility}
      onVisibilityChange={onVisibilityChange}
      onReset={onReset}
      size={size}
      className={className}
      icon={icon}
    />
  );
}
