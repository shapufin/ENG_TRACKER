import { describe, expect, it, vi } from "vitest";
import {
  buildPendingDecisionsCsv,
  buildLineManagersCsv,
  buildPmHoursCsv,
  buildPmHoursSummaryCsv,
  filterPmHoursExportEntries,
  buildTeamAvailabilityCsv,
  buildTeamVacationsCsv,
  classifyAvailabilityBucket,
  computeRequestOverlaps,
  diffIsoDays,
  formatLeaveTypeLabel,
  formatShortDateRange,
  getAvailabilityPresetRange,
  getInitials,
  getMonthRangeIso,
  getMonthLeaveSegment,
  buildMonthDays,
  shiftYearMonth,
  rangesOverlap,
  shiftIsoDate,
  waitingDaysFromTimestamp,
  canShowPmLeaveNote,
  triggerCsvDownload,
} from "./pmLeaveUtils";
import type { PmLineManagerSummary, PmWorkspaceLeaveRow } from "@/services/pmWorkspaceService";
import type { LeaveRequest } from "@/types";

describe("PM leave note visibility", () => {
  it("permits only current or future pending non-sick notes", () => {
    const row = { status: "pending", request_type: "vacation", end_date: "2026-12-15" } as const;
    expect(canShowPmLeaveNote(row, "2026-12-15")).toBe(true);
    expect(canShowPmLeaveNote({ ...row, end_date: "2026-12-14" }, "2026-12-15")).toBe(false);
    expect(canShowPmLeaveNote({ ...row, request_type: "sick" }, "2026-12-15")).toBe(false);
    expect(canShowPmLeaveNote({ ...row, status: "approved" }, "2026-12-15")).toBe(false);
  });
});

const makeWindowRow = (overrides: Partial<PmWorkspaceLeaveRow>): PmWorkspaceLeaveRow => ({
  id: 1,
  user_id: 10,
  user_name: "Ana Hoxha",
  is_line_manager: false,
  line_manager_ids: [2],
  team_name: "Alpha",
  seniority: "Senior",
  clients: ["Acme"],
  request_type: "vacation",
  status: "approved",
  start_date: "2026-12-10",
  end_date: "2026-12-12",
  days_in_window: 3,
  days_counted: 3,
  is_half_day: false,
  half_day_period: null,
  decided_by: null,
  decided_at: null,
  ...overrides,
});

const makeLm = (overrides: Partial<PmLineManagerSummary> = {}): PmLineManagerSummary => ({
  id: 2,
  name: "Bledi Kola",
  team_name: "Alpha",
  seniority: "Lead",
  clients: ["Acme"],
  team_size: 4,
  away_today: 1,
  on_leave_today: false,
  pending_leave_count: 1,
  oldest_pending_days: 2,
  balance: { year: 2026, allowance: 20, carry_over: 2, used: 5, pending: 2, remaining: 15 },
  ...overrides,
});

