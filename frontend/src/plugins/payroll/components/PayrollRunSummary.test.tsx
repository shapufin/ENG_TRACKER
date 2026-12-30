import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PayrollRunSummary } from "./PayrollRunSummary";

describe("PayrollRunSummary", () => {
  it("is one strip of the four run totals", () => {
    render(<PayrollRunSummary totals={{ total_gross: "1000", total_net: "800" }} />);
    const strip = screen.getByRole("region", { name: "Run totals" });
    expect(strip).toHaveTextContent("Total Gross");
    expect(strip).toHaveTextContent(`${(800).toLocaleString()} Lek`);
    expect(strip).toHaveTextContent("Employer Cost");
  });
});
