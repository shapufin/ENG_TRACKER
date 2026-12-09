import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import YearPackPrint from "./YearPackPrint";

const months = Array.from({ length: 12 }, (_, index) => ({
  month: new Date(2025, index, 1).toLocaleString("en-GB", { month: "short" }),
  overtime_approved: index === 0 ? 8 : 0,
  overtime_pending: 0,
  standby_approved: 0,
  standby_pending: 0,
  leave_approved: index === 0 ? 1.5 : 0,
  leave_pending: 0,
}));

const payload = {
  year: 2025,
  subject: "Jane Doe",
  viewer: "Jane Doe",
  generated_at: "2026-01-05T10:00:00Z",
  coverage: "historical (not certified)",
  scope: "authenticated account only",
  availability: { overtime: "available", standby: "available", leave: "available" },
  totals: [
    { label: "Approved overtime hours", value: "8" },
    { label: "Pending overtime hours", value: "0" },
    { label: "Approved leave days", value: "1.5" },
  ],
  months,
  my_records: {
    availability: "available",
    items: [
      { record_type: "Improvement plan", date: "2025-02-01", status: "active", shared_text: "=1+1" },
    ],
  },
  sheets: [{ title: "Performance", summary: ["Tickets: 12", "SLA compliance %: no data"] }],
};

it("renders the cover, totals, both monthly charts and the shared records", () => {
  const { container } = render(<YearPackPrint payload={payload} />);

  expect(screen.getByRole("heading", { name: "Personal year summary 2025" })).toBeVisible();
  expect(screen.getByText("Jane Doe", { selector: "p:not(.print-cover-meta)" })).toBeVisible();
  expect(screen.getByText("Approved overtime hours", { selector: "dt" })).toBeVisible();
  const totals = screen.getByRole("table", { name: "Year totals" });
  expect(within(totals).getByRole("row", { name: "Approved leave days 1.5" })).toBeVisible();
  expect(screen.getByRole("figure", { name: /monthly activity - hours/i })).toBeVisible();
  expect(screen.getByRole("figure", { name: /monthly leave days/i })).toBeVisible();
  expect(container.querySelector(".recharts-surface")).toBeInTheDocument();
  const records = screen.getByRole("table", { name: "My Records" });
  expect(within(records).getByText("=1+1")).toBeVisible();
  expect(screen.getByText("Tickets: 12")).toBeVisible();
});

it("disables chart animation through the print context", () => {
  const { container } = render(<YearPackPrint payload={payload} />);

  expect(container.querySelector(".recharts-bar-rectangles")).toBeInTheDocument();
  expect(container.querySelector(".recharts-bar-rectangle")).toBeInTheDocument();
});

it("prints the values table with the month figures the chart plots", () => {
  render(<YearPackPrint payload={payload} />);

  const values = screen.getByRole("table", { name: "Monthly activity - hours: values" });
  expect(within(values).getByRole("row", { name: "Jan 8 0 0 0" })).toBeVisible();
  expect(within(values).getByRole("row", { name: "Feb 0 0 0 0" })).toBeVisible();
});

it("marks months whose leave days cannot be reconciled instead of printing zero", () => {
  const gap = months.map((row, index) =>
    index === 2 ? { ...row, leave_approved: null, leave_pending: null } : row
  );
  render(<YearPackPrint payload={{ ...payload, months: gap }} />);

  const values = screen.getByRole("table", { name: "Monthly leave days: values" });
  expect(within(values).getByRole("row", { name: "Mar* N/A N/A" })).toBeVisible();
  expect(screen.getByText("* Leave data unavailable: Mar")).toBeVisible();
});

it("says so instead of drawing an empty chart when a source is unavailable", () => {
  render(
    <YearPackPrint
      payload={{
        ...payload,
        availability: { overtime: "unavailable", standby: "unavailable", leave: "available" },
        totals: [{ label: "Approved leave days", value: "1.5" }],
        my_records: { availability: "excluded", items: [] },
      }}
    />
  );

  expect(screen.queryByRole("figure", { name: /monthly activity - hours/i })).toBeNull();
  const note = screen.getByText("Monthly activity - hours").closest("aside") as HTMLElement;
  expect(within(note).getByText("Unavailable for your account")).toBeVisible();
  expect(screen.getByText("Not part of a pack exported by another account.")).toBeVisible();
});

it("says when a year has no employee-visible records", () => {
  render(
    <YearPackPrint payload={{ ...payload, my_records: { availability: "available", items: [] } }} />
  );

  expect(screen.getByText("No employee-visible records")).toBeVisible();
});
