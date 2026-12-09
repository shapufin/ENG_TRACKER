import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import HoursLogPrint from "./HoursLogPrint";

const overtime = {
  title: "Overtime Log",
  source: "overtime",
  viewer: "Ana Test",
  generated_at: "2026-12-09T10:00:00Z",
  date_from: "2026-06-01",
  date_to: "2026-06-30",
  filters: [{ label: "Status", value: "approved" }],
  unit: "hours",
  columns: ["User", "Date", "Total Hours", "Status", "Description"],
  rows: [
    ["hh_ana", "08/06/2026", "2", "approved", "Release night"],
    ["hh_ana", "09/06/2026", "1.5", "pending", "Hotfix"],
  ],
  totals: { rows: 2, total: "3.5", approved: "2", pending: "1.5" },
};

it("prints the cover, the totals and every row with the CSV's columns", () => {
  render(<HoursLogPrint payload={overtime} />);

  expect(screen.getByRole("heading", { name: "Overtime Log" })).toBeVisible();
  expect(screen.getByText("01/06/2026 to 30/06/2026")).toBeVisible();
  expect(screen.getByText("Status: approved")).toBeVisible();
  expect(screen.getByText("Records", { selector: "dt" })).toBeVisible();
  expect(screen.getByText("3.5", { selector: ".print-kpi-value" })).toBeVisible();
  expect(screen.getByText("Pending hours", { selector: "dt" })).toBeVisible();
  const table = screen.getByRole("table", { name: "Overtime Log: 2 records, 3.5 h" });
  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent)
  ).toEqual(["User", "Date", "Total Hours", "Status", "Description"]);
  expect(
    within(table).getByRole("row", { name: "hh_ana 09/06/2026 1.5 pending Hotfix" })
  ).toBeVisible();
});

it("names the status in words and gives a tone, so colour is never the only cue", () => {
  render(<HoursLogPrint payload={overtime} />);
  expect(screen.getByText("approved", { selector: "span" })).toHaveClass("font-medium");
  expect(screen.getByText("pending", { selector: "span" }).className).not.toBe(
    screen.getByText("approved", { selector: "span" }).className
  );
});

it("states leave totals in days and the empty case without a table", () => {
  render(
    <HoursLogPrint
      payload={{
        ...overtime,
        title: "Leave Requests",
        source: "leave",
        unit: "days",
        filters: [],
        columns: ["ID", "User", "Days in range"],
        rows: [],
        totals: { rows: 0, total: "0", approved: "0", pending: "0" },
      }}
    />
  );
  expect(screen.getByText("Total days", { selector: "dt" })).toBeVisible();
  expect(screen.getByText("All records in your view")).toBeVisible();
  expect(screen.getByText("Nothing matches this range and these filters.")).toBeVisible();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});
