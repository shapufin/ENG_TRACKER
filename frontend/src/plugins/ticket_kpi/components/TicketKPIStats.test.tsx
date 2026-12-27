import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TicketKPIStats } from "./TicketKPIStats";

const stats = { total: 10, closed: 7, avgRes: 2, sla: 80 };

describe("TicketKPIStats", () => {
  it("names the selected period instead of claiming this month", () => {
    render(<TicketKPIStats {...stats} periodLabel="2025" />);
    expect(screen.queryByText(/this month/i)).toBeNull();
    expect(screen.getAllByText(/2025/).length).toBeGreaterThan(0);
  });

  it("shows the open and SLA breached counts", () => {
    render(<TicketKPIStats {...stats} periodLabel="2025" open={3} breached={2} />);
    expect(screen.getByText("3 open · 2025")).toBeInTheDocument();
    expect(screen.getByText("2 breached")).toBeInTheDocument();
  });

  it("says when there are no breaches, and claims nothing without SLA data", () => {
    const { rerender } = render(<TicketKPIStats {...stats} periodLabel="2025" breached={0} />);
    expect(screen.getByText("No breaches")).toBeInTheDocument();
    rerender(<TicketKPIStats {...stats} sla="N/A" periodLabel="2025" breached={0} />);
    expect(screen.queryByText("No breaches")).toBeNull();
    expect(screen.getByText("No SLA data")).toBeInTheDocument();
  });
});
