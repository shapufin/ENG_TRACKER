import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { OrgChartMobileList } from "./OrgChartMobileList";
import type { TreeNode } from "../types";

const lineManager: TreeNode = {
  type: "person",
  id: 30,
  username: "carol",
  full_name: "Carol Line",
  role_badge: "albanian_tl",
  project_manager: { id: 40, full_name: "Paula Project" },
  children: [],
};

const projectManager: TreeNode = {
  type: "person",
  id: 40,
  username: "paula",
  full_name: "Paula Project",
  role_badge: "project_manager",
  children: [],
};

describe("OrgChartMobileList Project Manager", () => {
  it("names the Line Manager's Project Manager", () => {
    render(<OrgChartMobileList roots={[lineManager]} />);
    expect(screen.getByText("PM: Paula Project")).toBeInTheDocument();
  });

  it("shows no PM line for a Line Manager without one", () => {
    render(<OrgChartMobileList roots={[{ ...lineManager, project_manager: null }]} />);
    expect(screen.queryByText(/^PM:/)).not.toBeInTheDocument();
  });

  it("gives a Project Manager their own badge", () => {
    render(<OrgChartMobileList roots={[projectManager]} />);
    expect(screen.getByLabelText("Role: Project Manager")).toHaveTextContent("Project Manager");
  });
});
