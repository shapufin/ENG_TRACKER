import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useUserColumns } from "./useUserColumns";
import type { UserProfile } from "@/types";

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => vi.fn() };
});

const profile = (overrides: Partial<UserProfile> = {}) =>
  ({
    id: 1,
    user: {
      id: 7,
      username: "alice",
      email: "alice@example.com",
    },
    team: null,
    teams: [],
    albanian_tl: null,
    italian_tl: null,
    is_hr_user: false,
    is_italian_tl_role: false,
    is_albanian_tl_role: false,
    phone: "",
    hire_date: null,
    groups: [],
    created_at: "",
    updated_at: "",
    ...overrides,
  }) as UserProfile;

describe("useUserColumns", () => {
  it("renders the combined TL role without changing column construction", () => {
    const { result } = renderHook(() =>
      useUserColumns(vi.fn(), vi.fn(), vi.fn(), {
        crActive: true,
      })
    );
    const column = result.current.find((item) => item.id === "tl_role");
    const cell = column?.cell as (context: { row: { original: UserProfile } }) => React.ReactNode;

    render(
      <>
        {cell({
          row: { original: profile({ is_italian_tl_role: true, is_albanian_tl_role: true }) },
        })}
      </>
    );

    expect(screen.getByText("IT")).toBeInTheDocument();
    expect(screen.getByText("AL")).toBeInTheDocument();
  });

  it("renders the employee code, or a dash when none is set", () => {
    const { result } = renderHook(() => useUserColumns(vi.fn(), vi.fn(), vi.fn()));
    const column = result.current.find((item) => item.id === "code");
    const cell = column?.cell as (context: { row: { original: UserProfile } }) => React.ReactNode;

    const { unmount } = render(<>{cell({ row: { original: profile({ code: "EMP-1" }) } })}</>);
    expect(screen.getByText("EMP-1")).toBeInTheDocument();
    unmount();

    render(<>{cell({ row: { original: profile({ code: null }) } })}</>);
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("renders an HBPR badge alongside the TL role badges", () => {
    const { result } = renderHook(() => useUserColumns(vi.fn(), vi.fn(), vi.fn()));
    const column = result.current.find((item) => item.id === "tl_role");
    const cell = column?.cell as (context: { row: { original: UserProfile } }) => React.ReactNode;

    const hbprOnly = profile({
      user: { id: 8, username: "elda", email: "", roles: ["hbpr"] } as never,
    });
    const { unmount } = render(<>{cell({ row: { original: hbprOnly } })}</>);
    expect(screen.getByText("HBPR")).toBeInTheDocument();
    unmount();

    const multiRole = profile({
      is_albanian_tl_role: true,
      user: { id: 9, username: "mix", email: "", roles: ["albanian_tl", "hbpr"] } as never,
    });
    render(<>{cell({ row: { original: multiRole } })}</>);
    expect(screen.getByText("Line Manager")).toBeInTheDocument();
    expect(screen.getByText("HBPR")).toBeInTheDocument();
  });

  it("renders CR scope teams from the latest access map", () => {
    const { result } = renderHook(() =>
      useUserColumns(vi.fn(), vi.fn(), vi.fn(), {
        crActive: true,
        crAccessByUserId: new Map([
          [7, { team_scopes: [{ id: 3, team_name: "Team A" }] } as never],
        ]),
      })
    );
    const column = result.current.find((item) => item.id === "cr_teams");
    const cell = column?.cell as (context: { row: { original: UserProfile } }) => React.ReactNode;

    render(<>{cell({ row: { original: profile() } })}</>);

    expect(screen.getByText("Team A")).toBeInTheDocument();
  });

  it("renders Tech badges from techs_detail", () => {
    const { result } = renderHook(() => useUserColumns(vi.fn(), vi.fn(), vi.fn()));
    const column = result.current.find((item) => item.id === "techs");
    const cell = column?.cell as (context: { row: { original: UserProfile } }) => React.ReactNode;

    render(
      <>
        {cell({
          row: {
            original: profile({
              techs: [1, 2],
              techs_detail: [
                { id: 1, name: "Infrastructure", code: "INFRA", level: null },
                { id: 2, name: "Database", code: "DB", level: null },
              ],
            }),
          },
        })}
      </>
    );

    expect(screen.getByText("Infrastructure")).toBeInTheDocument();
    expect(screen.getByText("Database")).toBeInTheDocument();
  });

  it("renders the held level code alongside the Tech name", () => {
    const { result } = renderHook(() => useUserColumns(vi.fn(), vi.fn(), vi.fn()));
    const column = result.current.find((item) => item.id === "techs");
    const cell = column?.cell as (context: { row: { original: UserProfile } }) => React.ReactNode;

    render(
      <>
        {cell({
          row: {
            original: profile({
              techs: [1],
              techs_detail: [
                {
                  id: 1,
                  name: "Infrastructure",
                  code: "INFRA",
                  level: { id: 5, name: "Level 3", code: "L3", rank: 3 },
                },
              ],
            }),
          },
        })}
      </>
    );

    expect(screen.getByText("Infrastructure")).toBeInTheDocument();
    expect(screen.getByText("L3")).toBeInTheDocument();
  });

  it("renders em-dash when user has no Tech assignments", () => {
    const { result } = renderHook(() => useUserColumns(vi.fn(), vi.fn(), vi.fn()));
    const column = result.current.find((item) => item.id === "techs");
    const cell = column?.cell as (context: { row: { original: UserProfile } }) => React.ReactNode;

    render(<>{cell({ row: { original: profile({ techs: [], techs_detail: [] }) } })}</>);

    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("renders the username as an initials avatar with the email underneath", () => {
    const { result } = renderHook(() => useUserColumns(vi.fn(), vi.fn(), vi.fn()));
    const column = result.current.find((item) => item.id === "username");
    const cell = column?.cell as (context: { row: { original: UserProfile } }) => React.ReactNode;

    render(<>{cell({ row: { original: profile() } })}</>);

    expect(screen.getByText("alice")).toBeInTheDocument();
    expect(screen.getByText("AL")).toBeInTheDocument();
    expect(screen.getAllByText("alice@example.com").length).toBeGreaterThan(0);
  });

  it("paints TL role badges with tone tokens, never raw palette classes", () => {
    const { result } = renderHook(() => useUserColumns(vi.fn(), vi.fn(), vi.fn()));
    const column = result.current.find((item) => item.id === "tl_role");
    const cell = column?.cell as (context: { row: { original: UserProfile } }) => React.ReactNode;

    render(
      <>
        {cell({
          row: { original: profile({ is_italian_tl_role: true, is_albanian_tl_role: false }) },
        })}
      </>
    );
    expect(screen.getByText("Manager")).toHaveClass("bg-tone-info-surface");
    expect(screen.getByText("Manager").className).not.toMatch(/blue-|emerald-|violet-/);
  });

  describe("Grant CR access row action", () => {
    const renderActions = (options: Parameters<typeof useUserColumns>[3]) => {
      const { result } = renderHook(() => useUserColumns(vi.fn(), vi.fn(), vi.fn(), options));
      const column = result.current.find((item) => item.id === "actions");
      const cell = column?.cell as (context: { row: { original: UserProfile } }) => React.ReactNode;
      render(<>{cell({ row: { original: profile() } })}</>);
    };

    it("opens the grant dialog in place instead of navigating", () => {
      const onGrantCR = vi.fn();
      renderActions({ crActive: true, onGrantCR });

      fireEvent.click(screen.getByRole("button", { name: "Grant Control Room access to alice" }));

      expect(onGrantCR).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    });

    it("is hidden when the user already has a CR record", () => {
      const record = { id: 3, user: 7, is_active: false, team_scopes: [] };
      renderActions({
        crActive: true,
        onGrantCR: vi.fn(),
        crAccessByUserId: new Map([[7, record]]) as never,
      });

      expect(screen.queryByRole("button", { name: /Grant Control Room access/ })).toBeNull();
    });
  });
});
