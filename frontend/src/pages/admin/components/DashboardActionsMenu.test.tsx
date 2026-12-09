import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { DashboardActionsMenu } from "./DashboardActionsMenu";
import { AVAILABLE_WIDGETS } from "@/config/dashboardWidgets";

const h = vi.hoisted(() => ({ renderPdf: vi.fn(), download: vi.fn() }));

vi.mock("@/services/exportService", () => ({ exportService: { renderPdf: h.renderPdf } }));
vi.mock("@/lib/download", () => ({ downloadBlobResponse: h.download }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }));

const setup = () => {
  const handlers = { onApplyPreset: vi.fn(), onReset: vi.fn(), onCustomize: vi.fn() };
  render(
    <DashboardActionsMenu
      availableWidgets={AVAILABLE_WIDGETS}
      isSuperuser={false}
      {...handlers}
    />
  );
  return handlers;
};

const openMenu = () => {
  const trigger = screen.getByRole("button", { name: "Dashboard actions" });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
};

beforeEach(() => {
  h.renderPdf.mockReset();
  h.renderPdf.mockResolvedValue({ blob: new Blob(["%PDF"]), filename: "admin-dashboard-2026-12-09.pdf" });
  h.download.mockReset();
  vi.mocked(toast.info).mockReset();
  vi.mocked(toast.error).mockReset();
});

describe("DashboardActionsMenu", () => {
  it("is one labelled menu button; its items are real menu items", () => {
    setup();
    const trigger = screen.getByRole("button", { name: "Dashboard actions" });
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    openMenu();
    expect(screen.getByRole("menu", { name: "Dashboard actions" })).toBeInTheDocument();
    for (const name of [
      /customize dashboard/i,
      /approver view/i,
      /export pdf/i,
      /reset to default/i,
    ]) {
      expect(screen.getByRole("menuitem", { name })).toBeInTheDocument();
    }
  });

  it("moves focus into the menu and arrows/Home/End walk the items", () => {
    setup();
    openMenu();
    const menu = screen.getByRole("menu", { name: "Dashboard actions" });
    const items = screen.getAllByRole("menuitem");
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(menu, { key: "End" });
    expect(items[items.length - 1]).toHaveFocus();
    fireEvent.keyDown(menu, { key: "Home" });
    expect(items[0]).toHaveFocus();
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    setup();
    openMenu();
    fireEvent.keyDown(screen.getAllByRole("menuitem")[0], { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Dashboard actions" })).toHaveFocus();
  });

  it("Customize dashboard fires its handler and closes the menu", async () => {
    const { onCustomize } = setup();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /customize dashboard/i }));
    expect(onCustomize).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  });

  it("lists presets with descriptions and asks before applying one", () => {
    const { onApplyPreset } = setup();
    openMenu();
    expect(screen.getByText(/Approval queue, rejections/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: /Approver view/ }));
    expect(screen.getByText(/Switch to “Approver view”\?/)).toBeInTheDocument();
    expect(onApplyPreset).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Apply preset" }));
    expect(onApplyPreset).toHaveBeenCalledTimes(1);
    expect(onApplyPreset.mock.calls[0][0]).toEqual([
      "approval-queue",
      "rejection-analysis",
      "period-close",
    ]);
  });

  it("cancelling a preset leaves the layout alone", () => {
    const { onApplyPreset } = setup();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /Workforce view/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onApplyPreset).not.toHaveBeenCalled();
  });

  it("reset asks for confirmation before resetting", () => {
    const { onReset } = setup();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /reset to default/i }));
    expect(onReset).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reset layout" }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it("cancelling the reset keeps the layout", () => {
    const { onReset } = setup();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /reset to default/i }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onReset).not.toHaveBeenCalled();
  });

  it("does not call the renderer until Export PDF is chosen", () => {
    setup();
    openMenu();
    expect(h.renderPdf).not.toHaveBeenCalled();
  });

  it("asks the server for the admin_dashboard PDF and downloads it under the server's name", async () => {
    setup();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /export pdf/i }));
    await waitFor(() => expect(h.download).toHaveBeenCalledTimes(1));
    expect(h.renderPdf).toHaveBeenCalledTimes(1);
    expect(h.renderPdf).toHaveBeenCalledWith("admin_dashboard", {});
    expect(h.download.mock.calls[0][1]).toBe("admin-dashboard-2026-12-09.pdf");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("shows the service's message when the renderer is unavailable", async () => {
    h.renderPdf.mockRejectedValue(
      new Error("PDF service is busy or unavailable, try again in a minute")
    );
    setup();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /export pdf/i }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "PDF service is busy or unavailable, try again in a minute"
      )
    );
    expect(h.download).not.toHaveBeenCalled();
  });

  it("falls back to a generic message for an unknown failure", async () => {
    h.renderPdf.mockRejectedValue("boom");
    setup();
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /export pdf/i }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Could not create the PDF. Please try again.")
    );
  });
});
