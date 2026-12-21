#!/usr/bin/env node
/**
 * Enforces the file vocabulary for apps/web/src/features/.
 *
 * Every feature directory (and any sub-concern directory within it) may only
 * contain the allowed file names below, co-located tests, and the directories
 * `components/` and `assets/` (whose contents are unrestricted).
 *
 * Every export from a `loaders.ts` is named with a `load*` prefix. Loaders
 * that redirect or throw take the bare prefix; loaders that return null for
 * a missing actor are `loadOptional*`.
 *
 * Every value export from a `mutations.ts` is an
 * `Effect.fn("<feature>.<exportName>")` or a `Data.TaggedError` class. Type
 * exports are free. Anything else needs an entry in
 * PROMISE_MUTATION_ALLOWLIST with the reason it stays Promise based.
 *
 * A useFilenamingConvention override in apps/web/biome.json mirrors this rule
 * at warn severity for in-editor feedback (JS/TS files only) — keep the two
 * in sync when the vocabulary changes.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const FEATURES_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../apps/web/src/features",
);

const ALLOWED_FILES = new Set([
  "data.ts",
  "loaders.ts",
  "mutations.ts",
  "actions.ts",
  "schema.ts",
  "types.ts",
  "ability.ts",
  "constants.ts",
  "utils.ts",
  "client.tsx",
  "service.ts",
]);

const TEST_FILE_PATTERN = /\.test\.tsx?$/;

const UNRESTRICTED_DIRS = new Set(["components", "assets"]);

const LOADER_DECLARATION_PATTERN =
  /^export\s+(?:const|let|function|async\s+function)\s+([A-Za-z0-9_$]+)/gm;
const LOADER_EXPORT_LIST_PATTERN = /^export\s*\{([^}]*)\}/gm;
const LOADER_STAR_EXPORT_PATTERN = /^export\s*\*/m;

/**
 * Exports of a `mutations.ts` that are not an `Effect.fn`, each with the
 * reason. Keyed by path under features/, then by export name. An entry whose
 * export no longer exists, or has become an Effect, fails the check, so the
 * list only shrinks.
 */
const JOINS_CALLER_TRANSACTION =
  "Takes the caller's Prisma.TransactionClient and runs inside another mutation's interactive transaction. Converts to an Effect that requires Transaction from lib/effect/db.ts (RAL-1854).";

const PROMISE_MUTATION_ALLOWLIST = {
  "activity/mutations.ts": {
    recordPollActivities: JOINS_CALLER_TRANSACTION,
  },
  "contact/group/mutations.ts": {
    lockContactGroup: JOINS_CALLER_TRANSACTION,
    joinContactGroup: JOINS_CALLER_TRANSACTION,
  },
  "email-queue/mutations.ts": {
    queueEmails: JOINS_CALLER_TRANSACTION,
  },
  "poll/invite/mutations.ts": {
    findPendingPollInvite: JOINS_CALLER_TRANSACTION,
    findPollInviteForParticipant: JOINS_CALLER_TRANSACTION,
    attachParticipantToInvite: JOINS_CALLER_TRANSACTION,
  },
  "poll/limit/mutations.ts": {
    checkOpenPollCapacity: JOINS_CALLER_TRANSACTION,
    assertOpenPollCapacity: JOINS_CALLER_TRANSACTION,
    OpenPollLimitError:
      "Thrown by assertOpenPollCapacity to roll back the caller's transaction, so it is an Error, not a tagged error in an Effect's error channel.",
    countAdoptableOpenPolls:
      "A count read that pairs with reportAdoptionOverLimit. The file was out of scope for the migration (RAL-1821).",
    reportAdoptionOverLimit:
      "Reporting only and never rejects. The file was out of scope for the migration (RAL-1821).",
  },
  "webhook/mutations.ts": {
    scheduleWebhookDispatch:
      "A synchronous fire-and-forget after() hook. It runs the Effect dispatcher through runEffect once the response is sent.",
  },
};

const offenders = [];
const loaderNameOffenders = [];
const mutationOffenders = [];

function loaderExportNames(source) {
  const names = [];
  for (const match of source.matchAll(LOADER_DECLARATION_PATTERN)) {
    names.push(match[1]);
  }
  for (const match of source.matchAll(LOADER_EXPORT_LIST_PATTERN)) {
    for (const entry of match[1].split(",")) {
      const trimmed = entry.trim();
      if (!trimmed || trimmed.startsWith("type ")) {
        continue;
      }
      // `local as exported` exports the alias; a bare name exports itself.
      const parts = trimmed.split(/\s+as\s+/);
      names.push(parts[parts.length - 1]);
    }
  }
  return names;
}

