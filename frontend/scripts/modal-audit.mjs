// Modal audit gate — forbids known modal anti-patterns in touched files.
// Usage: node scripts/modal-audit.mjs [--staged-only]
// Exit 0 + "MODAL-AUDIT PASS" when clean; exit 1 with file:line list on hits.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { checkDrift } from "./class-rules-lib.mjs";

const ROOT = join(import.meta.dirname, "..", "src");

const RULES = [
  {
    id: "fixed-vh-shell",
    re: /(?<!max-)h-\[(80|90)vh\]/,
    why: "fixed viewport-height shell; use flex-col + flex-1 scroll body",
  },
  {
    id: "fixed-px-panel",
    re: /max-h-\[(:?(400|360)px)\]|h-\[400px\]/,
    why: "fixed-px panel; use viewport-relative max-h-[min(400px,50vh)] or shared scroll body",
  },
  { id: "offstandard-vh", re: /92vh/, why: "off-standard height; use max-h-[90vh]" },
  {
    id: "whole-content-scroll",
    re: /DialogContent className="[^"]*overflow-y-auto/,
    why: "whole-content scroll (header scrolls away); use overflow-hidden + inner flex-1 overflow-y-auto",
  },
  // The scroll contract, widths and padding now live in the DialogContent
  // primitive. A callsite that re-states them either duplicates the default or
  // silently loses to it (prefixed vs unprefixed tailwind-merge groups).
  {
    id: "arbitrary-dialog-width",
    re: /DialogContent[^>]*className="[^"]*\bsm:max-w-|DialogContent[^>]*className="[^"]*\bmax-w-(?!\[min)/,
    why: "literal width on DialogContent; use the size prop (sm|md|lg|xl|full)",
  },
  // An unprefixed max-h-[Npx/vh] override only wins below the `sm` breakpoint
  // — the primitive's baked `sm:max-h-[90vh]` is a different tailwind-merge
  // group and still applies at >=640px unless paired with an `sm:` variant.
  {
    id: "unpaired-max-h-override",
    re: /DialogContent[^>]*className="(?=[^"]*(?<!sm:)max-h-\[)(?![^"]*sm:max-h-\[)[^"]*"/,
    why: "max-h-[...] on DialogContent with no sm:max-h-[...] pair; the cap is a no-op at >=640px",
  },
  {
    id: "restated-scroll-contract",
    re: /DialogContent[^>]*className="[^"]*\b(flex-col|overflow-hidden)\b/,
    why: "scroll contract is baked into DialogContent; drop the class",
  },
  {
    id: "callsite-dialog-padding",
    re: /DialogContent[^>]*className="[^"]*\bp-0\b/,
    why: "p-0 cannot cancel the responsive sm:p-6; use padded={false}",
  },
  {
    id: "hidden-close-hack",
    re: /DialogContent[^>]*\[&>button\]:hidden/,
    why: "blunt child-button hide; use hideClose",
  },
  {
    id: "arbitrary-micro-text",
    re: /text-\[1[01]px\]/,
    why: "arbitrary micro text size; use text-micro / text-micro-lg or FieldLabel",
  },
  {
    id: "card-on-popover",
    re: /DialogContent className="[^"]*bg-card/,
    why: "bg-card on modal surface; use default bg-popover (or record spec-win)",
  },
  { id: "raw-textarea", re: /<textarea[\s>]/, why: "raw <textarea>; use shared Textarea" },
  // A dialog's scrolling body is DialogBody (visible bar, keyboard scroll).
  // no-scrollbar still exempts the older nested list regions.
  {
    id: "bare-dialog-scroll",
    re: /overflow-y-auto/,
    why: "hand-written dialog scroll region; use DialogBody, which keeps the scrollbar visible",
  },
];

// The dialog and textarea primitives own the contracts these rules police —
// auditing them would flag their own definitions (the shared Textarea IS the one legitimate raw <textarea>).
const PRIMITIVE_RE = /components[\\/]ui[\\/](dialog|textarea)\.tsx$/;

function* walk(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(tsx|ts)$/.test(e) && !/\.test\./.test(e)) yield p;
  }
}

// Drift rule (class-rules-lib.mjs): fails when it differs from audit-baseline.json.
const drift = checkDrift(
  ["DIALOG-SCROLL"],
  [...walk(ROOT)].map((f) => relative(process.cwd(), f).replace(/\\/g, "/")),
  {
    update: process.argv.includes("--update-baseline"),
    force: process.argv.includes("--force-baseline"),
  }
);

const hits = [];
for (const f of walk(ROOT)) {
  if (PRIMITIVE_RE.test(f)) continue;
  const src = readFileSync(f, "utf8");
  if (!src.includes("DialogContent") && !/<textarea[\s>]/.test(src)) continue;
  const lines = src.split("\n");
  lines.forEach((line, i) => {
    for (const r of RULES) {
      if (r.id === "bare-dialog-scroll" && line.includes("no-scrollbar")) continue;
      if (r.re.test(line))
        hits.push(`${relative(process.cwd(), f)}:${i + 1} [${r.id}] ${line.trim().slice(0, 140)}`);
    }
  });
}

// NOTE: hidden-Radix-close touch targets are pinned by scroll-contract tests
// per modal (jsdom class assertions), not by this grep gate — the custom
// close button often lives in an imported header component.

if (hits.length) {
  console.log(`MODAL-AUDIT FAIL — ${hits.length} hits:\n` + hits.join("\n"));
  process.exit(1);
}
if (!drift) process.exit(1);
console.log("MODAL-AUDIT PASS");
