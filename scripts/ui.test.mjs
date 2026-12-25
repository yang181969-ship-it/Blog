// 网页上的键盘、焦点、搜索、降级（npm run test:ui）：用假文章在临时目录里构建一份网站，在本机的 Chrome / Edge 里真的按键、点击
//   不读写 content/、知识库和日记
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { copySite } from "./test-site.mjs";
import { openBrowser, serve } from "./test-browser.mjs";

const MANY = 47;
const LONG = `---
title: 长文章
slug: long
date: 2026-01-02
type: topic
tags: 甲, 乙
---
摘要里有[链接](https://example.com)、[[单位根]]、[[other#small]]和 $x_1=y_1+17$，还有字。

## 一、开头

这里讲 Euler 旋转定理，和别的无关。

这里用到 Euler 公式 $e^{i\\pi}=-1$，它把三角函数和指数联系起来。

见[[单位根]]，再见[[#cs]]，又见[[other#small]]。

::: theorem 柯西 {#cs}
若 $a=b+c$，则成立；仍用[[单位根]]。
:::

::: note 补一句
藏起来的话，关于 Gauss。
:::

### 小节 1.1

字

### 小节 1.2

字

## 二、插图

::: figure 单位圆 {#fig-a}
\`\`\`figure
O = (0, 0)
circle(O, 1)
${Array.from({ length: 14 }, (_, i) => `step "第 ${i + 1} 笔，$x^2$"\nseg(O, (1, ${i / 10}))`).join("\n")}
\`\`\`
:::

## 三、很多段

${Array.from({ length: MANY }, (_, i) => `第 ${i + 1} 段都有共同词。`).join("\n\n")}

${"四五六七八九十".split("").map(n => `## ${n}、章\n\n字\n\n${[1, 2, 3, 4].map(i => `### ${n} 小节 ${i}\n\n字`).join("\n\n")}`).join("\n\n")}
`;
const OTHER = `---
title: 另一篇
slug: other
date: 2026-01-03
type: topic
tags: 甲
---
第一段只说旋转，和这个 Euler 有关。

## 不相干的一节

某个公式。

## 引理

