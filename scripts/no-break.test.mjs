// 公式和紧贴的标点不分行（scripts/no-break.mjs）的测试：npm run test:kb
import test from "node:test";
import assert from "node:assert/strict";
import { createMarkdown } from "./build.mjs";
import { noBreakParts } from "./no-break.mjs";

const md = createMarkdown();
const render = src => md.renderInline(src, { warnings: [] });
// 只看外面的结构：每一段公式（.katex-base）写成 M，同一个 .katex 里的几段连写，.nb 写成 < >
const show = html => {
  const out = [], stack = [];
  let quiet = 0;
  html = html.replace(/<span class="katex-mathml">[\s\S]*?<\/math><\/span>/g, "");   // 给读屏软件的那一份另外测
  for (const [tag, cls, text] of html.matchAll(/<span(?: class="([^"]*)")?[^>]*>|<\/span>|([^<]+|<[^>]+>)/g)) {
    if (text !== undefined) { if (!quiet) out.push(text); continue; }
    if (tag !== "</span>") {
      stack.push(cls);
      if (cls === "nb") out.push("<");
      if (cls === "katex-base") { out.push("M"); quiet++; }
    } else {
      const top = stack.pop();
      if (top === "nb") out.push(">");
      if (top === "katex-base") quiet--;
    }
  }
  assert.equal(stack.length, 0, "标签要配对");
  return out.join("");
};

test("后面的标点、前面的括号和公式放在一起，其余文字不动", () => {
  assert.equal(show(render("设 $x$，$y$ 是实数")), "设 <M，>M 是实数");
  assert.equal(show(render("（$x$）。然后")), "<（M）。>然后");
  assert.equal(show(render("取 $x$,“$y$”吧")), "取 <M,><“M”>吧");
  assert.equal(show(render("$x$ ，空格隔开的不管")), "M ，空格隔开的不管");
  assert.equal(show(render("$x$ 是")), "M 是");
});

test("长公式只绑最后一段（和第一段），中间照常可以换行", () => {
  assert.equal(show(render("有 $a=b+c$，则")), "有 MM<M，>则");
  assert.equal(show(render("（$a=b+c$）则")), "<（M>M<M）>则");
  assert.equal(show(render("（$a=b$）则")), "<（M><M）>则");
  assert.equal(show(render("有 $a=b+c$ 则")), "有 MMM 则");
});

test("换行、段内的行间公式、代码不受影响；写错的公式也不丢标点", () => {
  assert.equal(show(render("$x$\n，下一行")), "M<br>\n，下一行");
  assert.doesNotMatch(render("有 $$x$$，则"), /class="nb"/);
  assert.equal(show(render("`$x$`，则")), "<code>$x$</code>，则");
  assert.match(render("有 $\\frac{1$，则"), /，/);
});

test("标题的锚点不变，目录里的标题不丢标点", () => {
  const env = { warnings: [], headings: [] };
  md.render("## 关于 $x$，以及（$y$）的事", env);
  assert.equal(env.headings[0].id, "关于-以及的事");
  assert.equal(show(env.headings[0].html), "关于 M，以及（M）的事");
});

test("给读屏软件的 MathML：一个公式不管拆成几段都只有一份，在第一段里，不带 TeX 源码", () => {
  for (const src of ["有 $a=b+c$ 则", "有 $a=b+c$，则", "（$a=b+c$）则", "（$a=b$）则", "（$x$）"]) {
    const html = render(src), math = html.match(/<math>[\s\S]*?<\/math>/g);
    assert.equal(math.length, 1, src);
    assert.ok(html.indexOf("<math>") < html.indexOf("katex-base"), src);
    assert.doesNotMatch(html, /<annotation|<semantics/);
    // 看得见的部分全部对读屏软件隐藏
    assert.equal((html.match(/katex-html" aria-hidden="true"/g) || []).length, (html.match(/class="katex[ "]/g) || []).length, src);
  }
  assert.match(render("$\\frac{1}{2}$"), /<mfrac><mn>1<\/mn><mn>2<\/mn><\/mfrac>/);
  assert.match(md.render("$$\nx^2\n$$", { warnings: [] }), /<math display="block"><mrow><msup>/);
});

test("插图的步骤说明", () => {
  const go = s => show(noBreakParts(s.split(/(\$[^$]+\$)/), t => render(t), x => x));
  assert.equal(go("作 $a$，交（$b$）于 $c$"), "作 <M，>交<（M）>于 M");
  assert.equal(go("没有公式。"), "没有公式。");
});
