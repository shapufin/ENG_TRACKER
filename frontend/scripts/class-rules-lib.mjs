// Drift rules of the theme plan (section 4). Parsed with the TypeScript AST, so a class list split over
// cn() arguments, nested arrays, ternaries, `+`, templates or constants of the same file reads as one.
//
//   EDGE-ALPHA     border-border/NN, divide-border/NN
//   CARD-SHELL     rounded-xl + border + bg-card in one class expression, outside components/ui/
//   RAW-SHADOW     a bare, sized or arbitrary shadow class, outside components/ui/
//   DIALOG-SCROLL  a hand-written scroll class inside a dialog or sheet, outside components/ui/
//   RAW-LABEL      a size class on <Label>
//
// Every rule is strict outside admin: any hit fails. Admin hits are counted in the baseline.
// audit-baseline.json counts what is known, per rule, file and matched token (the whole expression for
// CARD-SHELL and RAW-LABEL). The audit fails above it (new drift) and below it (stale). `--update-baseline`
// only lowers or removes entries; `--force-baseline` records whatever is there.
import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

export const BASELINE_PATH = new URL("./audit-baseline.json", import.meta.url);

// No baseline entry allows these outside admin paths.
const STRICT_RULES = new Set([
  "EDGE-ALPHA",
  "CARD-SHELL",
  "RAW-SHADOW",
  "DIALOG-SCROLL",
  "RAW-LABEL",
]);
const CLASS_CALLS = new Set(["cn", "clsx", "cva", "twMerge"]);
const EDGE_ALPHA = /^(?:border(?:-[trblxyse])?|divide)-border\/(?:\d+|\[.+\])$/;
const RAW_SHADOW = /^shadow(?:-(?:2xs|xs|sm|md|lg|xl|2xl|\[.+\]))?$/;
// A shadow made only of inset layers is a stripe, not elevation. Commas inside `rgb(…)` split nothing.
const INSET_ONLY = /^shadow-\[inset(?:[^,(]|\((?:[^()]|\([^()]*\))*\)|,inset)*\]$/;
const isRawShadow = (token) => RAW_SHADOW.test(token) && !INSET_ONLY.test(token);
const SCROLL = /^overflow(?:-y)?-(?:auto|scroll)$/;
const DIALOG_TAGS = new Set(["DialogContent", "SheetContent", "AlertDialogContent", "FormDialog"]);
const LABEL_SIZE =
  /^text-(?:xs|sm|base|lg|\d?xl|micro(?:-lg)?|dense|page-title|kpi|\[[\d.]+(?:px|rem)\])$/;

/** `sm:hover:!x` -> `x`; a colon inside `[...]` is not a variant separator. */
const baseClass = (token) =>
  token
    .split(/:(?![^[]*\])/)
    .pop()
    .replace(/^!|!$/g, "");
const words = (text) => text.split(/\s+/).filter(Boolean);
const split = (text) => words(text).map(baseClass);

/** One line, the same however the formatter wraps it. */
const normalise = (text) =>
  text
    .replace(/\s+/g, " ")
    .replace(/([([{]) /g, "$1")
    .replace(/,? ([)\]}])/g, "$1")
    .trim();

const isString = (n) => ts.isStringLiteralLike(n) || ts.isTemplateExpression(n);
const isClassCall = (n) =>
  ts.isCallExpression(n) && ts.isIdentifier(n.expression) && CLASS_CALLS.has(n.expression.text);
const isStringList = (n) =>
  ts.isArrayLiteralExpression(n) &&
  n.elements.length > 0 &&
  n.elements.every((e) => isString(e) || isStringList(e));
const isJoin = (n) =>
  ts.isCallExpression(n) &&
  ts.isPropertyAccessExpression(n.expression) &&
  n.expression.name.text === "join" &&
  ts.isArrayLiteralExpression(n.expression.expression);
/** Drops `as const`, `satisfies`, parentheses and `!`. */
const unwrap = (n) =>
  ts.isAsExpression(n) ||
  ts.isSatisfiesExpression(n) ||
  ts.isParenthesizedExpression(n) ||
  ts.isNonNullExpression(n)
    ? unwrap(n.expression)
    : n;
const isInitialiser = (n) =>
  isString(n) ||
  isClassCall(n) ||
  isJoin(n) ||
  ts.isArrayLiteralExpression(n) ||
  ts.isObjectLiteralExpression(n) ||
  ts.isConditionalExpression(n) ||
  ts.isBinaryExpression(n);
const isClassAttribute = (n) => ts.isJsxAttribute(n) && /(^c|C)lassName$/.test(n.name.getText());
const isUnit = (n) =>
  isClassAttribute(n) ||
  isClassCall(n) ||
  isStringList(n) ||
  isJoin(n) ||
  isString(n) ||
  (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken);

/** Every string that can reach the class list of `node`, following constants of the same file. */
function strings(node, constants, seen = new Set()) {
  const out = [];
  const visit = (n) => {
    if (ts.isTypeNode(n)) return;
    if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n))
      out.push(n.text);
    else if (ts.isIdentifier(n)) {
      if (!constants.has(n.text) || seen.has(n.text)) return;
      seen.add(n.text);
      out.push(...strings(constants.get(n.text), constants, seen));
      seen.delete(n.text);
    } else if (ts.isPropertyAccessExpression(n)) {
      // `S.edge` reads that one entry of a constant object; a property name is never a constant.
      const object = ts.isIdentifier(n.expression) && constants.get(n.expression.text);
      const entry =
        object &&
        ts.isObjectLiteralExpression(object) &&
        object.properties.find((p) => p.name?.text === n.name.text);
      if (entry) visit(entry.initializer ?? entry.name);
      else visit(n.expression);
    } else if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name)) visit(n.initializer);
    else ts.forEachChild(n, visit);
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
  const push = (node, rule, text, key = normalise(text)) =>
    out.push({
      rule,
      file,
      line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
      text: text.replace(/\s+/g, " ").slice(0, 100),
      key,
    });

  const constants = new Map();
  const collect = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      const value = unwrap(n.initializer);
      if (isInitialiser(value)) constants.set(n.name.text, value);
    }
    ts.forEachChild(n, collect);
  };
  collect(sf);

  // Token rules count each occurrence once, where it is written.
  const perToken = (n) => {
    if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n))
      for (const word of words(n.text)) {
        const token = baseClass(word);
        if (EDGE_ALPHA.test(token)) push(n, "EDGE-ALPHA", word, word);
        if (!inUi && isRawShadow(token)) push(n, "RAW-SHADOW", word, word);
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
      if (inDialog)
        for (const token of tokens)
          if (SCROLL.test(token)) push(n, "DIALOG-SCROLL", n.getText(sf), token);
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
    // The whole subtree, so the content's own classes and element props (a footer) count too.
    const opening = ts.isJsxElement(n) ? n.openingElement : n;
    const dialog =
      inDialog ||
      ((ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) && DIALOG_TAGS.has(tagOf(opening)));
    ts.forEachChild(n, (child) => perUnit(child, dialog));
  };
  perUnit(sf, false);
  return out;
}

