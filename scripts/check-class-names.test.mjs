// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the strings are source code under test

import assert from "node:assert/strict";
import { test } from "node:test";
import { findPartialClassNames } from "./check-class-names.mjs";

const BAD = {
  "interpolation at the end of a token": "<div className={`flex gap-${n}`} />",
  "interpolation inside a token": "<div className={`bg-${color}-500`} />",
  "interpolated arbitrary value": "<div className={`w-[${x}px]`} />",
  "interpolated variant": '<div className={cn(`${bp}:flex`, "p-2")} />',
  "two interpolations with no space": "<div className={`${a}${b}`} />",
  "conditional suffix": '<div className={`p-${big ? "4" : "2"}`} />',
  "partial token from a lookup table":
    'const sizes = { sm: "2" }; <div className={`p-${sizes[size]}`} />',
  "string concatenation": '<div className={"p-" + size} />',
  "concatenation in the middle": 'cn("flex bg-" + color + "-500")',
  "join without whitespace": '<div className={["p", size].join("-")} />',
  "join with the default comma": '<div className={["p-2", "m-2"].join()} />',
  "token built in a map callback":
    '<div className={sides.map((s) => `p${s}-2`).join(" ")} />',
  "replace on a class string": 'cn(base.replace("sm", size))',
  "concat method": 'cn("p-".concat(size))',
  "conditional argument": "cn(active && `gap-${n}`)",
  "computed object key": "cn({ [`gap-${n}`]: active })",
  "cva base": "cva(`gap-${n}`)",
  "cva variant value": 'cva("flex", { variants: { size: { sm: `p-${n}` } } })',
  "cva compound variant":
    'cva("flex", { compoundVariants: [{ size: "sm", class: `p-${n}` }] })',
  "class prop with another name": "<Foo containerClassName={`p-${n}`} />",
  "classNames object": "<Foo classNames={{ root: `p-${n}` }} />",
  "class name in a props object": "const props = { className: `p-${n}` };",
  "local variable": "const size = `p-${n}`; <div className={size} />",
  "table with built values":
    "const t = { a: `p-${n}` }; <div className={t[key]} />",
  "local helper function":
    "function size(n) { return `p-${n}`; } <div className={size(2)} />",
  "helper named for classes":
    "export const getSizeClassName = (n) => `p-${n}`;",
  "className render function": "<Foo className={(s) => cn(`p-${s.n}`)} />",
  "className assignment": "el.className = `p-${n}`;",
  "classList call": "el.classList.add(`p-${n}`);",
  "utility built outside a class position":
    "export const spacing = (n) => `gap-${n}`;",
};

const GOOD = {
  "whole class interpolation":
    '<div className={`flex ${active ? "bg-muted" : ""}`} />',
  "conditional that carries its own space":
    '<div className={`flex${active ? " bg-muted" : ""}`} />',
  "whole class constants": "<div className={`${panelClassName} lg:h-9`} />",
  "concatenation with a space": '<div className={"flex " + className} />',
  "plain cn call": 'cn("p-2", className, active && "m-2")',
  "join with a space": '<div className={["p-2", "m-2"].join(" ")} />',
  "filter then join": '<div className={[a, b].filter(Boolean).join(" ")} />',
  "table of whole classes":
    'const t = { sm: "p-2", lg: "p-4" }; <div className={t[size]} />',
  "inline style": '<div className="w-(--w)" style={{ width: `${x}px` }} />',
  "CSS variable": "<div style={{ [`--col-${n}`]: `${x}px` }} />",
  "template in a condition": 'cn(key === `a-${n}` && "p-2")',
  "template in a lookup key": "cn(t[`gap-${n}`])",
  "link and id": "<a id={`option-${id}`} href={`/polls/${id}`}>x</a>",
  "key that starts like a utility": "<li key={`order-${id}`} />",
  "multiline template": "<div className={`\n  flex\n  ${a}\n  ${b}\n`} />",
  "recursive helper":
    'const f = (n) => (n ? f(n - 1) : "p-2"); <div className={f(2)} />',
};

for (const [name, source] of Object.entries(BAD)) {
  test(`reports: ${name}`, () => {
    assert.equal(findPartialClassNames(source, "example.tsx").length, 1);
  });
}

for (const [name, source] of Object.entries(GOOD)) {
  test(`allows: ${name}`, () => {
    assert.deepEqual(findPartialClassNames(source, "example.tsx"), []);
  });
}

test("reports the line of the token", () => {
  const [finding] = findPartialClassNames(
    "const a = 1;\n\n<div className={`gap-${n}`} />;",
    "example.tsx",
  );
  assert.equal(finding.line, 3);
  assert.equal(finding.text, "`gap-${n}`");
});
