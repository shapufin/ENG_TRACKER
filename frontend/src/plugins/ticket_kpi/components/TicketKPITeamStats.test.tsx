import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TicketKPITeamStats } from "./TicketKPITeamStats";

describe("TicketKPITeamStats", () => {
  it("is one strip, three across on a phone", () => {
    render(<TicketKPITeamStats totalRecords={12} uniqueUsers={3} uniqueMonths={2} />);
    const strip = screen.getByRole("region", { name: "Imported records" });
    expect(strip.firstElementChild).toHaveClass("grid-cols-3");
    expect(within(strip).getByText("Total Records")).toBeInTheDocument();
    expect(within(strip).getByText("12")).toBeInTheDocument();
    expect(within(strip).getByText("With data")).toBeInTheDocument();
  });
});
