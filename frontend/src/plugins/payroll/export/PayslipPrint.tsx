import { PrintMoney } from "@/export/components/PrintMoney";
import { PrintNote } from "@/export/components/PrintNote";
import { PrintTable } from "@/export/components/PrintTable";
import type { PrintBodyProps } from "@/export/printBodies";
import { toneFillClass } from "@/components/ui/tone";
import type { ReactNode } from "react";
import type {
  PayrollPrintHeader,
  PayslipContributionRow,
  PayslipData,
  PayslipEarningRow,
  PayslipPayload,
} from "./payrollPrintTypes";

const emphasise = (emphasis: string | null, content: ReactNode) =>
  emphasis ? <strong>{content}</strong> : content;

export function PayslipSheet({ header, data }: { header: PayrollPrintHeader; data: PayslipData }) {
  const { currency, period_label: period } = header;
  const { employee } = data;
  return (
    <article className="space-y-2 text-[9pt] payslip-sheet">
      <header className="flex items-end justify-between border-b-2 border-foreground pb-1">
        <p className="print-wordmark">{header.organization || "Engineering Tracker"}</p>
        <div className="text-right">
          <h2>Payslip</h2>
          <p className="font-mono tabular-nums">{period}</p>
        </div>
      </header>
      {header.warning && <PrintNote title="Rule set notice">{header.warning}</PrintNote>}
      <dl className="payslip-block grid grid-cols-4 gap-x-4 gap-y-1">
        {[
          ["Employee", employee.name],
          ["Employee code", employee.code || "—"],
          ["Line Manager", employee.line_manager],
          ["Employment type", employee.employment_type || "—"],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-[8pt] text-muted-foreground">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="grid grid-cols-2 items-start gap-4">
        <PrintTable<PayslipEarningRow>
          caption="Earnings"
          rows={data.earnings}
          rowKey={(row) => row.label}
          columns={[
            {
              id: "item",
              label: "Item",
              width: "46%",
              cell: (row) => emphasise(row.emphasis, row.label),
            },
            {
              id: "hours",
              label: "Hours",
              numeric: true,
              width: "16%",
              cell: (row) => row.hours ?? "—",
            },
            {
              id: "amount",
              label: "Amount",
              numeric: true,
              cell: (row) =>
                emphasise(row.emphasis, <PrintMoney amount={row.amount} currency={currency} />),
            },
          ]}
        />
        <PrintTable<PayslipContributionRow>
          caption="Employee deductions"
          rows={data.deductions}
          rowKey={(row) => row.label}
          columns={[
            {
              id: "item",
              label: "Item",
              width: "40%",
              cell: (row) => (
                <>
                  {emphasise(row.emphasis, row.label)}
                  {row.base && (
                    <span className="block text-[8pt] text-muted-foreground">
                      on <PrintMoney amount={row.base} currency={currency} />
                    </span>
                  )}
                </>
              ),
            },
            { id: "rate", label: "Rate", numeric: true, width: "20%", cell: (row) => row.rate },
            {
              id: "amount",
              label: "Amount",
              numeric: true,
              cell: (row) =>
                emphasise(row.emphasis, <PrintMoney amount={row.amount} currency={currency} />),
            },
          ]}
        />
      </div>
      {data.tax_brackets && (
        <p className="text-[8pt] text-muted-foreground">Tax brackets applied: {data.tax_brackets}</p>
      )}
      {data.overtime_entries.length > 0 && (
        <PrintTable
          caption="Overtime entries"
          rows={data.overtime_entries}
          rowKey={(row) => `${row.date}-${row.window}-${row.entries.join("|")}`}
          columns={[
            { id: "date", label: "Date", width: "16%", cell: (row) => row.date },
            { id: "window", label: "Paid window", width: "18%", cell: (row) => row.window },
            {
              id: "entries",
              label: "Entries (time, reference)",
              cell: (row) =>
                row.entries.map((entry, index) => <span key={index} className="block">{entry}</span>),
            },
            { id: "hours", label: "Paid hours", numeric: true, width: "14%", cell: (row) => row.hours },
          ]}
        />
      )}
      {data.carryover.length > 0 && (
        <PrintTable
          caption="Carried over from prior periods"
          rows={data.carryover}
          rowKey={(row) => row.period}
          columns={[
            { id: "period", label: "Period", width: "34%", cell: (row) => row.period },
            { id: "oth", label: "OT hours", numeric: true, cell: (row) => row.overtime_hours },
            {
              id: "ota",
              label: "OT amount",
              numeric: true,
              cell: (row) => <PrintMoney amount={row.overtime_amount} currency={currency} />,
            },
            { id: "sbh", label: "Standby hours", numeric: true, cell: (row) => row.standby_hours },
            {
              id: "sba",
              label: "Standby amount",
              numeric: true,
              cell: (row) => <PrintMoney amount={row.standby_amount} currency={currency} />,
            },
          ]}
        />
      )}
      <PrintTable<PayslipContributionRow>
        caption="Employer contributions (informational, not deducted from pay)"
        rows={data.employer}
        rowKey={(row) => row.label}
        columns={[
          { id: "item", label: "Item", cell: (row) => emphasise(row.emphasis, row.label) },
          {
            id: "base",
            label: "Base",
            numeric: true,
            cell: (row) => (row.base ? <PrintMoney amount={row.base} currency={currency} /> : "—"),
          },
          { id: "rate", label: "Rate", numeric: true, cell: (row) => row.rate },
          {
            id: "amount",
            label: "Amount",
            numeric: true,
            cell: (row) =>
              emphasise(row.emphasis, <PrintMoney amount={row.amount} currency={currency} />),
          },
        ]}
      />
      <div className="payslip-block print-card flex items-center gap-4 border border-border px-3 py-1.5">
        <span className={`h-10 w-1 ${toneFillClass.success}`} aria-hidden="true" />
        <div className="flex-1">
          <p className="text-[8pt] text-muted-foreground">Net pay</p>
          <p className="text-[22pt] font-bold leading-tight">
            <PrintMoney amount={data.net_pay} currency={currency} />
          </p>
        </div>
        <p className="text-[8pt] text-muted-foreground">{data.net_pct}% of gross</p>
      </div>
      {data.warnings.length > 0 && (
        <PrintNote title="Calculation warnings">
          <ul className="list-disc pl-4">
            {data.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </PrintNote>
      )}
      <p className="text-[8pt] text-muted-foreground">
        Generated from finalized payroll run {header.run_id}; amounts in {currency}.
        {header.footer && ` ${header.footer}`}
      </p>
    </article>
  );
}

export default function PayslipPrint({ payload }: PrintBodyProps) {
  const { payslip, ...header } = payload as PayslipPayload;
  return <PayslipSheet header={header} data={payslip} />;
}
