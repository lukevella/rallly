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
import * as ts from "typescript/ast";
import { API } from "typescript/sync";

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

/**
 * String methods that return a different token than the source contains.
 * `concat` and `slice` are fine on an array.
 */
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

/** Array methods whose result holds the same elements as the receiver. */
const ELEMENT_KEEPING_METHODS = new Set(["concat", "filter", "slice"]);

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

const api = new API();

const unwrap = (node) =>
  ts.isParenthesizedExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isSatisfiesExpression(node) ||
  ts.isNonNullExpression(node) ||
  ts.isTypeAssertion(node)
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
      if (ts.isStringLiteralLikeNode(inner)) {
        return inner.text === "" ? [] : [inner.text];
      }
      return getParts(inner) ?? [inner];
    });
  }
  return null;
}

const nameOf = (node) =>
  node && (ts.isIdentifier(node) || ts.isStringLiteralLikeNode(node))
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
    node.forEachChild(visit);
  };
  fn.body.forEachChild(visit);
  return returned;
}

/** `string[]`, `readonly string[]`, `Array<string>` or `ReadonlyArray<string>`. */
const isArrayType = (type) =>
  type !== undefined &&
  (ts.isArrayTypeNode(type) ||
    (ts.isTypeReferenceNode(type) &&
      ["Array", "ReadonlyArray"].includes(nameOf(type.typeName))) ||
    (ts.isTypeOperatorNode(type) && isArrayType(type.type)));

const isScope = (node) =>
  ts.isSourceFile(node) ||
  ts.isBlock(node) ||
  ts.isModuleBlock(node) ||
  ts.isCaseBlock(node) ||
  ts.isCatchClause(node) ||
  ts.isIterationStatement(node, false) ||
  ts.isFunctionLike(node);

const isVarScope = (node) => ts.isSourceFile(node) || ts.isFunctionLike(node);

