import { afterEach, describe, expect, it, vi } from "vitest";
import { sharedMinutes } from "@/components/meetings/testMinutes";
import { copyMinutes } from "./copyMinutes";

const answer = { summary: "Workload & EPR\n- Too many <calls>", minutes: sharedMinutes() };

describe("copyMinutes", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("copies formatted text with a plain version beside it", async () => {
    const write = vi.fn((_items: unknown[]) => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { write } });
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(readonly parts: Record<string, Promise<Blob>>) {}
      }
    );
    await copyMinutes(async () => answer);
    const [{ parts }] = write.mock.calls[0][0] as { parts: Record<string, Promise<Blob>> }[];
    const html = await (await parts["text/html"]).text();
    const plain = await (await parts["text/plain"]).text();
    expect(html).toContain("<h3>Workload &amp; EPR</h3><ul><li>Too many &lt;calls&gt;</li>");
    expect(html).toContain("1-on-1 minutes, Ana Hoxha, 08/12/2026");
    expect(html).toContain("Order laptop (Ana Hoxha, due 20/12/2026, Open)");
    expect(plain).toBe(`1-on-1 minutes, Ana Hoxha, 08/12/2026\n\n${answer.summary}`);
  });

  it("copies plain text where the browser cannot take formatted text", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    vi.stubGlobal("ClipboardItem", undefined);
    await copyMinutes(async () => answer);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(answer.summary));
  });

  it("fails when there is nothing shared or no clipboard", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn() } });
    vi.stubGlobal("ClipboardItem", undefined);
    await expect(copyMinutes(async () => ({ summary: "", minutes: null }))).rejects.toThrow();
    vi.stubGlobal("navigator", {});
    await expect(copyMinutes(async () => answer)).rejects.toThrow();
  });
});
