import { describe, it, expect } from "vitest";
import { cn } from "./utils";

describe("cn utility", () => {
  it("should merge class names correctly", () => {
    expect(cn("class1", "class2")).toBe("class1 class2");
  });

  it("should handle conditional classes", () => {
    const showHidden = false;
    const showVisible = true;
    expect(cn("base", showHidden ? "hidden" : "", showVisible ? "visible" : "")).toBe(
      "base visible"
    );
  });

  it("should merge tailwind classes correctly", () => {
    expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4");
  });
});

describe("cn shadows", () => {
  it("lets a later elevation replace an earlier shadow", () => {
    expect(cn("shadow-xs", "shadow-card")).toBe("shadow-card");
    expect(cn("shadow-card", "hover:shadow-lift shadow-pop")).toBe("hover:shadow-lift shadow-pop");
  });
});
