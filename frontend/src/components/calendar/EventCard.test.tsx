import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EventTooltip } from "./EventTooltip";
import { EventCard } from "./EventCard";
import type { CalendarEvent } from "./types";

const baseEvent: CalendarEvent = {
  id: "sb-1",
  title: "SB: 8h",
  start: "2024-06-15",
  end: "2024-06-15",
  type: "standby",
  status: "approved",
  userId: 1,
  userName: "Alice",
  compactLabel: "Standby (8h)",
};

const renderCard = (overrides: Partial<CalendarEvent> = {}) =>
  render(<EventCard event={{ ...baseEvent, ...overrides } as CalendarEvent} />);

describe("EventCard", () => {
  it("colors a standby event with the standby (amber) type tone", () => {
    const { container } = renderCard();
    const card = container.firstElementChild as HTMLElement;
    expect(card.className).toContain("bg-tone-warning-surface");
    expect(card.className).toContain("border-tone-warning-border");
  });

  it("colors a vacation event with the vacation (emerald) type tone", () => {
    const { container } = renderCard({ type: "vacation", status: "approved" });
    const card = container.firstElementChild as HTMLElement;
    expect(card.className).toContain("bg-tone-success-surface");
  });

  it("colors a holiday event with the holiday (sky) type tone", () => {
    const { container } = renderCard({
      type: "holiday",
      status: "approved",
      title: "Christmas",
    });
    const card = container.firstElementChild as HTMLElement;
    expect(card.className).toContain("bg-tone-info-surface");
  });

  it("renders a holiday event with calendar icon and holiday title without user initials", () => {
    renderCard({
      type: "holiday",
      status: "approved",
      title: "Independence Day",
    });
    expect(screen.getByText("Independence Day")).toBeInTheDocument();
    expect(screen.queryByText("ID")).toBeNull();
  });

  it("shows status indicator dots: green for approved, orange for pending, red for rejected", () => {
    const { container, unmount } = renderCard({ status: "pending" });
    expect(container.querySelector('[title="Pending approval"]')).not.toBeNull();
    unmount();

    const approved = renderCard({ status: "approved" });
    expect(approved.container.querySelector('[title="Approved"]')).not.toBeNull();
    approved.unmount();

    const rejected = renderCard({ status: "rejected" });
    expect(rejected.container.querySelector('[title="Rejected"]')).not.toBeNull();
  });

  it("renders the clean label without parenthetical hours", () => {
    renderCard();
    expect(screen.getByText("Standby")).toBeInTheDocument();
  });

  it("shows client names in a standby event's label without parenthetical hours", () => {
    renderCard({
      clientNames: ["Acme Corp", "Globex"],
      compactLabel: "Standby (8h) · Acme Corp, Globex",
    });
    expect(screen.getByText("Standby · Acme Corp, Globex")).toBeInTheDocument();
  });

  it("renders a streamlined single-row pill when density is compact", () => {
    render(<EventCard event={{ ...baseEvent, days: 3 }} density="compact" />);
    expect(screen.getByText("Standby")).toBeInTheDocument();
  });

  it("preserves fullLabel in the tooltip title while showing clean label on pill", () => {
    render(
      <EventCard
        event={{
          ...baseEvent,
          hours: "8.00" as unknown as number,
          clientNames: ["Acme Corp"],
          compactLabel: "Standby (8h) · Acme Corp",
        }}
        density="compact"
      />
    );
    expect(screen.getByText("Standby · Acme Corp")).toHaveAttribute(
      "title",
      "Standby (8h) · Acme Corp"
    );
  });

  it("keeps only the initials in a narrow cell so the pill never overflows it", () => {
    render(
      <EventCard
        event={{ ...baseEvent, hours: "1.00" as unknown as number, status: "pending" }}
        density="compact"
      />
    );
    // Container-query classes: no effect without a container, so Week/List keep the full pill.
    for (const el of [screen.getByText("Standby"), screen.getByTitle("Pending approval")]) {
      expect(el.className).toContain("@max-[5rem]:hidden");
    }
  });

  it("still activates when a Radix tooltip trigger injects its own onClick", () => {
    // The trigger's props are spread onto the pill; they used to replace the pill's own click handler.
    const onEventActivate = vi.fn();
    render(
      <TooltipProvider>
        <EventTooltip event={baseEvent} onEventActivate={onEventActivate}>
          <EventCard event={baseEvent} />
        </EventTooltip>
      </TooltipProvider>
    );
    fireEvent.click(screen.getByRole("button"));
    expect(onEventActivate).toHaveBeenCalledWith(baseEvent);
  });
});