export const isAdmin = (path) => /admin/i.test(path);

export function countByKey(violations) {
  const counts = {};
  for (const { rule, file, key } of violations) {
    const keys = ((counts[rule] ??= {})[file] ??= {});
    keys[key] = (keys[key] ?? 0) + 1;
  }
  return counts;
}

/** `over`: more than the baseline allows. `stale`: the baseline allows more than there is. */
export function compareBaseline(counts, baseline, rules, excluded = () => false) {
  const over = [];
  const stale = [];
  for (const rule of rules) {
    const found = counts[rule] ?? {};
    const known = baseline[rule] ?? {};
    for (const file of new Set([...Object.keys(found), ...Object.keys(known)].sort())) {
      if (excluded(file)) continue;
      const keys = new Set([...Object.keys(found[file] ?? {}), ...Object.keys(known[file] ?? {})]);
      for (const key of [...keys].sort()) {
        const count = found[file]?.[key] ?? 0;
        const allowed = known[file]?.[key] ?? 0;
        if (count > allowed) over.push({ rule, file, key, count, allowed });
        if (count < allowed) stale.push({ rule, file, key, count, allowed });
      }
    }
  }
  return { over, stale };
}

/** The new entries of one rule. Without `force` a count only goes down. */
function rewrite(found = {}, known = {}, force, excluded) {
  const next = {};
  for (const file of Object.keys({ ...known, ...found }).sort()) {
    if (excluded(file)) {
      if (known[file]) next[file] = known[file];
      continue;
    }
    const keys = Object.keys((force ? found[file] : known[file]) ?? {}).sort();
    const entries = keys
      .map((key) => {
        const count = found[file]?.[key] ?? 0;
        return [key, force ? count : Math.min(count, known[file][key])];
      })
      .filter(([, count]) => count > 0);
    if (entries.length) next[file] = Object.fromEntries(entries);
  }
  return next;
}

/** Prints the counts of `rules`; returns false when they differ from the baseline. */
export function checkDrift(
  rules,
  files,
  { update = false, force = false, excluded = () => false, baselinePath = BASELINE_PATH } = {}
) {
  const found = files
    .flatMap((f) => findDrift(readFileSync(f, "utf8"), f))
    .filter((v) => rules.includes(v.rule));
  const counts = countByKey(found);
  let baseline = {};
  try {
    baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (update || force) {
    for (const rule of rules)
      baseline[rule] = rewrite(counts[rule], baseline[rule], force, excluded);
    writeFileSync(baselinePath, JSON.stringify(baseline, null, 2) + "\n");
  }
  const total = (byFile, admin) =>
    Object.entries(byFile ?? {})
      .filter(([file]) => !excluded(file) && isAdmin(file) === admin)
      .flatMap(([, keys]) => Object.values(keys))
      .reduce((sum, n) => sum + n, 0);
  for (const rule of rules)
    console.log(
      `WARN ${rule}: non-admin ${total(counts[rule], false)} (baseline ${total(baseline[rule], false)}), ` +
        `admin ${total(counts[rule], true)} (baseline ${total(baseline[rule], true)})`
    );
  const allowed = { ...baseline };
  for (const rule of rules)
    if (STRICT_RULES.has(rule))
      allowed[rule] = Object.fromEntries(
        Object.entries(baseline[rule] ?? {}).filter(([file]) => isAdmin(file))
      );
  const { over, stale } = compareBaseline(counts, allowed, rules, excluded);
  for (const { rule, file, key, count, allowed } of over) {
    console.log(`FAIL ${rule} ${file}: ${count} of \`${key}\`, baseline ${allowed}`);
    for (const v of found.filter((x) => x.rule === rule && x.file === file && x.key === key))
      console.log(`  ${file}:${v.line}  ${v.text}`);
  }
  for (const { rule, file, key, count, allowed } of stale)
    console.log(
      `FAIL ${rule} ${file}: stale baseline, ${count} of \`${key}\` left of ${allowed}; ` +
        "run this audit with --update-baseline"
    );
  return over.length === 0 && stale.length === 0;
}
