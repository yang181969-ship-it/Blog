// 修订记录：文件头的读写、网页上的样子。node --test scripts/revisions.test.mjs（在 npm run test:kb 里）
import test from "node:test";
import assert from "node:assert/strict";
import { parseRevisions } from "./revisions.mjs";
import { parseFrontMatter, parsePost, finalizePost, postPage, loadTaxonomy } from "./build.mjs";
import { serialize } from "./admin-store.mjs";

const taxonomy = loadTaxonomy();
const HEAD = "---\ntitle: 测试\nslug: t\ndate: 2026-01-01\n";
const make = (head, body = "## 第一节\n\n正文。\n") => {
  const warnings = [];
  const { data, body: text } = parseFrontMatter(`${HEAD}${head}type: topic\n---\n\n${body}`, "t.md");
  const post = finalizePost(parsePost({ data, body: text, kind: "blog", rel: "math/t.md", taxonomy, warnings }), new Map(), warnings);
  const html = postPage(post, { bySlug: new Map(), warnings, taxonomy, assets: {}, kb: null, publicKb: new Set(), ext: new Map() });
  return { data, post, html, warnings };
};

test("解析：按日期从新到旧，认出「更正」，写坏的给提示", () => {
  const { list, warnings } = parseRevisions("2026-01-02 补例子\n2026-03-01 更正：第 2 步\n\n2026-02-30x 坏的\n2026-04-01 ");
  assert.deepEqual(list, [{ date: "2026-03-01", text: "第 2 步", fix: true }, { date: "2026-01-02", text: "补例子", fix: false }]);
  assert.equal(warnings.length, 2);
  assert.deepEqual(parseRevisions(undefined), { list: [], warnings: [] });
});

test("文件头：读出来再写回去不变；有修订记录就不写 updated", () => {
  const source = `${HEAD}revisions:\n  - 2026-03-01 更正：$a: b$ 那一步\n  - 2026-01-02 补例子\ntype: topic\n---\n\n正文\n`;
  const { data, body } = parseFrontMatter(source, "t.md");
  assert.equal(data.revisions, "2026-03-01 更正：$a: b$ 那一步\n2026-01-02 补例子");
  assert.equal(data.type, "topic");
  assert.equal(serialize({ ...data, updated: "2026-01-02" }, body.replace(/^\n+/, "")), source);
  assert.match(serialize({ title: "t", updated: "2026-01-02", revisions: " \n" }, ""), /updated: 2026-01-02\n---/);
  assert.throws(() => parseFrontMatter("---\ntitle: t\n  - 接在有值的字段后面\n---\n", "t.md"));
});

test("网页：「修订于」取最新一条，可以点；跳到本文章节的是普通链接", () => {
  const { post, html, warnings } = make("revisions:\n  - 2026-02-01 改了[[#第一节|第一节]]的 $x$\n  - 2026-03-01 更正：<b>结论</b>\n");
  assert.deepEqual(warnings, []);
  assert.equal(post.updated, "2026-03-01");
  assert.match(html, /data-xref="rev"[^>]*>修订于 <time datetime="2026-03-01">/);
  assert.match(post.revHtml, /<a class="xref xref--heading" href="#[^"]+" data-rev-go>第一节<\/a>/);
  assert.match(post.revHtml, /<em>更正<\/em>/);
  assert.match(post.revHtml, /&lt;b&gt;/);
  assert.ok(post.revHtml.indexOf("2026.03.01") < post.revHtml.indexOf("2026.02.01") && post.revHtml.endsWith("发布。</p></li></ol>"));
});

test("没有修订记录：不能点；引用的章节不存在时提示", () => {
  assert.doesNotMatch(make("").html, /修订于|rev-tpl/);
  const old = make("updated: 2026-02-01\n");
  assert.match(old.html, /修订于 <time/);
  assert.doesNotMatch(old.html, /rev-tpl/);
  const bad = make("revisions:\n  - 2026-02-01 [[#没有]]\n").warnings;
  assert.equal(bad.length, 1);
  assert.match(bad[0], /修订记录 2026-02-01：\[\[#没有\]\] 找不到/);
});
