import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { currentBusinessDateISO } from "@/lib/date-format-utils";
import { skillStandardsService } from "../services/skillsService";
import type { Skill, SkillCategory, StandardRevision } from "../types/skills";
import { StandardsEditorSection } from "./StandardsEditorSection";

const labels = {
  id: 1,
  level_1_label: "Starting",
  level_2_label: "Developing",
  level_3_label: "Proficient",
  level_4_label: "Advanced",
  level_5_label: "Mastery",
  created_at: "",
  updated_at: "",
};
const category: SkillCategory = {
  id: 5,
  name: "Platform",
  code: "PLATFORM",
  tech_id: 2,
  description: "",
  is_active: true,
  created_at: "",
  updated_at: "",
};
const skill: Skill = {
  id: 11,
  category: category.id,
  name: "Networking",
  code: "NET",
  description: "",
  is_active: true,
  created_at: "",
  updated_at: "",
};
const revision: StandardRevision = {
  id: 10,
  tech_level_id: 3,
  effective_from: "2025-01-02",
  published_at: "2025-01-01T10:00:00Z",
  published_by: 1,
  publisher_name: "Test Publisher",
  requirements: [
    {
      skill_id: skill.id,
      skill_name: skill.name,
      skill_is_active: true,
      category_is_active: true,
      required_level: 4,
      is_critical: true,
    },
  ],
};

function openEditor() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <StandardsEditorSection labels={labels} />
    </QueryClientProvider>
  );
}

async function choose(picker: string, option: RegExp) {
  const trigger = await screen.findByRole("combobox", { name: picker });
  await waitFor(() => expect(trigger).toBeEnabled());
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole("option", { name: option }));
}

async function openGrade() {
  openEditor();
  await choose("Field", /Infrastructure/);
  await choose("Grade", /Senior/);
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(skillStandardsService, "fields").mockResolvedValue([
    {
      id: 2,
      name: "Infrastructure",
      code: "INFRA",
      levels: [{ id: 3, name: "Senior", code: "L3", rank: 3 }],
      categories: [category],
    },
  ]);
  vi.spyOn(skillStandardsService, "categories").mockResolvedValue([
    category,
    { ...category, id: 6, name: "Storage", tech_id: null },
  ]);
  vi.spyOn(skillStandardsService, "revisions").mockResolvedValue([]);
  vi.spyOn(skillStandardsService, "activeSkills").mockResolvedValue([
    skill,
    { ...skill, category: 6, name: "Unbound skill", id: 12 },
  ]);
  vi.spyOn(skillStandardsService, "publish").mockResolvedValue(revision);
  vi.spyOn(skillStandardsService, "bindCategory").mockResolvedValue();
});

