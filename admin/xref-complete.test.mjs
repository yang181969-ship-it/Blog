// 引用的补全：能列出什么、怎么匹配、补 id（npm run test:kb）
import test from "node:test";
import assert from "node:assert/strict";
import { refItems, matchRefs } from "./xref-complete.js";
import { blocksIn, newBlockId, blockIdInsert } from "../scripts/blocks.mjs";

const entry = { id: "vieta-formulas", title: "Vieta 定理", en: "Vieta's formulas", aliases: ["韦达定理"], kind: "定理", discipline: "math" };
const body = "## 题目\n\n::: theorem \n甲\n:::\n\n```\n::: theorem 代码里的\n```\n\n::: lemma 整除 {#lem-div}\n乙\n:::\n::: proof\n略\n:::\n::: result\n$1$\n:::\n";
const posts = [
  { kind: "problem", slug: "0003", number: "3", title: "", lead: "在实数范围内解方程", path: "content/problems/0003.md", blocks: [] },
  { kind: "problem", slug: "0005", number: "5", title: "", lead: "解方程", path: "content/problems/0005.md", blocks: [] },
  { kind: "blog", slug: "regular-17-gon", number: "", title: "正十七边形尺规作图可行性证明", lead: "", path: "content/notes/math/a.md", blocks: [
    { type: "theorem", n: 3, name: "Gauss–Wantzel 定理", label: "定理 3", id: "", newId: "thm-3" },
    { type: "figure", n: 1, name: "加法", label: "图 1", id: "fig-add", newId: "" },
    { type: "result", n: 1, name: "", label: "结论", id: "", newId: "res-1" },
  ] },
];
const items = refItems({ entries: [entry], posts }, { slug: "0005", body, headings: [{ id: "题目", label: "题目" }] }, { math: "数学" });
const inserts = (q, o) => matchRefs(items, q, o).map(i => i.insert);
const strict = q => inserts(q, { strict: true });

test("块：代码块里的不算，按类型数，没写 id 的起一个不重复的", () => {
  const blocks = blocksIn(body);
  assert.deepEqual(blocks.map(b => [b.type, b.n, b.name, b.id]), [["theorem", 1, "", ""], ["lemma", 1, "整除", "lem-div"], ["proof", 1, "", ""], ["result", 1, "", ""]]);
  const { from, insert } = blockIdInsert(blocks[0], newBlockId(blocks, blocks[0]));
  assert.match(body.slice(0, from) + insert + body.slice(from), /^::: theorem \{#thm-1\} $/m);
  const taken = blocksIn("::: theorem {#thm-2}\n:::\n::: theorem 乙\n:::\n");
  assert.equal(newBlockId(taken, taken[1]), "thm-2-2");
  const b = blocksIn("::: proof {status=sketch}\r\n:::\r\n")[0];
  assert.equal(b.label, "证明概要");
  assert.equal(blockIdInsert(b, "proof-1").insert, "#proof-1 ");
});

test("【】：整道杂题、整篇文章、条目、别的文章的块", () => {
  for (const q of ["杂题 3", "杂题3", "0003", "实数范围"]) assert.equal(strict(q)[0], "杂题 3", q);
  assert.equal(strict("正十七")[0], "regular-17-gon|《正十七边形尺规作图可行性证明》");
  assert.deepEqual(strict("韦达"), ["韦达定理"]);
  assert.deepEqual(strict("vieta"), ["Vieta 定理"], "同一个条目只留一行");
  assert.equal(strict("wantzel")[0], "regular-17-gon#thm-3");
  assert.equal(strict("加法")[0], "regular-17-gon#fig-add");
  assert.equal(strict("整除")[0], "#lem-div");
});

test("【】：没打字、对不上、只在中间对上一个字时不弹；自己这一篇不列", () => {
  assert.deepEqual(strict(""), []);
  assert.deepEqual(strict("随便写的注释"), []);
  assert.deepEqual(strict("数"), []);
  assert.ok(!strict("杂题").includes("杂题 5"));
});

test("没写 id 的块：本文的改这一篇，别的文章的交给服务器；没名称的结论、证明不列", () => {
  const thm = items.find(i => i.insert === "#thm-1");
  assert.ok(thm.make.here.from > 0);
  assert.deepEqual(items.find(i => i.insert === "regular-17-gon#thm-3").make, { path: "content/notes/math/a.md", type: "theorem", n: 3, name: "Gauss–Wantzel 定理" });
  assert.ok(!items.some(i => /res-1|proof/.test(i.insert)));
  assert.equal(items.find(i => i.insert === "#lem-div").make, null);
});

test("别的文章里的定义：名称不重复时写名称，重复时写 slug#id", () => {
  const def = (slug, name, id = "") => ({ kind: "blog", slug, title: slug, path: slug, blocks: [{ type: "definition", n: 1, name, label: "定义 1", id, newId: id ? "" : "def-1" }] });
  const find = (posts, q, entries = []) => refItems({ entries, posts }, { slug: "me", body: "", headings: [] }).filter(i => i.keys[0] === q);
  const [one] = find([def("a", "旋转变换")], "旋转变换");
  assert.equal(one.insert, "旋转变换");
  assert.equal(one.make, null, "按名称引用不用给原文补 id");
  assert.deepEqual(find([def("a", "旋转变换"), def("b", "旋转变换", "rot")], "旋转变换").map(i => i.insert), ["a#def-1", "b#rot"]);
  assert.equal(find([{ ...def("a", "整除"), path: "content/notes/tools/a.md" }], "整除")[0].insert, "a#def-1", "讲写法的文章里是举例");
  assert.equal(find([def("a", "韦达定理")], "韦达定理", [entry]).at(-1).insert, "a#def-1", "和条目重名：写名称会指到条目");
});

test("[[：没打字时全部列出来，字母可以跳着打", () => {
  assert.equal(inserts("").length, items.length);
  assert.ok(inserts("vtfml").includes("vieta-formulas"));
  assert.ok(inserts("#lem").includes("#lem-div"));
});
