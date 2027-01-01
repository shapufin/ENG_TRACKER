import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PayrollRunDetailPage } from "./PayrollRunDetailPage";
import * as payrollService from "../services/payrollService";
import * as usePluginPermissions from "@/hooks/usePluginPermissions";
import { toast } from "sonner";

const mockNavigate = vi.fn();
let mockPathname = "/admin/payroll/runs/1";

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return {
    ...actual,
    useParams: () => ({ id: "1" }),
    useNavigate: () => mockNavigate,
    useLocation: () => ({ pathname: mockPathname }),
  };
});

vi.mock("@/hooks/usePluginPermissions", () => ({
  usePluginPermissions: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

vi.mock("@/lib/error-handler", () => ({
  handleApiError: vi.fn(),
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

const mockRun = {
  id: 1,
  year: 2026,
  month: 7,
  status: "draft" as const,
  rule_set: 1,
  rule_set_name: "Boshti Reference",
  line_count: 3,
  created_by: 1,
  created_by_name: "admin",
  finalized_by: null,
  finalized_by_name: null,
  finalized_at: null,
  configuration_snapshot: {},
  totals: {
    total_gross: "300000",
    total_deductions: "60000",
    total_net: "240000",
    total_employer_cost: "360000",
    total_overtime: "0",
    total_standby: "0",
    line_count: 3,
  },
  notes: "",
  created_at: "2026-08-01",
  updated_at: "2026-08-01",
};

const mockFinalizedRun = { ...mockRun, status: "finalized" as const };

const lateUser = {
  id: 9,
  username: "late.user",
  full_name: "Late User",
  line_manager: "artur",
  manager: "marco",
};

const mockClosureStatus = {
  period: "2026-07-01",
  all_closed: true,
  total_users: 3,
  closed_users: 3,
  cutoff_date: "2026-08-02T00:00:00+02:00",
  cutoff_passed: false,
  unclosed_users: [],
  entries_without_source_closure: [],
  requires_tl_closed_before_finalize: true,
};

const mockLines = [
  {
    id: 1,
    user: 2,
    user_name: "jdoe",
    user_full_name: "John Doe",
    run: 1,
    wage_assignment: 1,
    gross_monthly_wage: "100000",
    monthly_working_days: 22,
    monthly_standard_hours: "174",
    overtime_hours: "0",
    overtime_amount: "0",
    standby_hours: "0",
    standby_amount: "0",
    total_gross: "100000",
    taxable_base: "100000",
    contribution_base: "100000",
    employee_social: "9500",
    employee_health: "1700",
    income_tax: "7644",
    total_employee_deductions: "18844",
    net_pay: "81156",
    employer_social: "16700",
    employer_health: "1700",
    total_employer_cost: "118400",
    overtime_breakdown: { categories: [] },
    calculation_trace: {},
    warnings: [],
    rule_set_version: "1.0",
    can_regenerate: true,
    created_at: "2026-08-01",
    updated_at: "2026-08-01",
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  mockPathname = "/admin/payroll/runs/1";
  vi.mocked(usePluginPermissions.usePluginPermissions).mockReturnValue({
    canManage: () => true,
    canView: () => true,
    canConfigure: () => false,
    canExport: () => true,
    permissions: [],
    hasPermission: () => false,
    error: null,
    isLoading: false,
  });
  vi.spyOn(payrollService.payrollService, "generateLine").mockResolvedValue({
    status: "generated",
    line: mockLines[0] as any,
  });
  vi.spyOn(payrollService.payrollService, "getPeriodClosureStatus").mockResolvedValue(
    mockClosureStatus
  );
  vi.spyOn(payrollService.payrollService, "getRunAccess").mockResolvedValue({
    run_scope: "company",
    can_mutate_runs: true,
  });
});

describe("PayrollRunDetailPage", () => {
  it("retries a failed lines request without regenerating payroll", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    const getLines = vi
      .spyOn(payrollService.payrollService, "getRunLines")
      .mockRejectedValueOnce({ response: { status: 500 } })
      .mockResolvedValue(mockLines);
    const generate = vi.spyOn(payrollService.payrollService, "generateRun");
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    expect(await screen.findByText("Failed to load payroll lines")).toBeInTheDocument();
    expect(screen.queryByText(/No payroll lines/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("article", { name: "John Doe" })).toBeInTheDocument();
    expect(getLines).toHaveBeenCalledTimes(2);
    expect(generate).not.toHaveBeenCalled();
  });

  it("does not offer retry for forbidden payroll lines", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockRejectedValue({
      response: { status: 403 },
    });
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    expect(await screen.findByText("You do not have access to payroll lines.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("hides cached lines after a forbidden refresh", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockRejectedValue({
      response: { status: 403 },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["payroll-run-lines", 1], mockLines);
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PayrollRunDetailPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(await screen.findByText("You do not have access to payroll lines.")).toBeInTheDocument();
    expect(screen.queryByText("John Doe")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    vi.mocked(payrollService.payrollService.getRunLines).mockRejectedValue(new Error("offline"));
    await client.refetchQueries({ queryKey: ["payroll-run-lines", 1] });
    await waitFor(() => expect(screen.queryByText("John Doe")).not.toBeInTheDocument());
    expect(client.getQueryData(["payroll-run-lines", 1])).toBeNull();
  });

  it("provides a compact employee card with named actions and pay details", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    expect(await screen.findByRole("article", { name: "John Doe" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Employee breakdown" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("article", { name: "John Doe" })).getByRole("button", {
        name: "Generate payroll for John Doe",
      })
    ).toBeInTheDocument();
  });

  it("hides the regenerate hint from viewers without run management", async () => {
    vi.mocked(usePluginPermissions.usePluginPermissions).mockReturnValue({
      canManage: () => false,
      canView: () => true,
      canConfigure: () => false,
      canExport: () => false,
      permissions: [],
      hasPermission: () => false,
      error: null,
      isLoading: false,
    });
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue([]);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    expect(await screen.findByText(/No payroll lines/)).toBeInTheDocument();
    expect(screen.queryByText(/Click Regenerate/)).not.toBeInTheDocument();
  });

  it("offers both export formats in the export menu", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockFinalizedRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    const excel = vi
      .spyOn(payrollService.payrollService, "exportRunExcel")
      .mockResolvedValue(undefined as never);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    const button = await screen.findByRole("button", { name: "Export" });
    fireEvent.keyDown(button, { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "Export PDF" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Export Excel" }));
    await waitFor(() => expect(excel).toHaveBeenCalledWith(1));
  });

  it("renders loading state", () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockReturnValue(new Promise(() => {}) as any);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockReturnValue(
      new Promise(() => {}) as any
    );
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    expect(document.querySelector(".animate-pulse")).toBeInTheDocument();
  });

  it("renders error state", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockRejectedValue(new Error("fail"));
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue([]);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => {
      expect(screen.getByText("Failed to load payroll run")).toBeInTheDocument();
    });
  });

  it("gives the run actions their own row under the title", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    const heading = await screen.findByRole("heading", { level: 1 });
    const headerRow = heading.parentElement!.parentElement!.parentElement!;
    expect(headerRow).not.toContainElement(screen.getByRole("button", { name: "Back" }));
  });

  it("renders draft run with generate and finalize buttons", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => {
      expect(screen.getByText("Regenerate")).toBeInTheDocument();
      expect(screen.getByText("Finalize")).toBeInTheDocument();
    });
  });

  it("warns with the skipped users when regeneration skips someone without a wage", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    vi.spyOn(payrollService.payrollService, "generateRun").mockResolvedValue({
      status: "generated",
      line_count: 2,
      run: mockRun,
      skipped_users: [
        {
          user_id: 9,
          username: "latecomer",
          reason: "No active wage assignment for latecomer in 2026-07.",
        },
      ],
    });
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => expect(screen.getByText("Regenerate")).toBeInTheDocument());
    fireEvent.click(screen.getByText("Regenerate"));

    await waitFor(() => {
      expect(toast.warning).toHaveBeenCalledWith("Regenerated — 1 employee(s) skipped", {
        description: "latecomer: No active wage assignment for latecomer in 2026-07.",
      });
    });
    expect(toast.success).not.toHaveBeenCalledWith("Payroll draft regenerated");
  });

  it("shows TL closure readiness for a draft run", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => {
      expect(screen.getByText("All TL scopes closed")).toBeInTheDocument();
      expect(screen.getByText("3 of 3 users closed")).toBeInTheDocument();
    });
  });

  it("blocks finalization when required TL scopes are unclosed", async () => {
    vi.mocked(payrollService.payrollService.getPeriodClosureStatus).mockResolvedValue({
      ...mockClosureStatus,
      all_closed: false,
      closed_users: 2,
      unclosed_users: [lateUser],
    });
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => {
      expect(screen.getByText("TL scopes unclosed")).toBeInTheDocument();
      expect(
        screen.getByText("Finalize is disabled until all team-leader scopes are closed.")
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Finalize" })).toBeDisabled();
    });
  });

  it("names the managers to chase before the cutoff", async () => {
    vi.mocked(payrollService.payrollService.getPeriodClosureStatus).mockResolvedValue({
      ...mockClosureStatus,
      all_closed: false,
      closed_users: 2,
      unclosed_users: [lateUser],
    });
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    expect(await screen.findByText("@artur")).toBeInTheDocument();
    expect(screen.getByText("late.user", { exact: false })).toBeInTheDocument();
    expect(screen.queryByText(/Month cutoff reached/)).not.toBeInTheDocument();
  });

  it("renders Line Manager team closure cards with finalized and pending statuses", async () => {
    vi.mocked(payrollService.payrollService.getPeriodClosureStatus).mockResolvedValue({
      ...mockClosureStatus,
      all_closed: false,
      closed_users: 4,
      total_users: 5,
      unclosed_users: [lateUser],
      line_managers: [
        {
          id: 10,
          username: "artur",
          full_name: "Artur TL",
          total_members: 2,
          closed_members: 1,
          all_closed: false,
          unclosed_users: [lateUser],
        },
        {
          id: 11,
          username: "marco",
          full_name: "Marco TL",
          total_members: 3,
          closed_members: 3,
          all_closed: true,
          unclosed_users: [],
        },
      ],
    });
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    expect(await screen.findByText("Line Managers yet to finalize")).toBeInTheDocument();
    expect(screen.getByText("Line Managers finalized:")).toBeInTheDocument();
    expect(screen.getByText("1/2")).toBeInTheDocument();
    expect(screen.getByText("Artur TL")).toBeInTheDocument();
    expect(screen.getByText("1/2 closed")).toBeInTheDocument();
    // A finalized Line Manager is not listed, and pending users are names only.
    expect(screen.queryByText("Marco TL")).not.toBeInTheDocument();
    expect(screen.queryByText("Finalized")).not.toBeInTheDocument();
    expect(screen.queryByText(/Line Manager: @/)).not.toBeInTheDocument();
  });

  it("labels users without a Line Manager", async () => {
    vi.mocked(payrollService.payrollService.getPeriodClosureStatus).mockResolvedValue({
      ...mockClosureStatus,
      all_closed: false,
      closed_users: 2,
      line_managers: [
        {
          id: null,
          username: "unassigned",
          full_name: "Unassigned",
          total_members: 1,
          closed_members: 0,
          all_closed: false,
          unclosed_users: [lateUser],
        },
      ],
    });
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    expect(await screen.findByText("Unassigned")).toBeInTheDocument();
  });

  it("keeps finalization enabled once the month cutoff passed", async () => {
    vi.mocked(payrollService.payrollService.getPeriodClosureStatus).mockResolvedValue({
      ...mockClosureStatus,
      all_closed: false,
      closed_users: 2,
      cutoff_passed: true,
      unclosed_users: [lateUser],
    });
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    expect(await screen.findByText(/Month cutoff reached/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Finalize" })).toBeEnabled();
    expect(
      screen.queryByText("Finalize is disabled until all team-leader scopes are closed.")
    ).not.toBeInTheDocument();
  });

  it("allows finalization with a closure warning when the rule is advisory", async () => {
    vi.mocked(payrollService.payrollService.getPeriodClosureStatus).mockResolvedValue({
      ...mockClosureStatus,
      all_closed: false,
      closed_users: 2,
      unclosed_users: [lateUser],
      requires_tl_closed_before_finalize: false,
    });
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Finalize" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Finalize" }));
    expect(await screen.findByText(/TL closure is incomplete for 1 user/)).toBeInTheDocument();
  });

  it("renders finalized run without generate/finalize buttons", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockFinalizedRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => {
      expect(screen.queryByText("Regenerate")).not.toBeInTheDocument();
      expect(screen.queryByText("Finalize")).not.toBeInTheDocument();
    });
  });

  it("renders summary cards with totals", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => {
      expect(screen.getByText("Total Gross")).toBeInTheDocument();
      expect(screen.getByText("300,000 Lek")).toBeInTheDocument();
      expect(screen.getByText("Total Net Pay")).toBeInTheDocument();
      expect(screen.getByText("240,000 Lek")).toBeInTheDocument();
    });
  });

  it("renders employee breakdown table with lines", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Employee breakdown" })).getByText("John Doe")
      ).toBeInTheDocument();
      expect(
        within(screen.getByRole("table", { name: "Employee breakdown" })).getByText("81,156")
      ).toBeInTheDocument();
    });
  });

  it("shows export button when canExport", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockFinalizedRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();
    });
  });

  it("hides export button when cannot export", async () => {
    vi.mocked(usePluginPermissions.usePluginPermissions).mockReturnValue({
      canManage: () => true,
      canView: () => true,
      canConfigure: () => false,
      canExport: () => false,
      permissions: [],
      hasPermission: () => false,
      error: null,
      isLoading: false,
    });
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockFinalizedRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await screen.findByRole("button", { name: "Back" });
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Export" })).not.toBeInTheDocument();
    });
  });

  it("Back navigates to the admin runs list, not the router root", async () => {
    mockPathname = "/admin/payroll/runs/1";
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(mockNavigate).toHaveBeenCalledWith("/admin/payroll/runs");
  });

  it("Back navigates to the HR runs list when mounted under /hr", async () => {
    mockPathname = "/hr/payroll/runs/1";
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(mockNavigate).toHaveBeenCalledWith("/hr/payroll/runs");
  });

  it("deleting a draft run navigates to the runs list, not the router root", async () => {
    mockPathname = "/admin/payroll/runs/1";
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    vi.spyOn(payrollService.payrollService, "deleteRun").mockResolvedValue(undefined as any);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Delete draft" })).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete draft" }));
    const confirmButton = await screen.findByRole("button", { name: "Confirm" });
    fireEvent.click(confirmButton);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/admin/payroll/runs"));
  });

  it("gives HR no mutation buttons on a draft run but keeps the view", async () => {
    vi.spyOn(payrollService.payrollService, "getRunAccess").mockResolvedValue({
      run_scope: "company",
      can_mutate_runs: false,
    });
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines as any);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    expect(
      await screen.findByText(/Draft in progress: automated lifecycle active/)
    ).toBeInTheDocument();
    expect(screen.queryByText("Regenerate")).not.toBeInTheDocument();
    expect(screen.queryByText("Delete draft")).not.toBeInTheDocument();
    expect(screen.queryByText("Finalize")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Generate payroll for/ })).not.toBeInTheDocument();
  });

  it("shows per-line Generate only for lines the team viewer may regenerate", async () => {
    vi.spyOn(payrollService.payrollService, "getRunAccess").mockResolvedValue({
      run_scope: "team",
      can_mutate_runs: true,
    });
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue([
      mockLines[0],
      { ...mockLines[0], id: 2, user: 3, user_name: "outsider", can_regenerate: false },
    ] as any);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => expect(screen.getByText("Back")).toBeInTheDocument());
    await waitFor(() => expect(payrollService.payrollService.getRunAccess).toHaveBeenCalled());
    expect(screen.queryByText("Regenerate")).not.toBeInTheDocument();
    expect(screen.queryByText("Delete draft")).not.toBeInTheDocument();
    expect(screen.queryByText("Finalize")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export" })).not.toBeInTheDocument();
    expect(screen.queryByText("Export PDF")).not.toBeInTheDocument();
    // One Generate for the in-team line; none for the line outside the team.
    expect(
      within(screen.getByRole("table", { name: "Employee breakdown" })).getAllByRole("button", {
        name: /Generate payroll for/,
      })
    ).toHaveLength(1);
  });

  it("hides per-line Generate for a line the server marks not regenerable, even for company scope", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue([
      mockLines[0],
      { ...mockLines[0], id: 2, user: 3, user_name: "locked", can_regenerate: false },
    ] as any);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => expect(screen.getByText("Regenerate")).toBeInTheDocument());
    expect(
      within(screen.getByRole("table", { name: "Employee breakdown" })).getAllByRole("button", {
        name: /Generate payroll for/,
      })
    ).toHaveLength(1);
  });

  it("shows whole-run actions to a company-scoped (HR) viewer", async () => {
    vi.spyOn(payrollService.payrollService, "getRun").mockResolvedValue(mockRun);
    vi.spyOn(payrollService.payrollService, "getRunLines").mockResolvedValue(mockLines);
    render(
      <MemoryRouter>
        <PayrollRunDetailPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => expect(screen.getByText("Regenerate")).toBeInTheDocument());
    expect(screen.getByText("Finalize")).toBeInTheDocument();
    expect(
      within(screen.getByRole("table", { name: "Employee breakdown" })).getByRole("button", {
        name: /Generate payroll for/,
      })
    ).toBeInTheDocument();
  });
});
