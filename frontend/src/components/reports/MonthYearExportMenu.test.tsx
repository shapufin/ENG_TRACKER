import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MonthYearExportMenu } from "./MonthYearExportMenu";

describe("MonthYearExportMenu", () => {
  it.each([
    ["Excel — this month", "xlsx", "month"],
    ["Excel — full year", "xlsx", "year"],
    ["PDF report — this month", "pdf", "month"],
    ["PDF report — full year", "pdf", "year"],
  ])("'%s' asks for that file and period", async (name, format, scope) => {
    const onExport = vi.fn();
    render(
      <MonthYearExportMenu trigger={<button type="button">Export</button>} onExport={onExport} />
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: "Export" }), {
      button: 0,
      ctrlKey: false,
    });
    expect(await screen.findAllByRole("menuitem")).toHaveLength(4);
    fireEvent.click(screen.getByRole("menuitem", { name }));
    expect(onExport.mock.calls).toEqual([[format, scope]]);
  });
});
