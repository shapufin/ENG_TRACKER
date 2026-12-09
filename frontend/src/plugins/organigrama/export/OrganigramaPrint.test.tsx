import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import OrganigramaPrint from "./OrganigramaPrint";

const leaf = (name: string, role = "", detail = "") => ({ name, role, detail, children: [] });

const payload = {
  title: "Organization chart",
  subject: "Company",
  source: "live" as const,
  viewer: "Ada Min",
  generated_at: "2026-12-09T10:00:00Z",
  total_nodes: 5,
  roots: [
    {
      name: "Mia Boss",
      role: "Manager",
      detail: "",
      children: [
        {
          name: "Lea Lead",
          role: "Line Manager",
          detail: "Infrastructure L3",
          children: [leaf("Eli Emp"), leaf("Sam Staff", "", "Cloud L2")],
        },
        leaf("Ivo Direct", "Line Manager"),
      ],
    },
  ],
};

it("renders the cover with the node count and the source note", () => {
  render(<OrganigramaPrint payload={payload} />);

  expect(screen.getByRole("heading", { name: "Organization chart" })).toBeVisible();
  expect(screen.getByText("Company")).toBeVisible();
  expect(screen.getByText("5 nodes")).toBeVisible();
  expect(screen.getByText("Live chart, as of generation.")).toBeVisible();
});

it("nests Managers, Line Managers and their reports with roles and details", () => {
  render(<OrganigramaPrint payload={payload} />);

  const tree = screen.getByRole("list", { name: "Organization chart" });
  const root = within(tree).getByText("Mia Boss").closest("li") as HTMLElement;
  expect(within(root).getByText("Manager")).toBeVisible();
  const lead = within(root).getByText("Lea Lead").closest("li") as HTMLElement;
  expect(within(lead).getByText("Line Manager")).toBeVisible();
  expect(within(lead).getByText("Infrastructure L3")).toBeVisible();
  expect(within(lead).getByText("Eli Emp")).toBeVisible();
  expect(within(lead).getByText("Cloud L2")).toBeVisible();
  // Direct reports of the root sit in the row; deeper levels in the indented stack.
  expect(root.querySelector(":scope > ul.org-row")).toBeInTheDocument();
  expect(lead.querySelector(":scope > ul.org-stack")).toBeInTheDocument();
});

it("starts every further top-level branch on its own page", () => {
  const { container } = render(
    <OrganigramaPrint
      payload={{ ...payload, roots: [payload.roots[0], leaf("Second Manager", "Manager")] }}
    />
  );

  const branches = container.querySelectorAll(".org-tree > li");
  expect(branches).toHaveLength(2);
  expect(branches[0]).not.toHaveClass("print-section");
  expect(branches[1]).toHaveClass("print-section");
});

it("says so when the chart has nothing to show and flags a draft", () => {
  render(<OrganigramaPrint payload={{ ...payload, source: "draft", total_nodes: 0, roots: [] }} />);

  expect(screen.getByText("No people or nodes are visible in this chart.")).toBeVisible();
  expect(screen.getByText("0 nodes")).toBeVisible();
  expect(screen.getByText(/Saved draft: may differ/)).toBeVisible();
  expect(screen.queryByRole("list", { name: "Organization chart" })).not.toBeInTheDocument();
});
