import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ActionItemsState } from "../../hooks/useActionItems";
import type { ActionItem } from "../../types/meetings";
import { TaskReview } from "./TaskReview";

const item = {
  id: 3,
  review: { outcome: "pending", reason: "" },
  history: [{ date: "2026-12-01", outcome: "still_open", reason: "Waiting for the supplier" }],
} as ActionItem;

const actions = () =>
  ({ review: vi.fn(), draftReview: vi.fn() }) as unknown as ActionItemsState["rowActions"];

describe("TaskReview", () => {
  it("shows what was found before and records the choice", () => {
    const spies = actions();
    render(<TaskReview item={item} number={1} actions={spies} readOnly={false} />);
    expect(screen.getByText("01/12/2026: Still open. Waiting for the supplier")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dropped" }));
    expect(spies.review).toHaveBeenCalledWith(3, "dropped", "");
  });

  it("asks why before an unfinished task is saved", () => {
    const spies = actions();
    const draft = { outcome: "still_open" as const, reason: "" };
    const { rerender } = render(
      <TaskReview item={item} number={1} draft={draft} actions={spies} readOnly={false} />
    );
    const save = () => screen.getByRole("button", { name: "Save reason" }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Why is task 1 not done?"), {
      target: { value: "Late delivery" },
    });
    expect(spies.draftReview).toHaveBeenCalledWith(3, {
      outcome: "still_open",
      reason: "Late delivery",
    });
    rerender(
      <TaskReview
        item={item}
        number={1}
        draft={{ ...draft, reason: "Late delivery" }}
        actions={spies}
        readOnly={false}
      />
    );
    fireEvent.click(save());
    expect(spies.review).toHaveBeenCalledWith(3, "still_open", "Late delivery");
  });
});
