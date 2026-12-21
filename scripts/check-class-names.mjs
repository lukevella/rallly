#!/usr/bin/env node
/**
 * Fails when a Tailwind class name is built from parts, such as
 * `gap-${size}` or "p-" + size.
 *
 * Tailwind and `cn build` read the source as text and only see complete class
 * names, so a token assembled at runtime gets no CSS and no merge rules. Whole
 * class names may be interpolated or concatenated freely.
 *
 * Two passes over each file's syntax tree:
 * - Class positions: class attributes, properties and variables (matched by
 *   name) and the arguments of cn, cva and similar functions. Constants,
 *   lookup tables and helpers declared in the same file are followed. Any
 *   value glued to its neighbour without whitespace is reported.
 * - Everywhere else: a template or concatenation that completes a known
 *   utility prefix (`gap-${n}`), which catches helpers whose result reaches a
 *   class position in another file.
 *
 * No rule in Biome or @shadcn/lint covers this: `require-static-classes` only
 * reads design system components, and reports complete imported constants.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCAN_ROOTS = ["apps", "packages"];
const SOURCE_FILE_PATTERN = /\.[cm]?[jt]sx?$/;
const IGNORED_DIRS = new Set([
  "node_modules",
  "dist",
  "out",
  "coverage",
  "generated",
  "public",
  "playwright-report",
  "test-results",
]);

/** className, containerClassName, classNames, class, sizeClasses, ... */
const CLASS_NAME_PATTERN = /(^c|C)lass(es|Names?)?$/;
const MERGE_FUNCTIONS = new Set([
  "cn",
  "cx",
  "clsx",
  "classNames",
  "twMerge",
  "twJoin",
]);
const VARIANT_FUNCTIONS = new Set(["cva", "tv"]);

/** String methods that return a different token than the source contains. */
const TOKEN_CHANGING_METHODS = new Set([
  "concat",
  "padEnd",
  "padStart",
  "repeat",
  "replace",
  "replaceAll",
  "slice",
  "substring",
  "toLowerCase",
  "toUpperCase",
]);

const UTILITY_PREFIX_PATTERN = new RegExp(
  `(?:^|\\s)(?:[\\w-]+:)*-?(?:${[
    "(?:min-|max-)?[wh]",
    "size|basis|grow|shrink|order|columns|aspect",
    "[mp][trblxyse]?|(?:gap|space|divide)(?:-[xy])?",
    "inset(?:-[xy])?|top|right|bottom|left|start|end|z",
    "(?:grid-(?:cols|rows|flow)|auto-(?:cols|rows))|(?:col|row)-(?:span|start|end)",
    "bg|text|font|leading|tracking|line-clamp|decoration|underline-offset",
    "border(?:-[trblxyse])?|rounded(?:-(?:[trblse]|[trbl][lr]|[se][se]))?|outline|ring|ring-offset",
    "from|via|to|fill|stroke|accent|caret|shadow|opacity|blur|backdrop-blur",
    "scale|rotate|translate(?:-[xyz])?|skew|origin|duration|delay|ease|animate|transition",
    "items|justify|content|self|place|object|overflow|cursor|scroll-[mp][trblxyse]?",
  ].join("|")})-\\[?$`,
);

const unwrap = (node) =>
  ts.isParenthesizedExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isSatisfiesExpression(node) ||
  ts.isNonNullExpression(node) ||
  ts.isTypeAssertionExpression(node)
    ? unwrap(node.expression)
    : node;

const isPlus = (node) =>
  ts.isBinaryExpression(node) &&
  node.operatorToken.kind === ts.SyntaxKind.PlusToken;

/**
 * Splits a template or a `+` chain into literal strings and expressions.
 * Returns null for any other node.
 */
function getParts(node) {
  if (ts.isTemplateExpression(node)) {
    return [
      node.head.text,
      ...node.templateSpans.flatMap((s) => [s.expression, s.literal.text]),
    ].filter((part) => part !== "");
  }
  if (isPlus(node)) {
    return [node.left, node.right].flatMap((operand) => {
      const inner = unwrap(operand);
      if (ts.isStringLiteralLike(inner)) {
        return inner.text === "" ? [] : [inner.text];
      }
      return getParts(inner) ?? [inner];
    });
  }
  return null;
}

