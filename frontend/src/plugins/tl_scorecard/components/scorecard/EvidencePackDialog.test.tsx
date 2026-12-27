import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EvidencePackDialog } from "./EvidencePackDialog";
import type { YearEndEvidencePack } from "../../types/tlScorecard";
import { exportService } from "@/services/exportService";
import { downloadBlobResponse } from "@/lib/download";

vi.mock("@/services/exportService", () => ({ exportService: { renderPdf: vi.fn() } }));
vi.mock("@/lib/download", () => ({ downloadBlobResponse: vi.fn() }));

const PACK: YearEndEvidencePack = {
  assignment: {
    id: 11,
    albanian_tl_name: "Enri Leader",
    hbpr_name: "Elda Partner",
    cadence: "weekly",
    effective_from: "2026-01-01",
    effective_to: null,
  },
  year: 2026,
  cadence_expected: 40,
  cadence_held: 31,
  coverage_pct: 77.5,
  meetings: [
    {
      id: 3,
      occurred_on: "2026-03-01",
      shared_summary: "Weekly governance sync.",
      action_items: "Follow up on attrition.",
      reference_url: "https://notes.example/w10",
      recorded_by_name: "Enri Leader",
    },
  ],
  epr_mid_year: {
    id: 9,
    occurred_on: "2026-06-15",
    shared_summary: "HBPR joined the mid-year review panel.",
    action_items: "",
    reference_url: "",
    recorded_by_name: "Enri Leader",
  },
  epr_year_end: null,
  employee_epr: [
    {
      user_id: 1,
      user_name: "Alice A",
      mid_year: { completed_on: "2026-06-20", hbpr_present: true },
      final_review: null,
    },
    {
      user_id: 2,
      user_name: "Bob B",
      mid_year: { completed_on: "2026-06-21", hbpr_present: false },
      final_review: null,
    },
  ],
};

const renderDialog = (load = vi.fn().mockResolvedValue(PACK)) =>
  render(
    <EvidencePackDialog open onOpenChange={vi.fn()} load={load} assignmentId={11} year={2026} />
  );

describe("EvidencePackDialog", () => {
  it("downloads the server-rendered pack for the displayed assignment and year", async () => {
    const pdf = new Blob(["pdf"]);
    vi.mocked(exportService.renderPdf).mockResolvedValueOnce({ blob: pdf, filename: "pack.pdf" });
    renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(downloadBlobResponse).toHaveBeenCalledWith(pdf, "pack.pdf"));
    expect(exportService.renderPdf).toHaveBeenCalledWith("tl_scorecard.evidence", {
      assignment: 11,
      year: 2026,
    });
  });

  it("shows the server's explanation when it refuses the download", async () => {
    vi.mocked(exportService.renderPdf).mockRejectedValueOnce(
      new Error("You cannot read this evidence pack.")
    );
    renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: "Download PDF" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You cannot read this evidence pack."
    );
  });
  it("summarises held-vs-expected cadence with coverage", async () => {
    renderDialog();
    expect(await screen.findByText("2026 year-end summary")).toBeInTheDocument();
    expect(screen.getByText("Enri Leader")).toBeInTheDocument();
    expect(screen.getByText("Elda Partner")).toBeInTheDocument();
    expect(screen.getByText("31/40")).toBeInTheDocument();
    expect(screen.getByText("77.5%")).toBeInTheDocument();
  });

  it("shows each employee's EPR meetings and whether the HBPR attended", async () => {
    renderDialog();
    expect(await screen.findByText("Employee EPR meetings")).toBeInTheDocument();
    expect(screen.getByText(/Mid-year 1\/2, Final Review 0\/2/)).toBeInTheDocument();
    expect(screen.getByText("Alice A")).toBeInTheDocument();
    expect(screen.getByText(/HBPR present · 2026-06-20/)).toBeInTheDocument();
    expect(screen.getByText(/HBPR absent · 2026-06-21/)).toBeInTheDocument();
  });

  it("keeps the line breaks of a meeting's shared summary", async () => {
    const summary = "Summary\nTopic type: Knowledge\nTopic: Deploy runbook";
    const pack = { ...PACK, meetings: [{ ...PACK.meetings[0], shared_summary: summary }] };
    renderDialog(vi.fn().mockResolvedValue(pack));
    expect(
      await screen.findByText((_, el) => el?.textContent === summary, { selector: "p" })
    ).toHaveClass("whitespace-pre-line");
  });

  it("lists the meetings and the EPR participation state", async () => {
    renderDialog();
    expect(await screen.findByText("Weekly governance sync.")).toBeInTheDocument();
    expect(screen.getByText("Follow up on attrition.")).toBeInTheDocument();
    expect(screen.getByText("HBPR joined the mid-year review panel.")).toBeInTheDocument();
    expect(screen.getByText(/year-end epr participation: not logged/i)).toBeInTheDocument();
  });

  it("marks the meeting and EPR captions up as level-3 headings", async () => {
    renderDialog();
    expect(
      await screen.findByRole("heading", { level: 3, name: /squad meetings \(1\)/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "EPR participation" })
    ).toBeInTheDocument();
  });

  it("surfaces a load failure", async () => {
    render(
      <EvidencePackDialog
        open
        onOpenChange={vi.fn()}
        assignmentId={11}
        year={2026}
        load={vi.fn().mockRejectedValue(new Error("denied"))}
      />
    );
    expect(await screen.findByText(/could not load the year-end summary/i)).toBeInTheDocument();
  });
});
