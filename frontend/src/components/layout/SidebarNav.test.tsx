import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { SidebarNav } from "./SidebarNav";
import { usePlugins } from "@/context/PluginContext";
import type { NavItem } from "./hooks/useVisibleNavItems";

const onItemClick = vi.fn();

vi.mock("react-router-dom", async () => {
  const { forwardRef } = await import("react");
  const Link = forwardRef<HTMLAnchorElement, any>(({ children, to, onClick, ...rest }, ref) => (
    <a ref={ref} href={to} onClick={onClick} {...rest}>
      {children}
    </a>
  ));
  Link.displayName = "Link";
  return { Link, useLocation: () => ({ pathname: "/dashboard" }) };
});

vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
  useReducedMotion: () => false,
}));

vi.mock("@/context/PluginContext", () => ({
  usePlugins: vi.fn(() => ({ getInjectedComponents: () => [] })),
}));

vi.mock("@/plugins", () => ({
  getPluginComponent: (plugin: string, component: string) =>
    plugin === "onboarding" && component === "OnboardingSidebarLink"
      ? () => <span>Onboarding Link</span>
      : plugin === "hidden" && component === "NothingForThisViewer"
        ? () => null
        : null,
}));

const mockGetInjected = (slots: string[]) => {
  vi.mocked(usePlugins).mockReturnValue({
    getInjectedComponents: (slot: string) =>
      slots.includes(slot) ? [{ pluginName: "p", componentName: "C" }] : [],
  } as never);
};

const mockGetInjectedEntries = (
  entries: { pluginName: string; componentName: string; section?: string }[]
) => {
  vi.mocked(usePlugins).mockReturnValue({
    getInjectedComponents: () => entries,
  } as never);
};

const items: NavItem[] = [
  { path: "/dashboard", label: "Dashboard", icon: () => <span>icon</span>, section: "core" },
  { path: "/team", label: "Team", icon: () => <span>icon</span>, section: "leadership" },
];

const allSectionItems: NavItem[] = [
  { path: "/dashboard", label: "Dashboard", icon: () => <span>icon</span>, section: "core" },
  { path: "/overtime", label: "Overtime", icon: () => <span>icon</span>, section: "core" },
  {
    path: "/team/approvals",
    label: "Pending Approvals",
    icon: () => <span>icon</span>,
    section: "leadership",
  },
  {
    path: "/ticket-kpi/dashboard",
    label: "My Performance",
    icon: () => <span>icon</span>,
    section: "skills-kpi",
  },
  {
    path: "/settings",
    label: "Settings",
    icon: () => <span>icon</span>,
    section: "system",
    pinToEnd: true,
  },
];

