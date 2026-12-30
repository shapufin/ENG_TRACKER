import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DetailPanel } from "./DetailPanel";

const item = {
  kind: "folder" as const,
  data: {
    id: 1,
    name: "Contracts",
    child_count: 1,
    document_count: 2,
    created_by_name: null,
    updated_by_name: null,
    created_at: "2026-01-05T10:00:00Z",
    updated_at: "2026-01-05T10:00:00Z",
  },
} as unknown as React.ComponentProps<typeof DetailPanel>["item"];

const atWidth = (width: number) =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: width <= Number(/max-width: ([\d.]+)px/.exec(query)?.[1] ?? -1),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));

const renderPanel = (onClose = vi.fn()) =>
  render(
    <DetailPanel item={item} collapsed={false} onToggleCollapsed={vi.fn()} onClose={onClose} />
  );

describe("DetailPanel", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is the shared dialog on a phone and closes through it", () => {
    atWidth(390);
    const onClose = vi.fn();
    renderPanel(onClose);
    expect(screen.getByRole("dialog", { name: "Contracts" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("is still the dialog just under the `sm` breakpoint, as when zoomed", () => {
    atWidth(639.5);
    renderPanel();
    expect(screen.getByRole("dialog", { name: "Contracts" })).toBeInTheDocument();
  });

  it.each([390, 1280])("shows the whole name at %spx", (width) => {
    atWidth(width);
    renderPanel();
    expect(screen.getByText("Contracts")).toHaveClass("wrap-anywhere");
    expect(screen.getByText("Contracts")).not.toHaveClass("truncate");
  });

  it("stays an inline aside on wider screens", () => {
    atWidth(640);
    renderPanel();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "Item details" })).toBeInTheDocument();
  });
});
