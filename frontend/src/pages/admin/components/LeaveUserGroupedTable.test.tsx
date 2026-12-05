import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { LeaveUserGroupedTable } from "./LeaveUserGroupedTable";
import type { AdminLeaveUserSummary } from "@/types";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);

const mockSummaries: AdminLeaveUserSummary[] = [
  {
    user_id: 10,
    user_name: "xhuliana.sina",
    user_full_name: "Xhuliana Sina",
    team_name: "Core Platform",
    request_count: 3,
    pending_count: 1,
    approved_count: 2,
    rejected_count: 0,
    vacation_count: 2,
    sick_count: 1,
    recovery_holiday_count: 0,
    approved_vacation_days: 7,
    pending_vacation_days: 0,
    approved_sick_days: 0,
    pending_sick_days: 1,
    approved_recovery_holiday_days: 0,
    pending_recovery_holiday_days: 0,
    vacation_available_balance: 10,
  },
  {
    user_id: 20,
    user_name: "elton.ngresi",
    user_full_name: "Elton Ngresi",
    team_name: "Infra SRE",
    request_count: 2,
    pending_count: 0,
    approved_count: 2,
    rejected_count: 0,
    vacation_count: 2,
    sick_count: 0,
    recovery_holiday_count: 0,
    approved_vacation_days: 10,
    pending_vacation_days: 0,
    approved_sick_days: 0,
    pending_sick_days: 0,
    approved_recovery_holiday_days: 0,
    pending_recovery_holiday_days: 0,
    vacation_available_balance: 4,
  },
];

