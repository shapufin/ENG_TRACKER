import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { TicketKPITeamMemberTable } from "./TicketKPITeamMemberTable";
import { MOBILE_CARD_QUERY } from "@/components/ui/DataTableCards";
import type { TeamMemberRow } from "../utils/teamCSVExport";

const members: TeamMemberRow[] = [
  {
    user_id: 7,
    username: "alice",
    name: "Alice Doe",
    total_tickets: 12,
    avg_resolution_hours: 3.5,
    sla_compliance_pct: 0,
    fields_populated: [],
  },
];

const phone = () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: query === MOBILE_CARD_QUERY,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  );
};

describe("TicketKPITeamMemberTable", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows each member as a card on phones and still opens the member on tap", () => {
    phone();
    const onMemberClick = vi.fn();
    render(
      <TicketKPITeamMemberTable
        members={members}
        membersWithData={1}
        onMemberClick={onMemberClick}
      />
    );

    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    const card = screen.getByRole("button", { name: /Alice Doe/ });
    expect(within(card).getByText("Alice Doe")).toBeInTheDocument();
    expect(within(card).getByText("12")).toBeInTheDocument();
    expect(within(card).getByText("3.5h")).toBeInTheDocument();
    expect(within(card).getByText("0%")).toBeInTheDocument();

    expect(within(card).getByText("Profile")).toBeVisible();
    fireEvent.click(within(card).getByText("View profile"));
    expect(onMemberClick).toHaveBeenCalledTimes(1);
    expect(onMemberClick).toHaveBeenCalledWith(members[0]);
  });
  it("combines member search with data/SLA availability scopes and opens one profile on activation", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );
    const extraMembers = Array.from({ length: 11 }, (_, index) => ({
      user_id: 100 + index,
      username: "member-" + index,
      name: "Additional member " + index,
      total_tickets: 1,
    }));
    const rows: TeamMemberRow[] = [
      ...members,
      { user_id: 8, username: "bob", name: "Bob", total_tickets: 5, sla_compliance_pct: 96 },
      {
        user_id: 9,
        username: "casey",
        name: "Casey",
        total_tickets: 0,
        sla_compliance_pct: null as unknown as number,
      },
      ...extraMembers,
    ];
    const onMemberClick = vi.fn();
    render(
      <TicketKPITeamMemberTable members={rows} membersWithData={13} onMemberClick={onMemberClick} />
    );
    HTMLElement.prototype.scrollIntoView = vi.fn();
    const scope = screen.getByRole("combobox", { name: "Member scope" });
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText(/Page 2 of 2/)).toBeInTheDocument();
    fireEvent.click(scope);
    fireEvent.click(screen.getByRole("option", { name: "With data" }));
    expect(await screen.findByText(/Page 1 of 2/)).toBeInTheDocument();
    expect(screen.queryByText("Casey")).toBeNull();
    fireEvent.click(scope);
    fireEvent.click(screen.getByRole("option", { name: "SLA below 80%" }));
    expect(screen.getByText("0%")).toBeVisible();
    expect(screen.queryByText("Casey")).toBeNull();
    expect(screen.queryByText("Bob")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    const search = screen.getByRole("searchbox", { name: "Search member" });
    fireEvent.change(search, { target: { value: "Bob" } });
    expect(await screen.findByText("Bob")).toBeVisible();
    expect(await screen.findByRole("button", { name: "View profile for Bob" })).toBeVisible();
    fireEvent.click(scope);
    fireEvent.click(screen.getByRole("option", { name: "With data" }));
    expect(search).toHaveValue("Bob");
    expect(screen.queryByRole("button", { name: "View profile for Alice Doe" })).toBeNull();
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.click(await screen.findByRole("button", { name: "View profile for Alice Doe" }));
    expect(onMemberClick).toHaveBeenCalledExactlyOnceWith(rows[0]);
  });

  it("shows closed and breached counts and offers import only for a member without data", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    const onImportMember = vi.fn();
    const onMemberClick = vi.fn();
    const rows: TeamMemberRow[] = [
      { ...members[0], closed_tickets: 9, sla_breached_count: 3 },
      { user_id: 9, username: "casey", name: "Casey", total_tickets: 0 },
    ];
    render(
      <TicketKPITeamMemberTable
        members={rows}
        membersWithData={1}
        onMemberClick={onMemberClick}
        onImportMember={onImportMember}
      />
    );
    expect(screen.getByText("9 closed")).toBeInTheDocument();
    expect(screen.getByText("3 breached")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Import for Alice Doe" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Import for Casey" }));
    expect(onImportMember).toHaveBeenCalledExactlyOnceWith(rows[1]);
    expect(onMemberClick).not.toHaveBeenCalled();
  });
});
