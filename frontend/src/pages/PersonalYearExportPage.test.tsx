import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { PersonalYearExportPage } from "./PersonalYearExportPage";

vi.mock("@/services/personalYearExportService", () => ({
  downloadPersonalYearExport: vi.fn(),
}));

describe("PersonalYearExportPage", () => {
  it("offers the self-only annual export from its signed-in personal route", () => {
    render(
      <MemoryRouter>
        <PersonalYearExportPage />
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "My annual records" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Reporting year" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download ZIP" })).toBeInTheDocument();
  });
});