function checkLoaderExports(absolutePath, relativePath) {
  const source = fs.readFileSync(absolutePath, "utf8");
  if (LOADER_STAR_EXPORT_PATTERN.test(source)) {
    loaderNameOffenders.push(
      `${relativePath}: export * (names cannot be checked; export them explicitly)`,
    );
  }
  for (const name of loaderExportNames(source)) {
    if (!name.startsWith("load")) {
      loaderNameOffenders.push(`${relativePath}: ${name}`);
    }
  }
}

function hasModifier(node, kind) {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind)
  );
}

function isPropertyAccess(node, objectName, propertyName) {
  return (
    ts.isPropertyAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === objectName &&
    node.name.text === propertyName
  );
}

/**
 * Looks through wrappers that only change the type: `satisfies`, `as`,
 * parentheses and `!`.
 */
function unwrapExpression(node) {
  let expression = node;
  while (
    expression &&
    (ts.isSatisfiesExpression(expression) ||
      ts.isAsExpression(expression) ||
      ts.isParenthesizedExpression(expression) ||
      ts.isNonNullExpression(expression))
  ) {
    expression = expression.expression;
  }
  return expression;
}

/**
 * The span name of an applied `Effect.fn("<span>")(...)`, or undefined when
 * the initializer is anything else. Type-only wrappers around the applied
 * call or around the `Effect.fn("<span>")` factory are looked through.
 */
function effectFnSpanName(initializer) {
  const applied = unwrapExpression(initializer);
  if (!applied || !ts.isCallExpression(applied)) {
    return undefined;
  }
  const call = unwrapExpression(applied.expression);
  if (!ts.isCallExpression(call)) {
    return undefined;
  }
  const [spanName] = call.arguments;
  if (
    isPropertyAccess(call.expression, "Effect", "fn") &&
    spanName &&
    ts.isStringLiteralLike(spanName)
  ) {
    return spanName.text;
  }
  return undefined;
}

function isTaggedErrorClass(node) {
  const heritage = node.heritageClauses?.find(
    (clause) => clause.token === ts.SyntaxKind.ExtendsKeyword,
  );
  const base = heritage?.types[0]?.expression;
  return (
    base !== undefined &&
    ts.isCallExpression(base) &&
    isPropertyAccess(base.expression, "Data", "TaggedError")
  );
}

/**
 * Reads the value exports of a `mutations.ts` from the TypeScript syntax tree,
 * so text inside a string or a comment is never taken for a declaration and
 * every binding of a declaration is seen. Each entry is
 * `{ name, spanName?, isTaggedError? }`; `unsupported` lists the export forms
 * the check refuses because the exported names cannot be read from them.
 */
function mutationValueExports(absolutePath, source) {
  const sourceFile = ts.createSourceFile(
    absolutePath,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const exports = [];
  const unsupported = new Set();

  for (const statement of sourceFile.statements) {
    if (ts.isExportAssignment(statement)) {
      unsupported.add("export default");
      continue;
    }
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      const isTypeOnly =
        statement.isTypeOnly ||
        (clause !== undefined &&
          ts.isNamedExports(clause) &&
          clause.elements.every((element) => element.isTypeOnly));
      if (!isTypeOnly) {
        unsupported.add(clause ? "export { }" : "export *");
      }
      continue;
    }
    if (!hasModifier(statement, ts.SyntaxKind.ExportKeyword)) {
      continue;
    }
    if (hasModifier(statement, ts.SyntaxKind.DefaultKeyword)) {
      unsupported.add("export default");
      continue;
    }
    if (
      ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement)
    ) {
      continue;
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name)) {
          unsupported.add("a destructured export");
          continue;
        }
        exports.push({
          name: declaration.name.text,
          spanName: effectFnSpanName(declaration.initializer),
        });
      }
      continue;
    }
    if (ts.isClassDeclaration(statement) && statement.name) {
      exports.push({
        name: statement.name.text,
        isTaggedError: isTaggedErrorClass(statement),
      });
      continue;
    }
    if (
      (ts.isFunctionDeclaration(statement) ||
        ts.isEnumDeclaration(statement) ||
        ts.isModuleDeclaration(statement)) &&
      statement.name
    ) {
      exports.push({ name: statement.name.text });
      continue;
    }
    unsupported.add(
      `an export the check cannot read (${statement.getText().slice(0, 40)})`,
    );
  }

  return { exports, unsupported };
}

