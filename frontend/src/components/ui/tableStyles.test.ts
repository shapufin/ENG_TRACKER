import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";
import { controlSurface } from "./controlSurface";
import { TABLE_BODY_CELL_CLASS, TABLE_HEAD_CELL_CLASS, TABLE_HEAD_GRID_CLASS } from "./tableStyles";

describe("table and field density (PM mockup)", () => {
  it("head is 11px bold with a 12px gutter", () => {
    for (const cls of ["text-micro-lg", "font-bold", "px-3", "py-2"]) {
      expect(TABLE_HEAD_CELL_CLASS.split(" ")).toContain(cls);
      if (cls !== "px-3") expect(TABLE_HEAD_GRID_CLASS.split(" ")).toContain(cls);
    }
    // The custom size must not be read as a colour and drop the muted text.
    expect(cn(TABLE_HEAD_CELL_CLASS)).toContain("text-muted-foreground");
  });

  it("body cells are 12px / 10px padded", () => {
    expect(TABLE_BODY_CELL_CLASS.split(" ")).toEqual(
      expect.arrayContaining(["px-3", "py-2.5", "text-xs"])
    );
  });

  it("fields type at 12px in every size", () => {
    for (const controlSize of ["sm", "md", "lg"] as const) {
      const cls = controlSurface({ controlSize }).split(" ");
      expect(cls).toContain("text-xs");
      expect(cls).not.toContain("text-sm");
    }
  });

  it("keeps the page-title size next to a text colour", () => {
    expect(cn("text-page-title", "text-foreground")).toBe("text-page-title text-foreground");
  });
});
