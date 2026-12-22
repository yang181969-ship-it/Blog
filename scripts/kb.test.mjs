// 知识库与引用的测试：npm run test:kb
//   用临时文件夹当 Knowledge 仓库（KB_DIR），不碰真正的条目
//   条目读取与查找、写坏的条目、快照往返、[[…]] 的几种写法、跨文章引用、公开范围、侧栏数据
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadKnowledge, writeSnapshot, kbKey } from "./kb.mjs";
import {
  parseFrontMatter, parsePost, loadTaxonomy, prepareKnowledge,
  buildExtIndex, linkExternal, publicEntries, panelData,
} from "./build.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kb-test-"));
const kbRoot = path.join(tmp, "Knowledge");
const entry = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(kbRoot, "entries", rel)), { recursive: true });
  fs.writeFileSync(path.join(kbRoot, "entries", rel), text);
};
entry("math/root-of-unity.md", `---
title: 单位根
en: root of unity
aliases: n 次单位根
kind: definition
see: gauss-sum, private-one
---
满足 $z^n = 1$ 的复数。
`);
entry("math/gauss-sum.md", `---
title: 二次 Gauss 和
aliases: 高斯和, Gauss 和
kind: formula
see: root-of-unity
---
$\\zeta$ 是[[单位根]]。

::: proof
略。
:::
`);
entry("math/private-one.md", `---
title: 没公开的条目
kind: notation
aliases: 重名
---
只在知识库里。
`);
entry("math/other.md", `---
title: 另一个
kind: theorem
aliases: 重名
---
正文。
`);
entry("math/broken.md", `---
kind: definition
---
没有 title。
`);
process.env.KB_DIR = kbRoot;

const taxonomy = loadTaxonomy();
function post(slug, body, kb, warnings = []) {
  const data = { title: `文章 ${slug}`, slug, date: "2026-12-14", type: "topic" };
  return parsePost({ data, body, kind: "blog", rel: `math/${slug}.md`, taxonomy, warnings, kb });
}

test("整篇引用：[[杂题 3]]、[[0003]]、[[slug]] 是普通链接；没有的杂题给提示；条目优先", () => {
  const warnings = [];
  const kb = prepareKnowledge([]);
  kb.posts = new Map([
    ["0003", { kind: "problem", slug: "0003", url: "/problems/0003/", title: "", label: "杂题 3" }],
    ["my-post", { kind: "blog", slug: "my-post", url: "/notes/my-post/", title: "甲 & 乙", label: "《甲 & 乙》" }],
    ["root-of-unity", { kind: "blog", slug: "root-of-unity", url: "/notes/root-of-unity/", title: "x", label: "《x》" }],
  ]);
  const { html } = post("w", "见[[杂题 3]]的解法，[[0003|那道题]]，[[my-post]]，[[root-of-unity]]，[[杂题 99]]。", kb, warnings);
  assert.match(html, /<a class="xref xref--post xref--gr" href="\/problems\/0003\/">杂题 3<\/a>的/);
  assert.match(html, /<a class="xref xref--post" href="\/problems\/0003\/">那道题<\/a>/);
  assert.match(html, /href="\/notes\/my-post\/">《甲 &amp; 乙》<\/a>/);
  assert.match(html, /data-kb="root-of-unity"/);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /杂题 99.*没有这道杂题/);
});

test("读条目：按 id、名称、英文名、别名查找，不分大小写和空格", () => {
  const warnings = [];
  const kb = loadKnowledge(tmp, parseFrontMatter, warnings);
  assert.equal(kb.source, "live");
  for (const name of ["root-of-unity", "单位根", "Root of Unity", "n次单位根"]) {
    assert.deepEqual(kb.resolve(name), { status: "ok", id: "root-of-unity" }, name);
  }
  assert.equal(kbKey("Gauss 和"), kbKey("gauss和"));
  assert.deepEqual(kb.resolve("重名"), { status: "ambiguous", ids: ["other", "private-one"] });
  assert.deepEqual(kb.resolve("没有这个"), { status: "missing" });
});

test("写坏的条目跳过并给出提示，不让构建失败", () => {
  const warnings = [];
  const kb = loadKnowledge(tmp, parseFrontMatter, warnings);
  assert.equal(kb.entries.has("broken"), false);
  assert.ok(warnings.some(w => w.includes("broken.md") && w.includes("title")), warnings.join("\n"));
});