function checkMutationExports(absolutePath, relativePath) {
  const source = fs.readFileSync(absolutePath, "utf8");
  const allowlist = PROMISE_MUTATION_ALLOWLIST[relativePath] ?? {};
  const seen = new Set();
  const { exports, unsupported } = mutationValueExports(absolutePath, source);

  for (const form of unsupported) {
    mutationOffenders.push(
      `${relativePath}: ${form} (export each mutation where it is declared, one name per binding)`,
    );
  }

  for (const { name, spanName, isTaggedError } of exports) {
    seen.add(name);
    // Own entries only: an export named `toString` must not match
    // Object.prototype.
    const isAllowlisted = Object.hasOwn(allowlist, name);

    if (spanName !== undefined || isTaggedError) {
      if (isAllowlisted) {
        mutationOffenders.push(
          `${relativePath}: ${name} is on the allowlist but no longer needs it; remove the entry`,
        );
      } else if (
        spanName !== undefined &&
        (spanName.startsWith(".") || !spanName.endsWith(`.${name}`))
      ) {
        mutationOffenders.push(
          `${relativePath}: ${name} has the span name "${spanName}"; name it "<feature>.${name}"`,
        );
      }
      continue;
    }
    if (!isAllowlisted) {
      mutationOffenders.push(`${relativePath}: ${name} is not an Effect.fn`);
    }
  }

  for (const name of Object.keys(allowlist)) {
    if (!seen.has(name)) {
      mutationOffenders.push(
        `${relativePath}: ${name} is on the allowlist but is not exported; remove the entry`,
      );
    }
  }
}

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) {
      continue;
    }
    const absolutePath = path.join(dir, entry.name);
    const relativePath = path
      .relative(FEATURES_DIR, absolutePath)
      .split(path.sep)
      .join("/");
    if (entry.isDirectory()) {
      if (UNRESTRICTED_DIRS.has(entry.name)) {
        continue;
      }
      walk(absolutePath);
    } else if (
      !ALLOWED_FILES.has(entry.name) &&
      !TEST_FILE_PATTERN.test(entry.name)
    ) {
      offenders.push(relativePath);
    } else if (entry.name === "loaders.ts") {
      checkLoaderExports(absolutePath, relativePath);
    } else if (entry.name === "mutations.ts") {
      checkMutationExports(absolutePath, relativePath);
    }
  }
}

for (const entry of fs.readdirSync(FEATURES_DIR, { withFileTypes: true })) {
  if (entry.name.startsWith(".")) {
    continue;
  }
  if (entry.isDirectory()) {
    walk(path.join(FEATURES_DIR, entry.name));
  } else {
    offenders.push(entry.name);
  }
}

if (offenders.length > 0) {
  console.error(
    `Found ${offenders.length} file(s) in apps/web/src/features/ that don't match the feature folder vocabulary:\n`,
  );
  for (const offender of offenders.sort()) {
    console.error(`  apps/web/src/features/${offender}`);
  }
  console.error(
    `\nAllowed files: ${[...ALLOWED_FILES].join(", ")}, *.test.ts, *.test.tsx`,
  );
  console.error(
    "Allowed directories: components/, assets/, or a sub-concern directory following the same vocabulary.",
  );
  console.error(
    "Move the file into components/, rename it to a vocabulary file, or extract it out of features/.",
  );
  process.exit(1);
}

if (loaderNameOffenders.length > 0) {
  console.error(
    `Found ${loaderNameOffenders.length} loader export(s) without the load* prefix:\n`,
  );
  for (const offender of loaderNameOffenders.sort()) {
    console.error(`  apps/web/src/features/${offender}`);
  }
  console.error(
    "\nEvery export from a loaders.ts is named load*. Loaders that redirect or throw take the bare prefix; loaders that return null for a missing actor are loadOptional*.",
  );
  process.exit(1);
}

for (const relativePath of Object.keys(PROMISE_MUTATION_ALLOWLIST)) {
  if (!fs.existsSync(path.join(FEATURES_DIR, relativePath))) {
    mutationOffenders.push(
      `${relativePath}: the file is on the allowlist but does not exist; remove the entry`,
    );
  }
}

if (mutationOffenders.length > 0) {
  console.error(
    `Found ${mutationOffenders.length} mutations.ts export(s) that break the Effect-only rule:\n`,
  );
  for (const offender of mutationOffenders.sort()) {
    console.error(`  apps/web/src/features/${offender}`);
  }
  console.error(
    '\nEvery value export from a mutations.ts is `export const name = Effect.fn("<feature>.name")(...)` or a `Data.TaggedError` class. Convert the export, or add it to PROMISE_MUTATION_ALLOWLIST in scripts/check-feature-structure.mjs with the reason it stays Promise based.',
  );
  process.exit(1);
}

console.log("Feature folder structure OK");
