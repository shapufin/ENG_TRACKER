// node --test scripts/class-rules.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findDrift, isAdmin, countByFile, aboveBaseline, checkDrift } from "./class-rules-lib.mjs";

const P = "src/pages/X.tsx";
const rulesOf = (src, path = P) => findDrift(src, path).map((v) => v.rule);
const bad = (name, src, rule, count = 1, path = P) =>
  test(`flags: ${name}`, () =>
    assert.equal(rulesOf(src, path).filter((r) => r === rule).length, count));
const ok = (name, src, path = P) =>
  test(`allows: ${name}`, () => assert.deepEqual(findDrift(src, path), []));
// Tailwind scans this folder too: a class no component uses is assembled here, not written out.
const unbuilt = (...parts) => parts.join("-");
const jsx = (body) => `export const X = () => (${body});`;

// EDGE-ALPHA
bad("alpha border", jsx(`<div className="border-border/40 border" />`), "EDGE-ALPHA");
bad(
  "alpha side border",
  jsx(`<div className="${unbuilt("border-t", "border/60")}" />`),
  "EDGE-ALPHA"
);
bad(
  "alpha divider after a variant",
  jsx(`<ul className="${unbuilt("sm:divide", "border/40")}" />`),
  "EDGE-ALPHA"
);
bad(
  "two on one element",
  jsx(`<div className="border-border/40 hover:border-border/80" />`),
  "EDGE-ALPHA",
  2
);
bad("in a shared constant", `const row = "border-b border-border/40";`, "EDGE-ALPHA");
ok("solid edge", jsx(`<div className="border-border divide-line-subtle border" />`));
ok("alpha of another colour", jsx(`<div className="border-primary/25" />`));
ok("a comment", `// border-border/40 is gone\nexport const a = 1;`);

// CARD-SHELL
bad("card shell", jsx(`<div className="bg-card rounded-xl border" />`), "CARD-SHELL");
bad(
  "shell split over cn() arguments and lines",
  jsx(`<div className={cn(\n  "rounded-xl border",\n  on && "bg-card"\n)} />`),
  "CARD-SHELL"
);
bad(
  "shell in nested lists",
  jsx(`<div className={cn(["rounded-xl", ["border", { x: true }, ["bg-card"]]])} />`),
  "CARD-SHELL"
);
bad(
  "shell split over a ternary and a template",
  jsx('<div className={`rounded-xl ${a ? "border" : "border-2"} bg-card`} />'),
  "CARD-SHELL"
);
bad(
  "shell split over constants",
  `const base = ["rounded-xl", "border"];\nconst fill = "bg-card";\nexport const X = () => <div className={cn(base, fill)} />;`,
  "CARD-SHELL"
);
bad("shell joined from strings", `const c = "rounded-xl border " + "bg-card";`, "CARD-SHELL");
ok("no edge", jsx(`<div className="bg-card rounded-xl" />`));
ok("another radius", jsx(`<div className="bg-card rounded-lg border" />`));
ok(
  "parts on different elements",
  jsx(`<div className="rounded-xl border"><i className="bg-card" /></div>`)
);
ok("separate entries of a map", `const tone = { a: "rounded-xl border", b: "bg-card" };`);
ok(
  "the primitives own the shell",
  jsx(`<div className="bg-card rounded-xl border" />`),
  "src/components/ui/card.tsx"
);

// RAW-SHADOW
bad("shadow-sm", jsx(`<div className="shadow-sm" />`), "RAW-SHADOW");
bad("variant shadow-md", jsx(`<div className="hover:shadow-md shadow-2xs" />`), "RAW-SHADOW", 2);
ok("token shadows", jsx(`<div className="shadow-card shadow-pop shadow-none drop-shadow-sm" />`));
ok("primitive shadow", jsx(`<div className="shadow-xs" />`), "src/components/ui/button.tsx");

// DIALOG-SCROLL
bad(
  "hand-written dialog body",
  jsx(`<DialogContent><div className={cn("flex-1",\n "overflow-y-auto")} /></DialogContent>`),
  "DIALOG-SCROLL"
);
ok("scroll outside a dialog", jsx(`<><DialogContent /><div className="overflow-y-auto" /></>`));
ok(
  "exempt nested list",
  jsx(`<DialogContent><ul className="no-scrollbar overflow-y-auto" /></DialogContent>`)
);

// RAW-LABEL
bad("size class on Label", jsx(`<Label className="text-xs">A</Label>`), "RAW-LABEL");
bad(
  "size class split in cn()",
  jsx(`<Label className={cn("font-medium", x && "sm:text-[11px]")}>A</Label>`),
  "RAW-LABEL"
);
ok("tone on Label", jsx(`<Label className="text-muted-foreground sr-only">A</Label>`));
ok("size on another element", jsx(`<span className="text-xs">A</span>`));

test("line numbers point at the expression", () => {
  assert.equal(findDrift(`\n\nconst a = "shadow-sm";`, P)[0].line, 3);
});

test("admin paths are counted apart", () => {
  assert.equal(isAdmin("src/pages/admin/Users.tsx"), true);
  assert.equal(isAdmin("src/components/layout/AdminShell.tsx"), true);
  assert.equal(isAdmin("src/pages/TeamPage.tsx"), false);
});

test("a violation above the baseline is reported, per file and rule", () => {
  const found = [
    { rule: "RAW-SHADOW", file: "a.tsx" },
    { rule: "RAW-SHADOW", file: "a.tsx" },
    { rule: "CARD-SHELL", file: "b.tsx" },
  ];
  const counts = countByFile(found);
  assert.deepEqual(counts, { "RAW-SHADOW": { "a.tsx": 2 }, "CARD-SHELL": { "b.tsx": 1 } });
  assert.deepEqual(aboveBaseline(counts, counts), []);
  assert.deepEqual(
    aboveBaseline(counts, { "RAW-SHADOW": { "a.tsx": 1 }, "CARD-SHELL": { "b.tsx": 9 } }),
    [{ rule: "RAW-SHADOW", file: "a.tsx", count: 2, allowed: 1 }]
  );
  assert.deepEqual(aboveBaseline({ "CARD-SHELL": { "new.tsx": 1 } }, {}), [
    { rule: "CARD-SHELL", file: "new.tsx", count: 1, allowed: 0 },
  ]);
});

test("the audit fails for a file the baseline does not list", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "class-rules-"));
  t.after(() => rmSync(dir, { recursive: true }));
  t.mock.method(console, "log", () => {});
  const clean = join(dir, "Clean.tsx");
  const dirty = join(dir, "New.tsx");
  writeFileSync(clean, `const a = "shadow-card";`);
  writeFileSync(dirty, `const a = "shadow-sm";`);
  assert.equal(checkDrift(["RAW-SHADOW"], [clean]), true);
  assert.equal(checkDrift(["RAW-SHADOW"], [clean, dirty]), false);
});