::: lemma 小引理 {#small}
正文，$n = 17$。
:::
`;
const files = {
  "content/notes/math/long.md": LONG, "content/notes/math/other.md": OTHER,
  "content/problems/0001.md": "---\ndate: 2026-01-01\ndiscipline: math\ntags: 单位根, 排列组合\nstatus: solved\n---\n\n## 题目\n\n解方程：\n$$\nx^2=1\n$$\n\n## 解答\n\n略\n",
  "content/problems/0002.md": "---\ndate: 2026-01-02\ndiscipline: math\ntags: 单位根\nstatus: solved\n---\n\n## 题目\n\n求 $x$。\n\n## 解答\n\n略\n",
};
const entry = (title, extra, body) => `---\ntitle: ${title}\nkind: definition\n${extra}---\n${body}\n`;

let web, page, box;
before(async () => {
  box = copySite();
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(box.site, f), text);
  const kb = path.join(box.env.KB_DIR, "entries/math");
  fs.mkdirSync(kb, { recursive: true });
  fs.writeFileSync(path.join(kb, "root.md"), entry("单位根", "", "满足 $z^n=1$ 的[[复数]]。"));
  fs.writeFileSync(path.join(kb, "complex.md"), entry("复数", "", "形如 $a+bi$，又见[[单位根]]。"));
  execFileSync(process.execPath, ["scripts/build.mjs"], { cwd: box.site, env: { ...process.env, ...box.env }, stdio: "pipe" });
  [web, page] = await Promise.all([serve(path.join(box.site, "dist")), openBrowser()]);
});
after(async () => { await page?.close(); web?.close(); box?.remove(); });

const long = opts => page.open(`${web.url}/notes/long/`, opts);
const focus = `(() => { const a = document.activeElement; return a === document.body ? "body" : a.id || (a.closest("#rnote") ? "侧栏里的 " : "") + a.textContent.trim().slice(0, 12); })()`;
const REF = `([...document.querySelectorAll('#prose p [data-kb]')].find(e => e.closest('p').textContent.startsWith('见')))`;
const open = `document.querySelector("#rnote").classList.contains("is-open")`;

test("公式：读屏软件每个读到一次，看得见的不重复、不撑破页面、复制不出两遍", async () => {
  for (const width of [320, 390, 1363]) {
    await long({ width, touch: width < 700 });
    assert.ok(await page.run("document.documentElement.scrollWidth <= innerWidth"), `${width} 宽时横向溢出`);
  }
  const { nodes } = await page.call("Accessibility.getFullAXTree");
  const roles = nodes.filter(n => !n.ignored).map(n => n.role?.value);
  assert.ok(roles.filter(r => /^math/i.test(r)).length >= 4, String([...new Set(roles)]));
  assert.ok(nodes.some(n => !n.ignored && /^(image|img)$/i.test(n.role?.value) && n.name?.value === "图 1：单位圆"));
  assert.equal(await page.run(`(() => { const p = [...document.querySelectorAll("#prose p")].find(p => p.textContent.includes("摘要里")); getSelection().selectAllChildren(p); return getSelection().toString().match(/17/g).length; })()`), 1);
  assert.deepEqual(page.errors, []);
});

test("列表：每条只有一个链接，网页脚本重画以后也一样", async () => {
  for (const block of [[], ["*app.js*"]]) {
    await page.open(`${web.url}/`, { block });
    assert.deepEqual(await page.run(`[document.querySelectorAll("#list .item").length, document.querySelectorAll("#list .item a, #list .item [tabindex], #list .item [role=button]").length]`), [3, 0]);
    assert.match(await page.run(`document.querySelector('#list .item[href="/notes/long/"] .s').textContent`), /摘要里有链接、单位根、引理 1和/);
  }
});

test("键盘打开侧栏：焦点进去；点下一层、点路径都不丢；Esc 回到入口", async () => {
  await long();
  await page.run(`${REF}.focus()`);
  assert.equal(await page.run(`${REF}.getAttribute("aria-expanded") + ${REF}.getAttribute("aria-controls")`), "falsernote");
  await page.key("Enter");
  assert.equal(await page.run(focus), "rnote");
  assert.equal(await page.run(`${REF}.getAttribute("aria-expanded")`), "true");
  assert.equal(await page.run(`document.querySelector("#rnote").getAttribute("aria-label")`), "注解与引用：单位根");
  await page.run(`document.querySelector("#rnote [data-kb]").focus()`);
  await page.key("Enter");
  assert.equal(await page.run(`document.querySelector("#rnote").getAttribute("aria-label")`), "注解与引用：复数");
  assert.equal(await page.run(focus), "rnote");
  await page.run(`document.querySelector("[data-crumb]").focus()`);
  await page.key("Enter");
  assert.equal(await page.run(focus), "rnote");
  await page.key("Escape");
  assert.equal(await page.run(open), false);
  assert.ok(await page.run(`document.activeElement === ${REF}`));
  assert.equal(await page.run(`${REF}.getAttribute("aria-expanded")`), "false");
});

test("鼠标点开（侧栏在旁边）：入口上按 Tab 进侧栏，走到头接着是后面的正文，倒着走也一样", async () => {
  await long();
  await page.click(REF);
  assert.equal(await page.run(open), true);
  assert.ok(await page.run(`document.activeElement === ${REF}`));
  await page.key("Tab");
  assert.equal(await page.run(focus), "rnote");
  await page.key("Tab");
  assert.match(await page.run("document.activeElement.className"), /rnote-close/);
  await page.key("Tab");
  assert.equal(await page.run(focus), "侧栏里的 复数");
  await page.key("Tab");
  assert.equal(await page.run(focus), "定理 1");
  await page.run(`document.querySelector("#rnote").focus()`);
  await page.key("Tab", { shift: true });
  assert.ok(await page.run(`document.activeElement === ${REF}`));
});

test("手机上是底部卡片：点开焦点进去、留在里面，Esc 出来；定位以后能回来", async () => {
  await long({ width: 390, height: 800, touch: true });
  await page.click(REF);
  assert.equal(await page.run(`document.documentElement.dataset.rnMode + document.querySelector("#rnote").getAttribute("aria-modal")`), "sheettrue");
  assert.equal(await page.run(focus), "rnote");
  for (let i = 0; i < 5; i++) { await page.key("Tab"); assert.ok(await page.run(`document.querySelector("#rnote").contains(document.activeElement)`), `第 ${i + 1} 次 Tab 跑出去了`); }
  await page.key("Escape");
  assert.ok(await page.run(`document.activeElement === ${REF}`));
  await page.click(`#prose p [href="#cs"]`);
  await page.click("[data-locate]");
  assert.equal(await page.run(focus), "cs");
  await page.key("Escape");
  assert.equal(await page.run(focus), "定理 1");
  assert.equal(await page.run(`document.querySelector(".rn-return").hidden`), true);
});