test("文章里的 [[…]]：条目、自定义文字、写 id 显示名称、没有的、有歧义的", () => {
  const warnings = [];
  const kb = prepareKnowledge(warnings);
  const p = post("a", "见[[高斯和]]、[[root-of-unity]]、[[单位根|这个]]、[[没有这个]]、[[重名]]。", kb, warnings);
  assert.match(p.html, /<span class="xref xref--kb" data-xref="kb" data-kb="gauss-sum"[^>]*>高斯和<\/span>/);
  assert.match(p.html, /data-kb="root-of-unity"[^>]*>单位根<\/span>/);
  assert.match(p.html, /data-kb="root-of-unity"[^>]*>这个<\/span>/);
  assert.match(p.html, /data-xref="missing" data-name="没有这个"/);
  assert.match(p.html, /data-xref="missing" data-name="重名"/);
  assert.ok(warnings.some(w => w.includes("知识库里没有「没有这个」")));
  assert.ok(warnings.some(w => w.includes("「重名」对应多个知识库条目（other、private-one）")));
});

test("条目的证明单独放，侧栏里折叠", () => {
  const kb = prepareKnowledge([]);
  const r = kb.rendered.get("gauss-sum");
  assert.doesNotMatch(r.html, /sb-proof/);
  assert.match(r.proof, /sb-proof/);
  assert.match(r.html, /data-kb="root-of-unity"/);
});

test("跨文章引用 [[slug#id]]：编号、自定义文字、找不到、没写 id 的块", () => {
  const warnings = [];
  const kb = prepareKnowledge([]);
  const a = post("a", "::: lemma {#small}\n小引理。\n:::\n\n::: theorem 主定理 {#main}\n由[[#small]]得。\n:::\n\n::: definition\n没起 id。\n:::\n", kb, warnings);
  const b = post("b", "由[[a#main]]和[[a#small|那个引理]]，再看[[a#definition-1]]、[[a#nope]]、[[nope#x]]。", kb, warnings);
  const ext = buildExtIndex([a, b]);
  const html = linkExternal(b.html, ext, warnings, b.where);
  assert.match(html, /<a class="xref xref--block xref--gr" href="\/notes\/a\/#main" data-xref="ext" data-key="a#main">定理 1<\/a>/);
  assert.match(html, /data-key="a#small">那个引理<\/a>/);
  assert.match(html, /data-key="a#definition-1">定义 1<\/a>/);
  assert.match(html, /data-xref="missing" data-name="a#nope"/);
  assert.ok(warnings.some(w => w.includes("《文章 a》里没有 id 为「nope」的块")));
  assert.ok(warnings.some(w => w.includes("没有网址为「nope」的文章")));
  assert.ok(warnings.some(w => w.includes("[[a#definition-1]] 引用的块没写 {#id}")));
  // 块里的本文引用改成指向原文
  assert.match(ext.get("a#main").html, /href="\/notes\/a\/#small" data-xref="ext" data-key="a#small"/);
  assert.doesNotMatch(ext.get("a#main").html, / id="main"/);
});