describe("pmLeaveUtils", () => {
  it("exports Line Manager table data safely, including team and SLA counts", () => {
    const csv = buildLineManagersCsv(
      [
        makeLm({
          name: "=Example",
          clients: ["Acme", "Beta"],
          team_queue_count: 3,
          sla_status: "healthy",
        }),
      ],
      new Map([[2, { breaches: 0, waiting: 3, due_today: 1, types: {} } as never]])
    );
    expect(csv).toContain(
      "Line Manager,Team,Team members,Clients,SLA status,Queue,Waiting on you,Away today,On leave today,Leave balance left,Leave balance total"
    );
    expect(csv).toContain("'=Example");
    expect(csv).toContain('"Acme, Beta"');
    expect(csv).toContain("Near SLA,3,1,1");
  });

  it("includes the available current-year balance in pending decision exports", () => {
    const request = {
      user: 2,
      request_type: "vacation",
      start_date: "2026-12-15",
      end_date: "2026-12-16",
      days_requested: 2,
      status: "pending",
    } as LeaveRequest;
    const csv = buildPendingDecisionsCsv([request], new Map([[2, makeLm()]]), "2026-12-15");
    expect(csv).toContain("Balance year,Remaining balance");
    expect(csv).toContain(",2026,15");
  });

  it("adds real SLA due date and status columns to pending decision exports", () => {
    const request = {
      id: 42,
      user: 2,
      request_type: "vacation",
      start_date: "2026-12-15",
      end_date: "2026-12-16",
      days_requested: 2,
      status: "pending",
    } as LeaveRequest;
    const csv = buildPendingDecisionsCsv([request], new Map([[2, makeLm()]]), "2026-12-15", [
      { leave_request_id: 42, due_on: "2026-12-14", due_status: "overdue" },
    ]);
    expect(csv).toContain("Due date,Due status");
    expect(csv).toContain(",2026-12-14,Overdue");
    const noDue = buildPendingDecisionsCsv([request], new Map(), "2026-12-15");
    expect(noDue.split("\r\n")[1]).toContain(",Unavailable,Unavailable");
  });

  it("exports hours entries formula-safe, with the month status on every row", () => {
    const entry = {
      id: 1,
      category: "overtime",
      user_id: 1,
      user_name: "=Example",
      work_date: "2026-12-01",
      payroll_month: "2026-12",
      carried_over_from_month: null,
      start_time: null,
      end_time: null,
      hours: 2,
      status: "approved",
      decided_at: null,
      clients: [],
    } satisfies import("@/services/pmWorkspaceService").PmOvertimeStandbyEntry;
    const csv = buildPmHoursCsv([entry], true);
    expect(csv).toContain("'=Example");
    expect(csv).toContain("2.00");
    expect(csv.split("\r\n")[1]).toMatch(/,Provisional \(open\)$/);
    expect(buildPmHoursCsv([entry], false).split("\r\n")[1]).toMatch(/,Closed$/);
    const carried = { ...entry, carried_over_from_month: "2026-11" };
    expect(
      filterPmHoursExportEntries([entry, carried, { ...carried, status: "rejected" }], true)
    ).toEqual([carried]);
    expect(filterPmHoursExportEntries([entry, carried], false)).toHaveLength(2);
  });
  it("exports a formula-safe summary of the rows currently visible in the table", () => {
    const member = {
      user_id: 1,
      user_name: "Avery Example",
      team_name: "=Hidden formula",
      seniority: "Senior",
      clients: ["North"],
      overtime_hours: 5,
      approved_overtime_hours: 3,
      pending_overtime_hours: 2,
      overtime_count: 2,
      standby_hours: 4,
      approved_standby_hours: 4,
      pending_standby_hours: 0,
      standby_shifts: 1,
      carried_count: 1,
      pending_count: 0,
    } satisfies import("@/services/pmWorkspaceService").PmOvertimeStandbyMemberRollup;
    const csv = buildPmHoursSummaryCsv([{ member, totals: member }], true);
    expect(csv).toContain(
      "Employee,Team,Seniority,Clients,Approved Overtime Hours,Pending Overtime Hours"
    );
    expect(csv).toContain("Avery Example,'=Hidden formula,Senior,North,3.00,2.00,2,4.00,0.00");
  });
  it("builds inclusive months across leap years and year boundaries", () => {
    expect(getMonthRangeIso(2024, 1)).toEqual({ from: "2024-02-01", to: "2024-02-29" });
    expect(buildMonthDays(2026, 2)).toHaveLength(31);
    expect(buildMonthDays(2026, 2).at(-1)).toBe("2026-03-31");
    expect(shiftYearMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 });
    expect(shiftYearMonth(2026, 0, -1)).toEqual({ year: 2025, month: 11 });
  });

  it("clips leave to a month while retaining continuation markers", () => {
    expect(getMonthLeaveSegment("2026-12-30", "2027-01-04", "2026-12-01", "2026-12-31")).toEqual({
      startDay: 30,
      dayCount: 2,
      continuesBefore: false,
      continuesAfter: true,
    });
    expect(getMonthLeaveSegment("2026-12-30", "2027-01-04", "2027-01-01", "2027-01-31")).toEqual({
      startDay: 1,
      dayCount: 4,
      continuesBefore: true,
      continuesAfter: false,
    });
    expect(getMonthLeaveSegment("2026-11-01", "2026-11-05", "2026-12-01", "2026-12-31")).toBeNull();
  });
  it("computes initials and date math without DST drift", () => {
    expect(getInitials("Bledi Kola")).toBe("BK");
    expect(getInitials("Ana")).toBe("AN");
    expect(getInitials("   ")).toBe("?");
    expect(shiftIsoDate("2026-03-28", 2)).toBe("2026-03-30");
    expect(diffIsoDays("2026-12-01", "2026-12-01")).toBe(0);
    expect(diffIsoDays("2026-12-01", "2026-12-14")).toBe(13);
  });

  it("returns inclusive preset date ranges", () => {
    expect(getAvailabilityPresetRange("today", "2026-12-15")).toEqual({
      from: "2026-12-15",
      to: "2026-12-15",
    });
    expect(getAvailabilityPresetRange("next_14d", "2026-12-15")).toEqual({
      from: "2026-12-15",
      to: "2026-12-28",
    });
    expect(getAvailabilityPresetRange("this_month", "2026-02-10")).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
  });

  it("checks inclusive overlap and Europe/Tirane waiting age", () => {
    expect(rangesOverlap("2026-12-10", "2026-12-12", "2026-12-12", "2026-12-15")).toBe(true);
    expect(rangesOverlap("2026-12-10", "2026-12-11", "2026-12-12", "2026-12-15")).toBe(false);
    // 23:30 UTC on Dec 13 is 00:30 CET on Dec 14 in Europe/Tirane -> 1 day waiting on Dec 15.
    expect(waitingDaysFromTimestamp("2026-12-13T23:30:00Z", "2026-12-15")).toBe(1);
    expect(waitingDaysFromTimestamp("2026-12-16T08:00:00Z", "2026-12-15")).toBe(0);
    expect(waitingDaysFromTimestamp("not-a-date", "2026-12-15")).toBeNull();
    expect(waitingDaysFromTimestamp(null, "2026-12-15")).toBeNull();
  });

  it("classifies availability buckets mutually exclusively", () => {
    const today = "2026-12-15";
    expect(
      classifyAvailabilityBucket(
        makeWindowRow({ status: "pending", start_date: "2026-12-15", end_date: "2026-12-16" }),
        today
      )
    ).toBe("pending_lm");
    expect(
      classifyAvailabilityBucket(
        makeWindowRow({ status: "approved", start_date: "2026-12-14", end_date: "2026-12-15" }),
        today
      )
    ).toBe("away_now");
    expect(
      classifyAvailabilityBucket(
        makeWindowRow({ status: "approved", start_date: "2026-12-16", end_date: "2026-12-18" }),
        today
      )
    ).toBe("approved_upcoming");
    expect(
      classifyAvailabilityBucket(
        makeWindowRow({ status: "approved", start_date: "2026-12-01", end_date: "2026-12-14" }),
        today
      )
    ).toBe("historical_approved");
  });

  it("computes team overlaps, peer LM overlaps, and sorted affected clients", () => {
    const windowRows: PmWorkspaceLeaveRow[] = [
      makeWindowRow({ id: 100, user_id: 2, is_line_manager: true, line_manager_ids: [2] }),
      makeWindowRow({
        id: 101,
        user_id: 10,
        user_name: "Ana",
        is_line_manager: false,
        line_manager_ids: [2],
        clients: ["Zeta", "Beta"],
        status: "pending",
      }),
      makeWindowRow({
        id: 102,
        user_id: 3,
        user_name: "Peer LM",
        is_line_manager: true,
        line_manager_ids: [3],
        clients: ["Gamma"],
        status: "approved",
      }),
      makeWindowRow({
        id: 103,
        user_id: 11,
        is_line_manager: false,
        line_manager_ids: [99],
        clients: ["Other"],
      }),
      makeWindowRow({
        id: 104,
        user_id: 12,
        is_line_manager: false,
        line_manager_ids: [2],
        status: "rejected",
      }),
      makeWindowRow({
        id: 105,
        user_id: 13,
        is_line_manager: false,
        line_manager_ids: [2],
        start_date: "2026-12-20",
        end_date: "2026-12-21",
      }),
    ];

    const result = computeRequestOverlaps(
      { id: 100, user: 2, start_date: "2026-12-10", end_date: "2026-12-14" },
      windowRows,
      ["Acme"]
    );
    expect(result.teamOverlaps.map((r) => r.id)).toEqual([101]);
    expect(result.peerLmOverlaps.map((r) => r.id)).toEqual([102]);
    expect(result.affectedClients).toEqual(["Acme", "Beta", "Zeta"]);
  });

  it("formats dates and leave type labels", () => {
    expect(formatShortDateRange("2026-12-15", "2026-12-15")).toBe("15/12/2026");
    expect(formatShortDateRange("2026-12-15", "2026-12-18")).toBe("15/12/2026 – 18/12/2026");
    expect(formatLeaveTypeLabel("vacation")).toBe("Annual leave");
    expect(formatLeaveTypeLabel("sick")).toBe("Sick leave");
    expect(formatLeaveTypeLabel("recovery_holiday")).toBe("Recovery holiday");
    expect(formatLeaveTypeLabel("special_leave")).toBe("special leave");
  });

  it("neutralizes formula-injection prefixes via csvCell in both CSV builders", () => {
    const lmMap = new Map<number, PmLineManagerSummary>([
      [2, makeLm({ name: "=cmd|' /C calc'!A0" })],
    ]);
    const pendingReq = {
      id: 7,
      user: 2,
      user_full_name: "=cmd|' /C calc'!A0",
      team_name: "+1+1",
      request_type: "vacation",
      start_date: "2026-12-15",
      end_date: "2026-12-16",
      days_requested: 2,
      status: "pending",
      submitted_at: "2026-12-13T10:00:00Z",
      created_at: "2026-12-13T10:00:00Z",
    } as LeaveRequest;

    const pendingCsv = buildPendingDecisionsCsv([pendingReq], lmMap, "2026-12-15");
    expect(pendingCsv).toContain("'=cmd|' /C calc'!A0");
    expect(pendingCsv).toContain(",'+1+1,");

    const availCsv = buildTeamAvailabilityCsv([
      {
        groupLabel: "-1+2",
        row: makeWindowRow({ user_name: "@SUM(A1:A2)", team_name: "=1,2" }),
        bucketLabel: "Away now",
      },
    ]);
    expect(availCsv).toContain("'-1+2,");
    expect(availCsv).toContain(",'@SUM(A1:A2),");
    expect(availCsv).toContain('"\'=1,2"');
  });

  it("adds on-leave and balance columns to the paired Line Manager export", () => {
    const csv = buildLineManagersCsv([makeLm({ on_leave_today: true })]);
    expect(csv.split("\r\n")[1]).toContain(",Yes,15,22");
    const empty = buildLineManagersCsv([makeLm({ on_leave_today: false, balance: null })]);
    expect(empty.split("\r\n")[1]).toContain(",No,Unavailable,Unavailable");
  });

  it("exports a decision reason only when the PM may see it", () => {
    const base = {
      id: 1,
      user: 2,
      request_type: "vacation",
      start_date: "2026-12-15",
      end_date: "2026-12-16",
      days_requested: 2,
      status: "pending",
      reason: "Family trip",
    } as LeaveRequest;
    expect(buildPendingDecisionsCsv([base], new Map(), "2026-12-15")).toContain(",Family trip,");
    const sick = buildPendingDecisionsCsv(
      [{ ...base, request_type: "sick" }],
      new Map(),
      "2026-12-15"
    );
    expect(sick).toContain(",Not shown,");
    expect(sick).not.toContain("Family trip");
    const past = buildPendingDecisionsCsv(
      [{ ...base, end_date: "2026-12-14" }],
      new Map(),
      "2026-12-15"
    );
    expect(past).toContain(",Not shown,");
  });

  it("names every Line Manager and the date range in availability exports", () => {
    const csv = buildTeamAvailabilityCsv(
      [
        {
          groupLabel: "Acme",
          row: makeWindowRow({ line_manager_ids: [2, 3] }),
          bucketLabel: "Away now",
        },
      ],
      {
        lineManagerNamesById: new Map([
          [2, "Bledi Kola"],
          [3, "Arta Lekaj"],
        ]),
        from: "2026-12-15",
        to: "2026-12-28",
      }
    );
    expect(csv.split("\r\n")[0]).toContain("Line Manager,Date range");
    expect(csv).toContain("Bledi Kola; Arta Lekaj");
    expect(csv).toContain("2026-12-15 to 2026-12-28");
  });

  it("exports team vacations with total days, balances and Unavailable fallbacks", () => {
    const csv = buildTeamVacationsCsv(
      [
        makeWindowRow({
          id: 1,
          user_id: 2,
          user_name: "=Bledi Kola",
          days_counted: null,
          clients: ["Acme", "Beta"],
        }),
        makeWindowRow({ id: 2, user_id: 10 }),
      ],
      {
        monthLabel: "December 2026",
        lineManagerId: 2,
        balanceFor: (userId) =>
          userId === 10 ? { remaining: 5, allowance: 20, carry_over: 2 } : null,
      }
    );
    expect(csv.split("\r\n")[0]).toContain(
      "Month,Person,Role,Team,Clients,Start,End,Days in month,Total days,Leave type,Status,Balance left,Balance total"
    );
    expect(csv).toContain("December 2026,'=Bledi Kola,Line Manager,Alpha,Acme; Beta");
    expect(csv).toContain(",Unavailable,Annual leave,Approved,Unavailable,Unavailable");
    expect(csv).toContain(
      "December 2026,Ana Hoxha,Employee,Alpha,Acme,2026-12-10,2026-12-12,3,3,Annual leave,Approved,5,22"
    );
  });
});

describe("triggerCsvDownload", () => {
  it("starts the file with a UTF-8 mark so Excel reads ë and ç", async () => {
    let saved: Blob | undefined;
    const create = vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      saved = blob as Blob;
      return "blob:csv";
    });
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    triggerCsvDownload("names.csv", "Përparim Çela");
    const bytes = new Uint8Array(await saved!.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    [create, revoke, click].forEach((spy) => spy.mockRestore());
  });
});
