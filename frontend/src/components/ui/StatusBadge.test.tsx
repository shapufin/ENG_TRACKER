import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { StatusBadge } from "./StatusBadge";

describe("StatusBadge", () => {
  it("renders approved status", () => {
    render(<StatusBadge variant="approved" />);
    expect(screen.getByText("Approved")).toBeInTheDocument();
  });

  it("renders pending status", () => {
    render(<StatusBadge variant="pending" />);
    expect(screen.getByText("Pending")).toBeInTheDocument();
  });

  it("renders rejected status", () => {
    render(<StatusBadge variant="rejected" />);
    expect(screen.getByText("Rejected")).toBeInTheDocument();
  });

  // Text colour comes from the tone scale, which already carries the AA
  // light-mode (-700 range) and lighter dark-mode values — so no `dark:`
  // variant should appear at the callsite.
  it("uses tone tokens for text, with no dark: variant", () => {
    const { container: pending } = render(<StatusBadge variant="pending" />);
    const { container: approved } = render(<StatusBadge variant="approved" />);
    const { container: rejected } = render(<StatusBadge variant="rejected" />);
    expect(pending.firstElementChild?.className).toContain("text-tone-warning-text");
    expect(approved.firstElementChild?.className).toContain("text-tone-success-text");
    expect(rejected.firstElementChild?.className).toContain("text-tone-danger-text");
    for (const c of [pending, approved, rejected]) {
      expect(c.firstElementChild?.className).not.toContain("dark:");
    }
  });

  it('appearance="plain" renders icon + tone text with no pill chrome', () => {
    const { container } = render(<StatusBadge variant="approved" appearance="plain" />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.className).toContain("inline-flex");
    expect(el.className).toContain("text-tone-success-text");
    expect(el.className).not.toContain("rounded-full");
    expect(el.className).not.toContain("border");
    expect(el.className).not.toContain("bg-");
    expect(el.getAttribute("role")).toBe("status");
    expect(el.querySelector("svg")).not.toBeNull();
  });

  it('appearance="plain" maps each variant to its tone text class', () => {
    const cases: [Parameters<typeof StatusBadge>[0]["variant"], string][] = [
      ["pending", "text-tone-warning-text"],
      ["approved", "text-tone-success-text"],
      ["rejected", "text-tone-danger-text"],
      ["cancelled", "text-tone-neutral-text"],
    ];
    for (const [variant, toneClass] of cases) {
      const { container, unmount } = render(
        <StatusBadge variant={variant} appearance="plain" />
      );
      expect((container.firstElementChild as HTMLElement).className).toContain(toneClass);
      unmount();
    }
  });
});
