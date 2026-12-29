import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PayrollCalendarPage } from "./PayrollCalendarPage";
import * as payrollService from "../services/payrollService";
import * as usePluginPermissions from "@/hooks/usePluginPermissions";
import { toast } from "sonner";
import { handleApiError } from "@/lib/error-handler";

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return { ...actual };
});

vi.mock("@/hooks/usePluginPermissions", () => ({
  usePluginPermissions: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/error-handler", () => ({
  handleApiError: vi.fn(),
}));

// Mock Radix Select with a native <select> so tests can change values
// deterministically without dealing with portals/pointer events.
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, id, children }: any) => (
    <select
      data-testid="select"
      id={id}
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
    >
      {children}
    </select>
  ),
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ children, value }: any) => <option value={value}>{children}</option>,
  SelectTrigger: () => null,
  SelectValue: () => null,
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

const mockCalendar = {
  id: 1,
  country: "AL",
  year: 2026,
  is_active: true,
  source: "Official",
  workdays: [
    {
      id: 1,
      calendar: 1,
      date: "2026-01-01",
      is_working_day: false,
      is_holiday: true,
      holiday_name: "New Year",
      standard_hours: "0",
      override_note: "",
    },
    {
      id: 2,
      calendar: 1,
      date: "2026-01-02",
      is_working_day: true,
      is_holiday: false,
      holiday_name: "",
      standard_hours: "8",
      override_note: "",
    },
  ],
  workday_count: 365,
  working_day_count: 250,
  created_at: "2026-01-01",
  updated_at: "2026-01-01",
};

const mockMonthSummary = {
  year: 2026,
  month: 1,
  total_days: 31,
  working_days: 22,
  holiday_count: 1,
  standard_hours: "176",
  holidays: [{ date: "2026-01-01", name: "New Year" }],
};

/** Switch the month <select> to the given 1-based month number.
 * The year select is rendered first (index 0), the month select second (index 1). */
const changeMonth = (month: number) => {
  const selects = screen.getAllByTestId("select");
  fireEvent.change(selects[1], { target: { value: String(month) } });
};

beforeEach(() => {
  vi.clearAllMocks();
  // DataTable observes its scroll container; JSDOM has no ResizeObserver.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
  );
  vi.mocked(usePluginPermissions.usePluginPermissions).mockReturnValue({
    canManage: () => false,
    canView: () => true,
    canConfigure: () => true,
    canExport: () => false,
    permissions: [],
    hasPermission: () => false,
    error: null,
    isLoading: false,
  });
  vi.spyOn(payrollService.payrollService, "getWorkCalendarMonthSummary").mockResolvedValue(
    mockMonthSummary
  );
  vi.spyOn(payrollService.payrollService, "addHoliday").mockResolvedValue(mockCalendar.workdays[0]);
  vi.spyOn(payrollService.payrollService, "updateHoliday").mockResolvedValue(
    mockCalendar.workdays[0]
  );
  vi.spyOn(payrollService.payrollService, "removeHoliday").mockResolvedValue(undefined);
});

