import { describe, it, expect } from "vitest";
import { renderHook } from "@testing-library/react";
import { useVisibleNavItems } from "./useVisibleNavItems";

const labels = (result: ReturnType<typeof useVisibleNavItems>) => result.map((item) => item.label);

describe("useVisibleNavItems", () => {
  it("returns all items for a superuser", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, false, false, false, true));
    expect(result.current).toHaveLength(20);
  });

  it("returns only public items for an employee", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, false, false, true, false));
    const visible = labels(result.current);
    expect(visible).toContain("Overtime");
    expect(visible).toContain("Standby");
    expect(visible).not.toContain("Pending Approvals");
    expect(visible).not.toContain("HR Reports");
    expect(visible).not.toContain("Admin");
  });

  it("includes team leader items", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, false, true, false, false));
    const visible = labels(result.current);
    expect(visible).toContain("Pending Approvals");
    expect(visible).toContain("Team Overview");
    expect(visible).toContain("Team Performance");
    expect(visible).toContain("Ticket Review");
  });

  it("includes HR items", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, true, false, false, false));
    const visible = labels(result.current);
    expect(visible).toContain("HR Reports");
    expect(visible).toContain("Team Leader Assignment");
    expect(visible).not.toContain("Department Settings");
    expect(visible).toContain("Company Holidays");
    expect(visible).toContain("Wage Assignment");
    expect(visible).toContain("Payroll");
    expect(visible).not.toContain("Pending Approvals");
  });

  it("includes admin items", () => {
    const { result } = renderHook(() => useVisibleNavItems(true, false, false, false, false));
    const visible = labels(result.current);
    expect(visible).toContain("Admin");
    expect(visible).toContain("Plugins");
  });

  it("combines roles for a multi-role user", () => {
    const { result } = renderHook(() => useVisibleNavItems(true, true, true, true, false));
    const visible = labels(result.current);
    expect(visible).toContain("Admin");
    expect(visible).toContain("HR Reports");
    expect(visible).toContain("Pending Approvals");
    expect(visible).toContain("Overtime");
  });

  it("returns public items when no roles are provided", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, false, false, false, false));
    const visible = labels(result.current);
    expect(visible).toContain("Dashboard");
    expect(visible).toContain("Calendar");
    expect(visible).toContain("Settings");
    expect(visible).not.toContain("Overtime");
  });

  // Branch coverage: each role independently
  it("admin sees admin items but not HR/TL items", () => {
    const { result } = renderHook(() => useVisibleNavItems(true, false, false, false, false));
    const visible = labels(result.current);
    expect(visible).toContain("Admin");
    expect(visible).toContain("Plugins");
    expect(visible).not.toContain("HR Reports");
    expect(visible).not.toContain("Pending Approvals");
  });

  it("HR sees HR items but not admin/TL items", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, true, false, false, false));
    const visible = labels(result.current);
    expect(visible).toContain("HR Reports");
    expect(visible).not.toContain("Admin");
    expect(visible).not.toContain("Pending Approvals");
  });

  it("team leader sees TL items but not admin/HR items", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, false, true, false, false));
    const visible = labels(result.current);
    expect(visible).toContain("Pending Approvals");
    expect(visible).toContain("Team Overview");
    expect(visible).not.toContain("Admin");
    expect(visible).not.toContain("HR Reports");
  });

  it("employee sees employee-scoped items but not admin/HR/TL items", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, false, false, true, false));
    const visible = labels(result.current);
    expect(visible).toContain("Overtime");
    expect(visible).toContain("Standby");
    expect(visible).not.toContain("Admin");
    expect(visible).not.toContain("HR Reports");
    expect(visible).not.toContain("Pending Approvals");
  });

  it("superuser sees all items regardless of other role flags", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, false, false, false, true));
    expect(result.current).toHaveLength(20);
  });

  it("admin + HR combo sees both admin and HR items", () => {
    const { result } = renderHook(() => useVisibleNavItems(true, true, false, false, false));
    const visible = labels(result.current);
    expect(visible).toContain("Admin");
    expect(visible).toContain("HR Reports");
  });

  it("admin + TL combo sees both admin and TL items", () => {
    const { result } = renderHook(() => useVisibleNavItems(true, false, true, false, false));
    const visible = labels(result.current);
    expect(visible).toContain("Admin");
    expect(visible).toContain("Pending Approvals");
  });

  it("HR + TL combo sees both HR and TL items", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, true, true, false, false));
    const visible = labels(result.current);
    expect(visible).toContain("HR Reports");
    expect(visible).toContain("Pending Approvals");
  });

  it("employee + TL combo sees both employee and TL items", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, false, true, true, false));
    const visible = labels(result.current);
    expect(visible).toContain("Overtime");
    expect(visible).toContain("Pending Approvals");
  });

  it("public items (no roles) are always visible regardless of role flags", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, false, false, false, false));
    const visible = labels(result.current);
    expect(visible).toContain("Dashboard");
    expect(visible).toContain("Leave");
    expect(visible).toContain("Calendar");
    expect(visible).toContain("My Performance");
    expect(visible).toContain("Settings");
  });

  // CR admin nav filtering — CR-only admins use the same user shell as
  // normal CR users, with Settings as their only standard nav item.
  // Control Room dashboard/access links are injected separately via PluginSlot.
  it("CR-only admin sees only Settings among the standard nav items", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, false, false, false, false, true)
    );
    expect(labels(result.current)).toEqual(["Settings"]);
  });

  it("CR-only admin does not see overtime/standby/calendar/leave/dashboard", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, false, false, false, false, true)
    );
    const visible = labels(result.current);
    expect(visible).not.toContain("Overtime");
    expect(visible).not.toContain("Standby");
    expect(visible).not.toContain("Calendar");
    expect(visible).not.toContain("Leave");
    expect(visible).not.toContain("Dashboard");
    expect(visible).toContain("Settings");
    expect(visible).not.toContain("My Performance");
  });

  it("CR admin + team leader keeps team leader items (multi-role)", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, false, true, false, false, true));
    const visible = labels(result.current);
    expect(visible).toContain("Pending Approvals");
    expect(visible).toContain("Team Overview");
    // Overtime is a TL-role item, so a CR admin who is also a TL sees it.
    expect(visible).toContain("Overtime");
  });

  it("CR admin + staff is full admin, sees admin items", () => {
    const { result } = renderHook(() => useVisibleNavItems(true, false, false, false, false, true));
    const visible = labels(result.current);
    expect(visible).toContain("Admin");
    expect(visible).toContain("Plugins");
  });

  it("CR admin flag defaults to false (backwards compatible)", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, false, false, true, false));
    const visible = labels(result.current);
    expect(visible).toContain("Overtime");
  });

  // CR user (non-admin with ControlRoomAccess) nav filtering — see
  // CONTEXT.md rule 11. CR-only users see only Settings; their
  // primary view is /control-room/dashboard (injected via
  // PluginSlot as ControlRoomSidebarItem, NOT part of allNavItems).
  it("CR-only user sees only Settings (Control Room dashboard is via PluginSlot)", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, false, false, false, false, false, true)
    );
    const visible = labels(result.current);
    expect(visible).toEqual(["Settings"]);
  });

  it("CR-only admin sees My Settings in the unified app shell", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, false, false, false, false, true, false)
    );
    const visible = labels(result.current);
    expect(visible).toEqual(["Settings"]);
  });

  it("CR-only user does NOT see Dashboard or overtime/standby/leave/calendar/ticket-kpi", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, false, false, false, false, false, true)
    );
    const visible = labels(result.current);
    expect(visible).not.toContain("Dashboard");
    expect(visible).not.toContain("Overtime");
    expect(visible).not.toContain("Standby");
    expect(visible).not.toContain("Leave");
    expect(visible).not.toContain("Calendar");
    expect(visible).not.toContain("My Performance");
  });

  it("CR user + team leader keeps TL items (higher role wins)", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, false, true, false, false, false, false)
    );
    const visible = labels(result.current);
    expect(visible).toContain("Pending Approvals");
    expect(visible).toContain("Team Overview");
    // isCRUser is false when isTeamLeader is true (computed in
    // computePermissions), so the CR user restriction does not apply.
  });

  it("isCRUser flag defaults to false (backwards compatible)", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, false, false, true, false));
    const visible = labels(result.current);
    expect(visible).toContain("Overtime");
    expect(visible).toContain("Leave");
  });

  // Nav section model — every item carries the section used by SidebarNav
  // to render the static group labels (Core Ops / Leadership / HR / Skills &
  // KPI / System). Grouping is derived from the SAME role filter as
  // visibility. Leadership vs HR are split so a dual-role (TL+HR) user gets
  // two clearly separated groups instead of one long mixed list.
  it("assigns the exact section per item for a superuser", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, false, false, false, true));
    const byLabel = Object.fromEntries(result.current.map((item) => [item.label, item.section]));
    expect(byLabel).toEqual({
      Dashboard: "core",
      Overtime: "core",
      Standby: "core",
      Leave: "core",
      Calendar: "core",
      "Pending Approvals": "leadership",
      "Team Overview": "leadership",
      "HR Reports": "hr",
      "Team Leader Assignment": "hr",
      "Leave Requests": "hr",
      "Company Holidays": "hr",
      "Wage Assignment": "hr",
      Payroll: "hr",
      Plugins: "system",
      Admin: "system",
      "My Performance": "skills-kpi",
      "Import Tickets": "skills-kpi",
      "Team Performance": "leadership",
      "Ticket Review": "leadership",
      Settings: "system",
    });
  });

  it("employee items include no leadership section", () => {
    const { result } = renderHook(() => useVisibleNavItems(false, false, false, true, false));
    const sections = result.current.map((item) => item.section);
    expect(sections).not.toContain("leadership");
  });

  it("CR-only user's single visible item is in the system section", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, false, false, false, false, false, true)
    );
    expect(result.current).toHaveLength(1);
    expect(result.current.find((item) => item.label === "Settings")?.section).toBe("system");
  });

  // An HBPR-only user is refused Calendar/Leave (`HbprBlockedMixin`) and the
  // ticket_kpi plugin (`denied_roles`), so their routes never register. A nav
  // link to any of them is a dead link — the guard bounces it straight back.
  it("hides the API-denied surfaces from an HBPR-only user", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, false, false, false, false, false, false, true)
    );
    const visible = labels(result.current);
    expect(visible).not.toContain("Leave");
    expect(visible).not.toContain("Calendar");
    expect(visible).not.toContain("My Performance");
    expect(visible).not.toContain("Overtime");
    expect(visible).not.toContain("Standby");
    // Dashboard is gone too — an HBPR-only home is the /hbpr workspace, so
    // the link would only bounce there. Settings remains.
    expect(visible).not.toContain("Dashboard");
    expect(visible).toContain("Settings");
  });

  it("keeps those surfaces for a multi-role HBPR who is also a team leader", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, false, true, false, false, false, false, false)
    );
    const visible = labels(result.current);
    expect(visible).toContain("Leave");
    expect(visible).toContain("Calendar");
    expect(visible).toContain("My Performance");
  });
});

