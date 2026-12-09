import type { Key, ReactNode } from "react";
import {
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
} from "@/components/ui/tableStyles";
import { cn } from "@/lib/utils";

type PrintColumn<Row> = {
  id: string;
  label: string;
  cell: (row: Row) => ReactNode;
  numeric?: boolean;
  width?: string;
};

export function PrintTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
}: {
  caption?: string;
  columns: readonly PrintColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => Key;
}) {
  const headCell = cn(TABLE_HEAD_CELL_CLASS, "whitespace-normal");
  const numericHeadCell = cn(TABLE_HEAD_CELL_CLASS, "text-right whitespace-normal");
  return (
    <table className="print-table">
      {caption && <caption>{caption}</caption>}
      <colgroup>
        {columns.map(({ id, width }) => (
          <col key={id} style={{ width }} />
        ))}
      </colgroup>
      <thead>
        <tr className={TABLE_HEAD_ROW_CLASS}>
          {columns.map(({ id, label, numeric }) => (
            <th key={id} scope="col" className={numeric ? numericHeadCell : headCell}>
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className={TABLE_BODY_DIVIDER_CLASS}>
        {rows.map((row) => (
          <tr key={rowKey(row)}>
            {columns.map(({ id, numeric, cell }) => (
              <td
                key={id}
                className={cn(
                  TABLE_BODY_CELL_CLASS,
                  numeric && "text-right font-mono tabular-nums"
                )}
              >
                {cell(row)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
