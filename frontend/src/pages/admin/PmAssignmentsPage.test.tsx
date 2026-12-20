import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { PmAssignmentsPage } from "./PmAssignmentsPage";
import { pmAssignmentService } from "@/services/pmAssignmentService";
import { userService } from "@/services/userService";

vi.mock("@/services/pmAssignmentService", () => ({
  pmAssignmentService: { list: vi.fn(), create: vi.fn(), end: vi.fn(), cancel: vi.fn() },
}));
vi.mock("@/services/userService", () => ({
  userService: { getProfiles: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/error-handler", () => ({ handleApiError: vi.fn() }));
// The business clock (Europe/Tirane), never the browser's date.
const businessToday = vi.hoisted(() => ({ value: "2026-11-24" }));
vi.mock("@/lib/date-format-utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/date-format-utils")>()),
  currentBusinessDateISO: () => businessToday.value,
}));

const person = (id: number, full_name: string) => ({ id, username: `u${id}`, full_name });
const profile = (id: number, first_name: string, last_name: string) => ({
  id: id + 1000,
  user: { id, username: `u${id}`, first_name, last_name },
});

const OPEN = {
  id: 1,
  line_manager: person(30, "Carol Line"),
  project_manager: person(40, "Paula Project"),
  effective_from: "2026-11-01",
  effective_to: null,
  assigned_by_name: "Admin",
  ended_by_name: null,
  created_at: "",
};
const ENDED = {
  ...OPEN,
  id: 2,
  line_manager: person(31, "Dan Line"),
  effective_to: "2026-11-10",
  ended_by_name: "Admin",
};

const renderPage = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <PmAssignmentsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );

describe("PmAssignmentsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      }
    );
    vi.mocked(pmAssignmentService.list).mockResolvedValue([OPEN, ENDED] as never);
    vi.mocked(userService.getProfiles).mockImplementation(async (params) =>
      (params as { role: string }).role === "project_manager"
        ? ({ results: [profile(40, "Paula", "Project")], count: 1 } as never)
        : ({
            results: [profile(30, "Carol", "Line"), profile(31, "Dan", "Line")],
            count: 2,
          } as never)
    );
  });

  it("lists current pairings, and ended ones under History", async () => {
    renderPage();
    expect(await screen.findByText("Carol Line")).toBeInTheDocument();
    expect(screen.getByText("Paula Project")).toBeInTheDocument();
    expect(screen.queryByText("Dan Line")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: /History/ }));
    fireEvent.click(screen.getByRole("tab", { name: /History/ }));
    expect(await screen.findByText("Dan Line")).toBeInTheDocument();
  });

  it("assigns a Project Manager to a Line Manager", async () => {
    vi.mocked(pmAssignmentService.create).mockResolvedValue({} as never);
    renderPage();
    await screen.findByText("Carol Line");
    fireEvent.click(screen.getByRole("button", { name: "Assign Project Manager" }));
    const dialog = await screen.findByRole("dialog");

    fireEvent.click(within(dialog).getByRole("combobox", { name: "Line Manager" }));
    fireEvent.click(await screen.findByRole("option", { name: /Dan Line/ }));
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Project Manager" }));
    fireEvent.click(await screen.findByRole("option", { name: /Paula Project/ }));
    fireEvent.change(within(dialog).getByLabelText("Starts on"), {
      target: { value: "2026-11-24" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Assign" }));

    await waitFor(() =>
      expect(pmAssignmentService.create).toHaveBeenCalledWith({
        line_manager_id: 31,
        project_manager_id: 40,
        effective_from: "2026-11-24",
      })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(pmAssignmentService.list).toHaveBeenCalledTimes(2);
  });

  it("keeps the dialog open and shows the server's reason on a refusal", async () => {
    vi.mocked(pmAssignmentService.create).mockRejectedValue(
      Object.assign(new Error("400"), {
        response: { status: 400, data: { error: "This Line Manager is already paired." } },
      })
    );
    renderPage();
    await screen.findByText("Carol Line");
    fireEvent.click(screen.getByRole("button", { name: "Assign Project Manager" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Line Manager" }));
    fireEvent.click(await screen.findByRole("option", { name: /Carol Line/ }));
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Project Manager" }));
    fireEvent.click(await screen.findByRole("option", { name: /Paula Project/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Assign" }));

    expect(
      await within(dialog).findByText("This Line Manager is already paired.")
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("Assign stays disabled until both people are chosen", async () => {
    renderPage();
    await screen.findByText("Carol Line");
    fireEvent.click(screen.getByRole("button", { name: "Assign Project Manager" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Assign" })).toBeDisabled();
  });

  it("ends a pairing on a chosen last day", async () => {
    vi.mocked(pmAssignmentService.end).mockResolvedValue({} as never);
    renderPage();
    await screen.findByText("Carol Line");
    fireEvent.click(screen.getByRole("button", { name: "End pairing of Carol Line" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Last day"), {
      target: { value: "2026-11-30" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "End pairing" }));
    await waitFor(() => expect(pmAssignmentService.end).toHaveBeenCalledWith(1, "2026-11-30"));
  });

  it("defaults Starts on to the business date", async () => {
    businessToday.value = "2030-01-02";
    renderPage();
    await screen.findByText("Carol Line");
    fireEvent.click(screen.getByRole("button", { name: "Assign Project Manager" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Starts on")).toHaveValue("2030-01-02");
    businessToday.value = "2026-11-24";
  });

  it("offers Cancel only for a pairing that starts after today, and cancels it", async () => {
    // Owner ruling M1: a pairing that starts today has begun and can only be ended.
    vi.mocked(pmAssignmentService.cancel).mockResolvedValue(undefined as never);
    vi.mocked(pmAssignmentService.list).mockResolvedValue([
      OPEN,
      { ...OPEN, id: 3, line_manager: person(32, "Eve Line"), effective_from: "2026-11-24" },
      { ...OPEN, id: 4, line_manager: person(33, "Finn Line"), effective_from: "2026-11-25" },
    ] as never);
    renderPage();
    await screen.findByText("Finn Line");
    expect(screen.queryByRole("button", { name: "Cancel pairing of Carol Line" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel pairing of Eve Line" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel pairing of Finn Line" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel pairing" }));
    await waitFor(() => expect(pmAssignmentService.cancel).toHaveBeenCalledWith(4));
  });
});