test("点标签筛选：焦点留在那个标签上；清除以后交给列表；数目会念出来", async () => {
  await page.open(`${web.url}/problems/`);
  const TAG = `(document.querySelector('.aside [data-tag="排列组合"]'))`;
  await page.run(`${TAG}.focus()`);
  await page.key("Enter");
  assert.equal(await page.run(`document.activeElement.dataset.tag + document.activeElement.getAttribute("aria-pressed")`), "排列组合true");
  assert.equal(await page.run(`(c => c.getAttribute("role") + c.textContent)(document.querySelector("#count"))`), "status共 1 题");
  await page.key("Enter");
  assert.equal(await page.run(`document.activeElement.dataset.tag + document.activeElement.getAttribute("aria-pressed")`), "排列组合false");
  await page.open(`${web.url}/?tags=${encodeURIComponent("乙")}`);
  await page.run(`document.querySelector("[data-clear]").focus()`);
  await page.key("Enter");
  assert.equal(await page.run(focus), "list");
});

const NOTE = `getComputedStyle(document.querySelector(".sb-note-body")).display`;
test("补充：正常时收起来；app.js 打不开、中途出错时直接显示；没有 ResizeObserver 照样能用", async () => {
  await long();
  assert.equal(await page.run(NOTE), "none");
  await long({ block: ["*app.js*"] });
  assert.equal(await page.run(NOTE), "block");
  await long({ before: `const q = Document.prototype.querySelectorAll; Document.prototype.querySelectorAll = function (s) { if (s.includes("data-toc")) throw new Error("故意的"); return q.call(this, s); };` });
  assert.equal(await page.run(NOTE), "block");
  await long({ before: "delete window.ResizeObserver;" });
  assert.deepEqual(page.errors, []);
  assert.equal(await page.run(NOTE), "none");
  await page.click(".xref--note");
  assert.match(await page.run(`document.querySelector("#rnote").textContent`), /藏起来的话/);
});

test("竖线目录：每个点至少 24 × 24，互相不重叠，放得下", async () => {
  for (const height of [1400, 760]) {
    await long({ width: 1440, height });
    await page.click(REF);
    await page.wait(`document.documentElement.classList.contains("rn-railed")`, "竖线目录出现");
    const r = await page.run(`[...document.querySelectorAll(".rn-rail button")].filter(b => b.offsetParent).map(b => { const r = b.getBoundingClientRect(), pad = b.className.includes("rn-node") ? 6 : 0; return { w: r.width + 2 * pad, h: r.height + 2 * pad, top: r.top - pad, bottom: r.bottom + pad }; })`);
    assert.ok(r.length >= 10, String(r.length));
    r.forEach((b, i) => {
      assert.ok(b.w >= 24 && b.h >= 24, JSON.stringify(b));
      if (i) assert.ok(b.top >= r[i - 1].bottom - 6.5, `${i} 和前一个重叠：${JSON.stringify([r[i - 1], b])}`);
    });
    assert.ok(r.at(-1).bottom <= height, `窗口高 ${height}，目录到 ${r.at(-1).bottom}`);
    assert.equal(await page.run(`document.querySelector(".rn-rail").classList.contains("is-tight")`), height === 760);
  }
});

test("插图步骤：每格至少 24 宽，当前一步有标记；窄屏不溢出", async () => {
  for (const width of [320, 390, 1440]) {
    await long({ width, touch: width < 700 });
    const r = await page.run(`[...document.querySelectorAll(".fig-dots button")].map(b => { const r = b.getBoundingClientRect(); return [r.width, r.height, r.right]; })`);
    assert.equal(r.length, 14);
    for (const [w, h, right] of r) assert.ok(w >= 24 && h >= 24 && right <= width, `${width}：${w} × ${h}，到 ${right}`);
  }
  const now = `[...document.querySelectorAll('.fig-dots [aria-current="step"]')].map(b => b.dataset.k).join()`;
  assert.equal(await page.run(now), "14");
  await page.click('.fig-dots [data-k="3"]');
  assert.equal(await page.run(now), "3");
  await page.click('[data-a="restart"]');
  assert.equal(await page.run(now), "");
});

// ----- 搜索 -----
const search = async (q, scope) => {
  if (!await page.run(`document.querySelector("#panel-search").classList.contains("is-on")`)) await page.run(`document.querySelector('[data-open="search"]').click()`);
  if (scope) await page.run(`document.querySelector('[data-scope="${scope}"]').click()`);
  await page.run(`document.querySelector("#search-input").select()`);
  await page.type(q);
  await page.wait(`!/正在加载/.test(document.querySelector("#search-note").textContent)`, "搜索索引");
  return page.run(`[...document.querySelectorAll("#search-results a")].map(a => ({ href: a.getAttribute("href"), title: a.querySelector(".r-title")?.firstChild.textContent, text: a.querySelector(".r-snip").textContent, marks: [...a.querySelectorAll(".r-snip mark")].map(m => m.textContent) }))`);
};

