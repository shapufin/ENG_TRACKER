import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { userService } from "@/services/userService";
import { useMemberIdentity } from "./useMemberIdentity";

let user: Record<string, unknown>;
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user }) }));
vi.mock("@/services/userService", () => ({
  userService: { getMyTeamMembers: vi.fn(), getUser: vi.fn() },
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[{ pathname: "/", state: { memberName: "Passed Name" } }]}>
      {children}
    </MemoryRouter>
  </QueryClientProvider>
);

describe("useMemberIdentity", () => {
  beforeEach(() => vi.clearAllMocks());

  it("gives a Project Manager the passed name without asking for a squad they do not have", () => {
    user = { id: 1, roles: ["project_manager"] };
    const { result } = renderHook(() => useMemberIdentity(9), { wrapper });
    expect(result.current.name).toBe("Passed Name");
    expect(userService.getMyTeamMembers).not.toHaveBeenCalled();
  });

  it("still names a leader's member from the squad", async () => {
    user = { id: 1, roles: ["albanian_tl"] };
    vi.mocked(userService.getMyTeamMembers).mockResolvedValue([
      { user: { id: 9, first_name: "Real", last_name: "Name", username: "r" }, clients: [] },
    ] as never);
    const { result } = renderHook(() => useMemberIdentity(9), { wrapper });
    await waitFor(() => expect(result.current.name).toBe("Real Name"));
  });
});
