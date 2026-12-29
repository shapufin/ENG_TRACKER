// Drift rules of the theme plan (section 4). Parsed with the TypeScript AST, so a class list split over
// cn() arguments, nested arrays, ternaries, `+`, templates or constants of the same file reads as one.
//
//   EDGE-ALPHA     border-border/NN, divide-border/NN
//   CARD-SHELL     rounded-xl + border + bg-card in one class expression, outside components/ui/
//   RAW-SHADOW     shadow-(2xs|xs|sm|md|lg), outside components/ui/
//   DIALOG-SCROLL  overflow-y-auto inside <DialogContent>, outside components/ui/
//   RAW-LABEL      a size class on <Label>
//
// Each rule only warns for what is already in audit-baseline.json; anything above it fails the audit.
import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

export const BASELINE_PATH = new URL("./audit-baseline.json", import.meta.url);

const CLASS_CALLS = new Set(["cn", "clsx", "cva", "twMerge"]);
const EDGE_ALPHA = /^(?:border(?:-[trblxyse])?|divide)-border\/(?:\d+|\[.+\])$/;
const RAW_SHADOW = /^shadow-(?:2xs|xs|sm|md|lg)$/;
const LABEL_SIZE = /^text-(?:xs|sm|base|lg|\d?xl|micro(?:-lg)?|dense|\[[\d.]+(?:px|rem)\])$/;

/** `sm:hover:!x` -> `x`; a colon inside `[...]` is not a variant separator. */
const baseClass = (token) =>
  token
    .split(/:(?![^[]*\])/)
    .pop()
    .replace(/^!|!$/g, "");
const split = (text) => text.split(/\s+/).filter(Boolean).map(baseClass);

const isString = (n) => ts.isStringLiteralLike(n) || ts.isTemplateExpression(n);
const isClassCall = (n) =>
  ts.isCallExpression(n) && ts.isIdentifier(n.expression) && CLASS_CALLS.has(n.expression.text);
const isStringList = (n) =>
  ts.isArrayLiteralExpression(n) &&
  n.elements.length > 0 &&
  n.elements.every((e) => isString(e) || isStringList(e));
const isClassAttribute = (n) => ts.isJsxAttribute(n) && /(^c|C)lassName$/.test(n.name.getText());
const isUnit = (n) =>
  isClassAttribute(n) ||
  isClassCall(n) ||
  isStringList(n) ||
  isString(n) ||
  (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken);

/** Every string that can reach the class list of `node`, following constants of the same file. */
function strings(node, constants, seen = new Set()) {
  const out = [];
  const visit = (n) => {
    if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n))
      out.push(n.text);
    else if (ts.isIdentifier(n) && constants.has(n.text) && !seen.has(n.text)) {
      seen.add(n.text);
      out.push(...strings(constants.get(n.text), constants, seen));
      seen.delete(n.text);
    } else ts.forEachChild(n, visit);
  };
  visit(node);
  return out;
}

export function findDrift(src, path = "src/x.tsx") {
  const file = path.replace(/\\/g, "/");
  const kind = file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, kind);
  const inUi = file.includes("components/ui/");
  const out = [];
  const push = (node, rule, text) =>
    out.push({
      rule,
      file,
      line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
      text: text.replace(/\s+/g, " ").slice(0, 100),
    });

  const constants = new Map();
  const collect = (n) => {
    if (
      ts.isVariableDeclaration(n) &&
      ts.isIdentifier(n.name) &&
      n.initializer &&
      (isString(n.initializer) || isStringList(n.initializer) || isClassCall(n.initializer))
    )
      constants.set(n.name.text, n.initializer);
    ts.forEachChild(n, collect);
  };
  collect(sf);

  // Token rules count each occurrence once, where it is written.
  const perToken = (n) => {
    if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n))
      for (const token of split(n.text)) {
        if (EDGE_ALPHA.test(token)) push(n, "EDGE-ALPHA", token);
        if (!inUi && RAW_SHADOW.test(token)) push(n, "RAW-SHADOW", token);
      }
    ts.forEachChild(n, perToken);
  };
  perToken(sf);

  const tagOf = (n) =>
    ts.isJsxElement(n) ? n.openingElement.tagName.getText(sf) : n.tagName?.getText(sf);
  const perUnit = (n, inDialog) => {
    if (!inUi && isUnit(n)) {
      const tokens = new Set(strings(n, constants).flatMap(split));
      const has = (re) => [...tokens].some((t) => re.test(t));
      if (has(/^rounded-xl$/) && has(/^border(?:-\d+)?$/) && has(/^bg-card(?:\/\d+)?$/))
        push(n, "CARD-SHELL", n.getText(sf));
      if (inDialog && tokens.has("overflow-y-auto") && !tokens.has("no-scrollbar"))
        push(n, "DIALOG-SCROLL", n.getText(sf));
      return;
    }
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && tagOf(n) === "Label") {
      const attr = n.attributes.properties.find(isClassAttribute);
      if (
        attr &&
        strings(attr, constants)
          .flatMap(split)
          .some((t) => LABEL_SIZE.test(t))
      )
        push(n, "RAW-LABEL", attr.getText(sf));
    }
    if (ts.isJsxElement(n) && tagOf(n) === "DialogContent") {
      perUnit(n.openingElement, inDialog);
      n.children.forEach((child) => perUnit(child, true));
      return;
    }
    ts.forEachChild(n, (child) => perUnit(child, inDialog));
  };
  perUnit(sf, false);
  return out;
}

export const isAdmin = (path) => /admin/i.test(path);

export function countByFile(violations) {
  const counts = {};
  for (const { rule, file } of violations) {
    counts[rule] ??= {};
    counts[rule][file] = (counts[rule][file] ?? 0) + 1;
  }
  return counts;
}

export function aboveBaseline(counts, baseline) {
  return Object.entries(counts).flatMap(([rule, files]) =>
    Object.entries(files)
      .map(([file, count]) => ({ rule, file, count, allowed: baseline[rule]?.[file] ?? 0 }))
      .filter((entry) => entry.count > entry.allowed)
  );
}

/** Prints the counts of `rules`; returns false when a file has more than its baseline. */
export function checkDrift(rules, files, { update = false } = {}) {
  const found = files
    .flatMap((f) => findDrift(readFileSync(f, "utf8"), f))
    .filter((v) => rules.includes(v.rule));
  const counts = countByFile(found);
  let baseline = {};
  try {
    baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (update) {
    for (const rule of rules)
      baseline[rule] = Object.fromEntries(Object.entries(counts[rule] ?? {}).sort());
    writeFileSync(BASELINE_PATH, JSON.stringify(baseline, null, 2) + "\n");
  }
  const total = (byFile, admin) =>
    Object.entries(byFile ?? {})
      .filter(([file]) => isAdmin(file) === admin)
      .reduce((sum, [, n]) => sum + n, 0);
  for (const rule of rules)
    console.log(
      `WARN ${rule}: non-admin ${total(counts[rule], false)} (baseline ${total(baseline[rule], false)}), ` +
        `admin ${total(counts[rule], true)} (baseline ${total(baseline[rule], true)})`
    );
  const over = aboveBaseline(counts, baseline);
  for (const { rule, file, count, allowed } of over) {
    console.log(`FAIL ${rule} ${file}: ${count} found, baseline ${allowed}`);
    for (const v of found.filter((x) => x.rule === rule && x.file === file))
      console.log(`  ${file}:${v.line}  ${v.text}`);
  }
  return over.length === 0;
}