describe("LeaveUserGroupedTable", () => {
  it.each([true, false])(
    "shows vacation totals on mobile with showWindowDays=%s",
    (showWindowDays) => {
      const originalMatchMedia = window.matchMedia;
      window.matchMedia = (query) =>
        Object.assign(new EventTarget(), {
          media: query,
          matches: query === "(max-width: 767px)",
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
        });
      try {
        render(
          <LeaveUserGroupedTable
            summaries={[{ ...mockSummaries[0], pending_vacation_days: 2, days_in_window: 5 }]}
            onSelectUser={vi.fn()}
            server={{ ...dummyServer, total: 1 }}
            showWindowDays={showWindowDays}
          />
        );

        const card = within(screen.getByRole("list"));
        if (showWindowDays) {
          expect(card.getByText("Days in range (approved/pending)")).toBeInTheDocument();
          expect(card.getByText("5")).toBeInTheDocument();
        } else {
          expect(card.queryByText("Days in range (approved/pending)")).not.toBeInTheDocument();
        }
        expect(card.getByText("Vacation days")).toBeInTheDocument();
        expect(card.getByText("7 days used")).toBeInTheDocument();
        expect(card.getByText("2 days reserved")).toBeInTheDocument();
      } finally {
        window.matchMedia = originalMatchMedia;
      }
    }
  );

  const dummyServer = {
    search: "",
    onSearchChange: vi.fn(),
    page: 1,
    total: 5,
    onPageChange: vi.fn(),
  };

  it("explains which days and balances the employee totals cover", () => {
    render(
      <LeaveUserGroupedTable
        summaries={mockSummaries}
        onSelectUser={vi.fn()}
        server={dummyServer}
        showWindowDays
      />
    );

    expect(
      screen.getByText(
        "Used and reserved totals include all counted days of requests that match the filters. " +
          "The range total counts only approved and pending leave days within the selected dates. " +
          "Vacation balance shows the days currently available."
      )
    ).toBeInTheDocument();
  });

  it("labels the employee range total with its included statuses", () => {
    render(
      <LeaveUserGroupedTable
        summaries={[{ ...mockSummaries[0], days_in_window: 5 }]}
        onSelectUser={vi.fn()}
        server={dummyServer}
        showWindowDays
      />
    );

    expect(
      screen.getByRole("columnheader", { name: "Days in range (approved/pending)" })
    ).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "5" })).toBeInTheDocument();
  });

  it("renders one complete server summary per employee", () => {
    render(
      <LeaveUserGroupedTable
        summaries={mockSummaries}
        onSelectUser={vi.fn()}
        server={dummyServer}
      />
    );

    // Xhuliana and Elton should each appear as one distinct employee row
    expect(screen.getByText("Xhuliana Sina")).toBeInTheDocument();
    expect(screen.getByText("@xhuliana.sina")).toBeInTheDocument();
    expect(screen.getByText("Elton Ngresi")).toBeInTheDocument();
    expect(screen.getByText("@elton.ngresi")).toBeInTheDocument();

    // Vacation days are approved-only; the pending sick day is never shown as vacation used.
    expect(screen.getByText("3 requests")).toBeInTheDocument();
    expect(screen.getByText("7 days used")).toBeInTheDocument();
    expect(screen.getAllByText("0 days reserved")).toHaveLength(2);
    expect(
      screen.getAllByRole("group", {
        name: /Sick Leave: 0 used, .* reserved\. Recovery Holiday:/,
      })
    ).toHaveLength(2);
    expect(screen.getByText("1 pending")).toBeInTheDocument();

    // Elton: 2 approved vacation requests, 10 days used.
    expect(screen.getByText("2 requests")).toBeInTheDocument();
    expect(screen.getByText("10 days used")).toBeInTheDocument();
  });

  it("triggers onSelectUser when the View Vacations action is clicked", () => {
    const onSelectUser = vi.fn();
    render(
      <LeaveUserGroupedTable
        summaries={mockSummaries}
        onSelectUser={onSelectUser}
        server={dummyServer}
      />
    );

    const xhulianaBtn = screen.getByRole("button", {
      name: "View Vacations for Xhuliana Sina",
    });
    fireEvent.click(xhulianaBtn);

    expect(onSelectUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 10,
        userFullName: "Xhuliana Sina",
        totalRequests: 3,
        approvedVacationDays: 7,
        pendingVacationDays: 0,
        userLeaveBalance: 10,
      })
    );
  });

  it("renders complete server summaries with vacation days split by use and reservation", () => {
    const onSelectUser = vi.fn();
    const summaries = [
      {
        user_id: 30,
        user_name: "nora.employee",
        user_full_name: "Nora Employee",
        user_code: "NE30",
        team_name: "Operations",
        request_count: 51,
        pending_count: 3,
        approved_count: 46,
        rejected_count: 2,
        vacation_count: 40,
        sick_count: 8,
        recovery_holiday_count: 3,
        approved_vacation_days: 12,
        pending_vacation_days: 4,
        approved_sick_days: 2,
        pending_sick_days: 1,
        approved_recovery_holiday_days: 1,
        pending_recovery_holiday_days: 0,
        vacation_available_balance: 9,
        days_in_window: 7,
      },
    ];

    render(
      <LeaveUserGroupedTable
        summaries={summaries}
        onSelectUser={onSelectUser}
        server={{ ...dummyServer, total: 1 }}
      />
    );

    expect(screen.getByText("Nora Employee")).toBeInTheDocument();
    expect(screen.getByText("51 requests")).toBeInTheDocument();
    expect(screen.getByText("12 days used")).toBeInTheDocument();
    expect(screen.getByText("4 days reserved")).toBeInTheDocument();
    expect(
      screen.getByRole("group", {
        name: "Sick Leave: 2 used, 1 reserved. Recovery Holiday: 1 used, 0 reserved.",
      })
    ).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: /Sick Leave: 2 used/ })).toHaveAttribute(
      "title",
      "Sick Leave: 2 used, 1 reserved; Recovery Holiday: 1 used, 0 reserved"
    );
    expect(screen.getByText("9d")).toBeInTheDocument();

    const viewHistoryButton = screen.getByRole("button", {
      name: /View Vacations for Nora Employee/i,
    });
    expect(viewHistoryButton).toHaveTextContent("View Vacations");
    fireEvent.click(viewHistoryButton);
    expect(onSelectUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 30,
        totalRequests: 51,
        approvedVacationDays: 12,
        pendingVacationDays: 4,
        userLeaveBalance: 9,
      })
    );
  });
});
