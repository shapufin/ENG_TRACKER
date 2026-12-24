import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn", () => {
  it("keeps a text colour next to the micro-lg font size", () => {
    expect(cn("text-muted-foreground text-micro-lg")).toBe("text-muted-foreground text-micro-lg");
  });
});
