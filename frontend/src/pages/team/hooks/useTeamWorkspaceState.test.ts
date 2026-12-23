import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTeamWorkspaceState } from "./useTeamWorkspaceState";

describe("useTeamWorkspaceState", () => {
  it("keeps grouping per tab and clears selection when the tab or filters change", () => {
    const { result } = renderHook(() => useTeamWorkspaceState());

    act(() => result.current.setRowSelection({ "101": true }));
    expect(result.current.rowSelection).toEqual({ "101": true });

    act(() => result.current.handleMemberGroupModeChange("team"));

    expect(result.current.memberGroupMode).toBe("team");
    expect(result.current.rowSelection).toEqual({});

    act(() => result.current.handleActiveTabChange("standby"));

    expect(result.current.activeTab).toBe("standby");
    expect(result.current.memberGroupMode).toBe("range");
    expect(result.current.rowSelection).toEqual({});

    act(() => {
      result.current.setRowSelection({ "202": true });
      result.current.handleFilterStatusChange("pending");
    });

    expect(result.current.filterStatus).toBe("pending");
    expect(result.current.rowSelection).toEqual({});

    act(() => result.current.handleActiveTabChange("overtime"));
    expect(result.current.memberGroupMode).toBe("team");
  });
});
