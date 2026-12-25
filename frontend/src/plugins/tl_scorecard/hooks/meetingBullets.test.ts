import { describe, expect, it } from "vitest";
import { bulletError, bulletsToText, textToBullets } from "./meetingBullets";

describe("meeting bullets", () => {
  it("reads one bullet per line, without list marks and blank lines", () => {
    expect(textToBullets("- One\r\n\n  • Two  \n-Three\n   \n-\nFour - five")).toEqual([
      "One",
      "Two",
      "Three",
      "Four - five",
    ]);
    expect(textToBullets("")).toEqual([]);
  });

  it("keeps a minus sign before a number", () => {
    expect(textToBullets("-5 tickets")).toEqual(["-5 tickets"]);
  });

  it("writes one line per bullet", () => {
    expect(bulletsToText(["One", "Two"])).toBe("One\nTwo");
    expect(textToBullets(bulletsToText(["One", "Two"]))).toEqual(["One", "Two"]);
  });

  it("reports line 13 and cuts nothing", () => {
    const lines = (count: number) =>
      Array.from({ length: count }, (_, i) => `Point ${i}`).join("\n");
    expect(bulletError(`${lines(12)}\n\n`)).toBeNull();
    expect(bulletError(lines(13))).toBe("Use at most 12 points. You have 13.");
    expect(textToBullets(lines(13))).toHaveLength(13);
  });

  it("reports 501 characters, counted as the server counts them", () => {
    expect(bulletError(`Short\n- ${"x".repeat(500)}`)).toBeNull();
    expect(bulletError("😀".repeat(500))).toBeNull();
    expect(bulletError(`Short\n${"x".repeat(501)}`)).toBe(
      "Point 2 has 501 characters. The limit is 500."
    );
    expect(textToBullets("x".repeat(501))[0]).toHaveLength(501);
  });
});
