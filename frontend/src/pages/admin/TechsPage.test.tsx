import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TechsPage } from "./TechsPage";
import { userService } from "@/services/userService";
import type { Tech } from "@/types";

// Mock the service so no network calls happen.
vi.mock("@/services/userService", () => ({
  userService: {
    getTechs: vi.fn(),
    createTech: vi.fn(),
    updateTech: vi.fn(),
    deleteTech: vi.fn(),
    getTechDeletionImpact: vi.fn(),
  },
}));

// Mock sonner toast so we can assert calls without side effects.
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

// Import the mocked toast so we can assert on it directly (vi.mock hoists).
import { toast } from "sonner";

// PluginImportButton (admin page headers) reads the active-plugin list. With
// data_import inactive it renders nothing — the same graceful path taken when
// the plugin is disabled or removed.
vi.mock("@/context/PluginContext", () => ({
  usePlugins: () => ({ activePlugins: [], isLoading: false }),
}));

// Mock the child dialogs — TechsPage owns their open state, but we don't
// want to exercise their internals here. We expose onConfirm/onOpenChange
// so the page's mutation wiring stays under test.
vi.mock("@/components/ui/ConfirmDialog", () => ({
  ConfirmDialog: ({
    open,
    title,
    description,
    onConfirm,
    onOpenChange,
    confirmDisabled,
    children,
  }: {
    confirmDisabled?: boolean;
    children?: React.ReactNode;
    open: boolean;
    title: string;
    description?: string;
    onConfirm: () => void;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div role="dialog" aria-label={title}>
        {description}
        {children}
        <button
          type="button"
          onClick={onConfirm}
          disabled={confirmDisabled}
          aria-label="Confirm delete"
        >
          Confirm
        </button>
        <button type="button" onClick={() => onOpenChange(false)} aria-label="Cancel delete">
          Cancel
        </button>
      </div>
    ) : null,
}));

vi.mock("@/components/admin/TechMembersDialog", () => ({
  TechMembersDialog: ({
    open,
    onOpenChange,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div role="dialog" aria-label="Manage users">
        <button type="button" onClick={() => onOpenChange(false)} aria-label="Close members">
          Close
        </button>
      </div>
    ) : null,
}));

const activeTech: Tech = { id: 1, name: "Infrastructure", code: "INFRA", is_active: true };
const inactiveTech: Tech = { id: 2, name: "Legacy", code: "LEGACY", is_active: false };

const preview = {
  ...activeTech,
  level_count: 2,
  assignments_removed_count: 3,
  graded_assignments_count: 1,
  protected_categories_count: 0,
  protected_revisions_count: 0,
  can_delete: true,
  confirm_token: "preview-token",
};

const renderWithProvider = (ui: React.ReactElement) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
};

describe("TechsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(userService.getTechs).mockResolvedValue({
      count: 2,
      results: [activeTech, inactiveTech],
    } as never);
    vi.mocked(userService.createTech).mockResolvedValue(activeTech as never);
    vi.mocked(userService.updateTech).mockResolvedValue(activeTech as never);
    vi.mocked(userService.deleteTech).mockResolvedValue(undefined as never);
    vi.mocked(userService.getTechDeletionImpact).mockResolvedValue(preview);
  });

  it("renders a loading state while techs are fetching", () => {
    vi.mocked(userService.getTechs).mockReturnValue(new Promise(() => {}) as never);
    renderWithProvider(<TechsPage />);
    expect(screen.getByText("Loading Techs...")).toBeInTheDocument();
  });

  it("renders an empty state when there are no techs", async () => {
    vi.mocked(userService.getTechs).mockResolvedValue({ count: 0, results: [] } as never);
    renderWithProvider(<TechsPage />);
    await waitFor(() => {
      expect(screen.getByText("No Techs yet")).toBeInTheDocument();
    });
    expect(screen.getByText("Add a Tech to get started.")).toBeInTheDocument();
  });

  it("renders tech rows with name and code", async () => {
    renderWithProvider(<TechsPage />);
    await waitFor(() => {
      expect(screen.getByText("Infrastructure")).toBeInTheDocument();
      expect(screen.getByText("INFRA")).toBeInTheDocument();
      expect(screen.getByText("Legacy")).toBeInTheDocument();
      expect(screen.getByText("LEGACY")).toBeInTheDocument();
    });
  });

  it("renders an Inactive badge and reduced opacity for inactive techs", async () => {
    renderWithProvider(<TechsPage />);
    await waitFor(() => expect(screen.getByText("Legacy")).toBeInTheDocument());
    expect(screen.getByText("Inactive")).toBeInTheDocument();
  });

  it("shows a description line and the engineer count on each row", async () => {
    vi.mocked(userService.getTechs).mockResolvedValue({
      count: 1,
      results: [{ ...activeTech, description: "Bare-metal hypervisors", members_count: 4 }],
    } as never);
    renderWithProvider(<TechsPage />);
    expect(await screen.findByText("Bare-metal hypervisors")).toBeInTheDocument();
    expect(screen.getByLabelText("4 engineers")).toBeInTheDocument();
  });

  it("guides the Add form with placeholders", async () => {
    renderWithProvider(<TechsPage />);
    await waitFor(() => expect(screen.getByText("Infrastructure")).toBeInTheDocument());
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /add tech/i }));
    expect(screen.getByLabelText(/^Name/)).toHaveAttribute(
      "placeholder",
      expect.stringMatching(/e\.g\./i)
    );
    expect(screen.getByLabelText(/^Code/)).toHaveAttribute(
      "placeholder",
      expect.stringMatching(/e\.g\./i)
    );
  });

  it("creates a tech when the Add button is clicked", async () => {
    renderWithProvider(<TechsPage />);
    await waitFor(() => expect(screen.getByText("Infrastructure")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /add tech/i }));
    fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: "Backup" } });
    fireEvent.change(screen.getByLabelText(/^Code/), { target: { value: "backup" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/ }));

    await waitFor(() => {
      expect(userService.createTech).toHaveBeenCalledWith({ name: "Backup", code: "BACKUP" });
    });
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Tech created");
    });
  });

  it("enters edit mode and updates a tech on Save", async () => {
    renderWithProvider(<TechsPage />);
    await waitFor(() => expect(screen.getByText("Infrastructure")).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText("Edit Infrastructure"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Infra Updated" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(userService.updateTech).toHaveBeenCalledWith(1, {
        name: "Infra Updated",
        code: "INFRA",
      });
    });
  });

  it("toggles a tech active status via the Power button", async () => {
    renderWithProvider(<TechsPage />);
    await waitFor(() => expect(screen.getByText("Infrastructure")).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText("Deactivate Infrastructure"));

    await waitFor(() => {
      expect(userService.updateTech).toHaveBeenCalledWith(1, { is_active: false });
    });
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Tech status updated");
    });
  });

  it("opens the members dialog when the Manage users button is clicked", async () => {
    renderWithProvider(<TechsPage />);
    await waitFor(() => expect(screen.getByText("Infrastructure")).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText("Manage users in Infrastructure"));

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Manage users" })).toBeInTheDocument();
    });
  });

  it("opens the delete confirm dialog and deletes the tech on confirm", async () => {
    renderWithProvider(<TechsPage />);
    await waitFor(() => expect(screen.getByText("Infrastructure")).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText("Delete Infrastructure"));
    await waitFor(() =>
      expect(screen.getByRole("dialog", { name: "Delete Tech" })).toBeInTheDocument()
    );

    expect(await screen.findByText("Assignments removed")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Confirm delete"));

    await waitFor(() => {
      expect(userService.deleteTech).toHaveBeenCalledWith(1, "preview-token");
    });
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Tech deleted");
    });
  });

  it("keeps the dialog open and requires confirmation of the refreshed impact", async () => {
    vi.mocked(userService.deleteTech).mockRejectedValueOnce({
      response: {
        status: 409,
        data: {
          ...preview,
          assignments_removed_count: 9,
          confirm_token: "new-token",
          detail: "Impact changed.",
        },
      },
    });
    renderWithProvider(<TechsPage />);
    fireEvent.click(await screen.findByLabelText("Delete Infrastructure"));
    await screen.findByText("Assignments removed");
    fireEvent.click(screen.getByLabelText("Confirm delete"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Impact changed.");
    expect(screen.getByText("9")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Confirm delete"));
    await waitFor(() => expect(userService.deleteTech).toHaveBeenLastCalledWith(1, "new-token"));
  });

  it("shows an error toast when create fails", async () => {
    vi.mocked(userService.createTech).mockRejectedValue(new Error("dup") as never);
    renderWithProvider(<TechsPage />);
    await waitFor(() => expect(screen.getByText("Infrastructure")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /add tech/i }));
    fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: "Dup" } });
    fireEvent.change(screen.getByLabelText(/^Code/), { target: { value: "DUP" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/ }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "Failed to create Tech. Check for duplicate name/code."
      );
    });
  });
});