test("搜索：全角半角、大小写、中西文之间的空格都一样；整个短语在前，摘录和链接对得上", async () => {
  await page.open(`${web.url}/`);
  const base = await search("Euler 公式");
  for (const q of ["Euler公式", "Ｅｕｌｅｒ 公式", "euler  公式"]) assert.deepEqual(await search(q), base, q);
  assert.deepEqual(base.map(r => r.href), [`/notes/long/#${encodeURIComponent("一-开头")}`, "/notes/other/"]);   // 另一篇两个词不在同一段：排后面，不跳到不相干的小节
  assert.match(base[0].text, /这里用到 Euler 公式/);
  assert.deepEqual(base[0].marks, ["Euler 公式"]);
  assert.deepEqual((await search("引理 1")).map(r => r.href).sort(), ["/notes/long/", `/notes/other/#${encodeURIComponent("引理")}`]);   // 引用显示出来的文字搜得到
  assert.deepEqual(await search("small"), []);
  assert.equal((await search("n = 17"))[0].href, `/notes/other/#${encodeURIComponent("引理")}`);
  assert.deepEqual((await search("<b>&")).length, 0);
});

test("本文搜索和全站搜索取的文字一样", async () => {
  const index = JSON.parse(fs.readFileSync(path.join(box.site, "dist/search-index.json"), "utf8"));
  for (const slug of ["long", "other"]) {
    await page.open(`${web.url}/notes/${slug}/`);
    for (const q of ["Euler", "引理 1", "Gauss", "17", "小节", "柯西"]) {
      const want = index.find(p => p.url === `/notes/${slug}/`).blocks.filter(b => b[1].includes(q)).length
        + index.find(p => p.url === `/notes/${slug}/`).headings.filter(h => h.text.includes(q)).length;
      assert.equal((await search(q, "post")).length, Math.min(want, 40), `${slug}：${q}`);
    }
  }
});

test("结果太多：说一共几条，点一下再显示；上下键的当前项读屏软件知道", async () => {
  await long();
  assert.equal((await search("共同词", "post")).length, 40);
  assert.equal(await page.run(`document.querySelector("#search-more").textContent`), `共 ${MANY} 处，先显示 40 处再显示 ${MANY - 40} 处`);
  assert.match(await page.run(`document.querySelector("#search-status").textContent`), new RegExp(`共 ${MANY} 处`));
  await page.click("#search-more button");
  const active = `(i => [i.getAttribute("aria-activedescendant"), document.activeElement === i, document.querySelectorAll("#search-results a").length, document.querySelector("#search-more").hidden])(document.querySelector("#search-input"))`;
  assert.deepEqual(await page.run(active), ["sr-40", true, MANY, true]);
  await page.key("ArrowDown", { times: MANY - 40 });
  assert.equal((await page.run(active))[0], "sr-0");
  await page.key("ArrowUp");
  assert.equal((await page.run(active))[0], `sr-${MANY - 1}`);
  assert.equal(await page.run(`document.querySelector('#search-results [aria-selected="true"]').id`), `sr-${MANY - 1}`);
  await page.key("Enter");
  assert.match(await page.run(focus), new RegExp(`^第 ${MANY} 段`));
});

test("拼音输入法：拼字时的回车、方向键不打开结果，选好字以后才搜", async () => {
  await long();
  await search("共同词", "post");
  const fire = (type, init) => page.run(`document.querySelector("#search-input").dispatchEvent(new ${type}(${init}))`);
  const isOpen = `document.querySelector("#panel-search").classList.contains("is-on")`;
  await fire("KeyboardEvent", `"keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true }`);
  await fire("KeyboardEvent", `"keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true }`);
  await fire("KeyboardEvent", `"keydown", { key: "Escape", isComposing: true, bubbles: true, cancelable: true }`);
  assert.equal(await page.run(isOpen), true);
  await page.run(`document.querySelector("#search-input").value = "si yuan"`);
  await fire("InputEvent", `"input", { isComposing: true, bubbles: true }`);
  assert.equal(await page.run(`document.querySelectorAll("#search-results a").length`), 40);
  await page.run(`document.querySelector("#search-input").value = "柯西"`);
  await fire("CompositionEvent", `"compositionend", { bubbles: true }`);
  assert.equal(await page.run(`document.querySelectorAll("#search-results a").length`), 1);
  await page.key("Enter");
  assert.equal(await page.run(isOpen), false);
});