test("按名称引用文章里的定义、定理：条目优先，本文优先，重名要写明", () => {
  const warnings = [];
  const kb = prepareKnowledge([]);
  const at = (slug, id, name) => ({ slug, id, name, label: "定义 1", type: "definition" });
  kb.posts = new Map();
  kb.posts.names = new Map([
    ["旋转变换", [at("a", "definition-1", "旋转变换")]],
    ["单位根", [at("a", "x", "单位根")]],
    ["两处", [at("a", "p", "两处"), at("c", "q", "两处")]],
  ]);
  const a = post("a", "::: definition 旋转变换\n保持原点不变。\n:::\n\n再用[[旋转变换]]。", kb, warnings);
  assert.match(a.html, /<a class="xref xref--block" href="#definition-1" data-xref="block">旋转变换<\/a>/);
  const b = post("b", "见[[旋转变换]]、[[旋转变换|这种变换]]、[[单位根]]。", kb, warnings);
  const html = linkExternal(b.html, buildExtIndex([a, b]), warnings, b.where);
  assert.match(html, /href="\/notes\/a\/#definition-1" data-xref="ext" data-key="a#definition-1">旋转变换<\/a>/);
  assert.match(html, /data-key="a#definition-1">这种变换<\/a>/);
  assert.match(html, /data-kb="root-of-unity"[^>]*>单位根/, "有条目时用条目");
  assert.deepEqual(warnings, [], "按名称引用不要求写 {#id}");
  const c = post("d", "见[[两处]]。", kb, warnings);
  assert.match(c.html, /data-xref="missing" data-name="两处"/);
  assert.match(warnings[0], /2 处.*\[\[a#p\|两处\]\]、\[\[c#q\|两处\]\]/);
});

test("公开范围：被引用的条目 + 它们正文里链到的；「相关」不算", () => {
  const kb = prepareKnowledge([]);
  const p = post("a", "见[[高斯和]]。", kb);
  const pub = publicEntries([p], kb);
  assert.deepEqual([...pub].sort(), ["gauss-sum", "root-of-unity"]);
});

test("快照往返：只写公开的条目，没公开的「相关」只留名称；读快照得到同样的查找结果", () => {
  const kb = prepareKnowledge([]);
  const pub = publicEntries([post("a", "见[[高斯和]]。", kb)], kb);
  const root = path.join(tmp, "blog");
  fs.mkdirSync(path.join(root, "content"), { recursive: true });
  assert.equal(writeSnapshot(root, kb, pub), true);
  assert.equal(writeSnapshot(root, kb, pub), false, "内容没变就不写");
  const snap = JSON.parse(fs.readFileSync(path.join(root, "content", "_kb.json"), "utf8"));
  assert.deepEqual(snap.entries.map(e => e.id), ["gauss-sum", "root-of-unity"]);
  assert.deepEqual(snap.titles, { "private-one": "没公开的条目" });
  assert.doesNotMatch(JSON.stringify(snap), /只在知识库里/);

  const saved = process.env.KB_DIR;
  process.env.KB_DIR = path.join(tmp, "nowhere");
  try {
    const fromSnap = loadKnowledge(root, parseFrontMatter);
    assert.equal(fromSnap.source, "snapshot");
    assert.deepEqual(fromSnap.resolve("Gauss 和"), { status: "ok", id: "gauss-sum" });
    assert.equal(fromSnap.titleOf("private-one"), "没公开的条目");
  } finally {
    process.env.KB_DIR = saved;
  }
});

test("侧栏数据：只放这一页点得到的；没公开的「相关」不能点", () => {
  const kb = prepareKnowledge([]);
  const p = post("a", "见[[高斯和]]。", kb);
  const publicKb = publicEntries([p], kb);
  const html = panelData(p.html, { kb, ext: new Map(), publicKb });
  const data = JSON.parse(html.match(/id="rn-data">(.*)<\/script>/)[1]);
  assert.deepEqual(Object.keys(data.kb).sort(), ["gauss-sum", "root-of-unity"]);
  const see = data.kb["root-of-unity"].panel;
  assert.match(see, /<button type="button" class="xref xref--kb" data-xref="kb" data-kb="gauss-sum">二次 Gauss 和<\/button>/);
  assert.match(see, /<span class="off" title="还没有公开">没公开的条目<\/span>/);
  assert.doesNotMatch(see, /data-kb="private-one"/);
  assert.equal(data.kb["gauss-sum"].kind, "公式");
  assert.match(data.kb["gauss-sum"].panel, /<details class="rnote-proof"><summary>证明<\/summary>/);
  assert.equal(panelData("<p>没有引用</p>", { kb, ext: new Map(), publicKb }), "");
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("后台找引用：公式、代码里的 [[ 不算；行号相对正文；表格里的 \\| 是分隔", async () => {
  const { refsInSource } = await import("./admin-kb.mjs");
  const src = "见[[单位根]]，$[[x]]$ 和 `[[y]]`\n```\n[[z]]\n```\n$$\n[[w]]\n$$\n| [[高斯和\\|它]] |\n[[#a]]、[[0001#b|那个]]";
  assert.deepEqual(refsInSource(src), [
    { target: "单位根", line: 0 },
    { target: "高斯和", line: 7 },
    { target: "#a", line: 8 },
    { target: "0001#b", line: 8 },
  ]);
});
