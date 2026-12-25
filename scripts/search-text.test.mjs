// 从渲染好的正文取文字（scripts/search-text.mjs）：搜索索引、网页描述、列表里的摘要
import test from "node:test";
import assert from "node:assert/strict";
import { createMarkdown, parsePost, finalizePost, buildExtIndex, loadTaxonomy } from "./build.mjs";
import { searchBlocks, lineText, withoutLinks } from "./search-text.mjs";

const md = createMarkdown();
const render = (src, extra = {}) => md.render(src, { headings: [], warnings: [], errors: [], blocks: [], ...extra });
const search = src => searchBlocks(render(src)).map(b => b.text);
const taxonomy = loadTaxonomy();
const make = (slug, body, data = {}) => parsePost({ data: { title: "测试", slug, date: "2026-12-24", type: Object.keys(taxonomy.types)[0], ...data },
  body, kind: "blog", rel: `${Object.keys(taxonomy.disciplines)[0]}/${slug}.md`, taxonomy, warnings: [] });

test("只有数字、字母和简单符号的行内公式留下来，被标点拆开的也只取一次", () => {
  assert.deepEqual(search("Gauss 在 $1796$ 年发现"), ["Gauss 在 1796 年发现"]);
  assert.deepEqual(search("设$n = 17$，\\(p\\) 是素数"), ["设n=17，p 是素数"]);
  assert.deepEqual(search("（$a=b+c$）则"), ["（a=b+c）则"]);
});

test("带上下标、分数的公式和块级公式去掉，拆开以后也不会剩半截", () => {
  assert.deepEqual(search("设 $\\omega^{13}$ 和 $x_1$ 满足"), ["设 和 满足"]);
  assert.deepEqual(search("设 $x_1=17$，则"), ["设 ，则"]);
  assert.deepEqual(search("得\n$$\n17\n$$\n完"), ["得", "完"]);
  assert.deepEqual(search("设 $\\frac{1}$ 成立"), ["设 成立"]);
});

test("一段一条，记着在哪个小标题下面；标题、代码、插图不算", () => {
  const src = "开头\n\n## 甲\n\n一\n\n- 二\n  - 三\n\n```\n代码\n```\n\n```figure\nO = (0, 0)\nstep \"连接半径\"\nseg(O, (1, 0))\n```\n\n### 乙\n\n| 表 | 头 |\n|---|---|\n| 四 | 五 |";
  assert.deepEqual(searchBlocks(render(src)).map(b => [b.head, b.text]), [
    ["", "开头"], ["甲", "一"], ["甲", "二"], ["甲", "三"], ["乙", "表"], ["乙", "头"], ["乙", "四"], ["乙", "五"],
  ]);
});

test("引用取网页上显示的文字，不取 id", () => {
  const a = make("a", "::: lemma 小引理 {#small}\n正文\n:::"), ext = buildExtIndex([a]);
  const texts = body => finalizePost(make("b", body), ext, []).search.map(b => b.text);
  assert.deepEqual(texts("参见[[a#small]]。"), ["参见引理 1。"]);
  assert.deepEqual(texts("参见[[a#small|辅助引理]]和[[没写的条目]]。"), ["参见辅助引理和没写的条目。"]);
  assert.deepEqual(texts("::: theorem Euler {#e}\n若成立\n:::\n\n由[[#e]]"), ["定理 1 · Euler 若成立", "由定理 1"]);
});

test("一行文字：复杂的公式写成 …", () => {
  assert.equal(lineText(render("设 $n$ 是整数，$x^2$ 是 **平方**。\n\n求和：\n$$\nx\\cdot y\n$$")), "设 n 是整数，… 是 平方。求和：…");
});

test("摘要里没有链接、按钮和没还原的占位，文字、公式、加粗都在", () => {
  const a = make("a", "::: lemma 小引理 {#small}\n正文\n:::"), ext = buildExtIndex([a]);
  const post = finalizePost(make("b", "见 [链接](https://a.b/?x=1&y=2)、[[a#small]]、[[#cs]]、[[没写的条目]]和 **粗** $x^2$，$y$。\n\n::: theorem Euler {#cs}\n正文\n:::"), ext, []);
  assert.doesNotMatch(post.summaryHtml, /<a\b|<\/a>|role="button"|tabindex|data-xref|<!--/);
  assert.equal(post.summaryText, "见 链接、引理 1、定理 1、没写的条目和 粗 …，y。");
  assert.match(post.summaryHtml, /<strong>粗<\/strong>[\s\S]*<msup>/);
  assert.equal((post.summaryHtml.match(/<span\b/g) || []).length, (post.summaryHtml.match(/<\/span>/g) || []).length);
  // 正文里的引用照样能点
  assert.match(post.html, /<a class="xref xref--block[^>]*data-key="a#small"/);
});

test("标题里的引用：目录里只留文字", () => {
  const post = finalizePost(make("b", "## 用[[#cs|柯西]]证明\n\n::: theorem Cauchy {#cs}\n正文\n:::\n\n## 二"), new Map(), []);
  assert.equal(lineText(post.headings[0].html), "用柯西证明");
  assert.doesNotMatch(post.headings[0].html, /<a\b|data-xref/);
});

test("引用两边留的空隙保留", () => {
  assert.equal(withoutLinks('由<a class="xref xref--block xref--gl xref--gr" href="#a" data-xref="block">1 式</a>得'), '由<span class="xref--gl xref--gr">1 式</span>得');
});
