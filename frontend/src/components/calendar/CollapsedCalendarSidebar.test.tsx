import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CollapsedCalendarSidebar } from "./CollapsedCalendarSidebar";

describe("CollapsedCalendarSidebar", () => {
  it("leaves room for the avatar rings inside the narrow rail", () => {
    render(
      <CollapsedCalendarSidebar
        users={[{ id: 1, username: "alex", email: "alex@example.com" } as never]}
        visibleUsers={new Set([1])}
        onToggleUser={vi.fn()}
        onExpand={vi.fn()}
        snapshotSummary={null}
        onShowSnapshotModal={vi.fn()}
      />
    );
    // jsdom has no layout: 4px side padding leaves 38px for a 30px avatar button.
    expect(screen.getByRole("complementary")).toHaveClass("px-1");
    expect(screen.getAllByTitle("alex")[0].closest("button")!.parentElement).toHaveClass("py-1");
  });
});
