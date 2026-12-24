import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { ThemeProvider } from "@/context/ThemeContext";
import { Toaster } from "./Toaster";

describe("Toaster", () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));

  it("is a token-backed bottom-right stack that clears the bottom bars", async () => {
    render(
      <ThemeProvider>
        <Toaster />
      </ThemeProvider>
    );
    act(() => {
      toast.success("Saved");
    });
    const list = (await screen.findByText("Saved")).closest("ol")!;
    expect(list.getAttribute("data-y-position")).toBe("bottom");
    expect(list.getAttribute("data-x-position")).toBe("right");
    expect(list.style.getPropertyValue("--normal-bg")).toBe("hsl(var(--popover))");
    for (const prefix of ["--offset", "--mobile-offset"]) {
      const bottom = list.style.getPropertyValue(`${prefix}-bottom`);
      expect(bottom).toContain("var(--toast-nav-h, var(--bottom-nav-h");
      expect(bottom).toContain("--bulk-bar-h");
    }
  });
});