describe("StandardsEditorSection", () => {
  it("keeps the binding and draft sections distinct when Field and Grade IDs match", async () => {
    vi.mocked(skillStandardsService.fields).mockResolvedValue([
      {
        id: 3,
        name: "Infrastructure",
        code: "INFRA",
        levels: [{ id: 3, name: "Senior", code: "L3", rank: 3 }],
        categories: [category],
      },
    ]);
    const consoleError = vi.spyOn(console, "error");
    await openGrade();
    expect(screen.getByRole("region", { name: "Category bindings" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Draft Standard" })).toBeVisible();
    const duplicateKey = consoleError.mock.calls.some(([message]) =>
      String(message).includes("Encountered two children with the same key")
    );
    expect(duplicateKey).toBe(false);
  });

  it("publishes a full active skill requirement after review", async () => {
    await openGrade();
    const add = screen.getByRole("combobox", { name: "Add skill" });
    await waitFor(() => expect(add).toBeEnabled());
    fireEvent.click(add);
    expect(screen.queryByRole("option", { name: /Unbound skill/ })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("option", { name: /Networking/ }));
    expect(
      screen.getByRole("combobox", { name: "Required level for Networking" })
    ).toHaveTextContent("L1 Starting");
    fireEvent.click(screen.getByRole("checkbox", { name: "Critical for Networking" }));
    const date = screen.getByLabelText("Effective from") as HTMLInputElement;
    expect(date.value > currentBusinessDateISO()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Review publication" }));
    expect(skillStandardsService.publish).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: "Review Standard publication" });
    expect(within(dialog).getByText("Critical")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Publish Standard" }));
    await waitFor(() =>
      expect(vi.mocked(skillStandardsService.publish).mock.lastCall?.[0]).toEqual({
        tech_level_id: 3,
        effective_from: date.value,
        requirements: [{ skill_id: 11, required_level: 1, is_critical: true }],
      })
    );
    expect(await screen.findByText("Standard revision published.")).toBeInTheDocument();
  });

  it("binds a category and shows the reason a binding is protected", async () => {
    vi.mocked(skillStandardsService.bindCategory).mockRejectedValueOnce({
      response: {
        status: 409,
        data: { detail: "This category contains skills in a published Standard." },
      },
    });
    openEditor();
    await choose("Field", /Infrastructure/);
    await choose("Category", /Platform/);
    fireEvent.click(screen.getByRole("button", { name: "Unbind category" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("published Standard");
    await choose("Category", /Storage/);
    fireEvent.click(screen.getByRole("button", { name: "Bind category" }));
    expect(await screen.findByText("Category bound.")).toBeInTheDocument();
    expect(vi.mocked(skillStandardsService.bindCategory).mock.lastCall?.[0]).toEqual({
      categoryId: 6,
      techId: 2,
    });
  });

  it("copies the last revision and explicitly retires the current Standard", async () => {
    vi.mocked(skillStandardsService.revisions).mockResolvedValue([revision]);
    await openGrade();
    const copy = screen.getByRole("button", { name: "Copy latest revision" });
    await waitFor(() => expect(copy).toBeEnabled());
    fireEvent.click(copy);
    expect(screen.getByRole("checkbox", { name: "Critical for Networking" })).toBeChecked();
    expect(
      screen.getByRole("combobox", { name: "Required level for Networking" })
    ).toHaveTextContent("L4 Advanced");
    fireEvent.click(screen.getByText("02/01/2025"));
    expect(screen.getByText(/Published by Test Publisher/)).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox", { name: "Retire the current Standard" }));
    fireEvent.click(screen.getByRole("button", { name: "Review publication" }));
    fireEvent.click(screen.getByRole("button", { name: "Publish retirement" }));
    await waitFor(() =>
      expect(vi.mocked(skillStandardsService.publish).mock.lastCall?.[0].requirements).toEqual([])
    );
  });

  it("offers retirement for a scheduled Standard that is not effective yet", async () => {
    vi.mocked(skillStandardsService.revisions).mockResolvedValue([
      { ...revision, effective_from: "2999-01-02" },
    ]);
    await openGrade();
    expect(
      await screen.findByRole("checkbox", { name: "Retire the current Standard" })
    ).toBeInTheDocument();
  });

  it("does not offer a second retirement while one is pending", async () => {
    vi.mocked(skillStandardsService.revisions).mockResolvedValue([
      { ...revision, id: 11, effective_from: "2999-01-02", requirements: [] },
      revision,
    ]);
    await openGrade();
    await screen.findByText("02/01/2025");
    expect(
      screen.queryByRole("checkbox", { name: "Retire the current Standard" })
    ).not.toBeInTheDocument();
  });

  it("keeps the draft after a competing publication", async () => {
    vi.mocked(skillStandardsService.revisions).mockResolvedValue([revision]);
    vi.mocked(skillStandardsService.publish).mockRejectedValue({
      response: {
        status: 409,
        data: { detail: "The effective date must be after the latest published revision." },
      },
    });
    await openGrade();
    const copy = screen.getByRole("button", { name: "Copy latest revision" });
    await waitFor(() => expect(copy).toBeEnabled());
    fireEvent.click(copy);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Review publication" })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole("button", { name: "Review publication" }));
    fireEvent.click(screen.getByRole("button", { name: "Publish Standard" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "after the latest published revision"
    );
    expect(screen.getByRole("checkbox", { name: "Critical for Networking" })).toBeChecked();
  });
});
