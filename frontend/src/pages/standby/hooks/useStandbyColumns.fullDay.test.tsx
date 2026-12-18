import { render, screen, fireEvent } from "@testing-library/react";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type React from "react";
import type { StandbyLog } from "@/types";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import { useStandbyColumns } from "./useStandbyColumns";

const log = (patch: Partial<StandbyLog>) =>
  ({
    id: 7,
    date: currentBusinessDateISO(),
    start_time: "18:00:00",
    end_time: "00:00:00",
    status: "pending",
    ...patch,
  }) as StandbyLog;

const renderActions = (row: StandbyLog, onFullDay: (l: StandbyLog) => void) => {
  const noop = vi.fn();
  const { result } = renderHook(() =>
    useStandbyColumns(false, false, noop, noop, noop, noop, false, false, undefined, onFullDay)
  );
  const cell = result.current.find((c) => c.id === "actions")!.cell as (
    ctx: unknown
  ) => React.ReactNode;
  render(<>{cell({ row: { original: row } })}</>);
};

describe("useStandbyColumns 24h action", () => {
  it("hands the block to onFullDay", () => {
    const onFullDay = vi.fn();
    renderActions(log({}), onFullDay);
    fireEvent.click(screen.getByRole("button", { name: "Make 24h 7" }));
    expect(onFullDay).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }));
  });

  it.each([
    ["already 24h", { start_time: "00:00:00" }],
    ["rejected", { status: "rejected" }],
    ["locked past month", { date: "2000-01-03" }],
  ])("is not offered when %s", (_name, patch) => {
    renderActions(log(patch as Partial<StandbyLog>), vi.fn());
    expect(screen.queryByRole("button", { name: "Make 24h 7" })).toBeNull();
  });
});
