/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** Source guards for edges and fills that vanished under the pale theme. */
const read = (file: string) => readFileSync(resolve(process.cwd(), "src", file), "utf8");

describe("pale theme visibility", () => {
  it("draws month grid lines as borders, not as gaps behind translucent cells", () => {
    const grid = read("components/calendar/MonthGrid.tsx");
    expect(grid).toContain("divide-x");
    expect(grid).not.toContain("bg-border");
  });

  it.each([
    ["components/calendar/TimelineView.tsx", /"border-line-subtle flex flex-col/],
    ["pages/team/components/TeamFilterBar.tsx", /"border-border bg-card w-full/],
    ["components/layout/HeaderSearch.tsx", /border-border bg-muted\/50/],
    ["pages/admin/CalendarManagementPage.tsx", /border-border bg-muted\/50 w-full max-w/],
    ["components/calendar/CarryOverCard.tsx", /bg-line-subtle/],
    ["pages/dashboard/components/PersonalDashboardProgressCard.tsx", /line-subtle/],
    ["components/calendar/CollapsedCalendarSidebar.tsx", /hover:border-border/],
    ["plugins/data_import/components/ImportOptionsPanel.tsx", /hover:border-border/],
    ["pages/pm/PmScorecardOverview.tsx", /: "bg-border"/],
    ["plugins/control_room/pages/ControlRoomAccessPage.tsx", /opacity-70/],
    ["components/calendar/CalendarSidebarUserList.tsx", /bg-muted\/20 opacity-60/],
    ["components/calendar/CalendarSidebarLayers.tsx", /!layer\.active && "opacity-60"/],
    ["components/calendar/CalendarSidebarFacets.tsx", /text-muted-foreground opacity-40/],
  ])("%s", (file, faint) => {
    expect(read(file)).not.toMatch(faint);
  });
});
