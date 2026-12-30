// node --test scripts/class-rules.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findDrift, isAdmin, countByKey, compareBaseline, checkDrift } from "./class-rules-lib.mjs";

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

// CARD-SHELL through initialisers
const shell = (name, decls, use) =>
  bad(name, `${decls}\nexport const X = () => <div className={${use}} />;`, "CARD-SHELL");
shell("`as const` constant", `const c = "rounded-xl border" as const;`, `cn(c, "bg-card")`);
shell(
  "ternary constant",
  `const fill = on ? "bg-card" : "bg-muted";`,
  `cn("rounded-xl border", fill)`
);
shell(
  "object constant, by property",
  `const S = { edge: "rounded-xl border", fill: "bg-card" } as const;`,
  "cn(S.edge, S.fill)"
);
shell(
  "object constant, by key",
  `const fills = { a: "bg-card", b: "bg-muted" };`,
  `cn("rounded-xl border", fills[k])`
);
// Flagged where it is written and again where it is used.
bad(
  "joined list with a conditional member",
  `const c = ["rounded-xl border", on && "bg-card"].join(" ");\n${jsx("<div className={c} />")}`,
  "CARD-SHELL",
  2
);
bad(
  "joined list on its own",
  `const c = ["rounded-xl", "border", on ? "bg-card" : ""].join(" ");`,
  "CARD-SHELL"
);
ok(
  "only the named property of an object constant",
  `const S = { a: "rounded-xl border", b: "bg-card" };\nexport const X = () => <div className={S.a} />;`
);
ok(
  "a property name is not a constant",
  `const fill = "bg-card";\nexport const X = () => <div className={cn("rounded-xl border", tone.fill)} />;`
);

// RAW-SHADOW sizes
for (const name of [
  "shadow",
  unbuilt("shadow", "xl"),
  unbuilt("shadow", "2xl"),
  unbuilt("shadow", "[0_1px_2px_red]"),
  `hover:${unbuilt("shadow", "[var(--x)]")}`,
])
  bad(`size ${name}`, jsx(`<div className="${name}" />`), "RAW-SHADOW");

// An inset stripe marks a row; it is not elevation.
ok("inset stripe", jsx(`<div className="shadow-[inset_3px_0_0_red]" />`));

// DIALOG-SCROLL
bad(
  "hand-written dialog body",
  jsx(`<DialogContent><div className={cn("flex-1",\n "overflow-y-auto")} /></DialogContent>`),
  "DIALOG-SCROLL"
);
ok("scroll outside a dialog", jsx(`<><DialogContent /><div className="overflow-y-auto" /></>`));
const scroll = (name, body, count = 1) => bad(name, jsx(body), "DIALOG-SCROLL", count);
scroll(
  "no-scrollbar body",
  `<DialogContent><div className="no-scrollbar overflow-y-auto" /></DialogContent>`
);
for (const token of ["overflow-auto", unbuilt("overflow", "y-scroll")])
  scroll(token, `<DialogContent><div className="${token}" /></DialogContent>`);
for (const tag of ["SheetContent", "AlertDialogContent", "FormDialog"])
  scroll(`body inside ${tag}`, `<${tag}><div className="overflow-y-auto" /></${tag}>`);
scroll("on the content itself", `<SheetContent className="overflow-y-auto" />`);
scroll("in a prop of a dialog", `<FormDialog footer={<div className="overflow-auto" />} />`);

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

test("counts are keyed on file, rule and matched token", () => {
  const found = findDrift(
    jsx(`<div className="shadow-sm shadow-sm hover:shadow-md border-border/40" />`),
    P
  );
  assert.deepEqual(countByKey(found), {
    "EDGE-ALPHA": { [P]: { "border-border/40": 1 } },
    "RAW-SHADOW": { [P]: { "shadow-sm": 2, "hover:shadow-md": 1 } },
  });
});

