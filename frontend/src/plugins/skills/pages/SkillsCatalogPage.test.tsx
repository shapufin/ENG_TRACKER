import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { SkillsCatalogPage } from "./SkillsCatalogPage";
import { skillService } from "../services/skillsService";
import type { Skill, SkillCategory } from "../types/skills";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

// PluginImportButton (admin page headers) reads the active-plugin list. With
// data_import inactive it renders nothing — the same graceful path taken when
// the plugin is disabled or removed.
vi.mock("@/context/PluginContext", () => ({
  usePlugins: () => ({ activePlugins: [], isLoading: false }),
}));

const mutation = () => ({
  mutate: vi.fn(),
  mutateAsync: vi.fn().mockResolvedValue({}),
  isPending: false,
});
const mocks = vi.hoisted(() => ({
  useSkillCategories: vi.fn(),
  useSkills: vi.fn(),
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
  createSkill: vi.fn(),
  updateSkill: vi.fn(),
}));
const updateSkillMutation = mutation();

vi.mock("@/components/layout/PageShell", () => ({
  PageShell: ({
    children,
    title,
    actions,
  }: {
    children: React.ReactNode;
    title: string;
    actions?: React.ReactNode;
  }) => (
    <div>
      <h1>{title}</h1>
      {actions}
      {children}
    </div>
  ),
}));
vi.mock("../hooks/useSkillsQueries", () => ({
  useSkillCategories: () => mocks.useSkillCategories(),
  useSkills: () => mocks.useSkills(),
  useCreateSkillCategory: () => mocks.createCategory(),
  useUpdateSkillCategory: () => mocks.updateCategory(),
  useDeleteSkillCategory: () => mocks.deleteCategory(),
  useCreateSkill: () => mocks.createSkill(),
  useUpdateSkill: () => mocks.updateSkill(),
}));

vi.mock("../services/skillsService", () => ({
  skillService: {
    create: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue(undefined),
    list: vi.fn().mockResolvedValue([]),
  },
  skillCategoryService: {
    create: vi.fn().mockResolvedValue({}),
    update: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue(undefined),
    list: vi.fn().mockResolvedValue([]),
  },
}));

const categories: SkillCategory[] = [
  {
    id: 1,
    name: "Infrastructure",
    code: "infra",
    description: "Systems",
    is_active: true,
    skill_count: 2,
    created_at: "",
    updated_at: "",
  },
];
const skills: Skill[] = [
  {
    id: 10,
    category: 1,
    category_name: "Infrastructure",
    category_code: "infra",
    name: "Linux",
    code: "linux",
    description: "",
    is_active: true,
    created_at: "",
    updated_at: "",
  },
  {
    id: 11,
    category: 1,
    category_name: "Infrastructure",
    category_code: "infra",
    name: "Microsoft",
    code: "microsoft",
    description: "",
    is_active: false,
    created_at: "",
    updated_at: "",
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.useSkillCategories.mockReturnValue({
    data: categories,
    isLoading: false,
    refetch: vi.fn(),
  });
  mocks.useSkills.mockReturnValue({ data: skills, isLoading: false, refetch: vi.fn() });
  mocks.createCategory.mockReturnValue(mutation());
  mocks.updateCategory.mockReturnValue(mutation());
  mocks.deleteCategory.mockReturnValue(mutation());
  mocks.createSkill.mockReturnValue(mutation());
  mocks.updateSkill.mockReturnValue(updateSkillMutation);
});

