// 杂题没有标题时，从正文取题目（scripts/problem.mjs）
import test from "node:test";
import assert from "node:assert/strict";
import { statementOf, listSource, leadOf, leadText, problemNo, splitStatement } from "./problem.mjs";
import { parsePost, postPage, parseFrontMatter, loadTaxonomy } from "./build.mjs";

test("取出题目一节，到下一个 ## 为止", () => {
  assert.equal(statementOf("## 题目\n求 $x$。\n\n### 提示\n想一想\n## 解答\n略"), "求 $x$。\n\n### 提示\n想一想");
  assert.equal(statementOf("## 题目\r\n求 $x$。\r\n## 解答\r\n略"), "求 $x$。");
  assert.equal(statementOf("求 $x$。\n\n## 解答\n略"), "求 $x$。");
  assert.equal(statementOf("## 题目\n\n## 解答\n略"), "");
  assert.equal(statementOf(""), "");
});

test("列表里的题目：去掉图、链接、引用的外壳，保留公式", () => {
  const body = "## 题目\n见[[单位根]]和[[#a|上图]]，[原题](https://a.b)。\n\n::: figure 图 {#f}\n```figure\nO = (0, 0)\n```\n:::\n\n![图](/a.png)\n\n$$\nx[1](2)\n$$\n## 解答";
  const src = listSource(body);
  assert.match(src, /^见单位根和上图，原题。/);
  assert.doesNotMatch(src, /figure|:::|https|\[\[|a\.png/);
  assert.match(src, /\$\$\nx/);
});

test("太长时只取前几段，不切断一段", () => {
  const p = "甲".repeat(300);
  assert.equal(listSource(`## 题目\n${[p, p, p, p].join("\n\n")}`), `${p}\n\n${p}`);
});

test("第一句：公式里的标点不算结尾", () => {
  assert.equal(leadOf("## 题目\n设 $f: A\\to B$，求 $a；b$。再求 $c$。"), "设 $f: A\\to B$，求 $a；b$");
  assert.equal(leadOf("## 题目\n求和：\n$$\n1+2\n$$"), "求和");
  assert.equal(leadOf("## 题目\n$$\nx=1\n$$\n求 $y$。"), "求 $y$");
  assert.equal(leadText("## 题目\n\n求 $\\tan\\frac{2\\pi}{13}$ 的值。"), "求 … 的值");
  assert.equal(leadText("## 题目\n" + "长".repeat(40) + "。"), "长".repeat(24) + "…");
  assert.equal(leadText("## 题目\n\n## 解答"), "");
});

test("显示用的编号不补零", () => {
  assert.equal(problemNo("0004"), "4");
  assert.equal(problemNo("0120"), "120");
});

test("详情页：题目分出来，编号写在第一段开头，锚点保留", () => {
  const head = '<h2 id="题目" data-line="0">题目</h2>\n';
  assert.deepEqual(splitStatement(`${head}<p data-line="1">解方程：</p>\n<div class="formula">F</div>\n<h2 id="解答">解答</h2>\n<p>略</p>`, "5"), {
    statement: '<p id="题目" data-line="1"><span class="q-no">5.</span>解方程：</p>\n<div class="formula">F</div>',
    rest: '<h2 id="解答">解答</h2>\n<p>略</p>', headingId: "题目",
  });
  // 一上来就是公式、题目还空着、没写「## 题目」
  assert.equal(splitStatement(`${head}<div class="formula">F</div>`, "5").statement, '<p id="题目"><span class="q-no">5.</span></p>\n<div class="formula">F</div>');
  assert.deepEqual(splitStatement(`${head}<h2 id="解答">解答</h2>`, "5"), { statement: '<p id="题目"><span class="q-no">5.</span></p>', rest: '<h2 id="解答">解答</h2>', headingId: "题目" });
  assert.deepEqual(splitStatement("<p>甲</p>\n<h2>解</h2>", "5"), { statement: '<p><span class="q-no">5.</span>甲</p>', rest: "<h2>解</h2>", headingId: "" });
  assert.equal(splitStatement("", "5").statement, '<p><span class="q-no">5.</span></p>');
  assert.match(splitStatement("<p>甲</p>", "5", "A<$&").statement, /（A&lt;\$&amp;）<\/span>甲<\/p>$/);
});

const pageOf = (head, body) => {
  const warnings = [], taxonomy = loadTaxonomy();
  const source = parseFrontMatter(`---\ndate: 2026-12-01\ndiscipline: math\n${head}\n---\n${body}`, "0009.md");
  const post = parsePost({ ...source, kind: "problem", rel: "0009.md", taxonomy, warnings });
  const kb = { posts: new Map([["0003", { slug: "0003", url: "/problems/0003/" }]]), titleOf: id => id, entries: new Map(), rendered: new Map() };
  const html = postPage(post, { bySlug: new Map(), warnings, taxonomy, assets: {}, kb, publicKb: new Set(), ext: new Map() });
  return { html, article: /<article>([\s\S]*?)<\/article>/.exec(html)[1] };
};

test("详情页：题目 → 难度、用时、来源 → 解答 → 用到的知识", () => {
  const { html, article } = pageOf("status: solved\ndifficulty: 3\ntime: 20\nsource: 杂题 3\ntags: 方程", "## 题目\n解方程。\n\n## 解答\n略\n\n## 注记\n无");
  const order = ["已解决", "2026.12.01", "q-no", "解方程", "★★★☆☆", "20 分钟", "来源：", 'id="解答"', "用到的知识", "方程</a>"].map(x => article.indexOf(x));
  assert.ok(order.every((n, i) => n > (order[i - 1] ?? -1)), String(order));
  assert.match(article, /来源：<a href="\/problems\/0003\/">杂题 3<\/a>/);
  assert.doesNotMatch(article, /<hr|公式定理|>题目<\/h2>/);
  assert.doesNotMatch(html, /data-toc="题目"/);
  assert.match(html, /data-toc="解答"/);
});

test("详情页：没填的不显示", () => {
  const { article } = pageOf("status: unsolved", "## 题目\n解方程。");
  assert.match(article, /未解决/);
  assert.doesNotMatch(article, /q-meta|know-end|★|来源/);
});
