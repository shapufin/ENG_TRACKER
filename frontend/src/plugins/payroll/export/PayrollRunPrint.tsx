import { toneFillClass, type Tone } from "@/components/ui/tone";
import { PrintCover } from "@/export/components/PrintCover";
import { PrintKpiStrip } from "@/export/components/PrintKpiStrip";
import { PrintMoney } from "@/export/components/PrintMoney";
import { formatPrintAmount } from "@/export/components/printMoneyFormat";
import { PrintNote } from "@/export/components/PrintNote";
import { PrintSignatureBlock } from "@/export/components/PrintSignatureBlock";
import { PrintTable } from "@/export/components/PrintTable";
import type { PrintBodyProps } from "@/export/printBodies";
import type { PayrollCover, PayrollRunPayload } from "./payrollPrintTypes";
import { PayslipSheet } from "./PayslipPrint";

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Europe/Tirane" });
const COMPOSITION_TONES: readonly Tone[] = ["accent", "warning", "info"];

function RunCover({ data, cover }: { data: PayrollRunPayload; cover: PayrollCover }) {
  const { currency } = data;
  const { kpis } = cover;
  const finalized = data.finalized_at
    ? `Finalized ${dateFormat.format(new Date(data.finalized_at))}${
        data.finalized_by ? ` by ${data.finalized_by}` : ""
      }`
    : "Finalized";
  return (
    <div className="print-run-cover">
      <PrintCover
        title="Payroll run"
        subject={data.organization}
        period={data.period_label}
        generatedAt={data.generated_at}
        viewer={data.viewer ?? undefined}
        generatedBy={data.generated_by ?? undefined}
        confidentiality="Confidential payroll data"
      />
      <p className="text-[9pt]">
        {finalized} · Rule set {data.rule_set.name} v{data.rule_set.version} ({data.rule_set.validation_status})
      </p>
      {data.warning && <PrintNote title="Rule set notice">{data.warning}</PrintNote>}
      <PrintKpiStrip
        compact
        items={[
          { label: "Headcount", value: kpis.headcount },
          { label: `Gross total (${currency})`, value: formatPrintAmount(kpis.total_gross), tone: "info" },
          { label: `Net total (${currency})`, value: formatPrintAmount(kpis.total_net), tone: "success" },
          {
            label: `Employer cost (${currency})`,
            value: formatPrintAmount(kpis.total_employer_cost),
            tone: "warning",
          },
        ]}
      />
      <figure className="print-card space-y-1" aria-label="Composition of gross pay">
        <figcaption className="font-semibold">Composition of gross pay</figcaption>
        <div className="flex h-3 w-full" role="presentation">
          {cover.composition.map(({ label, share }, index) => (
            <span
              key={label}
              className={toneFillClass[COMPOSITION_TONES[index % COMPOSITION_TONES.length]]}
              style={{ width: `${share}%` }}
            />
          ))}
        </div>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-1 text-[8pt]">
          {cover.composition.map(({ label, amount, share }, index) => (
            <li key={label} className="flex items-center gap-1 whitespace-nowrap">
              <span
                className={`inline-block size-2 ${toneFillClass[COMPOSITION_TONES[index % COMPOSITION_TONES.length]]}`}
                aria-hidden="true"
              />
              {label} {share}% · <PrintMoney amount={amount} currency={currency} />
            </li>
          ))}
          <li className="whitespace-nowrap">
            Employee deductions {cover.deductions_share.share}% of gross ·{" "}
            <PrintMoney amount={cover.deductions_share.amount} currency={currency} />
          </li>
        </ul>
      </figure>
      <PrintTable
        caption="Totals by team"
        rows={[
          ...cover.teams,
          { team: "Total", ...cover.team_total },
        ]}
        rowKey={(row) => row.team}
        columns={[
          {
            id: "team",
            label: "Team (Line Manager)",
            width: "22%",
            cell: (row) => (row.team === "Total" ? <strong>Total</strong> : row.team),
          },
          { id: "people", label: "People", numeric: true, width: "8%", cell: (row) => row.people },
          ...(["gross", "overtime", "standby", "deductions", "net"] as const).map((key) => ({
            id: key,
            label: { gross: "Gross", overtime: "Overtime", standby: "Standby", deductions: "Deductions", net: "Net" }[key],
            numeric: true,
            cell: (row: { team: string } & Record<typeof key, `${number}`>) => {
              const money = <PrintMoney amount={row[key]} currency={currency} />;
              return row.team === "Total" ? <strong>{money}</strong> : money;
            },
          })),
        ]}
      />
      <PrintTable
        caption="Run totals"
        rows={cover.metrics}
        rowKey={(row) => row.label}
        columns={[
          { id: "metric", label: "Metric", cell: (row) => row.label },
          {
            id: "value",
            label: "Value",
            numeric: true,
            cell: (row) =>
              row.kind === "amount" ? (
                <PrintMoney amount={row.value as `${number}`} currency={currency} />
              ) : row.kind === "pct" ? (
                `${row.value}%`
              ) : (
                row.value
              ),
          },
        ]}
      />
    </div>
  );
}

export default function PayrollRunPrint({ payload }: PrintBodyProps) {
  const data = payload as PayrollRunPayload;
  const { cover, payslips } = data;
  const lastChunk = data.chunk_index === data.chunk_count - 1;
  return (
    <>
      {cover && <RunCover data={data} cover={cover} />}
      {payslips.map((payslip) => (
        <section key={payslip.line_id} className="print-section">
          <PayslipSheet header={data} data={payslip} />
        </section>
      ))}
      {lastChunk && (
        <>
          <PrintSignatureBlock
            signatories={[
              { role: "Prepared by", name: data.finalized_by ?? undefined },
              { role: "Approved by" },
            ]}
          />
          <p className="text-[8pt] text-muted-foreground">
            Figures are the finalized snapshot of run {data.run_id}.
          </p>
        </>
      )}
    </>
  );
}