describe("SidebarNav", () => {
  it("renders expanded nav items", () => {
    render(<SidebarNav items={items} collapsed={false} onItemClick={onItemClick} />);
    expect(screen.getByText("Dashboard")).toBeInTheDocument();
    expect(screen.getByText("Team")).toBeInTheDocument();
  });

  it("renders collapsed nav items without inline labels", () => {
    render(<SidebarNav items={items} collapsed={true} onItemClick={onItemClick} />);
    expect(document.querySelectorAll("span.md\\:inline").length).toBe(0);
    // Collapsed links are centered and the label is not shown inline.
    const links = screen.getAllByRole("menuitem");
    expect(links.length).toBe(items.length);
    links.forEach((link) => expect(link.className).toContain("md:justify-center"));
  });

  it("shows the label tooltip on hover when collapsed", () => {
    render(<SidebarNav items={items} collapsed={true} onItemClick={onItemClick} />);
    const link = screen.getAllByRole("menuitem")[0];
    // Radix Tooltip opens on pointer/focus interaction; the portal content
    // is not in the DOM until opened.
    expect(screen.queryByRole("tooltip", { name: "Dashboard" })).not.toBeInTheDocument();
    fireEvent.mouseEnter(link);
    fireEvent.focus(link);
    expect(screen.getByRole("tooltip", { name: "Dashboard" })).toBeInTheDocument();
  });

  it("calls onItemClick when link clicked", () => {
    render(<SidebarNav items={items} collapsed={false} onItemClick={onItemClick} />);
    fireEvent.click(screen.getByText("Dashboard"));
    expect(onItemClick).toHaveBeenCalled();
  });

  it("renders section labels in mockup order when expanded", () => {
    mockGetInjected([]);
    render(<SidebarNav items={allSectionItems} collapsed={false} onItemClick={onItemClick} />);
    const labels = screen
      .getAllByText(/^(Workspace|Leadership|Skills & KPI|System|Plugins)$/)
      .map((el) => el.textContent);
    // Settings is pinned to the end (pinToEnd), so its "System" group is
    // empty here and no System label renders for this fixture.
    expect(labels).toEqual(["Workspace", "Leadership", "Skills & KPI"]);
  });

  it("renders pinned items last, after section groups", () => {
    mockGetInjected([]);
    render(<SidebarNav items={allSectionItems} collapsed={false} onItemClick={onItemClick} />);
    const links = screen.getAllByRole("menuitem");
    expect(links[links.length - 1].textContent).toContain("Settings");
    // Pinned item is separated by a divider, not inside a labeled group.
    expect(screen.queryByText("System")).not.toBeInTheDocument();
  });

  it("omits section labels for sections with no visible items", () => {
    mockGetInjected([]);
    const coreOnly: NavItem[] = [
      { path: "/dashboard", label: "Dashboard", icon: () => <span>icon</span>, section: "core" },
    ];
    render(<SidebarNav items={coreOnly} collapsed={false} onItemClick={onItemClick} />);
    expect(screen.getByText("Workspace")).toBeInTheDocument();
    expect(screen.queryByText("Leadership")).not.toBeInTheDocument();
    expect(screen.queryByText("Skills & KPI")).not.toBeInTheDocument();
    expect(screen.queryByText("System")).not.toBeInTheDocument();
  });

  it("renders no section labels when collapsed", () => {
    mockGetInjected([]);
    render(<SidebarNav items={allSectionItems} collapsed={true} onItemClick={onItemClick} />);
    expect(screen.queryByText("Workspace")).not.toBeInTheDocument();
    expect(screen.queryByText("Leadership")).not.toBeInTheDocument();
    expect(screen.queryByText("Skills & KPI")).not.toBeInTheDocument();
    expect(screen.queryByText("System")).not.toBeInTheDocument();
  });

  it("renders the Plugins label only when plugin nav items are injected", () => {
    mockGetInjected(["sidebar-nav"]);
    render(<SidebarNav items={items} collapsed={false} onItemClick={onItemClick} />);
    expect(screen.getByText("Plugins")).toBeInTheDocument();
  });

  it("renders no Plugins label when no plugin nav items are injected", () => {
    mockGetInjected([]);
    render(<SidebarNav items={items} collapsed={false} onItemClick={onItemClick} />);
    expect(screen.queryByText("Plugins")).not.toBeInTheDocument();
  });

  it("renders a section-scoped plugin nav item inside its matching section, not the generic Plugins bucket", async () => {
    mockGetInjectedEntries([
      { pluginName: "onboarding", componentName: "OnboardingSidebarLink", section: "leadership" },
    ]);
    render(<SidebarNav items={allSectionItems} collapsed={false} onItemClick={onItemClick} />);
    const leadershipLabel = screen.getByText("Leadership");
    const link = await screen.findByText("Onboarding Link");
    expect(
      leadershipLabel.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.queryByText("Plugins")).not.toBeInTheDocument();
  });

  it("still renders a section whose only content is a plugin-injected item (no static items visible)", async () => {
    mockGetInjectedEntries([
      { pluginName: "onboarding", componentName: "OnboardingSidebarLink", section: "leadership" },
    ]);
    const coreOnly: NavItem[] = [
      { path: "/dashboard", label: "Dashboard", icon: () => <span>icon</span>, section: "core" },
    ];
    render(<SidebarNav items={coreOnly} collapsed={false} onItemClick={onItemClick} />);
    expect(await screen.findByText("Onboarding Link")).toBeInTheDocument();
    expect(screen.getByText("Leadership")).toBeVisible();
  });

  it("renders no section header when every link in the section renders nothing (pure HR, Leadership)", async () => {
    mockGetInjectedEntries([
      { pluginName: "hidden", componentName: "NothingForThisViewer", section: "leadership" },
    ]);
    const coreOnly: NavItem[] = [
      { path: "/dashboard", label: "Dashboard", icon: () => <span>icon</span>, section: "core" },
    ];
    render(<SidebarNav items={coreOnly} collapsed={false} onItemClick={onItemClick} />);
    await waitFor(() => expect(screen.getByText("Leadership")).not.toBeVisible());
    expect(screen.queryByRole("button", { name: "Leadership" })).not.toBeInTheDocument();
  });

  it("section header toggles aria-expanded", () => {
    localStorage.clear();
    mockGetInjected([]);
    render(<SidebarNav items={allSectionItems} collapsed={false} onItemClick={onItemClick} />);
    const header = screen.getByRole("button", { name: "Leadership" });
    expect(header).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Pending Approvals")).not.toBeVisible();
  });

  it("remembers a closed section across remounts", () => {
    localStorage.clear();
    mockGetInjected([]);
    const first = render(
      <SidebarNav items={allSectionItems} collapsed={false} onItemClick={onItemClick} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Leadership" }));
    first.unmount();
    render(<SidebarNav items={allSectionItems} collapsed={false} onItemClick={onItemClick} />);
    expect(screen.getByRole("button", { name: "Leadership" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );
  });

  it("opens the section holding the active route even when stored closed", () => {
    localStorage.setItem("sidebar_groups:app:anon", JSON.stringify({ closed: ["core"] }));
    mockGetInjected([]);
    render(<SidebarNav items={allSectionItems} collapsed={false} onItemClick={onItemClick} />);
    expect(screen.getByRole("button", { name: "Workspace" })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    expect(screen.getByText("Dashboard")).toBeVisible();
  });

  it("shows all links without headers when collapsed to the rail", () => {
    localStorage.setItem("sidebar_groups:app:anon", JSON.stringify({ closed: ["leadership"] }));
    mockGetInjected([]);
    render(<SidebarNav items={allSectionItems} collapsed={true} onItemClick={onItemClick} />);
    expect(screen.queryByRole("button", { name: "Leadership" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("menuitem").length).toBe(allSectionItems.length);
  });

  it("wraps unsectioned plugin items in a Plugins section only when injected", () => {
    localStorage.clear();
    mockGetInjected(["sidebar-nav"]);
    render(
      <SidebarNav items={items} collapsed={false} onItemClick={onItemClick}>
        <li>plugin link</li>
      </SidebarNav>
    );
    expect(screen.getByRole("button", { name: "Plugins" })).toBeInTheDocument();
  });
});
