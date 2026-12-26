import { beforeEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { usePinnedTabs } from "./usePinnedTabs";
import { useVisibleNavItems, type NavItem } from "./useVisibleNavItems";

type Roles = {
  admin?: boolean;
  hr?: boolean;
  tl?: boolean;
  emp?: boolean;
  su?: boolean;
  hbpr?: boolean;
  pm?: boolean;
};

/** The real sidebar visibility for a role set, so defaults are tested on what a user sees. */
const visibleFor = (r: Roles): NavItem[] =>
  renderHook(() =>
    useVisibleNavItems(
      !!r.admin,
      !!r.hr,
      !!r.tl,
      !!r.emp,
      !!r.su,
      false,
      false,
      !!r.hbpr,
      undefined,
      false,
      !!r.pm
    )
  ).result.current;

const item = (path: string, label: string) => ({ path, label }) as unknown as NavItem;
const items = [
  item("/dashboard", "Dashboard"),
  item("/overtime", "Overtime"),
  item("/standby", "Standby"),
  item("/leave-management", "Leave"),
  item("/calendar", "Calendar"),
];

describe("usePinnedTabs", () => {
  beforeEach(() => localStorage.clear());

  it("defaults to the first four daily pages and is not customised", () => {
    const { result } = renderHook(() => usePinnedTabs(7, items));
    expect(result.current.pinnedPaths).toEqual([
      "/dashboard",
      "/overtime",
      "/standby",
      "/leave-management",
    ]);
    expect(result.current.customized).toBe(false);
  });

  it("saves a choice per user and keeps it across renders", () => {
    const { result } = renderHook(() => usePinnedTabs(7, items));
    act(() => result.current.setPinned(["/dashboard", "/calendar", "/overtime"]));
    expect(result.current.pinnedPaths).toEqual(["/dashboard", "/calendar", "/overtime"]);
    expect(result.current.customized).toBe(true);

    const again = renderHook(() => usePinnedTabs(7, items));
    expect(again.result.current.pinnedPaths).toEqual(["/dashboard", "/calendar", "/overtime"]);
    const other = renderHook(() => usePinnedTabs(8, items));
    expect(other.result.current.customized).toBe(false);
  });

  it("drops pages the sidebar no longer shows and falls back below three", () => {
    localStorage.setItem("pinned_tabs:7", JSON.stringify(["/dashboard", "/gone", "/also-gone"]));
    const { result } = renderHook(() => usePinnedTabs(7, items));
    expect(result.current.pinnedPaths).toEqual([
      "/dashboard",
      "/overtime",
      "/standby",
      "/leave-management",
    ]);
  });

  it("caps a saved list at four and ignores corrupt storage", () => {
    localStorage.setItem(
      "pinned_tabs:7",
      JSON.stringify(["/dashboard", "/overtime", "/standby", "/leave-management", "/calendar"])
    );
    expect(renderHook(() => usePinnedTabs(7, items)).result.current.pinnedPaths).toHaveLength(4);
    localStorage.setItem("pinned_tabs:7", "{not json");
    expect(renderHook(() => usePinnedTabs(7, items)).result.current.customized).toBe(false);
  });

  it("reset returns to the defaults", () => {
    const { result } = renderHook(() => usePinnedTabs(7, items));
    act(() => result.current.setPinned(["/dashboard", "/calendar", "/overtime"]));
    act(() => result.current.reset());
    expect(result.current.customized).toBe(false);
    expect(localStorage.getItem("pinned_tabs:7")).toBeNull();
  });

  it("keeps the default bar for every role except a Project Manager unchanged", () => {
    const defaultsFor = (r: Roles) => {
      const items = visibleFor(r);
      return renderHook(() => usePinnedTabs(7, items)).result.current.pinnedPaths;
    };

    expect(defaultsFor({ emp: true })).toEqual([
      "/dashboard",
      "/overtime",
      "/standby",
      "/leave-management",
    ]);
    expect(defaultsFor({ tl: true, emp: true })).toEqual([
      "/dashboard",
      "/team/approvals",
      "/overtime",
      "/standby",
    ]);
    expect(defaultsFor({ hr: true, emp: true })).toEqual([
      "/dashboard",
      "/overtime",
      "/standby",
      "/leave-management",
    ]);
    expect(defaultsFor({ hbpr: true })).toEqual([]);
    expect(defaultsFor({ su: true })).toEqual([
      "/dashboard",
      "/team/approvals",
      "/overtime",
      "/standby",
    ]);
  });

  it("pins Dashboard, Line Managers, Overtime and Standby for a Project Manager", () => {
    const pm = visibleFor({ pm: true, emp: true });
    const { result } = renderHook(() => usePinnedTabs(7, pm));

    expect(result.current.pinnedPaths).toEqual([
      "/dashboard",
      "/pm/line-managers",
      "/overtime",
      "/standby",
    ]);
  });
});
