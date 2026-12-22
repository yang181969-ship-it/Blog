// 导出 PDF 里不用开浏览器就能测的部分（npm run test:kb 一起跑）：文件名、附录、导出页
import test from "node:test";
import assert from "node:assert/strict";
import { appendix, exportPage, pdfName } from "./admin-pdf.mjs";

test("文件名：标题里 Windows 不允许的字符去掉，杂题用编号", () => {
  assert.equal(pdfName({ kind: "blog", title: 'a/b: "c"?' }), "a b c.pdf");
  assert.equal(pdfName({ kind: "blog", title: "???" }), "未命名.pdf");
  assert.equal(pdfName({ kind: "problem", number: 5, name: "", title: "杂题 5：解方程" }), "杂题 5.pdf");
  assert.equal(pdfName({ kind: "problem", number: 2, name: "巴塞尔问题", title: "" }), "杂题 2 巴塞尔问题.pdf");
});

const kb = {
  entries: new Map([["root", { id: "root", title: "单位根", en: "root of unity", see: ["x"], links: ["https://example.com"] }]]),
  rendered: new Map([["root", { html: "<p>正文</p>", proof: "<p>证明内容</p>" }]]),
};
const ext = new Map([["a-b#thm", { title: "别的文章", label: "定理 1", html: "<p>块</p>" }]]);

test("附录：按出现顺序、每个只收一次，没写的条目跳过", () => {
  const html = '<a data-key="a-b#thm"></a><span data-kb="root"></span><span data-kb="root"></span><span data-kb="none"></span>';
  const out = appendix(html, { kb, ext });
  assert.equal(out.match(/class="pdf-entry"/g).length, 2);
  assert.ok(out.indexOf("别的文章") < out.indexOf("单位根"));
  assert.match(out, /id="pdf-ref-kb:root"/);
  assert.match(out, /证明内容/);
  assert.ok(!out.includes("example.com"));
  assert.equal(appendix("<p>没有引用</p>", { kb, ext }), "");
  assert.equal(appendix(html, { kb: null, ext: null }), "");
});

test("导出页：样式和选项插进 head，附录放在文章最后；内容里的 $ 不会被当成替换符", () => {
  const out = exportPage("<head></head><article>正文</article>", { base: "/", options: { steps: "1" }, appendixHtml: "<i>$& $1</i>" });
  assert.match(out, /export\.css/);
  assert.match(out, /"steps":true/);
  assert.ok(out.includes("正文<i>$& $1</i></article>"));
});
