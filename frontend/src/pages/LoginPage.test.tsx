import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { LoginPage } from "./LoginPage";

// Mock AuthContext
const loginMock = vi.fn();
const verifyMfaMock = vi.fn();
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    login: loginMock,
    verifyMfa: verifyMfaMock,
    startLoginSetup: vi.fn(),
    finishLoginSetup: vi.fn(),
  }),
}));

// Mock framer-motion to avoid animation delays in tests
vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  },
  useReducedMotion: () => false,
}));

// Track navigate calls — each test overrides the mock to capture its own
// navigate function. We use a module-level variable so the hoisted mock
// can reference it.
let navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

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

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

async function submitLogin() {
  fireEvent.change(screen.getByLabelText(/username/i), {
    target: { value: "testuser" },
  });
  fireEvent.change(screen.getByLabelText(/password/i), {
    target: { value: "pass123" },
  });
  fireEvent.click(screen.getByRole("button", { name: /sign in/i }));
}

describe("LoginPage redirect logic", () => {
  beforeEach(() => {
    loginMock.mockReset();
    navigateMock = vi.fn();
  });

  it("redirects staff (non-superuser) to /admin, not /admin/users", async () => {
    // is_cr_admin() returns True for is_staff users (hierarchy), so the
    // login response has is_cr_admin=true. Without an is_staff check
    // before the is_cr_admin branch, staff users would be redirected to
    // /admin/users instead of /admin.
    loginMock.mockResolvedValue({
      access: "a",
      refresh: "r",
      user: {
        id: 1,
        username: "staff",
        is_superuser: false,
        is_staff: true,
        is_cr_admin: true, // is_cr_admin() returns True for is_staff
      },
    });
    renderPage();
    await submitLogin();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/admin"));
  });

  it("redirects CR-only admin (not staff) to /admin/users", async () => {
    loginMock.mockResolvedValue({
      access: "a",
      refresh: "r",
      user: {
        id: 2,
        username: "cradmin",
        is_superuser: false,
        is_staff: false,
        is_cr_admin: true,
      },
    });
    renderPage();
    await submitLogin();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/admin/users"));
  });

  it("redirects CR user to /control-room/dashboard", async () => {
    loginMock.mockResolvedValue({
      access: "a",
      refresh: "r",
      user: {
        id: 3,
        username: "cruser",
        is_superuser: false,
        is_staff: false,
        is_cr_admin: false,
        has_control_room_access: true,
      },
    });
    renderPage();
    await submitLogin();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/control-room/dashboard"));
  });

  it("redirects regular employee to /dashboard", async () => {
    loginMock.mockResolvedValue({
      access: "a",
      refresh: "r",
      user: {
        id: 4,
        username: "emp",
        is_superuser: false,
        is_staff: false,
        is_cr_admin: false,
        has_control_room_access: false,
      },
    });
    renderPage();
    await submitLogin();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/dashboard"));
  });

  it("redirects an HBPR-only user straight to the /hbpr workspace", async () => {
    loginMock.mockResolvedValue({
      access: "a",
      refresh: "r",
      user: {
        id: 5,
        username: "elda",
        roles: ["hbpr"],
        is_superuser: false,
        is_staff: false,
        is_cr_admin: false,
        has_control_room_access: false,
      },
    });
    renderPage();
    await submitLogin();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/hbpr"));
  });

  it("an HBPR with Control Room access still lands on the CR home", async () => {
    loginMock.mockResolvedValue({
      access: "a",
      refresh: "r",
      user: {
        id: 6,
        username: "hbprcr",
        roles: ["hbpr"],
        is_superuser: false,
        is_staff: false,
        is_cr_admin: false,
        has_control_room_access: true,
      },
    });
    renderPage();
    await submitLogin();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/control-room/dashboard"));
  });

  it("lands a PM-only user on /pm/line-managers", async () => {
    loginMock.mockResolvedValue({
      access: "a",
      refresh: "r",
      user: {
        id: 7,
        username: "pmuser",
        roles: ["project_manager"],
        is_superuser: false,
        is_staff: false,
        is_cr_admin: false,
        has_control_room_access: false,
      },
    });
    renderPage();
    await submitLogin();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/pm/line-managers"));
  });

  it("lands a PM with Control Room access on the PM home", async () => {
    loginMock.mockResolvedValue({
      access: "a",
      refresh: "r",
      user: {
        id: 9,
        username: "pmcr",
        roles: ["project_manager"],
        is_superuser: false,
        is_staff: false,
        is_cr_admin: false,
        has_control_room_access: true,
      },
    });
    renderPage();
    await submitLogin();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/pm/line-managers"));
  });

  it("keeps a PM who is also a Team Leader on /dashboard", async () => {
    loginMock.mockResolvedValue({
      access: "a",
      refresh: "r",
      user: {
        id: 8,
        username: "pmtl",
        roles: ["project_manager", "albanian_tl"],
        is_superuser: false,
        is_staff: false,
        is_cr_admin: false,
        has_control_room_access: false,
      },
    });
    renderPage();
    await submitLogin();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/dashboard"));
  });
});

describe("LoginPage during maintenance", () => {
  beforeEach(() => {
    loginMock.mockReset();
    navigateMock = vi.fn();
    maintenance.active = false;
  });

  it("tells the user only administrators can sign in", () => {
    maintenance.active = true;

    renderPage();

    expect(screen.getByText(/Maintenance mode is on/)).toBeInTheDocument();
    expect(screen.getByLabelText(/username/i)).toBeInTheDocument();
  });

  it("does not call a blocked login an invalid password", async () => {
    maintenance.active = true;
    loginMock.mockRejectedValue({
      isAxiosError: true,
      response: { status: 503, data: { code: "maintenance" } },
    });

    renderPage();
    await submitLogin();

    expect(await screen.findByText(/The platform is under maintenance/)).toBeInTheDocument();
    expect(screen.queryByText("Invalid username or password")).not.toBeInTheDocument();
  });

  it("maps a maintenance 503 on the MFA step to the maintenance copy", async () => {
    maintenance.active = true;
    loginMock.mockResolvedValue({ mfa_token: "tok", mfa_required: true });
    verifyMfaMock.mockRejectedValue({
      isAxiosError: true,
      response: { status: 503, data: { code: "maintenance" } },
    });

    renderPage();
    await submitLogin();
    fireEvent.change(await screen.findByLabelText(/6-digit code/i), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: /verify/i }));

    expect(await screen.findByText(/The platform is under maintenance/)).toBeInTheDocument();
  });
});