describe("useVisibleNavItems pure HR", () => {
  const pureHR = () =>
    renderHook(() =>
      useVisibleNavItems(false, true, false, false, false, false, false, false, undefined, true)
    );

  it("hides the personal and team surfaces HR does not have", () => {
    const visible = labels(pureHR().result.current);
    for (const label of ["Overtime", "Standby", "Calendar", "My Performance", "Leave"]) {
      expect(visible).not.toContain(label);
    }
  });

  it("keeps what HR works in", () => {
    const visible = labels(pureHR().result.current);
    for (const label of [
      "Dashboard",
      "Leave Requests",
      "HR Reports",
      "Team Leader Assignment",
      "Settings",
    ]) {
      expect(visible).toContain(label);
    }
  });

  it("keeps those surfaces for HR who is also a team leader or admin", () => {
    const tl = renderHook(() =>
      useVisibleNavItems(false, true, true, false, false, false, false, false, undefined, false)
    ).result.current;
    expect(labels(tl)).toEqual(
      expect.arrayContaining(["Overtime", "Standby", "Calendar", "My Performance", "Leave"])
    );
    const admin = renderHook(() =>
      useVisibleNavItems(true, true, false, false, false, false, false, false, undefined, false)
    ).result.current;
    expect(labels(admin)).toEqual(expect.arrayContaining(["Overtime", "Standby", "Calendar"]));
  });
});

