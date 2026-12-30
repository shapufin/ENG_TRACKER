/** A table inside a card draws no second box: these callers must pass `embedded`. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const CALLERS = [
  "pages/hours_logs/components/HoursLogDataTable.tsx",
  "pages/hr/HRTeamLeaderAssignmentPage.tsx",
  "pages/leave_management/LeavePage.tsx",
  "pages/team/components/TLApprovalTabPanel.tsx",
  "plugins/control_room/components/CurrentStandbyRoster.tsx",
  "plugins/control_room/pages/ControlRoomAccessPage.tsx",
  "plugins/payroll/pages/PayrollWagesPage.tsx",
  "plugins/year_close/pages/ArchivesPage.tsx",
];

describe("tables inside cards", () => {
  it.each(CALLERS)("%s", (file) => {
    const source = readFileSync(resolve(__dirname, "../..", file), "utf8");
    const tables = source.split("<DataTable").slice(1);
    expect(tables.length).toBeGreaterThan(0);
    for (const table of tables) expect(table.split("/>")[0]).toMatch(/\sembedded\b/);
  });
});

const read = (file: string) => readFileSync(resolve(__dirname, "../..", file), "utf8");

// The bulk bar is a fixed bottom dock. A padded box around it takes room only once a row is
// selected, which moves every row under the pointer.
describe("bulk bars add nothing in flow", () => {
  it.each([
    "pages/hr/HRTeamLeaderAssignmentPage.tsx",
    "pages/team/components/TLApprovalTabPanel.tsx",
  ])("%s", (file) => expect(read(file)).not.toContain("empty:hidden"));
});

it("the meetings card does not inset its flush table", () => {
  expect(read("plugins/tl_scorecard/components/meetings/MeetingsTab.tsx")).not.toContain("md:p-4");
});
