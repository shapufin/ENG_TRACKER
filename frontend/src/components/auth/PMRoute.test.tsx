import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { PMRoute } from "./PMRoute";

vi.mock("@/context/PermissionContext", () => ({
  usePermissions: vi.fn(),
}));

import { usePermissions } from "@/context/PermissionContext";

const renderWithRoute = () =>
  render(
    <MemoryRouter initialEntries={["/pm/line-managers"]}>
      <Routes>
        <Route element={<PMRoute />}>
          <Route path="/pm/line-managers" element={<div>PM Workspace</div>} />
        </Route>
        <Route path="/dashboard" element={<div>Employee Dashboard</div>} />
      </Routes>
    </MemoryRouter>
  );

describe("PMRoute", () => {
  it("renders nested content when isProjectManager is true", () => {
    vi.mocked(usePermissions).mockReturnValue({
      isProjectManager: true,
      isSuperuser: false,
    } as ReturnType<typeof usePermissions>);

    renderWithRoute();
    expect(screen.getByText("PM Workspace")).toBeInTheDocument();
  });

  it("redirects non-PM users to /dashboard", () => {
    vi.mocked(usePermissions).mockReturnValue({
      isProjectManager: false,
      isSuperuser: false,
    } as ReturnType<typeof usePermissions>);

    renderWithRoute();
    expect(screen.getByText("Employee Dashboard")).toBeInTheDocument();
    expect(screen.queryByText("PM Workspace")).not.toBeInTheDocument();
  });

  it("redirects superusers without the project_manager role to /dashboard", () => {
    vi.mocked(usePermissions).mockReturnValue({
      isProjectManager: false,
      isSuperuser: true,
    } as ReturnType<typeof usePermissions>);

    renderWithRoute();
    expect(screen.getByText("Employee Dashboard")).toBeInTheDocument();
    expect(screen.queryByText("PM Workspace")).not.toBeInTheDocument();
  });
});
