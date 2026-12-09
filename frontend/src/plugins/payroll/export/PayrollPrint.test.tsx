import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import PayrollRunPrint from "./PayrollRunPrint";
import PayslipPrint from "./PayslipPrint";
import type { PayrollRunPayload, PayslipData, PayslipPayload } from "./payrollPrintTypes";

const header = {
  generated_at: "2026-06-30T10:00:00Z",
  viewer: "Sample Admin",
  generated_by: null,
  run_id: 7,
  organization: "Sample Company",
  footer: "Confidential: for the employee only.",
  currency: "ALL",
  period_label: "2026-06",
  rule_set: { name: "Reference rules", version: "1", validation_status: "reference" },
  warning: "Calculated using a 'reference' rule set; verify against official figures.",
};

const slip = (id: number, name: string): PayslipData => ({
  line_id: id,
  employee: {
    name,
    username: name.toLowerCase().replace(" ", "."),
    code: `EMP-${id}`,
    line_manager: "Sample Line Manager",
    employment_type: "Full time",
  },
  earnings: [
    { label: "Base monthly wage", hours: null, rate: null, amount: "100000.00", share: "95.2", emphasis: null },
    { label: "Total overtime", hours: "3.00", rate: null, amount: "5000.00", share: "4.8", emphasis: "subtotal" },
    { label: "Total gross", hours: null, rate: null, amount: "105000.00", share: "100.0", emphasis: "total" },
  ],
  deductions: [
    { label: "Social security", base: "105000.00", rate: "9.5%", amount: "9975.00", emphasis: null },
    { label: "Total employee deductions", base: null, rate: "9.5% of gross", amount: "9975.00", emphasis: "total" },
  ],
  tax_brackets: "0–30,000 @ 0%; 30,000+ @ 13%",
  employer: [
    { label: "Total employer cost", base: null, rate: "16.7% overhead", amount: "122500.00", emphasis: "total" },
  ],
  overtime_entries: [
    { date: "2026-06-03", window: "19:00-20:00", entries: ["19:00-19:30 INC-1", "19:31-20:00 INC-2"], hours: "1.00" },
  ],
  carryover: [],
  net_pay: "94999.99",
  net_pct: "90.5",
  warnings: [],
});

const cover: NonNullable<PayrollRunPayload["cover"]> = {
  kpis: { headcount: 2, total_gross: "210000.00", total_net: "189999.98", total_employer_cost: "245000.00" },
  metrics: [
    { label: "Total Gross", value: "210000.00", kind: "amount" },
    { label: "Employee Count", value: "2", kind: "count" },
    { label: "Average Effective Tax Rate", value: "4.25", kind: "pct" },
  ],
  composition: [
    { label: "Base wage", amount: "200000.00", share: "95.2" },
    { label: "Overtime", amount: "10000.00", share: "4.8" },
    { label: "Standby", amount: "0.00", share: "0.0" },
  ],
  deductions_share: { amount: "19950.00", share: "9.5" },
  teams: [
    {
      team: "Sample Line Manager",
      people: 2,
      gross: "210000.00",
      overtime: "10000.00",
      standby: "0.00",
      deductions: "19950.00",
      net: "189999.98",
    },
  ],
  team_total: {
    people: 2,
    gross: "210000.00",
    overtime: "10000.00",
    standby: "0.00",
    deductions: "19950.00",
    net: "189999.98",
  },
};

const run = (overrides: Partial<PayrollRunPayload> = {}): PayrollRunPayload => ({
  ...header,
  status: "finalized",
  finalized_at: "2026-07-05T00:00:00Z",
  finalized_by: "Sample Admin",
  chunk_index: 0,
  chunk_count: 1,
  cover,
  payslips: [slip(1, "Ada Lovelace"), slip(2, "Grace Hopper")],
  ...overrides,
});