describe("useVisibleNavItems plugin gating", () => {
  it("keeps Team Performance exact so it is not also active on Ticket Review", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, false, false, false, true, false, false, false, ["ticket_kpi"])
    );
    const item = result.current.find((i) => i.path === "/ticket-kpi/team");
    expect(item?.exact).toBe(true);
  });

  const kpiLabels = ["Team Performance", "Ticket Review", "My Performance", "Import Tickets"];

  it("hides ticket_kpi links when the plugin is not active", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, false, false, false, true, false, false, false, [])
    );
    const visible = result.current.map((item) => item.label);
    for (const label of kpiLabels) expect(visible).not.toContain(label);
  });

  it("shows ticket_kpi links when the plugin is active", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, false, false, false, true, false, false, false, ["ticket_kpi"])
    );
    const visible = result.current.map((item) => item.label);
    for (const label of kpiLabels) expect(visible).toContain(label);
  });
});

describe("useVisibleNavItems payroll gating", () => {
  it("hides HR payroll links when the payroll plugin is not active", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, true, false, false, false, false, false, false, [])
    );
    const visible = result.current.map((item) => item.label);
    expect(visible).not.toContain("Payroll");
    expect(visible).not.toContain("Wage Assignment");
  });

  it("shows them when it is active", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, true, false, false, false, false, false, false, ["payroll"])
    );
    const visible = result.current.map((item) => item.label);
    expect(visible).toContain("Payroll");
    expect(visible).toContain("Wage Assignment");
  });
});

