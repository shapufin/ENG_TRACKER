import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SkillProgressionTimeline } from "./SkillProgressionTimeline";
import type {
  PersonalProgressionPoint,
  PersonalProgressionSummary,
} from "../services/skillsService";

const { useProgression, refetch, useAuth } = vi.hoisted(() => ({
  useProgression: vi.fn(),
  refetch: vi.fn(),
  useAuth: vi.fn(),
}));

vi.mock("@/context/AuthContext", () => ({ useAuth }));
vi.mock("../hooks/useSkillsQueries", () => ({
  usePersonalProgression: useProgression,
  useSkillLevelLabels: () => ({ data: { level_3_label: "Independent" } }),
}));
vi.mock("@/components/ui/select", () => ({
  Select: ({
    children,
    value,
    onValueChange,
  }: {
    children: React.ReactNode;
    value: string;
    onValueChange: (value: string) => void;
  }) => (
    <select
      aria-label="Timeline window"
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
    >
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => children,
  SelectItem: ({ children, value }: { children: React.ReactNode; value: string }) => (
    <option value={value}>{children}</option>
  ),
}));

function point(
  month: number,
  overrides: Partial<PersonalProgressionPoint>
): PersonalProgressionPoint {
  return {
    month: `2026-0${month}-01`,
    exclusive_endpoint: `2026-0${month + 1}-01T00:00:00+01:00`,
    is_complete: true,
    is_to_date: false,
    observed_level: null,
    observed_at: null,
    state: "unknown",
    carried: false,
    ...overrides,
  };
}

const observation = "2026-02-01T00:00:00+01:00";
const data: PersonalProgressionSummary = {
  user: { id: 2, username: "alice", full_name: "Alice Liddell" },
  skill: { id: 10, name: "Python", category_name: "Backend", is_active: true },
  as_of_date: "2026-05-15",
  as_of_timestamp: "2026-05-15T13:00:00+02:00",
  months_count: 6,
  current_level: 3,
  anchor: null,
  events: [],
  points: [
    point(1, {}),
    point(2, { observed_level: 3, observed_at: observation, state: "observed" }),
    point(3, { observed_level: 3, observed_at: observation, state: "carried", carried: true }),
    point(4, { observed_at: "2026-04-05T13:00:00+02:00", state: "removed" }),
    point(5, {
      observed_level: 3,
      observed_at: "2026-05-05T13:00:00+02:00",
      is_complete: false,
      is_to_date: true,
      state: "observed",
    }),
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  useAuth.mockReturnValue({ user: { id: 2 } });
  useProgression.mockReturnValue({ data, isLoading: false, error: null, refetch });
});

describe("SkillProgressionTimeline", () => {
  it("shows self, configured levels, both gaps, the original carry date and the current point", () => {
    render(<SkillProgressionTimeline skillId={10} />);

    expect(screen.getByRole("heading", { name: "Python" })).toBeInTheDocument();
    expect(screen.getByText(/Your timeline/)).toBeInTheDocument();
    expect(screen.getByText("Current level").parentElement).toHaveTextContent("Independent");
    const months = within(screen.getByRole("list", { name: "Monthly progression" }));
    expect(months.getByText("No recorded rating")).toBeInTheDocument();
    expect(months.getByText(/Rating removed/)).toBeInTheDocument();
    expect(months.getByText("Carried from")).toHaveTextContent("Carried from Feb 1, 2026");
    expect(months.getByText("To date")).toBeInTheDocument();
    expect(months.getAllByText(/Independent/)).toHaveLength(3);
  });

  it("labels another subject and reloads the selected window", () => {
    useAuth.mockReturnValue({ user: { id: 9 } });
    render(<SkillProgressionTimeline skillId={10} userId={2} />);
    expect(screen.getByText(/Alice Liddell/)).toBeInTheDocument();
    expect(useProgression).toHaveBeenLastCalledWith(10, 2, 6);
    fireEvent.change(screen.getByRole("combobox", { name: "Timeline window" }), {
      target: { value: "12" },
    });
    expect(useProgression).toHaveBeenLastCalledWith(10, 2, 12);
  });

  it("announces a replacement and breaks the chart line at that month", () => {
    const { rerender } = render(<SkillProgressionTimeline skillId={10} />);
    const chartMonth = (label: string) =>
      screen.getByText(label, { selector: 'div[aria-hidden="true"] span' }).parentElement;
    expect(chartMonth("Feb")?.querySelector(".right-0")).toBeInTheDocument();
    expect(chartMonth("Mar")?.querySelector(".left-0")).toBeInTheDocument();

    const march = {
      observed_level: 4,
      observed_at: "2026-03-05T13:00:00+01:00",
      state: "observed" as const,
    };
    const replacement: PersonalProgressionSummary = {
      ...data,
      points: [data.points[1], point(3, march)],
      events: [
        {
          id: 2,
          old_level: null,
          new_level: 4,
          kind: "added",
          source: "self",
          changed_by_name: "alice",
          changed_at: march.observed_at,
          business_date: "2026-03-05",
        },
        {
          id: 1,
          old_level: 3,
          new_level: null,
          kind: "removed",
          source: "self",
          changed_by_name: "alice",
          changed_at: "2026-03-04T13:00:00+01:00",
          business_date: "2026-03-04",
        },
      ],
    };
    useProgression.mockReturnValue({ data: replacement, isLoading: false, error: null, refetch });
    rerender(<SkillProgressionTimeline skillId={10} />);

    const months = within(screen.getByRole("list", { name: "Monthly progression" }));
    const marchCard = months.getAllByRole("listitem")[1];
    expect(marchCard).toHaveTextContent("Mar 2026");
    expect(marchCard).toHaveTextContent("Replaced a removed rating");
    expect(chartMonth("Feb")?.querySelector(".right-0")).toBeNull();
    expect(chartMonth("Mar")?.querySelector(".left-0")).toBeNull();
  });

  it.each([
    ["removed", "Rating removed"],
    ["unknown", "No recorded rating"],
  ] as const)("labels a null current level when the latest point is %s", (state, label) => {
    useProgression.mockReturnValue({
      data: { ...data, current_level: null, points: [point(5, { state })] },
      isLoading: false,
      error: null,
      refetch,
    });
    render(<SkillProgressionTimeline skillId={10} />);

    expect(screen.getByText("Current level").parentElement).toHaveTextContent(
      `Current level ${label}`
    );
  });

  it("shows loading while waiting for a timeline", () => {
    useProgression.mockReturnValue({ data: undefined, isLoading: true, error: null, refetch });
    render(<SkillProgressionTimeline skillId={10} />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading timeline");
  });

  it("hides cached data after a scope error and lets the user retry", () => {
    useProgression.mockReturnValue({
      data,
      isLoading: false,
      error: { response: { status: 404 } },
      refetch,
    });
    render(<SkillProgressionTimeline skillId={10} />);
    expect(screen.getByText("Failed to load timeline")).toBeInTheDocument();
    expect(screen.queryByText("Python")).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Monthly progression" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledOnce();
  });
});
