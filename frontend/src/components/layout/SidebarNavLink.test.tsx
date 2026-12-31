import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LayoutDashboard } from "lucide-react";
import { SidebarNavLink } from "./SidebarNavLink";

const base = {
  to: "/team/approvals",
  label: "Pending Approvals",
  icon: LayoutDashboard,
  isActive: false,
  collapsed: false,
  onItemClick: () => {},
};

describe("SidebarNavLink badge", () => {
  it("announces the meaning of an availability badge", () => {
    render(
      <MemoryRouter>
        <SidebarNavLink {...base} badge={3} badgeLabel="away today" />
      </MemoryRouter>
    );
    expect(screen.getByLabelText("3 away today")).toBeInTheDocument();
  });
  it("renders an amber pending-count badge with an accessible label", () => {
    render(
      <MemoryRouter>
        <SidebarNavLink {...base} badge={3} />
      </MemoryRouter>
    );
    const badge = screen.getByLabelText("3 pending approvals");
    expect(badge).toHaveTextContent("3");
    expect(badge.className).toContain("bg-tone-warning-surface");
  });

  it.each([
    [1, "1 pending approval"],
    [2, "2 pending approvals"],
  ])("announces a count of %i as '%s'", (count, label) => {
    const { unmount } = render(
      <MemoryRouter>
        <SidebarNavLink {...base} badge={count} />
      </MemoryRouter>
    );
    expect(screen.getByRole("status", { name: label })).toHaveTextContent(String(count));
    unmount();
    render(
      <MemoryRouter>
        <SidebarNavLink {...base} badge={count} collapsed />
      </MemoryRouter>
    );
    expect(screen.getByRole("link", { name: `Pending Approvals, ${label}` })).toBeInTheDocument();
  });

  it("marks a count that could not be loaded", () => {
    render(
      <MemoryRouter>
        <SidebarNavLink {...base} badge="!" />
      </MemoryRouter>
    );
    const badge = screen.getByLabelText("Pending approvals could not be loaded");
    expect(badge).toHaveTextContent("!");
    expect(badge.className).toContain("bg-tone-warning-surface");
  });

  it.each([
    [1, "1 pending approval"],
    [2, "2 pending approvals"],
  ])("announces a count of %i as '%s'", (count, label) => {
    const { unmount } = render(
      <MemoryRouter>
        <SidebarNavLink {...base} badge={count} />
      </MemoryRouter>
    );
    expect(screen.getByRole("status", { name: label })).toHaveTextContent(String(count));
    unmount();
    render(
      <MemoryRouter>
        <SidebarNavLink {...base} badge={count} collapsed />
      </MemoryRouter>
    );
    expect(screen.getByRole("link", { name: `Pending Approvals, ${label}` })).toBeInTheDocument();
  });

  it("renders no badge when the count is 0 or absent", () => {
    const { rerender } = render(
      <MemoryRouter>
        <SidebarNavLink {...base} badge={0} />
      </MemoryRouter>
    );
    expect(screen.queryByLabelText(/pending approvals/)).not.toBeInTheDocument();
    rerender(
      <MemoryRouter>
        <SidebarNavLink {...base} />
      </MemoryRouter>
    );
    expect(screen.queryByLabelText(/pending approvals/)).not.toBeInTheDocument();
  });

  it("hides the badge when the sidebar is collapsed", () => {
    render(
      <MemoryRouter>
        <SidebarNavLink {...base} badge={3} collapsed />
      </MemoryRouter>
    );
    expect(
      screen.getByRole("link", { name: "Pending Approvals, 3 pending approvals" })
    ).toBeInTheDocument();
  });
});

describe("SidebarNavLink density", () => {
  it("nav link row is h-8 (pointer-coarse:h-10)", () => {
    render(
      <MemoryRouter>
        <SidebarNavLink {...base} />
      </MemoryRouter>
    );
    const link = screen.getByRole("link");
    expect(link.className.split(/\s+/)).toContain("h-8");
    expect(link.className).toContain("pointer-coarse:h-10");
  });
});
