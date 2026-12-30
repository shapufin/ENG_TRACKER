/**
 * PayrollRunSummary — the four totals of a single payroll run.
 */
import React from "react";
import { KpiStrip } from "@/components/ui/KpiStrip";

interface PayrollRunSummaryProps {
  totals: {
    total_gross?: string | number;
    total_deductions?: string | number;
    total_net?: string | number;
    total_employer_cost?: string | number;
  };
}

export const PayrollRunSummary: React.FC<PayrollRunSummaryProps> = ({ totals }) => {
  const lek = (value: string | number | undefined) => `${Number(value ?? 0).toLocaleString()} Lek`;
  return (
    <KpiStrip
      ariaLabel="Run totals"
      className="mb-6"
      items={[
        { id: "gross", label: "Total Gross", value: lek(totals.total_gross) },
        { id: "deductions", label: "Total Deductions", value: lek(totals.total_deductions) },
        { id: "net", label: "Total Net Pay", value: lek(totals.total_net) },
        { id: "employer", label: "Employer Cost", value: lek(totals.total_employer_cost) },
      ]}
    />
  );
};
