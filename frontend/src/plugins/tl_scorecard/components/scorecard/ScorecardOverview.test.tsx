import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect } from "vitest";
import { ScorecardOverview } from "./ScorecardOverview";
import type {
  ApprovalEngagementScore,
  EngagementTrendPoint,
  Scorecard,
} from "../../types/tlScorecard";

const BASE_SCORECARD: Scorecard = {
  month: "2026-10-01",
  team_size: 5,
  leave: {
    decided_count: 5,
    within_2_days: 5,
    pct_within_2_days: 100,
    pending_at_month_end: 0,
  },
  overtime: {
    decided_count: 3,
    within_sla: 2,
    pct_within_sla: 66.7,
    avg_turnaround_days: 1.7,
  },
  meetings: {
    one_on_one_compliance_pct: 100,
    one_on_one_compliant: 5,
    one_on_one_eligible: 5,
    tl_sync_count: 2,
    team_meetings_held: 1,
    team_meetings_with_hrbp: 1,
    team_meeting_notes_within_24h: 1,
  },
  idle: { open_count: 0, resolved_count: 0 },
  review_deliveries_ytd: 10,
  seniority: { junior: 1, mid: 2, senior: 2, unset: 0 },
  absences: { open_count: 0, breached_5_day_sla: 0 },
  pip: { active_count: 0, pending_approval_count: 0 },
  promotion: { promoted_count: 0, team_size: 5, promoted_pct: 0, target_pct: 3 },
  escalation_count: 0,
};

const renderOverview = (
  scorecard: Scorecard,
  props: {
    engagement?: ApprovalEngagementScore;
    engagementTrend?: EngagementTrendPoint[];
    survey?: React.ComponentProps<typeof ScorecardOverview>["survey"];
    surveyYear?: React.ComponentProps<typeof ScorecardOverview>["surveyYear"];
  } = {}
) => {
  return render(
    <MemoryRouter>
      <ScorecardOverview
        scorecard={scorecard}
        engagement={undefined}
        survey={undefined}
        {...props}
      />
    </MemoryRouter>
  );
};

const FULL_ENGAGEMENT: ApprovalEngagementScore = {
  engagement_score: 82,
  score_speed: 90,
  score_approval_rate: 75,
  score_responsiveness: 60,
  score_consistency: 100,
};

const SIX_MONTHS: EngagementTrendPoint[] = [
  { month: "2026-05-01", engagement_score: 70 },
  { month: "2026-06-01", engagement_score: 75 },
  { month: "2026-07-01", engagement_score: 80 },
  { month: "2026-08-01", engagement_score: 82 },
];

describe("ScorecardOverview (Overtime SLA card)", () => {
  it("renders 66.7% and '2 of 3 decided in time · average 1.7d' when decisions exist", () => {
    renderOverview(BASE_SCORECARD);
    expect(screen.getByText("Overtime decided within 2 working days")).toBeInTheDocument();
    expect(screen.getByText("66.7%")).toBeInTheDocument();
    expect(screen.getByText("2 of 3 decided in time · average 1.7d")).toBeInTheDocument();
  });

  it("renders the no-data dash and 'No decisions yet this month' when pct_within_sla is null", () => {
    const scorecard: Scorecard = {
      ...BASE_SCORECARD,
      overtime: {
        decided_count: 0,
        within_sla: 0,
        pct_within_sla: null,
        avg_turnaround_days: null,
      },
    };
    renderOverview(scorecard);
    expect(screen.getByText("Overtime decided within 2 working days")).toBeInTheDocument();
    expect(screen.getByText("No decisions yet this month")).toBeInTheDocument();
  });

  it("does not invent '0 of N in time' for a frozen month saved before the SLA keys existed", () => {
    const scorecard: Scorecard = {
      ...BASE_SCORECARD,
      overtime: { decided_count: 5, avg_turnaround_days: 2.4 },
    };
    renderOverview(scorecard);
    expect(screen.queryByText(/0 of 5 decided in time/)).not.toBeInTheDocument();
    expect(screen.getByText("5 requests submitted this month · average 2.4d")).toBeInTheDocument();
  });
});

