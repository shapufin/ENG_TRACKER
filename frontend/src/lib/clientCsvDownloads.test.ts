import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CalendarEvent } from "@/components/calendar/types";
import { downloadTeamCSV } from "@/plugins/ticket_kpi/utils/teamCSVExport";
import type { LeaveRequest } from "@/types";
import { exportData } from "@/utils/exportUtils";
import { exportToCSV } from "./calendar-export";
import { exportLeaveRequestsToCSV } from "./export-leave-requests";
import { triggerCsvDownload } from "./pmLeaveUtils";

let blobs: Blob[] = [];
let names: string[] = [];
const revoked = vi.fn();

const bytes = (blob: Blob) =>
  new Promise<Uint8Array>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.readAsArrayBuffer(blob);
  });

beforeEach(() => {
  blobs = [];
  names = [];
  revoked.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T10:00:00Z") });
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    blobs.push(blob as Blob);
    return "blob:csv";
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(revoked);
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    names.push(this.download);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const leave = {
  user_name: "Zoë",
  request_type: "vacation",
  start_date: "2026-12-01",
  end_date: "2026-12-02",
  days_requested: 2,
  status: "approved",
} as unknown as LeaveRequest;
const event = {
  id: "1",
  title: "Zoë",
  start: "2026-12-01",
  end: "2026-12-01",
} as unknown as CalendarEvent;

describe("every CSV made in the browser", () => {
  it.each<[string, () => void, string]>([
    [
      "table data",
      () =>
        exportData([{ a: "Zoë" }], "vacations", "csv", { headers: ["A"], rowMapper: (r) => [r.a] }),
      "vacations-2026-12-28.csv",
    ],
    ["the calendar", () => exportToCSV([event], "calendar"), "calendar.csv"],
    ["leave requests", () => exportLeaveRequestsToCSV([leave]), "leave_requests_2026-12-28.csv"],
    [
      "the ticket team",
      () => downloadTeamCSV("2026-12-01", { total_tickets: 1 }),
      "team_kpi_2026-12.csv",
    ],
    [
      "the PM pages",
      () => triggerCsvDownload("availability.csv", "Name\r\nZoë"),
      "availability.csv",
    ],
  ])("%s: starts with the UTF-8 mark, has a plain name and frees its URL", async (_, run, name) => {
    run();
    expect(blobs).toHaveLength(1);
    expect([...(await bytes(blobs[0])).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(names).toEqual([name]);
    expect(revoked).toHaveBeenCalledWith("blob:csv");
  });
});
