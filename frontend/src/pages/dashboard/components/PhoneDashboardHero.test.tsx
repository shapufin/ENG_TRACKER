import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { User } from "@/types";
import { PhoneDashboardHero } from "./PhoneDashboardHero";

const user = { first_name: "Alex", username: "alex" } as User;

describe("PhoneDashboardHero", () => {
  it("greets the user without repeating period totals", () => {
    render(<PhoneDashboardHero user={user} pendingCount={0} />);
    expect(screen.getByText("Hello, Alex!")).toBeInTheDocument();
    expect(screen.queryByText(/overtime.*standby/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows a strip that jumps to the pending list when something is pending", () => {
    render(<PhoneDashboardHero user={user} pendingCount={2} />);
    const strip = screen.getByRole("link", { name: /2 pending items/ });
    expect(strip).toHaveAttribute("href", "#my-pending");
  });

  it("is phone-only", () => {
    render(<PhoneDashboardHero user={user} pendingCount={1} />);
    expect(screen.getByTestId("phone-dashboard-hero")).toHaveClass("md:hidden");
  });
});