const renderPage = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SkillsCatalogPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe("SkillsCatalogPage", () => {
  it("surfaces the Standards conflict when a referenced skill is deleted", async () => {
    const detail = "This skill is in a published Standard. Deactivate it instead.";
    vi.mocked(skillService.delete).mockRejectedValueOnce({
      response: { status: 409, data: { detail } },
    });
    renderPage();
    fireEvent.click(screen.getAllByRole("button", { name: "Delete skill Linux" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Delete skill?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(detail));
    expect(screen.getAllByText("Linux").length).toBeGreaterThan(0);
  });

  it("renders categories and a structured skill table", () => {
    renderPage();
    expect(screen.getByText("Skills Catalog")).toBeInTheDocument();
    // "Categories" appears in the sidebar header and the stats card.
    expect(screen.getAllByText("Categories").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Linux").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Microsoft").length).toBeGreaterThan(0);
  });

  it("shows the catalog figures as one strip", () => {
    renderPage();
    const strip = screen.getByRole("region", { name: "Catalog summary" });
    expect(strip.firstElementChild).toHaveClass("grid-cols-2", "divide-x");
  });

  it("filters the workspace to a selected category", () => {
    renderPage();
    fireEvent.click(screen.getAllByRole("button", { name: /Infrastructure/ })[0]);
    expect(screen.getByRole("heading", { name: "Infrastructure" })).toBeInTheDocument();
    expect(screen.getAllByText("Linux").length).toBeGreaterThan(0);
  });

  it("filters categories through pressed-state chips with counts", () => {
    renderPage();
    const group = within(screen.getByRole("group", { name: "Category" }));
    const all = group.getByRole("button", { name: /^All skills/ });
    expect(all).toHaveAttribute("aria-pressed", "true");
    const infra = group.getByRole("button", { name: /^Infrastructure/ });
    expect(infra).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(infra);
    expect(screen.getByRole("button", { name: /^Infrastructure/ })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByRole("button", { name: /^All skills/ })).toHaveAttribute(
      "aria-pressed",
      "false"
    );
  });

  it("still lets the selected category be edited", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /^Infrastructure/ }));
    expect(
      screen.getByRole("button", { name: /Edit category Infrastructure/ })
    ).toBeInTheDocument();
  });

  it("uses an accessible Switch status control and toggles on click", () => {
    renderPage();
    // Switch renders in both desktop table and mobile card list.
    const switches = screen.getAllByRole("switch", { name: "Deactivate Linux" });
    expect(switches[0]).toHaveAttribute("aria-checked", "true");
    fireEvent.click(switches[0]);
    expect(updateSkillMutation.mutate).toHaveBeenCalledWith(
      { id: 10, data: { is_active: false } },
      expect.any(Object)
    );
  });

  it("ignores repeated status clicks while a toggle is pending", () => {
    // Mock mutate to never call onSuccess — togglingId stays set,
    // blocking the second click.
    const pendingMutate = vi.fn();
    mocks.updateSkill.mockReturnValue({
      mutate: pendingMutate,
      mutateAsync: vi.fn(),
      isPending: true,
    });
    renderPage();
    const switches = screen.getAllByRole("switch", { name: "Deactivate Linux" });
    fireEvent.click(switches[0]);
    fireEvent.click(switches[0]);
    expect(pendingMutate).toHaveBeenCalledTimes(1);
  });

  it("opens confirmation for selected skills", () => {
    renderPage();
    // Desktop table renders the select button; mobile also renders one.
    // Click the first one (desktop is first in DOM order).
    fireEvent.click(screen.getAllByRole("button", { name: "Select Linux" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    expect(screen.getByText("Delete skill?")).toBeInTheDocument();
  });

  it("shows catalog errors without a false empty state", () => {
    mocks.useSkills.mockReturnValue({
      data: [],
      isLoading: false,
      error: new Error("unavailable"),
      refetch: vi.fn(),
    });
    renderPage();
    expect(screen.getByText("Failed to load skills")).toBeInTheDocument();
    expect(screen.queryByText("No skills here yet")).not.toBeInTheDocument();
  });

  it("keeps the renamed category selected when its code changes", () => {
    const updatedCategories: SkillCategory[] = [
      { ...categories[0], name: "PLATFORM", code: "PLATFORM" },
    ];
    const updatedSkills: Skill[] = skills.map((s) => ({
      ...s,
      category_name: "PLATFORM",
      category_code: "PLATFORM",
    }));

    const updateMutate = vi.fn((_vars, opts) => {
      mocks.useSkillCategories.mockReturnValue({
        data: updatedCategories,
        isLoading: false,
        refetch: vi.fn(),
      });
      mocks.useSkills.mockReturnValue({
        data: updatedSkills,
        isLoading: false,
        refetch: vi.fn(),
      });
      opts?.onSuccess?.(updatedCategories[0]);
    });
    mocks.updateCategory.mockReturnValue({
      mutate: updateMutate,
      mutateAsync: vi.fn(),
      isPending: false,
    });

    const { rerender } = renderPage();
    fireEvent.click(screen.getByRole("button", { name: /Infrastructure/i }));
    fireEvent.click(screen.getByRole("button", { name: "Edit category Infrastructure" }));

    const input = screen.getByLabelText("Name");
    fireEvent.change(input, { target: { value: "PLATFORM" } });
    fireEvent.click(screen.getByRole("button", { name: "Update" }));

    const client = new QueryClient();
    rerender(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <SkillsCatalogPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByRole("heading", { name: "PLATFORM" })).toBeInTheDocument();
    const categoryGroup = within(screen.getByRole("group", { name: "Category" }));
    expect(categoryGroup.getByRole("button", { name: /^PLATFORM/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });
});