const nameOf = (node) =>
  node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node))
    ? node.text
    : undefined;

const isClassName = (name) =>
  name !== undefined && CLASS_NAME_PATTERN.test(name);

const calleeName = (call) =>
  ts.isPropertyAccessExpression(call.expression)
    ? call.expression.name.text
    : nameOf(call.expression);

function getReturnedExpressions(fn) {
  if (!fn.body) return [];
  if (!ts.isBlock(fn.body)) return [fn.body];
  const returned = [];
  const visit = (node) => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression) {
      returned.push(node.expression);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn.body, visit);
  return returned;
}

/** Whether `node` is a lookup key or part of a non-class attribute (`key`). */
function isOtherValue(node) {
  const { parent } = node;
  if (
    parent &&
    ts.isElementAccessExpression(parent) &&
    parent.argumentExpression === node
  ) {
    return true;
  }
  const attribute = ts.findAncestor(node, ts.isJsxAttribute);
  return attribute !== undefined && !isClassName(nameOf(attribute.name));
}

export function findPartialClassNames(source, fileName) {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    /\.[cm]?ts$/.test(fileName) ? ts.ScriptKind.TS : ts.ScriptKind.TSX,
  );
  const findings = new Map();
  const visited = new Set();

  /** Same-file `const` initializers and functions, by name. */
  const declarations = new Map();
  const collectDeclarations = (node) => {
    let declared;
    if (ts.isVariableDeclaration(node)) declared = node.initializer;
    if (ts.isFunctionDeclaration(node)) declared = node;
    const name = declared && nameOf(node.name);
    if (name) {
      declarations.set(name, [...(declarations.get(name) ?? []), declared]);
    }
    ts.forEachChild(node, collectDeclarations);
  };
  collectDeclarations(sourceFile);

  const report = (node) => {
    const start = node.getStart(sourceFile);
    // A nested expression inside a reported one is the same mistake.
    for (const [from, finding] of findings) {
      if (from <= start && node.end <= finding.end) return;
      if (start <= from && finding.end <= node.end) findings.delete(from);
    }
    findings.set(start, {
      line: sourceFile.getLineAndCharacterOfPosition(start).line + 1,
      text: node.getText(sourceFile),
      end: node.end,
    });
  };

  /**
   * Whether every value of `part` is empty or has whitespace at `side`, so it
   * cannot join up with its neighbour there.
   */
  const isSeparated = (part, side) => {
    if (typeof part !== "string") {
      const node = unwrap(part);
      if (ts.isConditionalExpression(node)) {
        return (
          isSeparated(node.whenTrue, side) && isSeparated(node.whenFalse, side)
        );
      }
      if (ts.isStringLiteralLike(node)) {
        return node.text === "" || isSeparated(node.text, side);
      }
      const parts = getParts(node);
      if (!parts?.length) return false;
      return isSeparated(parts.at(side === "start" ? 0 : -1), side);
    }
    return side === "start" ? /^\s/.test(part) : /\s$/.test(part);
  };

  const hasGluedParts = (parts) =>
    parts.some(
      (part, i) =>
        i > 0 &&
        !isSeparated(parts[i - 1], "end") &&
        !isSeparated(part, "start"),
    );

  const checkFunction = (fn) => {
    for (const expression of getReturnedExpressions(fn)) {
      checkClassValue(expression);
    }
  };

  const checkCall = (node) => {
    const name = calleeName(node);
    if (MERGE_FUNCTIONS.has(name) || VARIANT_FUNCTIONS.has(name)) return;

    if (!ts.isPropertyAccessExpression(node.expression)) {
      checkClassValue(node.expression);
      return;
    }
    if (TOKEN_CHANGING_METHODS.has(name)) {
      report(node);
      return;
    }
    if (name === "join") {
      const separator = node.arguments[0] && unwrap(node.arguments[0]);
      if (
        !separator ||
        (ts.isStringLiteralLike(separator) && !/\s/.test(separator.text))
      ) {
        report(node);
        return;
      }
    }
    if (name === "map" || name === "flatMap") {
      for (const argument of node.arguments) checkClassValue(argument);
    }
    checkClassValue(node.expression.expression);
  };

  /**
   * Checks an expression whose value is a class string. `objectKeys` is true
   * where an object holds classes in its keys, as in `cn({ "p-2": active })`.
   */
  const checkClassValue = (expression, objectKeys = false) => {
    const node = unwrap(expression);
    if (visited.has(node)) return;
    visited.add(node);
    const recurse = (child) => checkClassValue(child, objectKeys);

    const parts = getParts(node);
    if (parts) {
      if (hasGluedParts(parts)) report(node);
      for (const part of parts) if (typeof part !== "string") recurse(part);
    } else if (ts.isConditionalExpression(node)) {
      recurse(node.whenTrue);
      recurse(node.whenFalse);
    } else if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) {
        recurse(node.left);
      }
      recurse(node.right);
    } else if (ts.isArrayLiteralExpression(node)) {
      node.elements.forEach(recurse);
    } else if (ts.isSpreadElement(node)) {
      recurse(node.expression);
    } else if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        if (objectKeys) {
          if (property.name && ts.isComputedPropertyName(property.name)) {
            checkClassValue(property.name.expression);
          }
        } else if (ts.isPropertyAssignment(property)) {
          checkClassValue(property.initializer);
        }
      }
    } else if (ts.isFunctionLike(node)) {
      checkFunction(node);
    } else if (ts.isIdentifier(node)) {
      for (const declared of declarations.get(node.text) ?? []) {
        checkClassValue(declared);
      }
    } else if (
      ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node)
    ) {
      recurse(node.expression);
    } else if (ts.isCallExpression(node)) {
      checkCall(node);
    }
  };

  const visit = (node) => {
    if (
      ts.isJsxAttribute(node) &&
      isClassName(nameOf(node.name)) &&
      node.initializer &&
      ts.isJsxExpression(node.initializer) &&
      node.initializer.expression
    ) {
      checkClassValue(node.initializer.expression);
    } else if (
      (ts.isPropertyAssignment(node) || ts.isVariableDeclaration(node)) &&
      isClassName(nameOf(node.name)) &&
      node.initializer
    ) {
      checkClassValue(node.initializer);
    } else if (
      ts.isFunctionDeclaration(node) &&
      isClassName(nameOf(node.name))
    ) {
      checkFunction(node);
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      isClassName(
        ts.isPropertyAccessExpression(node.left)
          ? node.left.name.text
          : nameOf(node.left),
      )
    ) {
      checkClassValue(node.right);
    } else if (ts.isCallExpression(node)) {
      const name = calleeName(node);
      const isClassList =
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isPropertyAccessExpression(node.expression.expression) &&
        node.expression.expression.name.text === "classList";
      if (MERGE_FUNCTIONS.has(name) || isClassList) {
        for (const argument of node.arguments) checkClassValue(argument, true);
      } else if (VARIANT_FUNCTIONS.has(name)) {
        for (const argument of node.arguments) checkClassValue(argument);
      }
    }

    const parts = isOtherValue(node) ? null : getParts(node);
    if (
      parts?.some(
        (part, i) =>
          typeof part === "string" &&
          i < parts.length - 1 &&
          UTILITY_PREFIX_PATTERN.test(part),
      )
    ) {
      report(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  return [...findings.values()]
    .map(({ line, text }) => ({ line, text }))
    .sort((a, b) => a.line - b.line);
}

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name) && !entry.name.startsWith(".")) {
        yield* walk(entryPath);
      }
    } else if (SOURCE_FILE_PATTERN.test(entry.name)) {
      yield entryPath;
    }
  }
}

function main() {
  let fileCount = 0;
  let findingCount = 0;
  for (const root of SCAN_ROOTS) {
    for (const file of walk(path.join(ROOT, root))) {
      fileCount++;
      const source = fs.readFileSync(file, "utf8");
      for (const { line, text } of findPartialClassNames(source, file)) {
        findingCount++;
        console.error(`${path.relative(ROOT, file)}:${line}  ${text}`);
      }
    }
  }

  if (findingCount > 0) {
    console.error(
      `\n${findingCount} class name(s) built from parts. Tailwind and cn only see complete class names in the source.\n` +
        "Use a lookup table or cva variants whose values are complete class names, or an inline style for a dynamic value.",
    );
    process.exit(1);
  }
  console.log(`Class names OK (${fileCount} files).`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
