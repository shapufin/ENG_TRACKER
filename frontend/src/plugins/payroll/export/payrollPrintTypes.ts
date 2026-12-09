/** Payloads of the `payroll.run` and `payroll.payslip` print kinds. Money is an exact two-decimal string. */
export type Money = `${number}`;

export type PayrollPrintHeader = {
  generated_at: string;
  viewer: string | null;
  generated_by: string | null;
  run_id: number;
  organization: string;
  footer: string;
  currency: string;
  period_label: string;
  rule_set: { name: string; version: string; validation_status: string };
  warning: string | null;
};

export type PayslipEarningRow = {
  label: string;
  hours: string | null;
  rate: string | null;
  amount: Money;
  share: string;
  emphasis: "subtotal" | "total" | null;
};

export type PayslipContributionRow = {
  label: string;
  base: Money | null;
  rate: string;
  amount: Money;
  emphasis: "total" | null;
};

export type PayslipData = {
  line_id: number;
  employee: {
    name: string;
    username: string;
    code: string;
    line_manager: string;
    employment_type: string;
  };
  earnings: PayslipEarningRow[];
  deductions: PayslipContributionRow[];
  tax_brackets: string;
  employer: PayslipContributionRow[];
  overtime_entries: { date: string; window: string; entries: string[]; hours: string }[];
  carryover: {
    period: string;
    overtime_hours: string;
    overtime_amount: Money;
    standby_hours: string;
    standby_amount: Money;
  }[];
  net_pay: Money;
  net_pct: string;
  warnings: string[];
};

export type PayslipPayload = PayrollPrintHeader & { payslip: PayslipData };

export type PayrollCover = {
  kpis: {
    headcount: number;
    total_gross: Money;
    total_net: Money;
    total_employer_cost: Money;
  };
  metrics: { label: string; value: string; kind: "amount" | "count" | "pct" }[];
  composition: { label: string; amount: Money; share: string }[];
  deductions_share: { amount: Money; share: string };
  teams: {
    team: string;
    people: number;
    gross: Money;
    overtime: Money;
    standby: Money;
    deductions: Money;
    net: Money;
  }[];
  team_total: {
    people: number;
    gross: Money;
    overtime: Money;
    standby: Money;
    deductions: Money;
    net: Money;
  };
};

export type PayrollRunPayload = PayrollPrintHeader & {
  status: string;
  finalized_at: string | null;
  finalized_by: string | null;
  chunk_index: number;
  chunk_count: number;
  cover: PayrollCover | null;
  payslips: PayslipData[];
};
