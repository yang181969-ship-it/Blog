// 「点一下从已有的里面选」的文字处理（picker.js）：npm run test:kb
import test from "node:test";
import assert from "node:assert/strict";
import { splitList, tokenAt, toggleValue, matches } from "./picker.js";
import { linkLabel } from "../scripts/link-label.mjs";
import { kbPanelHtml } from "../scripts/build.mjs";

test("加入、去掉、顺序不变", () => {
  assert.deepEqual(splitList("a，b、 c,, "), ["a", "b", "c"]);
  assert.equal(toggleValue("", "a"), "a");
  assert.equal(toggleValue("a, b, ", "c"), "a, b, c");
  assert.equal(toggleValue("a, b, c", "b"), "a, c");
});

test("打字筛选后选中：换掉正在打的那一段，不动别的", () => {
  const v = "单位根, 共, 数论", typed = tokenAt(v, 6);
  assert.equal(typed.text, "共");
  assert.equal(toggleValue(v, "复数共轭", { typed }), "单位根, 复数共轭, 数论");
  assert.equal(toggleValue(v, "数论", { typed }), "单位根, 数论");   // 已经选过：不重复，也不去掉
});

test("单选：换成这一个，再点清空", () => {
  assert.equal(toggleValue("x", "y", { single: true }), "y");
  assert.equal(toggleValue("y", "y", { single: true }), "");
});

test("筛选看名称、说明和别名", () => {
  const o = { value: "gauss-sum", label: "二次 Gauss 和", search: "高斯和" };
  assert.ok(matches(o, "高斯") && matches(o, "GAUSS 二次"));
  assert.ok(!matches(o, "韦达"));
});

test("外部链接的名字", () => {
  const text = u => linkLabel(u).text;
  assert.equal(text("https://en.wikipedia.org/wiki/Vieta%27s_formulas"), "Vieta's formulas（wikipedia）");
  assert.equal(text("https://zh.wikipedia.org/wiki/%E5%8D%95%E4%BD%8D%E6%A0%B9"), "单位根（wikipedia）");
  assert.equal(text("https://mathworld.wolfram.com/GaussSum.html"), "GaussSum（mathworld.wolfram.com）");
  for (const u of ["https://arxiv.org/abs/2301.00001", "https://arxiv.org/", "https://arxiv.org/index.html"]) assert.equal(text(u), "arxiv.org");
  assert.equal(text("https://a.com/%E5%8D"), "a.com");
  assert.equal(text("随便写的"), "随便写的");
});

test("条目的延伸阅读：站内文章显示标题，找不到就原样显示，外部链接显示页面名和网站", () => {
  const bySlug = new Map([["a-b", { url: "/notes/a-b/", title: "某 <文>" }]]);
  const html = kbPanelHtml({ title: "t", html: "", see: [], links: ["/notes/a-b/", "/notes/none/", "https://www.x.org/", "https://en.wikipedia.org/wiki/Root_of_unity"] }, { bySlug });
  assert.match(html, /<a href="\/notes\/a-b\/">某 &lt;文&gt;<\/a>/);
  assert.match(html, />\/notes\/none\/<\/a>/);
  assert.match(html, />x\.org<\/a>/);
  assert.match(html, /href="https:\/\/en\.wikipedia\.org\/wiki\/Root_of_unity"[^>]*>Root of unity（wikipedia）<\/a>/);
});
