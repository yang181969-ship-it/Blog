import test from "node:test";
import assert from "node:assert/strict";
import { countHtml, countSource, countText } from "./word-count.mjs";
import { createMarkdown, parsePost, finalizePost, buildExtIndex, postPage, loadTaxonomy } from "./build.mjs";

const md = createMarkdown();
const count = src => countHtml(md.render(src, { headings: [], warnings: [], errors: [], blocks: [], xrefs: [] }));

test("中文按字，英文和数字按词，标点不算", () => {
  assert.equal(countText("四元数，Hamilton 积。"), 5);
  assert.equal(countText("1843 年 3.14 don't"), 4);
  assert.equal(countText("……（）、"), 0);
});

test("公式不算字数，单独数个数；行内、行间都是一个", () => {
  assert.deepEqual(count("设 $x=1$ 为实数，则\n\n$$\n\\begin{bmatrix}\n  a&b\\\\\n  c&d\n\\end{bmatrix}\n$$\n\n成立。"), { words: 7, formulas: 2 });
});

test("一个公式紧挨标点、拆成几段，仍然是一个", () => {
  for (const s of ["设 $a=b+c$ 成立", "设 $a=b+c$，成立", "设（$a=b+c$）成立"]) assert.deepEqual(count(s), { words: 3, formulas: 1 }, s);
});

test("写错的公式算一个公式，代码不算字数", () => {
  assert.deepEqual(count("设 $\\frac{1}$ 成立"), { words: 3, formulas: 1 });
});

test("写错的插图：报错不算字数", () => {
  assert.deepEqual(count("```figure\nnotAFunction(1)\n```\n\n后文"), { words: 2, formulas: 0 });
});

test("公式里有根号、可伸缩箭头（内嵌 svg）时，后面的字照样数到", () => {
  assert.deepEqual(count("由 $\\sqrt{2}+\\xrightarrow{f}$ 得到"), { words: 3, formulas: 1 });
});

test("插图代码不算，图的说明算；Markdown 记号不算", () => {
  const src = "::: figure 单位圆 {#fig-a}\n```figure\nO = (0, 0)\ncircle(O, 1)\ntext((0, 0), \"$x$ 圆心\")\nstep \"连接半径\"\nseg(O, (1, 0))\n```\n半径是一。\n:::";
  const { words, formulas } = count(src);
  assert.equal(formulas, 0);
  assert.equal(words, countText("图 1 单位圆 半径是一"));
  assert.equal(count("**加粗**的字，[链接](https://example.com/a-b)").words, 6);
});

test("行内标签不把单词拆开，属性里的 > 不影响", () => {
  assert.equal(countHtml('<p><b>Hamil</b>ton</p><p title="a > b">积</p>').words, 2);
  assert.equal(countHtml("<p>a &lt; b &amp; c</p>").words, 3);
});

test("换行、块的标题断开单词，软换行点不断开", () => {
  assert.equal(countHtml("<p>alpha<br>beta</p>").words, 2);
  assert.equal(countHtml('<p>alpha<img src="a.png">beta</p>').words, 2);
  assert.equal(countHtml("<p>al<wbr>pha</p>").words, 1);
  assert.equal(count("::: theorem Hamilton\nproduct\n:::").words, countText("定理 1 Hamilton product"));
});

test("源码按字符数，空白不算", () => {
  assert.equal(countSource("设 $x = 1$\r\n\n 成立"), 8);
});

const make = (slug, body, data = {}) => {
  const taxonomy = loadTaxonomy();
  return parsePost({ data: { title: "测试", slug, date: "2026-12-24", type: Object.keys(taxonomy.types)[0], ...data },
    body, kind: "blog", rel: `${Object.keys(taxonomy.disciplines)[0]}/${slug}.md`, taxonomy, warnings: [] });
};

test("别的文章的引用换成编号、名称以后再数；修订记录不算", () => {
  const a = make("a", "::: lemma 小引理 {#small}\n正文\n:::");
  const ext = buildExtIndex([a]), words = (body, data) => finalizePost(make("b", body, data), ext, []).words;
  assert.equal(words("参见[[a#small|辅助引理]]。"), 6);
  assert.equal(words("参见[[a#small]]。"), 5);   // 参见引理 1
  assert.equal(words("参见。", { revisions: "2026-12-25 改了很多字" }), 2);
  const post = finalizePost(make("b", "见[[a#small|$x$ 引理]]"), ext, []);
  assert.deepEqual([post.words, post.formulas], [3, 1]);
});

test("杂题：网页上不显示的「题目」两个字不算", () => {
  const taxonomy = loadTaxonomy();
  const post = finalizePost(parsePost({ data: { date: "2026-12-24", discipline: Object.keys(taxonomy.disciplines)[0] }, body: "## 题目\n\n解方程\n\n## 解答\n\n略", kind: "problem", rel: "0009.md", taxonomy, warnings: [] }), new Map(), []);
  assert.equal(post.words, 6);
});

test("博客页眉显示字数", () => {
  const taxonomy = loadTaxonomy(), ctx = { bySlug: new Map(), problems: [], warnings: [], publicKb: new Set(), assets: {} };
  const post = finalizePost(make("t", "正文四字 $x$"), new Map(), []);
  assert.deepEqual([post.words, post.formulas], [4, 1]);
  assert.match(postPage(post, ctx), /<span title="不含公式，另有 1 个公式">4 字<\/span>/);
});
