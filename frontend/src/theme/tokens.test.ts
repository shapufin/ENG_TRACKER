/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(process.cwd(), "src/theme/tokens.css"), "utf8");
const indexCss = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");

const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "");
const cssNoComments = withoutComments(css);
const printCss = readFileSync(resolve(process.cwd(), "src/export/print.css"), "utf8");

/** Index just past the `}` that closes the block opened right before `from`. */
const blockEnd = (text: string, from: number) => {
  let depth = 1;
  let i = from;
  for (; i < text.length && depth > 0; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") depth--;
  }
  return i;
};

/** The declarations of every `selector { }` block outside `@media`, wherever it sits. */
function blockOf(source: string, selector: string): string {
  let text = withoutComments(source);
  for (let at = text.indexOf("@media"); at !== -1; at = text.indexOf("@media")) {
    text = text.slice(0, at) + text.slice(blockEnd(text, text.indexOf("{", at) + 1));
  }
  const escaped = selector.replace(/\./g, "\\.");
  const opening = new RegExp(String.raw`(?:^|[{}\n])[ \t]*${escaped}[ \t]*\{`, "g");
  const blocks = [...text.matchAll(opening)].map((m) => {
    const from = m.index + m[0].length;
    return text.slice(from, blockEnd(text, from) - 1);
  });
  if (blocks.length === 0) throw new Error(`missing the ${selector} block`);
  return blocks.join("\n");
}

const lightBlock = blockOf(css, ":root");
const darkBlock = blockOf(css, ".dark");

const hslToRgb = (h: number, s: number, l: number): number[] => {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  return [0, 8, 4].map((n) => {
    const k = (n + h / 30) % 12;
    return l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  });
};
const rgbOf = (block: string, token: string): number[] => {
  const m = block.match(new RegExp(String.raw`${token}:\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%`));
  if (!m) throw new Error(`missing ${token}`);
  return hslToRgb(Number(m[1]), Number(m[2]), Number(m[3]));
};
const relative = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

describe("theme block reader", () => {
  it("finds a block by its selector, whatever the order", () => {
    const sheet = `
      @layer base {
        .dark { --a: dark; }
        :root { --a: light; }
        @media (pointer: coarse) {
          :root { --a: touch; }
        }
      }`;
    expect(blockOf(sheet, ":root").trim()).toBe("--a: light;");
    expect(blockOf(sheet, ".dark").trim()).toBe("--a: dark;");
    expect(() => blockOf(sheet, ".missing")).toThrow(".missing");
  });
});

/**
 * Pins the Obsidian-Slate token remap (plan-obsidian-slate-theme-refactor-
 * 2026-09-02). These values must stay in sync with the mockup palette in
 * `Time Tracker UI Project/assets/tokens.css`.
 */
