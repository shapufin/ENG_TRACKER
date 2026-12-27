import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { PageShell } from "./PageShell";

describe("PageShell mockup header treatment", () => {
  it("uses the compact title style (the shared page-title token, no responsive upsize)", () => {
    render(
      <PageShell title="Overtime" subtitle="Showing current month">
        <div data-testid="content" />
      </PageShell>
    );

    const title = screen.getByRole("heading", { level: 1, name: "Overtime" });
    expect(title.className).toContain("text-page-title");
    expect(title.className).toContain("font-bold");
    expect(title.className).not.toContain("sm:text-4xl");
  });

  it("renders the header without a divider line, as in the mockup", () => {
    render(
      <PageShell title="Overtime" subtitle="Showing current month">
        <div data-testid="content" />
      </PageShell>
    );

    const title = screen.getByRole("heading", { level: 1, name: "Overtime" });
    expect(title.closest(".border-b")).toBeNull();
  });

  it("wraps action buttons on small screens", () => {
    render(
      <PageShell
        title="Standby"
        actions={
          <div data-testid="actions">
            <button>A</button>
            <button>B</button>
          </div>
        }
      >
        <div />
      </PageShell>
    );

    const actionsContainer = screen.getByTestId("actions").parentElement;
    expect(actionsContainer?.className).toContain("flex-wrap");
  });
});
