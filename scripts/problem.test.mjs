// 杂题没有标题时，从正文取题目（scripts/problem.mjs）
import test from "node:test";
import assert from "node:assert/strict";
import { statementOf, listSource, leadOf, leadText, problemNo, splitStatement } from "./problem.mjs";
import { readableTex } from "./tex-text.mjs";
import { parsePost, finalizePost, postPage, parseFrontMatter, loadTaxonomy } from "./build.mjs";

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
  assert.equal(leadText("## 题目\n\n求 $\\tan\\frac{2\\pi}{13}$ 的值。"), "求 tan(2π/13) 的值");
  assert.equal(leadText("## 题目\n\n求 $\\binom{n}{2}$，再求。"), "求 …，再求");
  assert.equal(leadText("## 题目\n" + "长".repeat(40) + "。"), "长".repeat(24) + "…");
  assert.equal(leadText("## 题目\n\n## 解答"), "");
});

test("题目后面单独成行的公式：写得成文字就带上，写不成就不带", () => {
  assert.equal(leadText("## 题目\n\n解方程：\n$$\nx^5+10x^3+20x-4=0.\n$$\n\n## 解答"), "解方程 x⁵+10x³+20x−4=0");
  assert.equal(leadText("## 题目\n\n求和：\n$$\n\\binom{n}{1}+\\binom{n}{4}\n$$"), "求和");
  assert.equal(leadText(`## 题目\n\n求值：\n$$\n${"x+".repeat(30)}x\n$$`), "求值");
  assert.equal(leadText("## 题目\n\n求值。\n\n$$\nx\n$$"), "求值");   // 隔着句号，不是这一句的
  // 放不下时公式不从中间断开
  assert.equal(leadText("## 题目\n" + "长".repeat(20) + "$x^2+1=0$ 的根。"), "长".repeat(20) + "…");
});

test("公式写成一行文字，认不全就不写", () => {
  for (const [tex, text] of Object.entries({
    "\\tan\\frac{2\\pi}{13} + 4\\sin\\frac{6\\pi}{13}.": "tan(2π/13)+4sin(6π/13)", "2\\sqrt[3]{2x+1}=x^3-1": "2∛(2x+1)=x³−1",
    "F_5=2^{2^5}+1": "F₅=2^(2⁵)+1", "\\frac{1}{2}x+\\frac{a+b}{2c}": "(1/2)x+(a+b)/(2c)", "3k+1 \\leqslant n": "3k+1≤n",
    "\\sin x\\cos^2 x": "sin x cos² x", "a\\equiv b\\pmod{p}": "a≡b (mod p)", "\\left(\\frac12\\right)^{n+1}": "(1/2)ⁿ⁺¹", "\\log_2 8": "log₂ 8",
  })) assert.equal(readableTex(tex), text, tex);
  for (const tex of ["\\begin{aligned}a\\\\b\\end{aligned}", "\\binom{n}{1}", "\\bar{z}", "x_{ij}", "\\frac{1", "\\sqrt", "a&b", ""]) assert.equal(readableTex(tex), "", tex);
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
  const post = finalizePost(parsePost({ ...source, kind: "problem", rel: "0009.md", taxonomy, warnings }), new Map(), warnings);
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
