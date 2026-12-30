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
