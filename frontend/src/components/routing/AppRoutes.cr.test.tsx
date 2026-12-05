import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AppRoutes } from "./AppRoutes";

vi.mock("@/context/PermissionContext", () => ({
  usePermissions: vi.fn(),
}));

vi.mock("@/context/PluginContext", () => ({
  usePlugins: () => ({ activePlugins: [], isLoading: false }),
}));

vi.mock("@/plugins", () => ({
  getPluginComponent: () => null,
}));

vi.mock("@/components/auth/ProtectedRoute", async () => {
  const { Outlet } = await import("react-router-dom");
  return { ProtectedRoute: () => <Outlet /> };
});

vi.mock("@/components/layout/AppShell", async () => {
  const { Outlet } = await import("react-router-dom");
  return { AppShell: () => <Outlet /> };
});

vi.mock("@/components/routing/HomeRedirect", async () => {
  const { useLocation } = await import("react-router-dom");
  return {
    HomeRedirect: () => <div>Landed at {useLocation().pathname}</div>,
  };
});

vi.mock("@/pages/LoginPage", () => ({ LoginPage: () => <div>Login</div> }));
vi.mock("@/pages/PhoneApprovePage", () => ({ PhoneApprovePage: () => <div>Phone</div> }));

import { usePermissions } from "@/context/PermissionContext";

const permissions = (overrides: Record<string, boolean>) =>
  ({
    isCRUser: false,
    isCRAdmin: false,
    isAdmin: false,
    isSuperuser: false,
    isHR: false,
    isTeamLeader: false,
    ...overrides,
  }) as any;

describe("AppRoutes: removed annual export route", () => {
  beforeEach(() => {
    vi.mocked(usePermissions).mockReset();
  });

  it("sends the old annual-records URL through the app fallback", async () => {
    vi.mocked(usePermissions).mockReturnValue(permissions({}));
    render(
      <MemoryRouter initialEntries={["/my/annual-records"]}>
        <AppRoutes />
      </MemoryRouter>
    );
    expect(await screen.findByText("Landed at /my/annual-records")).toBeInTheDocument();
  });
});