describe("useVisibleNavItems project_manager gating", () => {
  const pmPaths = ["/pm/line-managers", "/pm/team-availability", "/pm/leave", "/pm/scorecard"];

  it("shows Management items including PM Scorecard when tl_scorecard plugin is active", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(
        false,
        false,
        false,
        true,
        false,
        false,
        false,
        false,
        ["tl_scorecard"],
        false,
        true
      )
    );
    const paths = result.current.map((item) => item.path);
    expect(paths).toEqual(expect.arrayContaining(pmPaths));
    expect(result.current.filter((i) => i.section === "management").map((i) => i.label)).toEqual([
      "Line Managers",
      "Team availability",
      "Leave Requests",
      "Meetings",
      "PM Scorecard",
    ]);
  });

  it("hides PM Scorecard when tl_scorecard plugin is inactive", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(false, false, false, true, false, false, false, false, [], false, true)
    );
    const paths = result.current.map((item) => item.path);
    expect(paths).toContain("/pm/line-managers");
    expect(paths).toContain("/pm/team-availability");
    expect(paths).not.toContain("/pm/scorecard");
  });

  it("hides Management items for employees, TLs, HR, admins, and superusers without PM role", () => {
    const cases: Array<[boolean, boolean, boolean, boolean, boolean]> = [
      [false, false, false, true, false],
      [false, false, true, true, false],
      [false, true, false, false, false],
      [true, false, false, false, false],
      [true, true, true, true, true],
    ];
    for (const [isAdmin, isHR, isTL, isEmp, isSuper] of cases) {
      const { result } = renderHook(() =>
        useVisibleNavItems(
          isAdmin,
          isHR,
          isTL,
          isEmp,
          isSuper,
          false,
          false,
          false,
          [],
          false,
          false
        )
      );
      const paths = result.current.map((item) => item.path);
      for (const path of pmPaths) expect(paths).not.toContain(path);
    }
  });

  it("gives a Project Manager a Leave Requests item", () => {
    const { result } = renderHook(() =>
      useVisibleNavItems(
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        undefined,
        false,
        true
      )
    );
    expect(result.current.find((item) => item.label === "Leave Requests")?.path).toBe("/pm/leave");
  });
});
