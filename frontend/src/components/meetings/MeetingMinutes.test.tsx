import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { downloadBlobResponse } from "@/lib/download";
import api from "@/lib/api";
import { exportService } from "@/services/exportService";
import type { SharedMinutes } from "@/types/meetingMinutes";
import { MeetingMinutes } from "./MeetingMinutes";
import { sharedMinutes } from "./testMinutes";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  default: { get: vi.fn() },
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn() },
}));
vi.mock("@/lib/download", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/download")>()),
  downloadBlobResponse: vi.fn(),
}));
vi.mock("@/services/exportService", () => ({ exportService: { renderPdf: vi.fn() } }));

const show = (minutes: SharedMinutes | null) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MeetingMinutes meetingId={7} minutes={minutes} text={"Old summary\nline two"} />
    </QueryClientProvider>
  );
const pdf = () => screen.getByRole("button", { name: /PDF/ });

describe("MeetingMinutes", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows an employee only done tasks and next action points", () => {
    show(
      sharedMinutes({
        tasks_only: true,
        summary: [],
        attendance: [],
        sections: [],
        action_items: [
          { text: "Renew certificate", owner: "Ana", due_date: null, status: "Closed" },
          { text: "Order laptop", owner: "Ana", due_date: null, status: "Open" },
        ],
      })
    );
    const done = screen.getByRole("list", { name: "Done" });
    const next = screen.getByRole("list", { name: "Next action points" });
    expect(within(done).getByText("Renew certificate")).toBeInTheDocument();
    expect(within(next).getByText("Order laptop")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Tasks" })).not.toBeInTheDocument();
    expect(pdf()).toBeInTheDocument();
  });

  it("says when an employee has no tasks, and when an old meeting has no text", () => {
    show(sharedMinutes({ tasks_only: true, summary: [], sections: [], action_items: [] }));
    expect(screen.getByText("No tasks were recorded.")).toBeInTheDocument();
    cleanup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MeetingMinutes meetingId={7} minutes={null} text="" />
      </QueryClientProvider>
    );
    expect(screen.getByText("No notes to show for this meeting.")).toBeInTheDocument();
  });

  it("says why a task was not done, where the server sends the reason", () => {
    show(
      sharedMinutes({
        action_items: [
          {
            text: "Order laptop",
            owner: "Ana",
            due_date: null,
            status: "Dropped",
            reason: "No budget",
          },
        ],
      })
    );
    expect(screen.getByText("Reason: No budget")).toBeInTheDocument();
  });

  it("shows the parts of the minutes", () => {
    show(
      sharedMinutes({
        attendance: [
          { name: "Ana Hoxha", role: null, status: "Absent (Leave)" },
          { name: "Hana", role: "HBPR", status: null },
        ],
      })
    );
    expect(screen.getByText("Workload pulse").nextSibling).toHaveTextContent("4/5 (5 = too much)");
    expect(screen.getByRole("heading", { name: "Workload & EPR" })).toBeInTheDocument();
    expect(screen.getByText("Too many <calls>")).toBeInTheDocument();
    const people = screen.getByRole("list", { name: "Attendance" });
    expect(within(people).getByText(/Ana Hoxha/)).toHaveTextContent("Absent (Leave)");
    expect(within(people).getByText(/Hana/)).toHaveTextContent("HBPR");
    const action = within(screen.getByRole("list", { name: "Tasks" })).getByRole("listitem");
    expect(action).toHaveTextContent(/Order laptop.*Ana Hoxha.*20\/12\/2026.*To do/);
    expect(action).not.toHaveTextContent("Flagged for you");
    expect(screen.queryByText(/Old summary/)).not.toBeInTheDocument();
  });

  it("puts its headings below the one of the page around it", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MeetingMinutes meetingId={7} minutes={sharedMinutes()} text="" headingLevel={4} />
      </QueryClientProvider>
    );
    expect(screen.getAllByRole("heading").map((heading) => heading.tagName)).toEqual(["H4", "H4"]);
  });

  it("marks what is escalated, in words", () => {
    const errors = vi.spyOn(console, "error");
    const [item] = sharedMinutes().action_items;
    show(sharedMinutes({ action_items: [{ ...item, escalate: true }] }));
    expect(screen.getByText("Flagged for you")).toBeInTheDocument();
    expect(errors).not.toHaveBeenCalled(); // a block inside a paragraph is invalid HTML
  });

  it("leaves out empty parts", () => {
    show(sharedMinutes({ summary: [], action_items: [] }));
    expect(screen.queryByRole("list", { name: "Attendance" })).not.toBeInTheDocument();
    expect(screen.queryByText("Tasks")).not.toBeInTheDocument();
  });

  it("shows the text of an old meeting, which has no PDF", () => {
    show(null);
    expect(screen.getByText(/Old summary/)).toHaveTextContent("line two");
    expect(screen.queryByRole("button", { name: /PDF/ })).not.toBeInTheDocument();
  });

  it("downloads the Word file of this meeting, without private notes", async () => {
    const data = new Blob(["x"]);
    vi.mocked(api.get).mockResolvedValue({
      data,
      headers: { "content-disposition": 'attachment; filename="minutes.docx"' },
    });
    show(sharedMinutes());
    fireEvent.click(screen.getByRole("button", { name: "Download Word" }));
    await waitFor(() => expect(downloadBlobResponse).toHaveBeenCalledWith(data, "minutes.docx"));
    expect(api.get).toHaveBeenCalledWith("/plugins/tl_scorecard/meeting-word/7/", {
      params: {},
      responseType: "blob",
    });
  });

  it("says the Word file is being made, then that it is saved", async () => {
    let finish = (_: unknown) => {};
    vi.mocked(api.get).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    show(sharedMinutes());
    fireEvent.click(screen.getByRole("button", { name: "Download Word" }));
    await waitFor(() =>
      expect(toast.loading).toHaveBeenCalledWith("Preparing the Word file…", {
        id: "minutes-word",
        description: undefined,
      })
    );
    expect(toast.success).not.toHaveBeenCalled();
    finish({ data: new Blob(["x"]), headers: {} });
    // The same id replaces the first message instead of stacking on it.
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Word file downloaded", {
        id: "minutes-word",
        description: undefined,
      })
    );
  });

  it("gives the server's reason when the Word file is refused", async () => {
    vi.mocked(api.get).mockRejectedValue({
      response: { status: 403, data: { detail: "Only the author can add private notes." } },
    });
    show(sharedMinutes());
    fireEvent.click(screen.getByRole("button", { name: "Download Word" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Word export failed", {
        id: "minutes-word",
        description: "Only the author can add private notes.",
      })
    );
  });

  it("says when the Word file failed, and an old meeting has none", async () => {
    vi.mocked(api.get).mockRejectedValue(new Error("offline"));
    show(sharedMinutes());
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /word/i })));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Word export failed", expect.anything())
    );
    cleanup();
    show(null);
    expect(screen.queryByRole("button", { name: /word/i })).not.toBeInTheDocument();
  });

  it("downloads the PDF of this meeting", async () => {
    const blob = new Blob(["x"]);
    vi.mocked(exportService.renderPdf).mockResolvedValue({ blob, filename: "minutes.pdf" });
    show(sharedMinutes());
    fireEvent.click(pdf());
    await waitFor(() => expect(downloadBlobResponse).toHaveBeenCalledWith(blob, "minutes.pdf"));
    expect(exportService.renderPdf).toHaveBeenCalledWith("tl_scorecard.meeting", { meeting: 7 });
  });

  it("says why the PDF failed and can be tried again", async () => {
    vi.mocked(exportService.renderPdf).mockRejectedValue(new Error("PDF service is busy"));
    show(sharedMinutes());
    await act(async () => void fireEvent.click(pdf()));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("PDF export failed", {
        id: "minutes-pdf",
        description: "PDF service is busy",
      })
    );
    expect(pdf()).toBeEnabled();
  });
});