describe("PayrollCalendarPage", () => {
  it("renders loading state", () => {
    vi.spyOn(payrollService.payrollService, "getWorkCalendars").mockReturnValue(
      new Promise(() => {}) as any
    );
    render(
      <MemoryRouter>
        <PayrollCalendarPage />
      </MemoryRouter>,
      { wrapper }
    );
    expect(document.querySelector(".animate-pulse")).toBeInTheDocument();
  });

  it("renders error state", async () => {
    vi.spyOn(payrollService.payrollService, "getWorkCalendars").mockRejectedValue(
      new Error("fail")
    );
    render(
      <MemoryRouter>
        <PayrollCalendarPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => {
      expect(screen.getByText("Failed to load work calendars")).toBeInTheDocument();
    });
  });

  it("renders empty state", async () => {
    vi.spyOn(payrollService.payrollService, "getWorkCalendars").mockResolvedValue([]);
    render(
      <MemoryRouter>
        <PayrollCalendarPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => {
      expect(screen.getByText(/Use Create year/)).toBeInTheDocument();
    });
  });

  it("defaults the month to the Tirane month, not the browser's", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 23:30 UTC on Dec 31 is already Jan 1 in Tirane (UTC+1).
    vi.setSystemTime(new Date("2026-12-31T23:30:00Z"));
    try {
      vi.spyOn(payrollService.payrollService, "getWorkCalendars").mockResolvedValue([mockCalendar]);
      render(
        <MemoryRouter>
          <PayrollCalendarPage />
        </MemoryRouter>,
        { wrapper }
      );
      await waitFor(() => {
        expect(screen.getByText("AL 2026")).toBeInTheDocument();
      });
      expect(screen.getAllByTestId("select")[1]).toHaveValue("1");
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders calendars from API", async () => {
    vi.spyOn(payrollService.payrollService, "getWorkCalendars").mockResolvedValue([mockCalendar]);
    render(
      <MemoryRouter>
        <PayrollCalendarPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => {
      expect(screen.getByText("AL 2026")).toBeInTheDocument();
    });
    // Switch to January so the per-month summary is rendered deterministically.
    changeMonth(1);
    await waitFor(() => {
      expect(screen.getByText("22")).toBeInTheDocument();
    });
  });

  it("hides regenerate button when permission denied", async () => {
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
    vi.spyOn(payrollService.payrollService, "getWorkCalendars").mockResolvedValue([mockCalendar]);
    render(
      <MemoryRouter>
        <PayrollCalendarPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => {
      expect(screen.queryByText("Regenerate")).not.toBeInTheDocument();
    });
  });

  it("renders the month grid with day numbers", async () => {
    vi.spyOn(payrollService.payrollService, "getWorkCalendars").mockResolvedValue([mockCalendar]);
    render(
      <MemoryRouter>
        <PayrollCalendarPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => {
      expect(screen.getByText("AL 2026")).toBeInTheDocument();
    });
    // Switch to January (the month the mock workdays belong to).
    changeMonth(1);
    // January has 31 days — verify a few day numbers render in the grid.
    expect(screen.getByText("15")).toBeInTheDocument();
    expect(screen.getByText("31")).toBeInTheDocument();
    // The holiday name should render inside its grid cell (and the holiday table).
    expect(screen.getAllByText("New Year").length).toBeGreaterThan(0);
  });

  it("opens the add holiday dialog and submits", async () => {
    vi.spyOn(payrollService.payrollService, "getWorkCalendars").mockResolvedValue([mockCalendar]);
    render(
      <MemoryRouter>
        <PayrollCalendarPage />
      </MemoryRouter>,
      { wrapper }
    );
    await waitFor(() => {
      expect(screen.getByText("AL 2026")).toBeInTheDocument();
    });

    // Open the Add Holiday dialog (button is unique while dialog is closed).
    fireEvent.click(screen.getByRole("button", { name: "Add Holiday" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Add a holiday to the work calendar.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Date")).toBeInTheDocument();
    expect(dialog.querySelector(".flex-1.overflow-y-auto")).toHaveAttribute("tabindex", "-1");

    // Fill in the date + name inputs.
    fireEvent.change(within(dialog).getByLabelText("Date"), {
      target: { value: "2026-01-06" },
    });
    fireEvent.change(within(dialog).getByLabelText("Holiday Name"), {
      target: { value: "Epiphany" },
    });

    // Submit via the button inside the dialog.
    fireEvent.click(within(dialog).getByRole("button", { name: "Add Holiday" }));

    await waitFor(() => {
      expect(payrollService.payrollService.addHoliday).toHaveBeenCalledWith(
        1,
        "2026-01-06",
        "Epiphany"
      );
    });
  });
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <PayrollCalendarPage />
    </MemoryRouter>,
    { wrapper }
  );

describe("PayrollCalendarPage create year", () => {
  const created = { ...mockCalendar, id: 2, year: 2027, workdays: [] };

  it("hides the button and shows a neutral empty state without configure", async () => {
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
    vi.spyOn(payrollService.payrollService, "getWorkCalendars").mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText(/Ask a payroll administrator/)).toBeInTheDocument();
    expect(screen.queryByText("Create year")).not.toBeInTheDocument();
  });

  it("prefills the current business year when there is no calendar", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // Already 2027 in Tirane.
    vi.setSystemTime(new Date("2026-12-31T23:30:00Z"));
    try {
      vi.spyOn(payrollService.payrollService, "getWorkCalendars").mockResolvedValue([]);
      renderPage();
      await screen.findByText(/Use Create year/);
      fireEvent.click(screen.getByRole("button", { name: "Create year" }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByLabelText("Year")).toHaveValue(2027);
      expect(dialog.querySelector(".flex-1.overflow-y-auto")).toHaveAttribute("tabindex", "-1");
    } finally {
      vi.useRealTimers();
    }
  });

  it("creates the year after the latest one and selects it", async () => {
    vi.spyOn(payrollService.payrollService, "getWorkCalendars")
      .mockResolvedValueOnce([mockCalendar])
      .mockResolvedValue([mockCalendar, created]);
    const create = vi
      .spyOn(payrollService.payrollService, "createWorkCalendarYear")
      .mockResolvedValue(created);
    renderPage();
    await screen.findByText("AL 2026");
    fireEvent.click(screen.getByRole("button", { name: "Create year" }));
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByLabelText("Year");
    expect(input).toHaveValue(2027);
    const submit = within(dialog).getByRole("button", { name: "Create" });
    fireEvent.change(input, { target: { value: "2027.5" } });
    expect(submit).toBeDisabled();
    fireEvent.change(input, { target: { value: "2027" } });
    fireEvent.click(submit);

    expect(await screen.findByText("AL 2027")).toBeInTheDocument();
    expect(create).toHaveBeenCalledWith(2027);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(toast.success).toHaveBeenCalledWith("Work calendar for 2027 created");
  });

  it("opens on the current business year when next year already exists", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
    try {
      // The API lists the newest year first.
      vi.spyOn(payrollService.payrollService, "getWorkCalendars").mockResolvedValue([
        created,
        mockCalendar,
      ]);
      renderPage();
      expect(await screen.findByText("AL 2026")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the dialog open on error", async () => {
    vi.spyOn(payrollService.payrollService, "getWorkCalendars").mockResolvedValue([mockCalendar]);
    const failure = new Error("no holidays");
    vi.spyOn(payrollService.payrollService, "createWorkCalendarYear").mockRejectedValue(failure);
    renderPage();
    await screen.findByText("AL 2026");
    fireEvent.click(screen.getByRole("button", { name: "Create year" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
    await waitFor(() => expect(handleApiError).toHaveBeenCalledWith(failure));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
