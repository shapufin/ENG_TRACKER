import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";

vi.mock("@radix-ui/react-select", async (original) => {
  const actual = await original<typeof SelectPrimitive>();
  const { forwardRef } = await import("react");
  const Content = forwardRef<HTMLDivElement, SelectPrimitive.SelectContentProps>((props, ref) => (
    <actual.Content ref={ref} data-offset={props.sideOffset} {...props} />
  ));
  Content.displayName = actual.Content.displayName;
  return { ...actual, Content };
});

describe("SelectContent height", () => {
  it("is limited to the space Radix reports, so the list stays inside a short window", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    Element.prototype.scrollIntoView ??= () => undefined;
    render(
      <Select open value="a">
        <SelectTrigger aria-label="Pick">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">A</SelectItem>
        </SelectContent>
      </Select>
    );
    expect(screen.getByRole("listbox").className).toContain(
      "max-h-[min(24rem,var(--radix-select-content-available-height,24rem))]"
    );
    // The gap must come from Radix, which then subtracts it from the available height. A CSS
    // translate would push a height-capped list past the edge of the window.
    expect(screen.getByRole("listbox").dataset.offset).toBe("4");
    expect(screen.getByRole("listbox").className).not.toMatch(/translate-[xy]-1/);
    vi.unstubAllGlobals();
  });
});
