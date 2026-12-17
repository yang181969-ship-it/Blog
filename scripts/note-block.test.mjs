// 补充块 ::: note（build.mjs 的 semanticBlocks）：npm run test:kb
import test from "node:test";
import assert from "node:assert/strict";
import { createMarkdown, parsePost } from "./build.mjs";
import { listSource } from "./problem.mjs";

const render = src => { const env = { warnings: [], errors: [], headings: [], blocks: [] }; return { html: createMarkdown().render(src, env), ...env }; };

test("入口和内容分开；名称里的公式照常渲染；不编号", () => {
  const { html, warnings, blocks } = render("::: note $\\alpha_1$ 的计算\n设 $x=1$。\n\n- 一\n:::\n\n后文");
  assert.match(html, /<section class="sb sb-note" id="note-1">\s*<p class="sb-note-entry"><span class="xref xref--note" data-xref="note"[^>]*>补充：<span class="sb-note-name"><span class="katex">/);
  assert.match(html, /<div class="sb-note-body">\s*<p>设 [\s\S]*<\/ul>\s*<\/div><\/section>\s*<p>后文/);
  assert.ok(!html.includes("sb-head"));
  assert.deepEqual([warnings, blocks], [[], []]);
});

test("没写名称只显示「补充」；引用显示名称；别的块的编号不受影响", () => {
  const { html, warnings } = render("见[[#p]]和[[#q]]。\n\n::: note {#p}\n甲\n:::\n\n::: note 直接证明 {#q}\n乙\n:::\n\n::: theorem\n丙\n:::");
  assert.match(html, /href="#p"[^>]*>补充<\/a>/);
  assert.match(html, /href="#q"[^>]*>直接证明<\/a>/);
  assert.match(html, /id="theorem-1"[\s\S]*定理 1/);
  assert.deepEqual(warnings, []);
});

test("引用名称带公式的补充：链接文字里的公式照常渲染", () => {
  const { html } = render("见[[#a]]。\n\n::: note 求 $\\alpha_1$ {#a}\n甲\n:::");
  assert.match(html, /<a class="xref[^>]*href="#a"[^>]*>求 ?<span class="katex">/);
  assert.ok(!html.includes("alpha1"));
});

test("补充不进杂题列表的题目和文章摘要", () => {
  assert.equal(listSource("## 题目\n求 $x$。\n\n::: note 提示\n想一想\n:::\n\n## 解答\n略"), "求 $x$。");
  const post = parsePost({ data: { title: "t", slug: "t", date: "2026-01-01", type: "topic" }, body: "::: note 说明\n补充的话\n:::\n\n正文第一段。", kind: "blog", rel: "math/t.md", taxonomy: { disciplines: { math: "数学" }, types: { topic: "专题" } }, warnings: [] });
  assert.match(post.summaryHtml, /正文第一段/);
});