test("snippet keys ignore reflowing and keep the whole expression", () => {
  const keys = (src) => findDrift(jsx(src), P).map((v) => v.key);
  assert.deepEqual(
    keys(`<div className={cn("rounded-xl border", "bg-card")} />`),
    keys(`<div\n className={cn(\n  "rounded-xl border",\n  "bg-card",\n )}\n />`)
  );
  const long = "p-1 ".repeat(40);
  assert.ok(keys(`<div className="rounded-xl border bg-card ${long}" />`)[0].length > 160);
});

test("compareBaseline reports both directions", () => {
  const counts = { "RAW-SHADOW": { "a.tsx": { "shadow-sm": 2 } } };
  assert.deepEqual(compareBaseline(counts, counts, ["RAW-SHADOW"]), { over: [], stale: [] });
  const base = { "RAW-SHADOW": { "a.tsx": { "shadow-md": 1, "shadow-sm": 3 } } };
  const entry = { rule: "RAW-SHADOW", file: "a.tsx" };
  assert.deepEqual(compareBaseline(counts, base, ["RAW-SHADOW"]), {
    over: [],
    stale: [
      { ...entry, key: "shadow-md", count: 0, allowed: 1 },
      { ...entry, key: "shadow-sm", count: 2, allowed: 3 },
    ],
  });
});

/** A temp source file and baseline; `audit(src, options)` runs the RAW-SHADOW rule on them. */
function sandbox(t, baseline) {
  const dir = mkdtempSync(join(tmpdir(), "class-rules-"));
  t.after(() => rmSync(dir, { recursive: true }));
  t.mock.method(console, "log", () => {});
  // An admin name: outside admin the rule is strict and no baseline entry counts.
  const file = join(dir, "AdminPage.tsx").replace(/\\/g, "/");
  const baselinePath = join(dir, "baseline.json");
  writeFileSync(
    baselinePath,
    JSON.stringify({ "RAW-SHADOW": baseline ? { [file]: baseline } : {} })
  );
  return {
    file,
    audit(src, options = {}) {
      writeFileSync(file, src);
      return checkDrift(["RAW-SHADOW"], [file], { baselinePath, ...options });
    },
    saved: () => JSON.parse(readFileSync(baselinePath, "utf8"))["RAW-SHADOW"][file],
  };
}

test("the audit fails for a file the baseline does not list", (t) => {
  const box = sandbox(t);
  assert.equal(box.audit(`const a = "shadow-card";`), true);
  assert.equal(box.audit(`const a = "shadow-sm";`), false);
});

test("removing one violation does not hide another", (t) => {
  const box = sandbox(t, { "shadow-sm": 1 });
  assert.equal(box.audit(`const a = "shadow-md";`), false);
});

test("a count below the baseline fails as stale and says how to fix it", (t) => {
  const box = sandbox(t, { "shadow-sm": 2 });
  assert.equal(box.audit(`const a = "shadow-sm";`), false);
  const text = console.log.mock.calls.map((c) => c.arguments[0]).join("\n");
  assert.match(text, /stale.*--update-baseline/);
});

test("--update-baseline lowers and removes, never raises", (t) => {
  const box = sandbox(t, { "shadow-sm": 2, "shadow-xs": 1 });
  assert.equal(box.audit(`const a = "shadow-sm shadow-md";`, { update: true }), false);
  assert.deepEqual(box.saved(), { "shadow-sm": 1 });
});

test("--force-baseline records what is there", (t) => {
  const box = sandbox(t, { "shadow-sm": 1 });
  assert.equal(box.audit(`const a = "shadow-md shadow-md";`, { force: true }), true);
  assert.deepEqual(box.saved(), { "shadow-md": 2 });
});

test("an excluded file is neither stale nor dropped from the baseline", (t) => {
  const box = sandbox(t, { "shadow-sm": 1 });
  const excluded = (f) => f === box.file;
  assert.equal(box.audit(`const a = "shadow-card";`, { excluded, update: true }), true);
  assert.deepEqual(box.saved(), { "shadow-sm": 1 });
});

