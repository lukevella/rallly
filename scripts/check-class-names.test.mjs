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
  "optional space between two tokens":
    '<div className={`flex${active ? " " : ""}${extra}`} />',
  "optional space inside a nested template":
    '<div className={`flex${`${active ? " " : ""}${extra}`}`} />',
  "computed key in an object spread": "cn({ ...{ [`p${side}-2`]: active } })",
  "built value in a table spread":
    "<div className={{ ...{ a: `p${side}-2` } }[key]} />",
  "computed key in a class object variable":
    "const flags = { [`p${side}-2`]: active }; cn(flags);",
  "computed key in an object returned by a helper":
    "const flags = (side) => ({ [`p${side}-2`]: true }); cn(flags(side));",
  "table read through cn": "const t = { a: `p${side}-2` }; cn(t[key]);",
  "object used as both a class object and a table":
    "const t = { a: `p${side}-2` }; cn(t); cn(t.a);",
  "built token inside an array concat": 'cn(["p-2"].concat([`p${side}-2`]))',
  "slice on a class string": 'const c = "p-2 m-2"; cn(c.slice(0, 3));',
  "concat on a self-referencing variable": "const a = a.concat(b); cn(a);",
  "parameter default":
    "function A(c = `p${side}-2`) { return <div className={c} />; }",
  "destructured prop default":
    "function A({ c = `p${side}-2` }) { return <div className={c} />; }",
  "slice on a parameter with an array default":
    'function A(c = ["p-2"]) { return cn(c.slice(1)); }',
  "slice on a prop with an array default":
    'function A({ c = ["p-2"] }) { return cn(c.slice(1)); }',
  "slice on a parameter typed as a string or an array":
    'function A(c: string | string[] = ["p-2"]) { return cn(c.slice(1)); }',
  "slice on a function that returns an array":
    "function f(): string[] { return []; } cn(f.slice(1));",
  "named member of a conditional object":
    'const o = x ? { a: `p${side}-2` } : { a: "p-2" }; <div className={o.a} />',
  "named member with a literal computed key":
    'const o = { ["a"]: `p${side}-2` }; <div className={o.a} />',
  "named member that may match a computed key":
    "const o = { [key]: `p${side}-2` }; <div className={o.a} />",
  "named member of an object":
    'const o = { a: `p${side}-2`, b: "p-2" }; <div className={o.a} />',
  "named member that comes from a spread":
    "const base = { a: `p${side}-2` }; const o = { ...base }; <div className={o.a} />",
  "named member read with a string key":
    'const o = { a: `p${side}-2` }; <div className={o["a"]} />',
  "slice on a conditional that may be a string":
    'cn((x ? ["p-2"] : "m-2").slice(1))',
  "variable from an outer scope":
    "const c = `p${side}-2`; function A() { return <div className={c} />; }",
  "var declared in an inner block":
    "function A() { if (x) { var c = `p${side}-2`; } return <div className={c} />; }",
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
  "adjacent optional classes":
    '<div className={`flex${a ? " p-2" : ""}${b ? " m-2" : ""}`} />',
  "array concat and join":
    '<div className={["p-2"].concat(["m-2"]).join(" ")} />',
  "array variable concat and slice":
    'const list = ["p-2", "m-2"]; cn(list.concat(["flex"]).slice(1));',
  "class member of an object with other values":
    'const o = { href: `/polls/${id}`, className: "p-2" }; <a className={o.className} />',
  "class member of a parameter default":
    'function A(id, o = { href: `/polls/${id}`, className: "p-2" }) { return <a className={o.className} />; }',
  "class member of a conditional object":
    'const o = x ? { href: `/polls/${id}`, a: "p-2" } : { a: "m-2" }; <a className={o.a} />',
  "class member next to a literal computed key":
    'const o = { ["href"]: `/polls/${id}`, a: "p-2" }; <a className={o.a} />',
  "slice on a parameter typed as an array":
    "function A(c: string[]) { return cn(c.slice(1)); }",
  "slice on a parameter typed as Array":
    "function A(c: Array<string>) { return cn(c.slice(1)); }",
  "slice on a parameter typed as ReadonlyArray":
    "function A(c: ReadonlyArray<string>) { return cn(c.slice(1)); }",
  "slice on an array parameter with a default":
    'function A(c: readonly string[] = ["p-2"]) { return cn(c.slice(1)); }',
  "objects that spread each other":
    "const a = { ...b }; const b = { ...a }; <div className={a.x} />",
  "slice on a conditional array": 'cn((x ? ["p-2"] : ["m-1"]).slice(1))',
  "slice on a conditional with one array in both branches":
    'const a = ["p-2"]; cn((x ? a : a).slice(1));',
  "mapped array slice": "cn(items.map((i) => i.className).slice(0, 2))",
  "class object variable with other values":
    'const flags = { "p-2": id === `a${n}b` }; cn(flags);',
  "same name in another function":
    'function link(id) { const value = `/polls/${id}`; return value; } function A() { const value = "p-2"; return <div className={value} />; }',
  "parameter that shadows a variable":
    "const value = `/polls/${id}`; function A({ value }) { return <div className={value} />; }",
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

test("classifies a chain of shared arrays in linear time", () => {
  const chain = Array.from(
    { length: 200 },
    (_, i) => `const a${i + 1} = x ? a${i} : a${i};`,
  );
  const source = `const a0 = ["p-2"]; ${chain.join(" ")} cn(a200.slice(1));`;
  assert.deepEqual(findPartialClassNames(source, "example.tsx"), []);
});

test("reports the line of the token", () => {
  const [finding] = findPartialClassNames(
    "const a = 1;\n\n<div className={`gap-${n}`} />;",
    "example.tsx",
  );
  assert.equal(finding.line, 3);
  assert.equal(finding.text, "`gap-${n}`");
});
