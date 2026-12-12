import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ProgressionMember } from "../services/skillsService";
import { ProgressionMemberDialog } from "./ProgressionMemberDialog";

vi.mock("../hooks/useSkillsQueries", () => ({
  useSkillLevelLabels: () => ({ data: undefined }),
}));

const member: ProgressionMember = {
  user_id: 7,
  name: "cara",
  username: "cara",
  full_name: "Cara Vance",
  code: "EMP-0007",
  first_rating_date: "2026-03-02",
  gains: 0,
  drops: 0,
  certified: 1,
  monthly_average: [],
  skills: [],
  events: [],
  baseline_skills: [],
};

const renderDialog = (overrides: Partial<ProgressionMember> = {}, onOpenChange = vi.fn()) =>
  render(
    <ProgressionMemberDialog
      member={{ ...member, ...overrides }}
      year={2026}
      open
      onOpenChange={onOpenChange}
    />
  );

describe("ProgressionMemberDialog", () => {
  it("shows the three KPI tiles for the year", () => {
    renderDialog({ gains: 2, drops: 1, certified: 3 });
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Gained (2026)")).toBeInTheDocument();
    expect(within(dialog).getByText("+2")).toBeInTheDocument();
    expect(within(dialog).getByText("Dropped")).toBeInTheDocument();
    expect(within(dialog).getByText("Certified (2026)")).toBeInTheDocument();
    expect(within(dialog).getByText("3")).toBeInTheDocument();
  });

  it("states the empty history and empty baseline plainly", () => {
    renderDialog({ first_rating_date: null });
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("No changes recorded in 2026.")).toBeInTheDocument();
    expect(within(dialog).getByText("No baseline skills recorded.")).toBeInTheDocument();
    expect(
      within(dialog).getByText("No baseline snapshot yet", { exact: false })
    ).toBeInTheDocument();
  });

  it("counts changes with the singular and plural forms", () => {
    renderDialog({
      events: [
        {
          skill_id: 1,
          name: "SQL",
          category: "Data",
          date: "2026-04-01",
          old_level: null,
          new_level: 2,
          kind: "added",
        },
      ],
    });
    expect(screen.getByText("1 change")).toBeInTheDocument();
  });

  it("closes through the footer button", () => {
    const onOpenChange = vi.fn();
    renderDialog({}, onOpenChange);
    fireEvent.click(screen.getByText("Close", { selector: "button" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("is read-only and says where it is synced from", () => {
    renderDialog();
    expect(screen.getByText("Read-only · synced from Skills Matrix")).toBeInTheDocument();
  });
});
