import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { AdminShell } from "./AdminShell";
import type { PermissionContextType } from "@/context/permission-context-base";

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { username: "u1", first_name: "U", last_name: "One" } }),
}));
vi.mock("@/context/PermissionContext", () => ({
  usePermissions: vi.fn(),
}));
vi.mock("@/context/PluginContext", () => ({
  usePlugins: () => ({ activePlugins: [], isLoading: false }),
}));
vi.mock("@/components/auth/MfaPromptModal", () => ({ MfaPromptModal: () => null }));
vi.mock("@/hooks/useLogout", () => ({ useLogout: () => vi.fn() }));
vi.mock("@/hooks/useSiteBranding", () => ({
  useSiteBranding: () => ({ data: { site_name: "Admin Panel" } }),
}));
// Its link never calls onCloseMobile, like the plugin links injected through PluginSlot.
vi.mock("./AdminSidebar", async () => {
  const { Link } = await import("react-router-dom");
  return {
    AdminSidebar: () => (
      <div data-testid="admin-sidebar">
        <Link to="/admin/audit-logs">Plugin link</Link>
      </div>
    ),
  };
});
vi.mock("./MobileOverlay", () => ({
  MobileOverlay: () => <div data-testid="mobile-overlay" />,
}));
vi.mock("./MainContentTransition", () => ({
  MainContentTransition: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="main-content">{children}</div>
  ),
}));
vi.mock("./hooks/useAdminNavItems", () => ({
  useAdminNavItems: () => [],
}));

const maintenance = vi.hoisted(() => ({ active: false }));
vi.mock("@/hooks/useMaintenanceStatus", () => ({
  useMaintenanceStatus: () => ({
    data: maintenance.active
      ? {
          active: true,
          title: "Upgrade window",
          message: "Back shortly.",
          started_at: null,
          ends_at: null,
          updated_at: null,
          site_name: "Engineering Tracker",
          logo_url: null,
        }
      : undefined,
  }),
}));

import { usePermissions } from "@/context/PermissionContext";

const basePerms: PermissionContextType = {
  isProjectManager: false,
  isTeamLeader: false,
  isItalianTL: false,
  isAlbanianTL: false,
  isHR: false,
  isHBPR: false,
  isHBPROnly: false,
  isHROnly: false,
  isAdmin: false,
  isSuperuser: false,
  isCRAdmin: false,
  isCRUser: false,
  isEmployee: false,
  canApprove: false,
  canManageTeam: false,
  canViewTeamData: false,
  canViewAllData: false,
  canViewWorkspaceMembers: false,
  availableDashboards: [],
  primaryDashboard: "employee",
};

const renderShell = (initialPath: string) =>
  render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/admin/*" element={<AdminShell />} />
        <Route path="/admin/users" element={<div>Users Page</div>} />
      </Routes>
    </MemoryRouter>
  );

describe("AdminShell CR admin routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects CR-only admin away from disallowed admin routes", async () => {
    vi.mocked(usePermissions).mockReturnValue({ ...basePerms, isCRAdmin: true });

    renderShell("/admin/overtime-logs");

    await waitFor(() => {
      expect(screen.getByText("Users Page")).toBeInTheDocument();
    });
  });

  it("allows CR-only admin to stay on /admin/users", async () => {
    vi.mocked(usePermissions).mockReturnValue({ ...basePerms, isCRAdmin: true });

    renderShell("/admin/users");

    await waitFor(() => {
      expect(screen.getByText("Users Page")).toBeInTheDocument();
    });
  });

  it("allows CR-only admin to stay on /admin/control-room/access", async () => {
    vi.mocked(usePermissions).mockReturnValue({ ...basePerms, isCRAdmin: true });

    renderShell("/admin/control-room/access");

    await waitFor(() => {
      expect(screen.getByTestId("admin-sidebar")).toBeInTheDocument();
    });
  });

  it("does NOT redirect multi-role CR admin (CR + TL) from disallowed routes", async () => {
    vi.mocked(usePermissions).mockReturnValue({
      ...basePerms,
      isCRAdmin: true,
      isTeamLeader: true,
    });

    renderShell("/admin/overtime-logs");

    await waitFor(() => {
      expect(screen.getByTestId("admin-sidebar")).toBeInTheDocument();
    });
    expect(screen.queryByText("Users Page")).not.toBeInTheDocument();
  });

  it("does NOT redirect a regular admin from any admin route", async () => {
    vi.mocked(usePermissions).mockReturnValue({ ...basePerms, isAdmin: true });

    renderShell("/admin/overtime-logs");

    await waitFor(() => {
      expect(screen.getByTestId("admin-sidebar")).toBeInTheDocument();
    });
    expect(screen.queryByText("Users Page")).not.toBeInTheDocument();
  });

  it("shows the maintenance banner only while the site is closed", async () => {
    vi.mocked(usePermissions).mockReturnValue({ ...basePerms, isAdmin: true });

    maintenance.active = false;
    const { unmount } = renderShell("/admin/overtime-logs");
    expect(screen.queryByText(/Maintenance mode is ON/)).not.toBeInTheDocument();
    unmount();

    maintenance.active = true;
    renderShell("/admin/overtime-logs");

    expect(await screen.findByText(/Maintenance mode is ON/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Manage/ })).toHaveAttribute(
      "href",
      "/admin/global-settings?tab=maintenance"
    );
    maintenance.active = false;
  });
});

describe("AdminShell command palette", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(usePermissions).mockReturnValue({ ...basePerms, isAdmin: true });
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Meta", { metaKey: true }],
  ])("%s+K opens the palette and prevents the browser default", async (_name, mods) => {
    renderShell("/admin/overtime-logs");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    const notPrevented = fireEvent.keyDown(document, { key: "k", ...mods });
    expect(notPrevented).toBe(false);
    expect(await screen.findByRole("combobox")).toBeInTheDocument();
  });

  it("plain K does not open it", () => {
    renderShell("/admin/overtime-logs");
    fireEvent.keyDown(document, { key: "k" });
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("Escape closes it", async () => {
    renderShell("/admin/overtime-logs");
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    await screen.findByRole("combobox");
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("combobox")).not.toBeInTheDocument());
  });
});

describe("AdminShell phone drawer", () => {
  it("closes after a sidebar link that never asks it to", () => {
    vi.mocked(usePermissions).mockReturnValue({ ...basePerms, isAdmin: true });
    renderShell("/admin/dashboard");
    const menu = screen.getByRole("button", { name: "Open menu" });
    fireEvent.click(menu);
    expect(menu).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByRole("link", { name: "Plugin link" }));

    expect(screen.getByRole("button", { name: "Open menu" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );
  });
});
