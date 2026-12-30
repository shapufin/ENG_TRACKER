import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn", () => {
  it.each(["text-micro", "text-micro-lg", "text-dense", "text-kpi"])(
    "keeps a text colour next to the %s font size",
    (size) => {
      expect(cn("text-muted-foreground", size)).toBe(`text-muted-foreground ${size}`);
    }
  );
});
