import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Clock, LayoutDashboard } from "lucide-react";
import { MobileBottomNav } from "./MobileBottomNav";
import { useVisibleNavItems, type NavItem } from "./hooks/useVisibleNavItems";

const item = (path: string, label: string): NavItem => ({
  path,
  label,
  icon: path === "/dashboard" ? LayoutDashboard : Clock,
  section: "core",
});

const employee = [
  item("/dashboard", "Dashboard"),
  item("/overtime", "Overtime"),
  item("/standby", "Standby"),
  item("/leave-management", "Leave"),
  item("/calendar", "Calendar"),
  item("/settings", "Settings"),
];

const renderNav = (
  items: NavItem[],
  extra: Partial<React.ComponentProps<typeof MobileBottomNav>> = {},
  route = "/overtime"
) =>
  render(
    <MemoryRouter initialEntries={[route]}>
      <MobileBottomNav items={items} onOpenMore={vi.fn()} {...extra} />
    </MemoryRouter>
  );

describe("MobileBottomNav", () => {
  it("labels an availability badge on mobile", () => {
    const items = [
      item("/dashboard", "Dashboard"),
      item("/pm/team-availability", "Team availability"),
      item("/calendar", "Calendar"),
    ];
    renderNav(items, {
      pinnedPaths: items.map((entry) => entry.path),
      badgeMap: { "/pm/team-availability": 3 },
    });
    expect(screen.getByLabelText("3 away today")).toBeInTheDocument();
  });
  it("pins four daily pages plus More, only below md, and marks the current page", () => {
    const { container } = renderNav(employee);

    expect(container.firstElementChild).toHaveClass("sticky", "bottom-0", "z-30", "md:hidden");
    const nav = screen.getByRole("navigation", { name: "Primary" });
    const links = nav.querySelectorAll("a");
    expect([...links].map((a) => a.getAttribute("href"))).toEqual([
      "/dashboard",
      "/overtime",
      "/standby",
      "/leave-management",
    ]);
    expect(screen.getByRole("link", { name: "Overtime" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Standby" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("button", { name: "More" })).toBeInTheDocument();
  });

  it("puts Pending Approvals ahead of Standby for a leader and shows its badge", () => {
    const leader = [
      employee[0],
      item("/team/approvals", "Pending Approvals"),
      employee[1],
      employee[2],
      employee[3],
    ];
    renderNav(leader, { badgeMap: { "/team/approvals": 7 } });

    const hrefs = [
      ...screen.getByRole("navigation", { name: "Primary" }).querySelectorAll("a"),
    ].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/dashboard", "/team/approvals", "/overtime", "/standby"]);
    expect(screen.getByRole("link", { name: /Pending Approvals/ })).toHaveTextContent("7");
  });

  it("pins a Project Manager's Line Managers tab with its pending-decision count", () => {
    const pm = renderHook(() =>
      useVisibleNavItems(
        false,
        false,
        false,
        true,
        false,
        false,
        false,
        false,
        undefined,
        false,
        true
      )
    ).result.current;
    renderNav(pm, { badgeMap: { "/pm/line-managers": 4 } }, "/dashboard");

    const hrefs = [
      ...screen.getByRole("navigation", { name: "Primary" }).querySelectorAll("a"),
    ].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/dashboard", "/pm/line-managers", "/overtime", "/standby"]);
    expect(screen.queryByRole("link", { name: "Leave" })).not.toBeInTheDocument();
    // A short visible label that fits a 320px tab; the link keeps the full name.
    expect(screen.getByRole("link", { name: "Line Managers" })).toHaveTextContent("LMs");
    const badge = screen.getByRole("status", { name: "4 pending approvals" });
    expect(badge.closest("a")).toHaveAttribute("href", "/pm/line-managers");
  });

  it.each([
    [1, "1 pending approval"],
    [2, "2 pending approvals"],
  ])("announces a badge count of %i as '%s'", (count, label) => {
    renderNav(
      [
        item("/dashboard", "Dashboard"),
        item("/pm/line-managers", "Line Managers"),
        item("/overtime", "Overtime"),
        item("/standby", "Standby"),
      ],
      { badgeMap: { "/pm/line-managers": count } },
      "/dashboard"
    );
    expect(screen.getByRole("status", { name: label })).toHaveTextContent(String(count));
  });

  it("opens the full menu from More", () => {
    const onOpenMore = vi.fn();
    renderNav(employee, { onOpenMore });

    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(onOpenMore).toHaveBeenCalledOnce();
  });

  it("publishes its height for fixed notices while mounted and clears it after", () => {
    const { unmount } = renderNav(employee);
    expect(document.documentElement.style.getPropertyValue("--bottom-nav-h")).toContain("3.5rem");

    unmount();
    expect(document.documentElement.style.getPropertyValue("--bottom-nav-h")).toBe("");
  });

  it("renders nothing when fewer than three pinned pages are available", () => {
    const { container } = renderNav([
      item("/dashboard", "Dashboard"),
      item("/settings", "Settings"),
    ]);

    expect(container).toBeEmptyDOMElement();
  });

  it("never links a page the sidebar hides", () => {
    renderNav([
      item("/dashboard", "Dashboard"),
      item("/overtime", "Overtime"),
      item("/leave-management", "Leave"),
    ]);

    expect(screen.queryByRole("link", { name: "Standby" })).not.toBeInTheDocument();
  });

  it("pins the pages the user chose, in their order", () => {
    renderNav(
      [
        item("/dashboard", "Dashboard"),
        item("/overtime", "Overtime"),
        item("/standby", "Standby"),
        item("/calendar", "Calendar"),
      ],
      { pinnedPaths: ["/calendar", "/dashboard", "/standby"] }
    );

    expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual([
      "Calendar",
      "Home",
      "Standby",
    ]);
  });

  it("shows short phone labels but keeps the full label as the link name", () => {
    renderNav([
      item("/dashboard", "Dashboard"),
      item("/team/approvals", "Pending Approvals"),
      item("/overtime", "Overtime"),
    ]);

    const approvals = screen.getByRole("link", { name: "Pending Approvals" });
    expect(approvals).toHaveTextContent("Pending");
    expect(approvals).not.toHaveTextContent("Approvals");
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveTextContent("Home");
  });

  it("lets every tab shrink so a long leader label cannot push More off a 320px screen", () => {
    renderNav([
      item("/dashboard", "Dashboard"),
      item("/team/approvals", "Pending Approvals"),
      item("/overtime", "Overtime"),
      item("/standby", "Standby"),
    ]);

    for (const link of screen.getAllByRole("link")) expect(link).toHaveClass("min-w-0");
    expect(screen.getByRole("button", { name: /more/i })).toHaveClass("min-w-0");
  });
});
