import { render, screen } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TLScorecardRoute } from "./tlScorecardRoute";

const viewer = vi.hoisted(() => ({ slot: true, leader: true }));

vi.mock("@/context/PluginContext", () => ({
  usePlugins: () => ({
    getInjectedComponents: (slot: string) =>
      slot === "tl-scorecard-skills-readiness" && viewer.slot ? [{}] : [],
  }),
}));
vi.mock("@/context/PermissionContext", () => ({
  usePermissions: () => ({ isTeamLeader: viewer.leader }),
}));
vi.mock("./tl_scorecard/pages/TLScorecardPage", () => ({
  TLScorecardPage: ({ renderSkillsReadiness }: { renderSkillsReadiness?: unknown }) => (
    <p>{renderSkillsReadiness ? "readiness offered" : "no readiness"}</p>
  ),
}));

beforeEach(() => Object.assign(viewer, { slot: true, leader: true }));

describe("TLScorecardRoute readiness gate", () => {
  it.each([
    ["a leader with the slot", {}, "readiness offered"],
    ["a viewer without the slot", { slot: false }, "no readiness"],
    ["staff who lead nobody", { leader: false }, "no readiness"],
  ])("for %s", (_who, change, outcome) => {
    Object.assign(viewer, change);
    render(<TLScorecardRoute />);
    expect(screen.getByText(outcome)).toBeInTheDocument();
  });
});