// EDGE-ALPHA is strict outside admin: the pale edges vanish under an alpha step, so no baseline
// entry may allow one.
function edgeSandbox(t, name) {
  const dir = mkdtempSync(join(tmpdir(), "class-rules-"));
  t.after(() => rmSync(dir, { recursive: true }));
  t.mock.method(console, "log", () => {});
  const file = join(dir, name).replace(/\\/g, "/");
  const baselinePath = join(dir, "baseline.json");
  writeFileSync(file, jsx(`<div className="border-border/40 border" />`));
  writeFileSync(
    baselinePath,
    JSON.stringify({ "EDGE-ALPHA": { [file]: { "border-border/40": 1 } } })
  );
  return (options = {}) => checkDrift(["EDGE-ALPHA"], [file], { baselinePath, ...options });
}

test("an alpha edge outside admin fails whatever the baseline says", (t) => {
  const audit = edgeSandbox(t, "A.tsx");
  assert.equal(audit(), false);
  assert.equal(audit({ force: true }), false);
});

test("an admin alpha edge is still counted against the baseline", (t) => {
  assert.equal(edgeSandbox(t, "AdminPage.tsx")(), true);
});

// RAW-LABEL is strict outside admin too: a label's size comes from its variant.
test("a size class on a label outside admin fails whatever the baseline says", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "class-rules-"));
  t.after(() => rmSync(dir, { recursive: true }));
  t.mock.method(console, "log", () => {});
  const file = join(dir, "A.tsx").replace(/\\/g, "/");
  const baselinePath = join(dir, "baseline.json");
  writeFileSync(file, jsx(`<Label className="text-xs">A</Label>`));
  writeFileSync(
    baselinePath,
    JSON.stringify({ "RAW-LABEL": { [file]: { 'className="text-xs"': 1 } } })
  );
  assert.equal(checkDrift(["RAW-LABEL"], [file], { baselinePath }), false);
});

// Card shells, shadows and dialog scrollers are strict outside admin as well.
for (const [rule, key, source] of [
  [
    "CARD-SHELL",
    'className="bg-card rounded-xl border"',
    `<div className="bg-card rounded-xl border" />`,
  ],
  ["RAW-SHADOW", "shadow-sm", `<div className="shadow-sm" />`],
  [
    "DIALOG-SCROLL",
    "overflow-y-auto",
    `<DialogContent><div className="overflow-y-auto" /></DialogContent>`,
  ],
]) {
  test(`${rule} outside admin fails whatever the baseline says`, (t) => {
    const dir = mkdtempSync(join(tmpdir(), "class-rules-"));
    t.after(() => rmSync(dir, { recursive: true }));
    t.mock.method(console, "log", () => {});
    const file = join(dir, "A.tsx").replace(/\\/g, "/");
    const baselinePath = join(dir, "baseline.json");
    writeFileSync(file, jsx(source));
    writeFileSync(baselinePath, JSON.stringify({ [rule]: { [file]: { [key]: 1 } } }));
    assert.equal(checkDrift([rule], [file], { baselinePath }), false);
    assert.equal(checkDrift([rule], [file], { baselinePath, force: true }), false);
  });
}

// Only a shadow made entirely of inset layers is a stripe.
bad(
  "outer layer hidden behind an inset one",
  jsx(`<div className="shadow-[inset_1px_0_0_red,0_8px_16px_black]" />`),
  "RAW-SHADOW"
);
ok(
  "two inset layers",
  jsx(`<div className="shadow-[inset_1px_0_0_rgb(0,0,0),inset_0_1px_0_red]" />`)
);
for (const size of ["text-page-title", "text-kpi"])
  bad(`label sized ${size}`, jsx(`<Label className="${size}">A</Label>`), "RAW-LABEL");
