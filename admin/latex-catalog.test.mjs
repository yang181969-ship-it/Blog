// 代码表：和 KaTeX 源码对照，命令不漏、不重复、都能渲染
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import katex from "katex";
import { CATALOG, CATALOG_ITEMS, extraCompletions } from "./latex-catalog.js";
import { SYMBOLS, SNIPPETS } from "./latex-commands.js";

const SRC = fileURLToPath(new URL("../node_modules/katex/src", import.meta.url));
const files = dir => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]).filter(f => /\.[jt]s$/.test(f));
const renders = (src, opts = {}) => [false, true].some(displayMode => {
  try { katex.renderToString(src, { throwOnError: true, strict: false, displayMode, ...opts }); return true; } catch { return false; }
});

// 不列进代码表的命令，按原因分组
//   网站没开 trust 的、成对写法里已经有的、KaTeX 内部用的、源码里出现但其实没有实现的
const EXCLUDED = new Set(`
  href url htmlClass htmlId htmlStyle htmlData includegraphics
  ( ) ]
  noexpand expandafter TextOrMath message errmessage show relbar Relbar tmspace dotsx DOTSX DOTSB DOTSI
  bgroup egroup begingroup endgroup
  cdrightarrow cdleftarrow cdlongequal cdparallel
  iiiint idotsint varcoppa x d t
`.split(/\s+/).filter(Boolean));
// Khan Academy 的颜色：\blue、\tealA、\kaBlue……，网站上用 \textcolor
const KHAN = /^(blue|teal|green|gold|red|maroon|purple|mint|gray|grey|pink|orange)[A-J]?$|^ka[A-Z]/;

test("KaTeX 认识的命令都在代码表里", () => {
  const listed = new Set(CATALOG_ITEMS.flatMap(it => [it.name, ...[...it.code.matchAll(/\\([A-Za-z]+\*?|[^A-Za-z])/g)].map(m => m[1])]));
  const names = new Set(files(SRC).flatMap(f => [...fs.readFileSync(f, "utf8").matchAll(/(["'])\\\\([A-Za-z@]+\*?|[^A-Za-z\s])\1/g)].map(m => m[2])));
  const missing = [...names].filter(n => !n.includes("@") && !listed.has(n) && !EXCLUDED.has(n) && !KHAN.test(n));
  assert.deepEqual(missing, []);
});

test("环境都在代码表里", () => {
  const listed = new Set(CATALOG_ITEMS.map(it => it.name));
  const envs = files(path.join(SRC, "environments")).flatMap(f =>
    [...fs.readFileSync(f, "utf8").matchAll(/names: \[([^\]]*)\]/g)].flatMap(m => [...m[1].matchAll(/["']([A-Za-z]+\*?)["']/g)].map(q => q[1])));
  assert.ok(envs.length > 20);
  assert.deepEqual(envs.filter(e => !listed.has(`begin{${e}}`)), []);
});

test("编辑器里常用的命令都在代码表里", () => {
  const listed = new Set(CATALOG_ITEMS.map(it => it.name));
  assert.deepEqual([...Object.keys(SYMBOLS), ...SNIPPETS.map(s => s[0])].filter(n => !listed.has(n)), []);
});

test("示例都能渲染，没有重复，都有说明", () => {
  assert.deepEqual(CATALOG_ITEMS.filter(it => it.sample && !renders(it.sample)).map(it => `${it.name}: ${it.sample}`), []);
  const seen = new Set();
  assert.deepEqual(CATALOG_ITEMS.filter(it => seen.size === seen.add(it.name).size).map(it => it.name), []);
  assert.deepEqual(CATALOG_ITEMS.filter(it => !it.detail && !it.char && !/^var[A-Z]/.test(it.name)).map(it => it.name), []);
  for (const s of CATALOG) for (const g of s.groups) assert.ok(g.items.length, `${s.title} / ${g.title} 是空的`);
});

test("空位里没有花括号；补上的补全不和常用命令重复", () => {
  for (const it of CATALOG_ITEMS) assert.ok(!/#\{[^{}]*\{/.test(it.tpl), it.name);
  const known = new Set([...Object.keys(SYMBOLS), ...SNIPPETS.map(s => s[0])]);
  const extra = extraCompletions(known);
  assert.ok(extra.length > 200);
  assert.ok(!extra.some(o => known.has(o.label.slice(1))));
  assert.ok(!extra.some(o => o.label === "\\textdollar"));
  assert.ok(!extra.some(o => o.label === "\\reals"));
  assert.equal(extra.find(o => o.label === "\\xlongequal").tpl, "\\xlongequal{#{f}}");
});

// 示例没有写成空位 #{…}，补全时就会变成删不掉的固定内容（\boldsymbol 曾经自带 \beta）
test("只有一个简单参数的命令，补全时参数是空位", () => {
  assert.equal(SNIPPETS.find(s => s[0] === "boldsymbol")[1], "\\boldsymbol{#{}}");
  assert.deepEqual(CATALOG_ITEMS.filter(it => /^\\[A-Za-z]+\{[^{}#]+\}$/.test(it.tpl) && !/^\\Set/.test(it.tpl)).map(it => it.tpl), []);
});
