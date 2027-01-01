/**
 * PayrollRunLinesTable — employee breakdown table with payslip download
 * and per-user regenerate (draft runs only).
 */
import React from "react";
import { GlassCard } from "@/components/ui/GlassCard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  TABLE_BODY_CELL_CLASS,
  TABLE_BODY_DIVIDER_CLASS,
  TABLE_HEAD_CELL_CLASS,
  TABLE_HEAD_ROW_CLASS,
  TABLE_ROW_HOVER_CLASS,
} from "@/components/ui/tableStyles";
import { cn } from "@/lib/utils";
import type { PayrollLine } from "../types";

interface PayrollRunLinesTableProps {
  lines: PayrollLine[] | null | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  canRegenerateRun: boolean;
  isDraft: boolean;
  canExport: boolean;
  canManage: boolean;
  onPayslipDownload: (lineId: number) => void;
  payslipLoading: boolean;
  payslipLoadingId?: number | null;
  onGenerateLine: (userId: number) => void;
  generateLineLoading: boolean;
  generatingUserId?: number | null;
}

const lineValues = (line: PayrollLine) => [
  ["Gross", Number(line.gross_monthly_wage).toLocaleString()],
  ["Overtime", Number(line.overtime_hours) > 0 ? `${Number(line.overtime_hours)}h` : "—"],
  ["Standby", Number(line.standby_hours) > 0 ? `${Number(line.standby_hours)}h` : "—"],
  ["Social", Number(line.employee_social).toLocaleString()],
  ["Health", Number(line.employee_health).toLocaleString()],
  ["Tax", Number(line.income_tax).toLocaleString()],
  ["Net Pay", Number(line.net_pay).toLocaleString()],
];

export const PayrollRunLinesTable: React.FC<PayrollRunLinesTableProps> = ({
  lines,
  isLoading,
  error,
  onRetry,
  canRegenerateRun,
  isDraft,
  canExport,
  canManage,
  onPayslipDownload,
  payslipLoading,
  payslipLoadingId,
  onGenerateLine,
  generateLineLoading,
  generatingUserId,
}) => {
  const lineActions = (line: PayrollLine) => (
    <div className="flex flex-wrap gap-1">
      {isDraft && canManage && line.can_regenerate && (
        <Button
          variant="ghost"
          size="sm"
          className="pointer-coarse:min-h-11"
          aria-label={`Generate payroll for ${line.user_full_name}`}
          onClick={() => onGenerateLine(line.user)}
          disabled={generateLineLoading && generatingUserId === line.user}
        >
          {generateLineLoading && generatingUserId === line.user ? "..." : "Generate"}
        </Button>
      )}
      {canExport && (
        <Button
          variant="ghost"
          size="sm"
          className="pointer-coarse:min-h-11"
          aria-label={`Download payslip PDF for ${line.user_full_name}`}
          onClick={() => onPayslipDownload(line.id)}
          disabled={payslipLoading && payslipLoadingId === line.id}
        >
          {payslipLoading && payslipLoadingId === line.id ? "..." : "PDF"}
        </Button>
      )}
    </div>
  );
  return (
    <GlassCard className="p-6">
      <h3 className="mb-4 text-lg font-semibold">Employee Breakdown</h3>
      {isLoading ? (
        <p className="text-muted-foreground">Loading...</p>
      ) : lines === null || (error && !lines?.length) ? (
        <div role="alert" className="space-y-2 py-4">
          <p>
            {lines === null
              ? "You do not have access to payroll lines."
              : "Failed to load payroll lines"}
          </p>
          {lines !== null && (
            <Button variant="outline" onClick={onRetry}>
              Retry
            </Button>
          )}
        </div>
      ) : lines && lines.length > 0 ? (
        <div>
          {Boolean(error) && (
            <div role="alert" className="mb-4">
              Payroll lines could not be refreshed. Showing previously loaded data.{" "}
              <Button variant="outline" size="sm" onClick={onRetry}>
                Retry
              </Button>
            </div>
          )}
          <div className="hidden overflow-x-auto xl:block">
            <table className="w-full text-sm" aria-label="Employee breakdown">
              <thead>
                <tr className={TABLE_HEAD_ROW_CLASS}>
                  <th className={TABLE_HEAD_CELL_CLASS}>Employee</th>
                  {["Gross", "Overtime", "Standby", "Social", "Health", "Tax", "Net Pay"].map(
                    (label) => (
                      <th key={label} className={cn(TABLE_HEAD_CELL_CLASS, "text-right")}>
                        {label}
                      </th>
                    )
                  )}
                  <th className={TABLE_HEAD_CELL_CLASS}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY_DIVIDER_CLASS}>
                {lines.map((line) => (
                  <tr key={line.id} className={TABLE_ROW_HOVER_CLASS}>
                    <td className={TABLE_BODY_CELL_CLASS}>{line.user_full_name}</td>
                    {lineValues(line).map(([label, value]) => (
                      <td
                        key={label}
                        className={cn(TABLE_BODY_CELL_CLASS, "text-right font-mono tabular-nums")}
                      >
                        {value}
                        {label === "Overtime" &&
                          (line.carryover_breakdown?.carried_over?.length ?? 0) > 0 && (
                            <Badge variant="outline" className="ml-1 text-xs">
                              Carryover
                            </Badge>
                          )}
                      </td>
                    ))}
                    <td className={TABLE_BODY_CELL_CLASS}>{lineActions(line)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid gap-3 xl:hidden">
            {lines.map((line) => (
              <article
                key={line.id}
                aria-label={line.user_full_name}
                className="border-border rounded-lg border p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h4 className="font-semibold wrap-anywhere">{line.user_full_name}</h4>
                  <div className="text-right">
                    <span className="text-muted-foreground text-xs">Net Pay </span>
                    <span className="font-mono font-semibold tabular-nums">
                      {lineValues(line)[6][1]}
                    </span>
                  </div>
                </div>
                <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  {lineValues(line)
                    .slice(0, 6)
                    .map(([label, value]) => (
                      <div key={label} className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="font-mono tabular-nums">{value}</dd>
                      </div>
                    ))}
                </dl>
                {(line.carryover_breakdown?.carried_over?.length ?? 0) > 0 && (
                  <Badge variant="outline" className="mt-3 text-xs">
                    Carryover
                  </Badge>
                )}
                <div className="mt-3">{lineActions(line)}</div>
              </article>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-muted-foreground py-4 text-center">
          No payroll lines. {isDraft && canRegenerateRun && "Click Regenerate to calculate."}
        </p>
      )}
    </GlassCard>
  );
};
