/** One initials avatar: the same rule, fill and ring wherever a person is listed. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { InitialsAvatar } from "./avatar";

describe("InitialsAvatar", () => {
  it.each([
    ["Aurelinda Quastelmeier", "AQ"],
    ["Governance Report My Team", "GT"],
    ["demo_emp_10", "DE"],
    ["  ", "?"],
  ])("shows %j as %s", (name, initials) => {
    render(<InitialsAvatar name={name} />);
    expect(screen.getByText(initials)).toHaveAttribute("aria-hidden", "true");
  });

  it.each([
    ["sm", "h-6"],
    ["md", "h-7"],
    ["lg", "h-8"],
    ["xl", "h-10"],
  ] as const)("size %s is %s, round, muted and ringed", (size, height) => {
    render(<InitialsAvatar name="Ada Lovelace" size={size} />);
    expect(screen.getByText("AL")).toHaveClass(
      height,
      "rounded-full",
      "bg-muted",
      "ring-1",
      "ring-border"
    );
  });
});

const PEOPLE_LISTS = [
  "components/admin/UserCell.tsx",
  "pages/pm/PmDecisionTable.tsx",
  "pages/pm/PmLineManagerDetailPage.tsx",
  "pages/pm/PmLineManagersPage.tsx",
  "pages/pm/PmOvertimeStandbyTab.tsx",
  "pages/pm/PmScorecardOverview.tsx",
  "pages/pm/PmSkillsTab.tsx",
  "plugins/control_room/components/CurrentStandbyRosterColumns.tsx",
  "plugins/control_room/components/CRByTeamView.tsx",
  "plugins/control_room/components/CRWeekView.tsx",
  "plugins/ticket_kpi/components/TicketKPIHeader.tsx",
];

describe("people lists use the shared avatar", () => {
  it.each(PEOPLE_LISTS)("%s", (file) => {
    expect(readFileSync(resolve(__dirname, "../..", file), "utf8")).toContain("<InitialsAvatar");
  });
});
