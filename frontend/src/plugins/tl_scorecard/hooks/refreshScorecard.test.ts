import { describe, expect, it, vi } from "vitest";
import type { QueryClient } from "@tanstack/react-query";
import { refreshAfterMeeting, refreshScorecard } from "./refreshScorecard";

describe("refreshScorecard", () => {
  it("returns a promise that waits for every invalidation to settle", async () => {
    const resolvers: Array<() => void> = [];
    const invalidateQueries = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve);
        })
    );
    const client = { invalidateQueries } as unknown as QueryClient;

    let settled = false;
    const promise = refreshScorecard(client, "epr-cycles", "partnership").then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["tl-scorecard", "epr-cycles"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["tl-scorecard", "partnership"] });

    resolvers.forEach((resolve) => resolve());
    await promise;
    expect(settled).toBe(true);
  });

  it("refreshAfterMeeting awaits all four meeting-related lists", async () => {
    const invalidateQueries = vi.fn(() => Promise.resolve());
    const client = { invalidateQueries } as unknown as QueryClient;

    await refreshAfterMeeting(client);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["tl-scorecard", "records"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["tl-scorecard", "scorecard"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["tl-scorecard", "team-members"] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["tl-scorecard", "meeting-plans"] });
  });
});
