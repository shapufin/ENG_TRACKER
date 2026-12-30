import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Button } from "./button";

describe("Button component", () => {
  it("should render button with text", () => {
    render(<Button>Click me</Button>);
    expect(screen.getByText("Click me")).toBeInTheDocument();
  });

  it("should render disabled button", () => {
    render(<Button disabled>Disabled</Button>);
    expect(screen.getByText("Disabled")).toBeDisabled();
  });

  it("should handle click events", () => {
    const handleClick = vi.fn();
    render(<Button onClick={handleClick}>Click</Button>);
    screen.getByText("Click").click();
    expect(handleClick).toHaveBeenCalledTimes(1);
  });
});

describe("Button control-xs", () => {
  it("renders the extra-small token height", () => {
    render(<Button size="control-xs">Act</Button>);
    expect(screen.getByRole("button").className).toContain("h-[var(--control-h-xs)]");
  });

  it("renders a square icon button on the extra-small token", () => {
    render(
      <Button size="control-icon-xs" aria-label="x">
        i
      </Button>
    );
    const cls = screen.getByRole("button").className;
    expect(cls).toContain("h-[var(--control-h-xs)]");
    expect(cls).toContain("w-[var(--control-h-xs)]");
  });
});

describe("Button control-icon-sm", () => {
  it("produces equal height/width token classes", () => {
    render(
      <Button size="control-icon-sm" aria-label="x">
        i
      </Button>
    );
    const cls = screen.getByRole("button").className;
    expect(cls).toContain("h-[var(--control-h-sm)]");
    expect(cls).toContain("w-[var(--control-h-sm)]");
  });
});

describe("Button semantic action variants and xs size", () => {
  it("renders tinted approve and reject variants using tone tokens with no dark: overrides", () => {
    const { rerender } = render(<Button variant="approve">Approve</Button>);
    const approveCls = screen.getByRole("button", { name: "Approve" }).className;
    expect(approveCls).toContain("bg-tone-success-surface");
    expect(approveCls).toContain("border-tone-success-border");
    expect(approveCls).toContain("text-tone-success-text");
    expect(approveCls).not.toContain("dark:");

    rerender(<Button variant="reject">Reject</Button>);
    const rejectCls = screen.getByRole("button", { name: "Reject" }).className;
    expect(rejectCls).toContain("bg-tone-danger-surface");
    expect(rejectCls).toContain("border-tone-danger-border");
    expect(rejectCls).toContain("text-tone-danger-text");
    expect(rejectCls).not.toContain("dark:");
  });

  it("renders the compact h-7 xs size", () => {
    render(<Button size="xs">Compact</Button>);
    const cls = screen.getByRole("button", { name: "Compact" }).className;
    expect(cls).toContain("h-7");
    expect(cls).toContain("text-xs");
    expect(cls).toContain("rounded-[var(--control-radius)]");
  });
});