describe("ScorecardOverview (one surface)", () => {
  it("holds the four figures and the engagement card in one surface", () => {
    renderOverview(BASE_SCORECARD);
    const surface = screen.getByTestId("approvals-surface");
    expect(surface).toHaveTextContent("Direct reports");
    expect(surface).toHaveTextContent("Approval engagement");
  });
});

describe("ScorecardOverview (seniority mix removed)", () => {
  // UserProfile.seniority_level has no writer anywhere in the product, so the
  // card always rendered 0/0/0 plus "N unset". A permanently-zero metric in
  // the leadership dashboard is worse than no metric.
  it("does not render the dead seniority mix card", () => {
    renderOverview(BASE_SCORECARD);
    expect(screen.queryByTestId("seniority-mix-card")).not.toBeInTheDocument();
    expect(screen.queryByText("Seniority mix")).not.toBeInTheDocument();
    expect(screen.queryByText("Update on Team")).not.toBeInTheDocument();
  });

  it("stops advertising a team seniority mix in the band description", () => {
    renderOverview(BASE_SCORECARD);
    expect(screen.getByText("Approvals & Engagement")).toBeInTheDocument();
    expect(screen.queryByText(/seniority mix/i)).not.toBeInTheDocument();
  });
});

describe("ScorecardOverview (approval engagement card)", () => {
  it("renders the four factor meters with their values and weights", () => {
    renderOverview(BASE_SCORECARD, { engagement: FULL_ENGAGEMENT });
    expect(screen.getByText("Approval engagement")).toBeInTheDocument();
    const meters = screen.getAllByRole("meter");
    expect(meters).toHaveLength(4);
    expect(meters.map((m) => m.getAttribute("aria-label"))).toEqual([
      "On-time decisions",
      "Approval rate",
      "Responsiveness",
      "Decision consistency",
    ]);
    expect(meters[0]).toHaveAttribute("aria-valuenow", "90");
    expect(screen.getByText("90%")).toBeInTheDocument();
    expect(screen.getByText("40%")).toBeInTheDocument();
    expect(screen.getAllByText("20%")).toHaveLength(3);
  });

  it("shows a dash and an empty fill for every factor when sub-scores are null", () => {
    renderOverview(BASE_SCORECARD, {
      engagement: {
        engagement_score: null,
        score_speed: null,
        score_approval_rate: null,
        score_responsiveness: null,
        score_consistency: null,
      },
    });
    screen.getAllByRole("meter").forEach((meter) => {
      expect(meter.parentElement?.parentElement).toHaveTextContent("—");
      expect(meter).toHaveAttribute("aria-valuenow", "0");
      expect(meter.firstElementChild).toHaveStyle({ transform: "scaleX(0)" });
    });
  });

  it("says 'Not enough history' until the trend has two points", () => {
    renderOverview(BASE_SCORECARD, {
      engagement: FULL_ENGAGEMENT,
      engagementTrend: [SIX_MONTHS[0]],
    });
    expect(screen.getByText("Not enough history")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Approval engagement, last 6 months" })).toBeNull();
  });

  it("draws the six-month trajectory when there are two or more points", () => {
    renderOverview(BASE_SCORECARD, { engagement: FULL_ENGAGEMENT, engagementTrend: SIX_MONTHS });
    expect(
      screen.getByRole("img", { name: "Approval engagement, last 6 months" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Not enough history")).not.toBeInTheDocument();
  });

  it("says the pulse survey is awaiting responses when there is no average", () => {
    renderOverview(BASE_SCORECARD, { engagement: FULL_ENGAGEMENT });
    expect(screen.getByText("Pulse survey: awaiting responses")).toBeInTheDocument();
  });

  it("shows the pulse survey average inline when responses exist", () => {
    renderOverview(BASE_SCORECARD, {
      engagement: FULL_ENGAGEMENT,
      survey: { period: "2026-10", average_score: 8.4, response_count: 3 },
    });
    expect(screen.getByText("Pulse survey: 8.4/10 · 3 responses")).toBeInTheDocument();
  });

  it("keeps the privacy-withheld state for a suppressed historical annual pulse", () => {
    renderOverview(
      { ...BASE_SCORECARD, month: "2025-01-01" },
      {
        engagement: FULL_ENGAGEMENT,
        surveyYear: { year: 2025, state: "suppressed", average_score: null, response_count: null },
      }
    );
    expect(screen.getByText(/withheld for privacy/)).toBeInTheDocument();
  });
});
