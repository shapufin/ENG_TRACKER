import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useTeamColumns } from "./hooks/useTeamColumns";
import {
  TEAM_OVERTIME_CARD,
  TEAM_OVERTIME_DAY_CARD,
  TEAM_STANDBY_CARD,
  TEAM_STANDBY_ROTATION_CARD,
  TEAM_LEAVE_CARD,
  TEAM_LEAVE_RANGE_CARD,
} from "./TeamManagementPage";

const noopMut = { mutate: vi.fn(), isPending: false };

const hookArgs = () =>
  [
    vi.fn(),
    vi.fn(),
    noopMut,
    noopMut,
    noopMut,
    noopMut,
    noopMut,
    noopMut,
  ] as const;

const columnIdsOf = (columns: { id?: string }[]) =>
  new Set(
    columns
      .map((col) => col.id)
      .filter((id): id is string => Boolean(id))
  );

type CardSpec = {
  title: string;
  hero?: string;
  status?: string;
  meta?: string[];
};

const cardIdsOf = (card: CardSpec) =>
  [card.title, card.hero, card.status, ...(card.meta ?? [])].filter(
    (id): id is string => Boolean(id)
  );

const expectCardColumnIds = (
  columnIds: Set<string>,
  card: CardSpec,
  name: string,
  kind: string
) => {
  for (const id of cardIdsOf(card)) {
    expect(columnIds.has(id), `${name} id "${id}" is not a ${kind} column`).toBe(
      true
    );
  }
};

describe("TeamManagementPage mobile card specs", () => {
  it("every overtime card id is a real column id for its grouping mode", () => {
    const cases = [
      { name: "entry card", card: TEAM_OVERTIME_CARD, isRangeMode: false },
      { name: "day card", card: TEAM_OVERTIME_DAY_CARD, isRangeMode: true },
    ];
    for (const { name, card, isRangeMode } of cases) {
      const { result } = renderHook(() => useTeamColumns(...hookArgs(), isRangeMode));
      const columnIds = columnIdsOf(result.current.getOvertimeColumns);
      expectCardColumnIds(columnIds, card, name, "overtime");
    }
  });

  it("every standby card id is a real column id for its grouping mode", () => {
    const cases = [
      { name: "shift card", card: TEAM_STANDBY_CARD, isRangeMode: false },
      { name: "rotation card", card: TEAM_STANDBY_ROTATION_CARD, isRangeMode: true },
    ];
    for (const { name, card, isRangeMode } of cases) {
      const { result } = renderHook(() => useTeamColumns(...hookArgs(), isRangeMode));
      const columnIds = columnIdsOf(result.current.getStandbyColumns);
      expectCardColumnIds(columnIds, card, name, "standby");
    }
  });

  it("every leave card id is a real column id for its grouping mode", () => {
    const cases = [
      { name: "request card", card: TEAM_LEAVE_CARD, isRangeMode: false },
      { name: "range card", card: TEAM_LEAVE_RANGE_CARD, isRangeMode: true },
    ];
    for (const { name, card, isRangeMode } of cases) {
      const { result } = renderHook(() => useTeamColumns(...hookArgs(), isRangeMode));
      const columnIds = columnIdsOf(result.current.getLeaveColumns);
      expectCardColumnIds(columnIds, card, name, "leave");
    }
  });
});
