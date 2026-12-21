import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Tabs, TabsList, TabsTrigger } from "./tabs";

describe("Tabs segmented control", () => {
  it("renders a sunken track with a raised card pill for the active tab", () => {
    render(
      <Tabs defaultValue="a">
        <TabsList aria-label="Sections">
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b">Beta</TabsTrigger>
        </TabsList>
      </Tabs>
    );
    const list = screen.getByRole("tablist", { name: "Sections" });
    expect(list.className).toContain("bg-surface-sunken");
    const active = screen.getByRole("tab", { name: "Alpha" });
    expect(active).toHaveAttribute("data-state", "active");
    expect(active.className).toContain("data-[state=active]:bg-card");
    expect(active.className).toContain("data-[state=active]:shadow-card");
    expect(active.className).toContain("data-[state=active]:text-foreground");
    expect(active.className).toContain("text-muted-foreground");
    expect(active.className).toContain("h-[var(--control-h-sm)]");
    expect(active.className).toContain("focus-visible:ring-2");
  });

  it("renders a shared-element sliding pill and removes static active card classes when layoutId is set", () => {
    const { rerender } = render(
      <Tabs value="a" layoutId="test-tabs-pill">
        <TabsList aria-label="Motion Sections">
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b">Beta</TabsTrigger>
        </TabsList>
      </Tabs>
    );

    const alpha = screen.getByRole("tab", { name: "Alpha" });
    const beta = screen.getByRole("tab", { name: "Beta" });

    expect(alpha.className).toContain("relative");
    expect(alpha.className).not.toContain("data-[state=active]:bg-card");
    expect(alpha.className).not.toContain("data-[state=active]:shadow-card");
    expect(alpha.querySelector('span[aria-hidden="true"]')).not.toBeNull();
    expect(beta.querySelector('span[aria-hidden="true"]')).toBeNull();

    rerender(
      <Tabs value="b" layoutId="test-tabs-pill">
        <TabsList aria-label="Motion Sections">
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b">Beta</TabsTrigger>
        </TabsList>
      </Tabs>
    );

    expect(beta).toHaveAttribute("data-state", "active");
    expect(alpha.querySelector('span[aria-hidden="true"]')).toBeNull();
    expect(beta.querySelector('span[aria-hidden="true"]')).not.toBeNull();
  });

  it("tracks uncontrolled tab switches for the sliding pill", () => {
    render(
      <Tabs defaultValue="a" layoutId="test-tabs-uncontrolled">
        <TabsList aria-label="Uncontrolled Sections">
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b">Beta</TabsTrigger>
        </TabsList>
      </Tabs>
    );

    const alpha = screen.getByRole("tab", { name: "Alpha" });
    const beta = screen.getByRole("tab", { name: "Beta" });

    expect(alpha.querySelector('span[aria-hidden="true"]')).not.toBeNull();
    expect(beta.querySelector('span[aria-hidden="true"]')).toBeNull();

    fireEvent.mouseDown(beta, { button: 0 });
    expect(beta).toHaveAttribute("data-state", "active");
    expect(alpha.querySelector('span[aria-hidden="true"]')).toBeNull();
    expect(beta.querySelector('span[aria-hidden="true"]')).not.toBeNull();
  });

  it("renders underline variant with bottom border and static active underline when layoutId is omitted", () => {
    render(
      <Tabs defaultValue="a" variant="underline">
        <TabsList aria-label="Underline Sections">
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b" density="compact">
            Beta
          </TabsTrigger>
        </TabsList>
      </Tabs>
    );
    const list = screen.getByRole("tablist", { name: "Underline Sections" });
    expect(list.className).toContain("border-b");
    expect(list.className).toContain("bg-transparent");
    const alpha = screen.getByRole("tab", { name: "Alpha" });
    const beta = screen.getByRole("tab", { name: "Beta" });
    expect(alpha.className).toContain("data-[state=active]:after:opacity-100");
    expect(alpha.className).toContain("data-[state=active]:text-primary");
    expect(alpha.className).toContain("focus-visible:ring-inset");
    expect(alpha.className).toContain("-mb-px");
    expect(alpha.className).toContain("motion-reduce:transition-none");
    expect(alpha.querySelector('span[aria-hidden="true"]')).toBeNull();
    expect(beta.className).toContain("text-xs");
  });

  it("renders animated underline indicator when variant='underline' and layoutId is set", () => {
    const { rerender } = render(
      <Tabs value="a" variant="underline" layoutId="test-tabs-underline">
        <TabsList aria-label="Motion Underline">
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b">Beta</TabsTrigger>
        </TabsList>
      </Tabs>
    );
    const alpha = screen.getByRole("tab", { name: "Alpha" });
    const beta = screen.getByRole("tab", { name: "Beta" });
    expect(alpha.className).not.toContain("data-[state=active]:after:opacity-100");
    const indicatorA = alpha.querySelector('span[aria-hidden="true"]');
    expect(indicatorA).not.toBeNull();
    expect(indicatorA?.className).toContain("bg-primary");
    expect(indicatorA?.className).toContain("h-0.5");
    expect(beta.querySelector('span[aria-hidden="true"]')).toBeNull();

    rerender(
      <Tabs value="b" variant="underline" layoutId="test-tabs-underline">
        <TabsList aria-label="Motion Underline">
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b">Beta</TabsTrigger>
        </TabsList>
      </Tabs>
    );
    expect(alpha.querySelector('span[aria-hidden="true"]')).toBeNull();
    expect(beta.querySelector('span[aria-hidden="true"]')).not.toBeNull();
  });
});
