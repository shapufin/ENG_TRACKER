import React from "react";
import { TABLE_HEAD_CELL_CLASS, TABLE_HEAD_ROW_CLASS } from "@/components/ui/tableStyles";
import { cn } from "@/lib/utils";
import { previewCellForColumn, previewColumns } from "./previewTable";
import type { UploadPreview } from "../types/ticketKPI";

interface TestMappingResultProps {
  result: UploadPreview;
}

export const TestMappingResult: React.FC<TestMappingResultProps> = ({ result }) => (
  <div className="space-y-3 rounded-md border p-4">
    <p className="text-sm font-medium">Result: {result.total_records} records</p>
    {Object.entries(result.issues || {}).length > 0 && (
      <div className="border-tone-warning-border bg-tone-warning-surface space-y-1 rounded-md border p-2 text-xs">
        {Object.entries(result.issues).map(([key, count]) => (
          <p key={key}>
            {count} row{count === 1 ? "" : "s"} missing {key.replace(/^missing_/, "")}
          </p>
        ))}
      </div>
    )}
    {result.errors.length > 0 && (
      <div className="space-y-1">
        {result.errors.map((err, i) => (
          <p key={i} className="text-destructive text-xs">
            {err}
          </p>
        ))}
      </div>
    )}
    {result.preview_rows.length > 0 && (
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className={TABLE_HEAD_ROW_CLASS}>
              {previewColumns(result.preview_rows[0]).map((k) => (
                <th key={k} className={cn(TABLE_HEAD_CELL_CLASS, "px-2 py-1")}>
                  {k}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.preview_rows.map((row, i) => (
              <tr key={i}>
                {previewColumns(result.preview_rows[0]).map((k, j) => (
                  <td key={j} className="px-2 py-1">
                    {previewCellForColumn(k, (row as Record<string, unknown>)[k])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </div>
);