it("prints one payslip with the server's figures and never recomputes the net pay", () => {
  const payload: PayslipPayload = { ...header, payslip: slip(1, "Ada Lovelace") };
  const { container } = render(<PayslipPrint payload={payload} />);
  expect(screen.getByRole("heading", { name: "Payslip" })).toBeVisible();
  expect(screen.getByText("2026-06", { selector: "p" })).toBeVisible();
  expect(screen.getByText("EMP-1")).toBeVisible();
  expect(screen.getByRole("table", { name: "Earnings" })).toBeVisible();
  const deductions = screen.getByRole("table", { name: "Employee deductions" });
  expect(within(deductions).getByText("Total employee deductions")).toBeVisible();
  // 105,000.00 - 9,975.00 is 95,025.00; the printed net pay is the stored 94,999.99.
  expect(container.querySelector(".text-\\[22pt\\]")?.textContent).toMatch(/94\D?999\D?99/);
  expect(screen.getByText(/Tax brackets applied: 0–30,000/)).toBeVisible();
  expect(screen.getByText("19:00-19:30 INC-1")).toBeVisible();
  expect(screen.getByText(/Generated from finalized payroll run 7; amounts in ALL/)).toBeVisible();
  expect(screen.getByText("Rule set notice")).toBeVisible();
  expect(screen.queryByText("Carried over from prior periods")).not.toBeInTheDocument();
});

it("prints the executive cover, one section per payslip and the signature block in a single render", () => {
  const { container } = render(<PayrollRunPrint payload={run()} />);
  expect(screen.getByRole("heading", { name: "Payroll run" })).toBeVisible();
  expect(screen.getByText("Headcount")).toBeVisible();
  expect(screen.getByText("Headcount").closest("div")).toHaveTextContent("2");
  const teams = screen.getByRole("table", { name: "Totals by team" });
  expect(within(teams).getByRole("row", { name: /Total/ })).toBeVisible();
  expect(within(teams).getAllByRole("row")).toHaveLength(3);
  expect(screen.getByRole("table", { name: "Run totals" })).toBeVisible();
  expect(screen.getByText(/Finalized .* by Sample Admin/)).toBeVisible();
  expect(container.querySelectorAll("section.print-section")).toHaveLength(2);
  expect(screen.getAllByRole("heading", { name: "Payslip" })).toHaveLength(2);
  expect(screen.getByText("Prepared by")).toBeVisible();
  expect(screen.getByText("Approved by")).toBeVisible();
  expect(screen.getByText("Figures are the finalized snapshot of run 7.")).toBeVisible();
});

it("keeps composition figures unbroken and the run cover in one compact block", () => {
  const { container } = render(<PayrollRunPrint payload={run()} />);
  const composition = screen.getByRole("figure", { name: "Composition of gross pay" });
  const items = composition.querySelectorAll("li");
  expect(items).toHaveLength(4);
  items.forEach((item) => expect(item).toHaveClass("whitespace-nowrap"));
  expect(composition.querySelector("ul")).toHaveClass("grid-cols-2");
  expect(composition.querySelectorAll(".whitespace-nowrap.font-mono").length).toBeGreaterThan(0);
  expect(container.querySelector(".print-run-cover table")).toBeTruthy();
  expect(container.querySelector(".print-run-cover section.print-section")).toBeNull();
});

it("labels a system render as generated by year close", () => {
  render(<PayrollRunPrint payload={run({ viewer: null, generated_by: "year close" })} />);
  expect(screen.getByText(/by year close/)).toBeVisible();
});

it("puts the cover on the first part only and the signatures on the last part only", () => {
  const first = render(<PayrollRunPrint payload={run({ chunk_count: 3, payslips: [slip(1, "Ada Lovelace")] })} />);
  expect(screen.getByRole("heading", { name: "Payroll run" })).toBeVisible();
  expect(screen.queryByText("Prepared by")).not.toBeInTheDocument();
  first.unmount();

  const middle = render(
    <PayrollRunPrint payload={run({ chunk_index: 1, chunk_count: 3, cover: null, payslips: [slip(2, "Grace Hopper")] })} />
  );
  expect(screen.queryByRole("heading", { name: "Payroll run" })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Payslip" })).toBeVisible();
  expect(screen.queryByText("Prepared by")).not.toBeInTheDocument();
  middle.unmount();

  render(
    <PayrollRunPrint payload={run({ chunk_index: 2, chunk_count: 3, cover: null, payslips: [slip(3, "Linus Torvalds")] })} />
  );
  expect(screen.getByText("Prepared by")).toBeVisible();
});
