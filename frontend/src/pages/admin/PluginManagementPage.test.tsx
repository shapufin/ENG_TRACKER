import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { PluginManagementPage } from "./PluginManagementPage";

vi.mock("@/hooks/usePluginManagement", () => ({
  usePluginManagement: () => ({
    plugins: [],
    isLoading: false,
    isDiscovering: false,
    initializingId: null,
    selectedPlugin: null,
    configDialogOpen: false,
    setSelectedPlugin: vi.fn(),
    setConfigDialogOpen: vi.fn(),
    fetchPlugins: vi.fn(),
    handleToggle: vi.fn(),
    handleInitialize: vi.fn(),
    handleDiscover: vi.fn(),
    handlePluginLink: vi.fn(),
  }),
}));

vi.mock("@/components/admin/PluginManagementGrid", () => ({
  PluginManagementGrid: () => <div data-testid="plugin-grid" />,
}));

vi.mock("@/components/admin/PluginConfigDialog", () => ({
  PluginConfigDialog: () => <div data-testid="plugin-config-dialog" />,
}));

describe("PluginManagementPage mockup fidelity", () => {
  it("uses the compact page-header treatment (font-bold title, no divider, as in the mockup)", () => {
    render(<PluginManagementPage />);

    const title = screen.getByRole("heading", { level: 1, name: "Plugin Management" });
    expect(title.className).toContain("text-page-title");
    expect(title.className).toContain("font-bold");
    expect(title.className).not.toContain("sm:text-3xl");
    expect(title.closest(".border-b")).toBeNull();
  });

  it("does not repeat the breadcrumb as a tracked eyebrow above the title", () => {
    render(<PluginManagementPage />);
    expect(screen.queryByText("Tools")).not.toBeInTheDocument();
  });
});
