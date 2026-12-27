import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tlScorecardService } from "../../services/tlScorecardService";
import { SquadSchedule } from "./SquadSchedule";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const show = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SquadSchedule />
    </QueryClientProvider>
  );
};

const confirmRemoval = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Remove schedule" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
};

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(tlScorecardService, "listMeetingPlans").mockResolvedValue({
    data: [
      {
        id: 8,
        meeting_type: "team_meeting",
        cadence_display: "Weekly",
        status: "due",
        next_due_on: "2026-12-14",
      },
    ],
  } as never);
});

describe("SquadSchedule", () => {
  it("removes the schedule after a confirmation", async () => {
    const remove = vi.spyOn(tlScorecardService, "removeMeetingPlan").mockResolvedValue({} as never);
    show();
    await confirmRemoval();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(remove.mock.calls[0]?.[0]).toBe(8);
  });

  it("keeps the confirmation open when the removal fails", async () => {
    vi.spyOn(tlScorecardService, "removeMeetingPlan").mockRejectedValue(new Error("offline"));
    show();
    await confirmRemoval();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