/** The node whose scope a variable, parameter or function is declared in. */
function getDeclarationScope(node) {
  const isVar =
    ts.isVariableDeclaration(node) &&
    ts.isVariableDeclarationList(node.parent) &&
    !(node.parent.flags & ts.NodeFlags.BlockScoped);
  return ts.findAncestor(node.parent, isVar ? isVarScope : isScope);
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
  using parsed = api.createSourceFile(fileName, source, {
    scriptKind: /\.[cm]?ts$/.test(fileName)
      ? ts.ScriptKind.TS
      : ts.ScriptKind.TSX,
  });
  const { sourceFile } = parsed;
  const findings = new Map();
  /** Visited nodes, by whether objects were read as class objects. */
  const visited = { true: new Set(), false: new Set() };

  /**
   * Scope node -> name -> initializers and functions declared there. A name
   * with no known value (a plain parameter) has none, but still shadows outer ones.
   */
  const scopes = new Map();
  /** The entries of `scopes` whose declared type is an array. */
  const arrayTyped = new Set();
  const collectDeclarations = (node) => {
    const isFunction = ts.isFunctionDeclaration(node);
    if (
      isFunction ||
      ts.isVariableDeclaration(node) ||
      ts.isParameterDeclaration(node) ||
      ts.isBindingElement(node)
    ) {
      const name = nameOf(node.name);
      if (name) {
        const scope = getDeclarationScope(node);
        const names = scopes.get(scope) ?? new Map();
        const declared = names.get(name) ?? [];
        if (isFunction) declared.push(node);
        else if (node.initializer) declared.push(node.initializer);
        if (!isFunction && isArrayType(node.type)) arrayTyped.add(declared);
        scopes.set(scope, names.set(name, declared));
      }
    }
    node.forEachChild(collectDeclarations);
  };
  collectDeclarations(sourceFile);

  /** Values of the declaration that `identifier` refers to in this file. */
  const resolve = (identifier) => {
    const scope = ts.findAncestor(identifier, (node) =>
      scopes.get(node)?.has(identifier.text),
    );
    return scope ? scopes.get(scope).get(identifier.text) : [];
  };

  /** A default is only a fallback: the caller may pass another type. */
  const isDefault = ({ parent }) =>
    ts.isParameterDeclaration(parent) || ts.isBindingElement(parent);

  const arrayResults = new Map();
  const isArray = (expression) => {
    const node = unwrap(expression);
    if (!arrayResults.has(node)) {
      // Holds while the node is being classified, so a cycle is not an array.
      arrayResults.set(node, false);
      arrayResults.set(node, classifyArray(node));
    }
    return arrayResults.get(node);
  };
  const classifyArray = (node) => {
    if (ts.isArrayLiteralExpression(node)) return true;
    if (ts.isConditionalExpression(node)) {
      return isArray(node.whenTrue) && isArray(node.whenFalse);
    }
    if (ts.isIdentifier(node)) {
      const declared = resolve(node);
      return (
        arrayTyped.has(declared) ||
        (declared.length > 0 &&
          declared.every((value) => !isDefault(value) && isArray(value)))
      );
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const name = calleeName(node);
      return (
        ["map", "flatMap", "filter", "split"].includes(name) ||
        (ELEMENT_KEEPING_METHODS.has(name) &&
          isArray(node.expression.expression))
      );
    }
    return false;
  };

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

  const canBeEmpty = (part) => {
    if (typeof part === "string") return part === "";
    const node = unwrap(part);
    if (ts.isConditionalExpression(node)) {
      return canBeEmpty(node.whenTrue) || canBeEmpty(node.whenFalse);
    }
    if (ts.isStringLiteralLikeNode(node)) return node.text === "";
    return getParts(node)?.every(canBeEmpty) ?? false;
  };

  /**
   * Whether every value of `part` is empty or has whitespace at `side`, so it
   * cannot join up with its neighbour there.
   */
  const isSeparated = (part, side) => {
    if (typeof part === "string") {
      return part === "" || (side === "start" ? /^\s/ : /\s$/).test(part);
    }
    const node = unwrap(part);
    if (ts.isConditionalExpression(node)) {
      return (
        isSeparated(node.whenTrue, side) && isSeparated(node.whenFalse, side)
      );
    }
    if (ts.isStringLiteralLikeNode(node)) return isSeparated(node.text, side);
    const parts = getParts(node);
    if (!parts) return false;
    // An empty part exposes the one behind it.
    const ordered = side === "start" ? parts : parts.toReversed();
    const solid = ordered.findIndex((p) => !canBeEmpty(p));
    return ordered
      .slice(0, solid === -1 ? undefined : solid + 1)
      .every((p) => isSeparated(p, side));
  };

  /** Whether two parts can touch, directly or across parts that are empty. */
  const hasGluedParts = (parts) =>
    parts.some((part, i) => {
      if (isSeparated(part, "end")) return false;
      for (const next of parts.slice(i + 1)) {
        if (!isSeparated(next, "start")) return true;
        if (!canBeEmpty(next)) return false;
      }
      return false;
    });

  const checkFunction = (fn, objectKeys) => {
    for (const expression of getReturnedExpressions(fn)) {
      checkClassValue(expression, objectKeys);
    }
  };

  const checkCall = (node, objectKeys) => {
    const name = calleeName(node);
    if (MERGE_FUNCTIONS.has(name) || VARIANT_FUNCTIONS.has(name)) return;

    if (!ts.isPropertyAccessExpression(node.expression)) {
      checkClassValue(node.expression, objectKeys);
      return;
    }
    const receiver = node.expression.expression;
    if (ELEMENT_KEEPING_METHODS.has(name) && isArray(receiver)) {
      checkClassValue(receiver, objectKeys);
      if (name === "concat") {
        for (const argument of node.arguments) {
          checkClassValue(argument, objectKeys);
        }
      }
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
        (ts.isStringLiteralLikeNode(separator) && !/\s/.test(separator.text))
      ) {
        report(node);
        return;
      }
    }
    if (name === "map" || name === "flatMap") {
      for (const argument of node.arguments) {
        checkClassValue(argument, objectKeys);
      }
    }
    checkClassValue(receiver);
  };

  /** Checks the values that `expression` can hold under the key `name`. */
  const checkMember = (expression, name, seen = new Set()) => {
    const node = unwrap(expression);
    if (seen.has(node)) return;
    seen.add(node);
    if (ts.isIdentifier(node)) {
      for (const value of resolve(node)) checkMember(value, name, seen);
    } else if (ts.isConditionalExpression(node)) {
      checkMember(node.whenTrue, name, seen);
      checkMember(node.whenFalse, name, seen);
    } else if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        if (ts.isSpreadAssignment(property)) {
          checkMember(property.expression, name, seen);
        } else if (ts.isPropertyAssignment(property)) {
          const key = ts.isComputedPropertyName(property.name)
            ? unwrap(property.name.expression)
            : property.name;
          const isUnknown =
            key !== property.name && !ts.isStringLiteralLikeNode(key);
          if (isUnknown || key.text === name) {
            checkClassValue(property.initializer);
          }
        }
      }
    } else {
      checkClassValue(node);
    }
  };

  /**
   * Checks an expression whose value is a class string. `objectKeys` is true
   * where an object holds classes in its keys, as in `cn({ "p-2": active })`.
   */
  const checkClassValue = (expression, objectKeys = false) => {
    const node = unwrap(expression);
    if (visited[objectKeys].has(node)) return;
    visited[objectKeys].add(node);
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
        if (ts.isSpreadAssignment(property)) {
          recurse(property.expression);
        } else if (objectKeys) {
          if (property.name && ts.isComputedPropertyName(property.name)) {
            checkClassValue(property.name.expression);
          }
        } else if (ts.isPropertyAssignment(property)) {
          checkClassValue(property.initializer);
        }
      }
    } else if (ts.isFunctionLike(node)) {
      checkFunction(node, objectKeys);
    } else if (ts.isIdentifier(node)) {
      resolve(node).forEach(recurse);
    } else if (ts.isPropertyAccessExpression(node)) {
      checkMember(node.expression, node.name.text);
    } else if (ts.isElementAccessExpression(node)) {
      const key = unwrap(node.argumentExpression);
      if (ts.isStringLiteralLikeNode(key))
        checkMember(node.expression, key.text);
      // Any value of the table, whatever the result is used for.
      else checkClassValue(node.expression);
    } else if (ts.isCallExpression(node)) {
      checkCall(node, objectKeys);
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
    node.forEachChild(visit);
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