describe("theme tokens (Obsidian-Slate remap)", () => {
  it("uses the mockup dark surface ramp", () => {
    expect(darkBlock).toContain("--card: 221 38% 8%");
    expect(darkBlock).toContain("--popover: 221 37% 9.5%");
    expect(darkBlock).toContain("--card-raised: 221 33% 11.5%");
    expect(darkBlock).toContain("--surface-sunken: 221 40% 5.5%");
    expect(darkBlock).toContain("--secondary: 221 33% 15.5%");
    expect(darkBlock).toContain("--muted: 221 33% 14.5%");
  });

  it("keeps the already-exact canvas/border/primary values", () => {
    expect(darkBlock).toContain("--background: 223 33% 4%");
    expect(darkBlock).toContain("--border: 219 28% 19%");
    expect(darkBlock).toContain("--line-subtle: 220 28% 15%");
    expect(darkBlock).toContain("--primary: 221 83% 53%");
  });

  it("keeps dark primary-foreground light enough for WCAG AA on primary", () => {
    // Regression guard: near-black foreground on the (then violet) primary measured
    // 3.41:1 (fails AA 4.5:1) — the foreground must be light (≥ 4.5:1).
    expect(darkBlock).toContain("--primary-foreground: 0 0% 100%");
    expect(darkBlock).not.toContain("--primary-foreground: 220 20% 6%");
  });

  it("defines the new input/focus tokens in both modes", () => {
    expect(darkBlock).toContain("--input-bg: 220 40% 6%");
    expect(darkBlock).toContain("--border-focus: 219 45% 34%");
    expect(darkBlock).toContain("--focus: 217 91% 60%");
    expect(lightBlock).toContain("--input-bg: 0 0% 100%");
    expect(lightBlock).toContain("--border-focus: 221 83% 70%");
    expect(lightBlock).toContain("--focus: 221 83% 53%");
  });

  it("removes the pre-remap surface values", () => {
    expect(css).not.toContain("--card: 222 33% 8%");
    expect(css).not.toContain("--card-raised: 222 31% 11%");
    expect(css).not.toContain("--surface-sunken: 222 39% 6%");
    expect(css).not.toContain("--secondary: 222 29% 16%");
    expect(css).not.toContain("--accent: 222 29% 16%");
  });

  it("preserves the WCAG-pinned values", () => {
    expect(darkBlock).toContain("--muted-foreground: 220 10% 63%");
    // White on #DC2626 measures 4.83:1 (AA). Previous pin 0 84% 48% was
    // replaced by the white-theme accent refinement (2026-09-20).
    expect(lightBlock).toContain("--destructive: 0 72% 51%");
  });

  it("matches the white-theme accent palette (2026-09-20 refinement)", () => {
    // Cobalt primary (PM mockup look, 2026-12-23): white text 5.17:1 (AA).
    expect(lightBlock).toContain("--primary: 221 83% 53%");
    expect(lightBlock).toContain("--primary-text: 221 83% 44%");
    expect(lightBlock).toContain("--ring: 221 83% 53%");
    expect(lightBlock).toContain("--primary-hover: 224 76% 48%");
    // Solid info is sky-700 #0369A1 (5.93:1), NOT sky-600 #0284C7 (4.10:1,
    // fails AA for the white-text today badge). Tinted info surfaces still
    // use the sky-600 family with dark sky text.
    expect(lightBlock).toContain("--info: 201 96% 32%");
    expect(lightBlock).toContain("--tone-info-text: 201 90% 27%");
  });

  // Theme plan section 5 (approved 2026-12-29): the mockup's pale edges. The older floor
  // (border 1.6:1, control edge 2:1) now lives in the prefers-contrast block below. Focus keeps
  // the 1px --ring border plus halo (controlSurface), and --input stays at 3:1.
  it("uses the mockup edges, band and radius in light", () => {
    expect(lightBlock).toContain("--border: 214 32% 91%"); // slate-200
    expect(lightBlock).toContain("--control-edge: 214 32% 91%"); // slate-200
    expect(lightBlock).toContain("--control-edge-hover: 213 27% 84%"); // slate-300
    expect(lightBlock).toContain("--line-subtle: 214 32% 94%"); // slate-100, one step darker
    expect(lightBlock).toContain("--band: 210 40% 98%"); // slate-50
    expect(lightBlock).toContain("--muted-foreground: 215 16% 42%");
    expect(lightBlock).toContain("--surface-sunken: var(--muted)");
    expect(lightBlock).toContain("--radius: 0.5rem");
    expect(lightBlock).toContain("--background: 210 40% 96.1%");
    expect(lightBlock).toContain("--input: 215 16% 58%");
  });

  // Tone-text contrast (2026-10-09), WCAG ratio of the text over the tone surface (15% fill composited
  // over the card / the page), tightest case first:
  //   light warning 26 90% 34%: 4.78:1 on its surface over the page, 5.15 over a card, 5.31 on the bare page
  //   light success 163 94% 22%: 5.16:1 on its surface over the page, 5.56 over a card, 5.86 on the bare page
  //   dark accent  258 90% 76%: at least 4.5 even on the raised hover cell (--accent)
  //   dark control-edge 219 24% 24%: 1.61:1 on a card (the plan keeps the light order of edges)
  it("keeps tone text at 4.5:1 on its own surface in both themes", () => {
    expect(lightBlock).toContain("--tone-warning-text: 26 90% 34%");
    expect(lightBlock).toContain("--tone-success-text: 163 94% 22%");
    expect(darkBlock).toContain("--tone-accent-text: 258 90% 76%");
    expect(darkBlock).toContain("--control-edge: 219 24% 24%");
    expect(darkBlock).toContain("--control-edge-hover: 219 24% 31%");
    expect(darkBlock).toContain("--band: 221 35% 10.6%"); // muted at 40% over the card
  });

  it("defines the control kit tokens in both modes", () => {
    expect(lightBlock).toContain("--field-bg: 0 0% 100%");
    expect(lightBlock).toContain("--control-h-sm: 2rem");
    expect(lightBlock).toContain("--control-h: 2.25rem");
    expect(lightBlock).toContain("--control-h-lg: 2.5rem");
    expect(lightBlock).toContain("--control-radius: var(--radius-control)");
    // Whitespace-normalized: Prettier reflows long declarations (e.g. wraps
    // --shadow-card across lines), which must not break the value pin.
    expect(lightBlock.replace(/\s+/g, " ")).toContain(
      "--shadow-card: 0 1px 2px hsl(222 47% 11% / 0.03)"
    );
    expect(lightBlock).toContain("--shadow-pop:");
    expect(darkBlock).toContain("--control-edge:");
    expect(darkBlock).toContain("--control-edge-hover:");
    expect(darkBlock).toContain("--field-bg:");
    expect(darkBlock).toContain("--shadow-card:");
    expect(darkBlock).toContain("--shadow-pop:");
    // Coarse pointers get the larger default control height.
    expect(cssNoComments).toMatch(
      /@media \(pointer: coarse\)\s*\{\s*:root\s*\{\s*--control-h: 2\.75rem/
    );
    // Chips and sm buttons: 32px on a mouse, 40px on a touch screen.
    expect(cssNoComments).toMatch(
      /@media \(pointer: coarse\)\s*\{\s*:root\s*\{[^}]*--control-h-sm: 2\.5rem/
    );
  });

  it("keeps tone-danger in the red family (2026-09-20 refinement)", () => {
    // Previous text 347 77% 41% was rose; red-700 0 74% 42% matches the new
    // destructive base. Info surface is the solid blue-50 tint.
    expect(lightBlock).toContain("--tone-danger-text: 0 74% 42%");
    expect(lightBlock).toContain("--tone-info-surface: 214 100% 97%");
  });

  it("defines the surface radius scale in both modes", () => {
    for (const block of [lightBlock, darkBlock]) {
      expect(block).toContain("--radius-control: 0.5rem");
      expect(block).toContain("--radius-surface: 0.75rem");
      expect(block).toContain("--radius-dialog: 0.75rem");
    }
  });

  it("defines the overlay token in both modes", () => {
    expect(lightBlock).toContain("--overlay: 222 47% 11% / 0.3");
    expect(darkBlock).toContain("--overlay: 0 0% 0% / 0.68");
  });

  it("defines the dark status ramp per the sharper-contrast refinement", () => {
    expect(darkBlock).toContain("--success: 158 64% 52%");
    expect(darkBlock).toContain("--warning: 43 96% 56%");
    expect(darkBlock).toContain("--destructive: 0 78% 52%");
    expect(darkBlock).toContain("--info: 213 94% 68%");
  });

  it("keeps the light lift tokens", () => {
    for (const block of [lightBlock, darkBlock]) {
      for (const t of ["--shadow-card", "--shadow-lift", "--canvas-glow-1", "--canvas-glow-2"]) {
        expect(block).toContain(`${t}:`);
      }
    }
  });

  it("proves the AA claims by computing contrast (not just pinning strings)", () => {
    const toRgb = (h: number, s: number, l: number): [number, number, number] => {
      const hh = h / 360;
      const ss = s / 100;
      const ll = l / 100;
      const c = (1 - Math.abs(2 * ll - 1)) * ss;
      const x = c * (1 - Math.abs((((hh * 360) / 60) % 2) - 1));
      const m = ll - c / 2;
      const sector = Math.floor(hh * 6);
      const [r, g, b] =
        sector === 0
          ? [c, x, 0]
          : sector === 1
            ? [x, c, 0]
            : sector === 2
              ? [0, c, x]
              : sector === 3
                ? [0, x, c]
                : sector === 4
                  ? [x, 0, c]
                  : [c, 0, x];
      return [r + m, g + m, b + m];
    };
    const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    const luminance = (h: number, s: number, l: number) => {
      const [r, g, b] = toRgb(h, s, l).map(lin);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (l1: number, l2: number) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const white = luminance(0, 0, 100);
    const hsl = (block: string, token: string): [number, number, number] => {
      const m = block.match(new RegExp(String.raw`${token}:\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%`));
      if (!m) throw new Error(`missing ${token}`);
      return [Number(m[1]), Number(m[2]), Number(m[3])];
    };
    const of = (block: string, token: string) => luminance(...hsl(block, token));
    // Solid-button pairs: white text on primary / destructive / info.
    for (const block of [lightBlock, darkBlock]) {
      for (const fill of ["--primary", "--primary-hover"]) {
        expect(ratio(white, of(block, fill))).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const surface of ["--card", "--background", "--muted"]) {
      expect(ratio(of(darkBlock, "--primary-text"), of(darkBlock, surface))).toBeGreaterThanOrEqual(
        4.5
      );
    }
    expect(
      ratio(of(lightBlock, "--primary-text"), of(lightBlock, "--background"))
    ).toBeGreaterThanOrEqual(4.5);
    for (const surface of ["--card", "--background", "--muted", "--accent", "--band"]) {
      expect(
        ratio(of(lightBlock, "--muted-foreground"), of(lightBlock, surface))
      ).toBeGreaterThanOrEqual(4.5);
    }
    for (const tone of ["success", "warning", "danger", "info"]) {
      expect(
        ratio(of(lightBlock, `--tone-${tone}-text`), of(lightBlock, `--tone-${tone}-surface`))
      ).toBeGreaterThanOrEqual(4.5);
    }
    expect(
      ratio(of(lightBlock, "--tone-neutral-text"), of(lightBlock, "--tone-neutral-surface"))
    ).toBeGreaterThanOrEqual(4.5);
    for (const block of [lightBlock, darkBlock]) {
      expect(
        ratio(of(block, "--tooltip-foreground"), of(block, "--tooltip"))
      ).toBeGreaterThanOrEqual(4.5);
    }
    expect(
      ratio(
        luminance(...hsl(lightBlock, "--primary-text")),
        luminance(...hsl(lightBlock, "--card"))
      )
    ).toBeGreaterThanOrEqual(4.5);
    expect(ratio(white, luminance(0, 72, 51))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(white, luminance(201, 96, 32))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(white, of(lightBlock, "--input"))).toBeGreaterThanOrEqual(3);
    expect(ratio(white, of(lightBlock, "--primary"))).toBeGreaterThanOrEqual(3);
  });

  it("keeps primary text AA on primary tints and accent in both themes", () => {
    const mix = (fg: number[], bg: number[], a: number) =>
      fg.map((v, i) => a * v + (1 - a) * bg[i]);
    for (const block of [lightBlock, darkBlock]) {
      const text = relative(rgbOf(block, "--primary-text"));
      expect(contrast(text, relative(rgbOf(block, "--accent")))).toBeGreaterThanOrEqual(4.5);
      for (const surface of ["--card", "--background", "--muted"]) {
        for (const alpha of [0.1, 0.15, 0.2]) {
          const tint = mix(rgbOf(block, "--primary"), rgbOf(block, surface), alpha);
          expect(contrast(text, relative(tint))).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it("keeps day cell text AA on the holiday tint, over whatever backs the grid", () => {
    const source = (file: string) =>
      readFileSync(resolve(process.cwd(), "src/components/calendar", file), "utf8");
    const [, light, dark] = source("CalendarDayCell.tsx").match(
      /hasHoliday && "bg-info\/(\d+) dark:bg-info\/(\d+)"/
    )!;
    const backing = source("MonthGrid.tsx").includes("bg-border") ? "--border" : "--card";
    for (const [block, alpha] of [
      [lightBlock, Number(light) / 100],
      [darkBlock, Number(dark) / 100],
    ] as const) {
      const under = rgbOf(block, backing);
      const tint = rgbOf(block, "--info").map((v, i) => alpha * v + (1 - alpha) * under[i]);
      for (const token of ["--muted-foreground", "--foreground"]) {
        expect(contrast(relative(rgbOf(block, token)), relative(tint))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("keeps text on a solid destructive fill AA in both themes", () => {
    for (const block of [lightBlock, darkBlock]) {
      const text = relative(rgbOf(block, "--destructive-foreground"));
      expect(contrast(text, relative(rgbOf(block, "--destructive")))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps dark accent event text AA on its surface over the hovered day cell", () => {
    const cell = rgbOf(darkBlock, "--accent");
    const surface = hslToRgb(262, 83, 58).map((v, i) => 0.15 * v + 0.85 * cell[i]);
    const text = relative(rgbOf(darkBlock, "--tone-accent-text"));
    expect(contrast(text, relative(surface))).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps text on a solid info fill AA in both themes", () => {
    for (const block of [lightBlock, darkBlock]) {
      const text = relative(rgbOf(block, "--info-foreground"));
      expect(contrast(text, relative(rgbOf(block, "--info")))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps every tooltip tone AA on the ink surface in both themes", () => {
    const tip = css.slice(css.indexOf(".bg-tooltip {"));
    const scope = tip.slice(0, tip.indexOf("}"));
    for (const tone of ["success", "warning", "danger", "info", "accent"]) {
      const [h, s, l, a] = scope
        .match(
          new RegExp(String.raw`--tone-${tone}-surface:\s*([\d.]+) ([\d.]+)% ([\d.]+)% / ([\d.]+)`)
        )!
        .slice(1)
        .map(Number);
      const text = relative(rgbOf(scope, `--tone-${tone}-text`));
      for (const block of [lightBlock, darkBlock]) {
        const ink = rgbOf(block, "--tooltip");
        const surface = hslToRgb(h, s, l).map((v, i) => a * v + (1 - a) * ink[i]);
        expect(contrast(text, relative(surface))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("prefers-contrast: more", () => {
  const at = cssNoComments.indexOf("@media (prefers-contrast: more)");
  const body = cssNoComments.slice(
    cssNoComments.indexOf("{", at) + 1,
    blockEnd(cssNoComments, cssNoComments.indexOf("{", at) + 1) - 1
  );
  // Both selectors are restated: a lone :root here would leak light edges into dark.
  const themes = () =>
    [
      [lightBlock, blockOf(body, ":root")],
      [darkBlock, blockOf(body, ".dark")],
    ] as const;

  it("exists, after the theme blocks", () => {
    expect(at).toBeGreaterThan(cssNoComments.indexOf(".dark {"));
  });

  it("restores the strong light card edge", () => {
    expect(blockOf(body, ":root")).toContain("--border: 214 32% 81%");
  });

  it("gives field edges and row dividers 3:1 on the card in both themes", () => {
    for (const [base, more] of themes()) {
      const card = relative(rgbOf(base, "--card"));
      for (const token of ["--control-edge", "--control-edge-hover", "--line-subtle", "--input"]) {
        const value = more.includes(`${token}:`) ? more : base;
        expect(contrast(card, relative(rgbOf(value, token)))).toBeGreaterThanOrEqual(3);
      }
      expect(contrast(card, relative(rgbOf(more, "--border")))).toBeGreaterThanOrEqual(1.6);
    }
  });
});

describe("print tokens", () => {
  // Deliberate: pale hairlines print badly, so exports keep the darker edges and the old radius.
  it("keeps its own stronger edges and radius", () => {
    for (const line of [
      "--border: 214 32% 81%;",
      "--line-subtle: 214 32% 91%;",
      "--control-edge: 215 22% 72%;",
      "--control-edge-hover: 215 22% 62%;",
      "--radius: 0.625rem;",
    ]) {
      expect(printCss).toContain(line);
    }
  });

  it("pins the band fill, so a dark app theme cannot reach a document", () => {
    expect(printCss).toContain(lightBlock.match(/--band: [^;]+;/)![0]);
  });

  it("keeps exported documents flat", () => {
    for (const token of ["card", "lift", "pop"]) {
      expect(printCss).toContain(`--shadow-${token}: none;`);
    }
  });

  it("mirrors the light muted text", () => {
    const muted = lightBlock.match(/--muted-foreground: [^;]+;/)![0];
    expect(printCss).toContain(muted);
  });

  it("mirrors the light primary text role", () => {
    expect(printCss).toContain("--primary-text: 221 83% 44%;");
  });
});

describe("shadow tokens", () => {
  it("declares --shadow-card once per theme block", () => {
    const count = (s: string) => s.split("--shadow-card:").length - 1;
    expect(count(lightBlock)).toBe(1);
    expect(count(darkBlock)).toBe(1);
  });
});

describe("token file boundary", () => {
  const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "");

  it("is imported by index.css before the config", () => {
    expect(indexCss).toMatch(/@import "\.\/theme\/tokens\.css";\s*@config/);
  });

  it("leaves no token or colour value in index.css", () => {
    expect(code(indexCss)).not.toMatch(/(?<![\w-])--[\w-]+\s*:/);
    expect(code(indexCss)).not.toMatch(/(?:rgb|hsl)a?\(\s*[\d.]|#[0-9a-fA-F]{3,8}\b/);
  });

  it("holds values only: no imports or font faces", () => {
    expect(code(css)).not.toMatch(/@import|@font-face/);
  });
});
