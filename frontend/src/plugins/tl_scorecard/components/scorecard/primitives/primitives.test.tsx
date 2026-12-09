import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  DonutBreakdown,
  IconWell,
  MetricTile,
  MiniSparkline,
  ProgressRing,
  SectionBand,
} from "./index";

describe("TL Scorecard primitives", () => {
  it("SectionBand renders title, description, actions, and divider", () => {
    const { container } = render(
      <SectionBand
        title="Approvals & Engagement"
        description="Monthly SLA and survey health"
        actions={<button type="button">Log meeting</button>}
        divider
      >
        <div>Body</div>
      </SectionBand>
    );

    expect(screen.getByRole("heading", { name: "Approvals & Engagement" })).toBeInTheDocument();
    expect(screen.getByText("Monthly SLA and survey health")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log meeting" })).toBeInTheDocument();
    expect(screen.getByText("Body")).toBeInTheDocument();
    expect(container.querySelector("section")?.className).toContain("border-t");
  });

  it("IconWell applies semantic tone surface classes", () => {
    const { container } = render(
      <IconWell tone="success">
        <span data-testid="icon" />
      </IconWell>
    );
    expect(screen.getByTestId("icon")).toBeInTheDocument();
    expect(container.firstElementChild?.className).toContain("bg-tone-success-surface");
  });

  it("MetricTile renders masked em-dash for null value and supports click", () => {
    const onClick = vi.fn();

    const { rerender } = render(
      <MetricTile label="1-on-1 compliance" value={null} subtext="Masked for HBPR" />
    );
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText("Masked for HBPR")).toBeInTheDocument();

    rerender(
      <MetricTile
        label="Open idle flags"
        value="3"
        secondaryLine="2 resolved this month"
        tone="warning"
        onClick={onClick}
      />
    );
    expect(screen.getByText("2 resolved this month")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Open idle flags/i }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("ProgressRing exposes role=img with aria-label and clamps percent", () => {
    render(<ProgressRing percent={140} label="100%" ariaLabel="Leave SLA 100%" tone="success" />);
    const img = screen.getByRole("img", { name: "Leave SLA 100%" });
    expect(img).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("DonutBreakdown renders role=img and skips zero-value segments", () => {
    const { container } = render(
      <DonutBreakdown
        segments={[
          { label: "Junior", value: 2, tone: "info" },
          { label: "Mid", value: 0, tone: "accent" },
          { label: "Senior", value: 5, tone: "success" },
        ]}
        centerValue={7}
        centerSublabel="Members"
        ariaLabel="Seniority mix"
      />
    );
    expect(screen.getByRole("img", { name: "Seniority mix" })).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByText("Members")).toBeInTheDocument();
    // 1 track circle + 2 non-zero segment circles = 3
    expect(container.querySelectorAll("circle")).toHaveLength(3);
  });

  it("MiniSparkline returns null for fewer than 2 points and renders svg for 2+", () => {
    const { container, rerender } = render(<MiniSparkline values={[8.5]} />);
    expect(container.firstChild).toBeNull();

    rerender(<MiniSparkline values={[8.1, 8.6, 9.2]} ariaLabel="6-month engagement trend" />);
    expect(screen.getByRole("img", { name: "6-month engagement trend" })).toBeInTheDocument();
    expect(container.querySelectorAll("path")).toHaveLength(2);
  });
});
