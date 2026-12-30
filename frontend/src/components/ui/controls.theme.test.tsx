/** Theme phase 4: one type scale, one search, one segmented control. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { HeaderSearch } from "@/components/layout/HeaderSearch";
import { PageShell } from "@/components/layout/PageShell";
import { Button } from "./button";
import { Chip } from "./Chip";
import { FieldLabel } from "./FieldLabel";
import { Label } from "./label";
import { SearchField } from "./SearchField";
import { SegmentedSwitch } from "./SegmentedSwitch";
import { Textarea } from "./textarea";

const classes = (el: Element) => (el.getAttribute("class") ?? "").split(/\s+/);

describe("type scale", () => {
  it.each(["control", "control-sm", "control-lg"] as const)("a %s button is 12px", (size) => {
    render(<Button size={size}>Go</Button>);
    const button = screen.getByRole("button", { name: "Go" });
    expect(classes(button)).toContain("text-xs");
    expect(classes(button)).not.toContain("text-sm");
  });

  it("a label is 12px medium", () => {
    render(<Label>Name</Label>);
    expect(classes(screen.getByText("Name"))).toEqual(
      expect.arrayContaining(["text-xs", "font-medium"])
    );
  });

  it("a heading label is the 14px bold section title", () => {
    render(<Label variant="heading">Notes</Label>);
    const label = screen.getByText("Notes");
    expect(classes(label)).toEqual(expect.arrayContaining(["text-sm", "font-bold"]));
    expect(classes(label)).not.toContain("text-xs");
  });

  it("a required label shows one marker that is not part of the name", () => {
    render(
      <>
        <Label htmlFor="a" required>
          Start
        </Label>
        <input id="a" />
      </>
    );
    expect(screen.getByText("*")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("textbox", { name: "Start" })).toBeInTheDocument();
  });

  it("FieldLabel is a Label with the caption look", () => {
    render(<FieldLabel required>Client</FieldLabel>);
    const label = screen.getByText("Client").closest("label")!;
    expect(classes(label)).toEqual(
      expect.arrayContaining(["text-xs", "font-semibold", "text-muted-foreground"])
    );
    expect(screen.getAllByText("*")).toHaveLength(1);
  });

  it("the page subtitle is 12px at every width", () => {
    render(
      <PageShell title="T" subtitle="About">
        x
      </PageShell>
    );
    const subtitle = screen.getByText("About");
    expect(classes(subtitle)).toContain("text-xs");
    expect(subtitle.className).not.toMatch(/text-(sm|base)/);
  });
});

describe("fields", () => {
  it("a textarea is at least 64px with 20px lines and keeps its rows", () => {
    render(<Textarea aria-label="Note" rows={2} />);
    const area = screen.getByRole("textbox", { name: "Note" });
    expect(classes(area)).toEqual(expect.arrayContaining(["min-h-16", "leading-5"]));
    expect(area).toHaveAttribute("rows", "2");
  });

  it("search has a 14px icon and 32px left padding", () => {
    const { container } = render(<SearchField value="" onChange={vi.fn()} aria-label="Find" />);
    expect(classes(container.querySelector("svg")!)).toEqual(
      expect.arrayContaining(["h-3.5", "w-3.5"])
    );
    expect(classes(screen.getByRole("searchbox", { name: "Find" }))).toContain("pl-8");
  });

  it("the top-bar search is the same field, not a tinted pill", () => {
    render(
      <MemoryRouter>
        <HeaderSearch items={[]} />
      </MemoryRouter>
    );
    const box = screen.getByRole("searchbox", { name: "Search pages" });
    expect(classes(box)).toEqual(
      expect.arrayContaining(["bg-field-bg", "border-control-edge", "pl-8"])
    );
    expect(classes(box)).not.toContain("rounded-full");
    expect(box.className).not.toContain("bg-muted");
  });

  it("a chip has a hairline edge at rest", () => {
    render(<Chip pressed={false}>All</Chip>);
    const chip = screen.getByRole("button", { name: "All" });
    expect(classes(chip)).toContain("border-border");
    expect(classes(chip)).not.toContain("border-transparent");
  });
});

describe("segmented switch", () => {
  const options = [
    { value: "a", label: "Alpha" },
    { value: "b", label: "Beta" },
  ];

  it("shows the active view as a white segment", () => {
    render(
      <SegmentedSwitch
        ariaLabel="View"
        tone="view"
        options={options}
        value="a"
        onChange={vi.fn()}
      />
    );
    const active = screen.getByRole("button", { name: "Alpha" });
    expect(classes(active)).toEqual(expect.arrayContaining(["bg-card", "text-foreground"]));
    expect(classes(active)).not.toContain("bg-foreground");
  });

  it("is as tall as the control beside it", () => {
    render(<SegmentedSwitch ariaLabel="View" options={options} value="a" onChange={vi.fn()} />);
    expect(classes(screen.getByRole("button", { name: "Alpha" }))).toContain(
      "h-[calc(var(--control-h)-6px)]"
    );
  });

  it("moves focus with the arrow, Home and End keys", () => {
    render(<SegmentedSwitch ariaLabel="View" options={options} value="a" onChange={vi.fn()} />);
    const alpha = screen.getByRole("button", { name: "Alpha" });
    const beta = screen.getByRole("button", { name: "Beta" });
    alpha.focus();
    fireEvent.keyDown(alpha, { key: "ArrowRight" });
    expect(beta).toHaveFocus();
    fireEvent.keyDown(beta, { key: "ArrowRight" });
    expect(alpha).toHaveFocus();
    fireEvent.keyDown(alpha, { key: "End" });
    expect(beta).toHaveFocus();
    fireEvent.keyDown(beta, { key: "Home" });
    expect(alpha).toHaveFocus();
  });

  it("can name itself in front of the segments", () => {
    render(
      <SegmentedSwitch
        ariaLabel="Row grouping"
        prefix="Group"
        options={options}
        value="a"
        onChange={vi.fn()}
      />
    );
    expect(screen.getByRole("group", { name: "Row grouping" })).toHaveTextContent("Group");
  });
});
