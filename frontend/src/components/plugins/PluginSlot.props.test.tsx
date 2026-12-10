import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PluginSlot } from "./PluginSlot";

const Probe = (props: Record<string, unknown>) => (
  <p data-testid="probe">{`${props.tlId}:${props.year}`}</p>
);

vi.mock("@/context/PluginContext", () => ({
  usePlugins: () => ({
    getInjectedComponents: () => [{ pluginName: "skills", componentName: "Probe" }],
  }),
}));

vi.mock("@/plugins", () => ({
  getPluginComponent: () => Probe,
}));

describe("PluginSlot props", () => {
  it("passes props through to the injected component", () => {
    render(<PluginSlot slot="tl-scorecard-progression" props={{ tlId: 7, year: 2026 }} />);
    expect(screen.getByTestId("probe")).toHaveTextContent("7:2026");
  });

  it("renders with no props when none are given", () => {
    render(<PluginSlot slot="tl-scorecard-progression" />);
    expect(screen.getByTestId("probe")).toHaveTextContent("undefined:undefined");
  });
});
