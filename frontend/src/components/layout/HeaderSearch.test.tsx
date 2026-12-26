import { describe, it, expect, vi } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LayoutDashboard, Clock } from "lucide-react";
import { HeaderSearch } from "./HeaderSearch";
import type { NavItem } from "./hooks/useVisibleNavItems";

const mockNavigate = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => mockNavigate };
});

const items: NavItem[] = [
  { path: "/dashboard", label: "Dashboard", icon: LayoutDashboard, section: "core" },
  { path: "/overtime", label: "Overtime", icon: Clock, section: "core" },
];

const renderSearch = () =>
  render(
    <MemoryRouter>
      <HeaderSearch items={items} />
    </MemoryRouter>
  );

describe("HeaderSearch", () => {
  it("shows no results before typing", () => {
    renderSearch();
    expect(screen.queryByText("Overtime")).not.toBeInTheDocument();
  });

  it("filters nav items by query", () => {
    renderSearch();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "over" } });
    expect(screen.getByText("Overtime")).toBeInTheDocument();
    expect(screen.queryByText("Dashboard")).not.toBeInTheDocument();
  });

  it("navigates when a result is clicked", () => {
    renderSearch();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "over" } });
    fireEvent.click(screen.getByText("Overtime"));
    expect(mockNavigate).toHaveBeenCalledWith("/overtime");
  });

  it("shows an empty state when nothing matches", () => {
    renderSearch();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz-no-match" } });
    expect(screen.getByText(/No pages found/)).toBeInTheDocument();
  });

  it("puts no popup semantics on the wrapper of the field", () => {
    renderSearch();
    const wrapper = screen.getByRole("searchbox").parentElement!;
    for (const name of ["type", "aria-expanded", "aria-haspopup", "aria-controls"]) {
      expect(wrapper).not.toHaveAttribute(name);
    }
  });

  it("keeps the results open when the field is pressed again, and closes on a press elsewhere", async () => {
    renderSearch();
    const box = screen.getByRole("searchbox");
    fireEvent.change(box, { target: { value: "over" } });
    expect(screen.getByRole("dialog", { name: "Page search results" })).toBeInTheDocument();
    // Radix starts to listen for outside presses one task after the popover opens.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    fireEvent.pointerDown(box);
    fireEvent.click(box);
    expect(screen.getByText("Overtime")).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
    expect(screen.queryByText("Overtime")).not.toBeInTheDocument();
  });

  it("clears and closes on Escape", () => {
    renderSearch();
    const box = screen.getByRole("searchbox");
    fireEvent.change(box, { target: { value: "over" } });
    expect(screen.getByText("Overtime")).toBeInTheDocument();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByText("Overtime")).not.toBeInTheDocument();
  });

  it("navigates to the first result on Enter", () => {
    renderSearch();
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "a" } });
    // Used up here: the same key must not press the button of a dialog that opens on the way.
    expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(false);
    expect(mockNavigate).toHaveBeenCalledWith("/dashboard");
  });
});
