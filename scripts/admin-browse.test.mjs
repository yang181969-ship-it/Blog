// 后台的浏览模式（admin.js 的 setBrowse、preview.js 的 previewBrowse），npm run test:server
//   在临时目录里真的启动写作后台，用本机的 Chrome / Edge 打开，像人一样点、按键、滚动；碰不到真的文章
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { startAdmin } from "./test-site.mjs";
import { openBrowser } from "./test-browser.mjs";

const A = "content/notes/math/a.md";
const TEXT = `---
title: 甲
slug: a
date: 2026-01-01
type: topic
---

## 开头

见 [[#t]]。

::: note 补一句
${Array.from({ length: 12 }, (_, i) => `补充的第 ${i + 1} 段。`).join("\n\n")}
:::

::: figure 圆 {#f}
\`\`\`figure
view -2 2 -2 2
A = (1, 1)
circle((0, 0), 1)
\`\`\`
:::

::: theorem 甲定理 {#t}
内容。
:::

::: proof
${Array.from({ length: 40 }, (_, i) => `证明的第 ${i + 1} 步：${"这一段要写得长一点，窄的时候会多折几行，".repeat(6)}`).join("\n\n")}
:::

## 后面

${Array.from({ length: 30 }, (_, i) => `后面的第 ${i + 1} 段。`).join("\n\n")}
`;

let admin, page;
before(async () => {
  [admin, page] = await Promise.all([startAdmin({ [A]: TEXT }), openBrowser()]);
});
after(async () => { await page?.close(); await admin?.stop(); });

const W = `document.querySelector("#preview").contentWindow`;
const inPage = code => page.run(`(w => { const d = w.document; return ${code}; })(${W})`);
const ready = () => page.wait(`${W}.document.querySelector("#prose #t") && ${W}.previewBrowse && document.querySelector(".cm-content").textContent.length > 20`, "预览");
const frames = () => page.sleep(400);
const isBrowsing = () => page.run(`getComputedStyle(document.querySelector(".sheet")).visibility === "hidden"`);
const noteShown = () => inPage(`!!d.querySelector(".sb-note-body").offsetHeight`);
// 屏幕最上面的那一段文字
const reading = () => inPage(`[...d.querySelectorAll("#prose p")].filter(p => p.offsetHeight).find(p => p.getBoundingClientRect().bottom > 24).textContent.slice(0, 9)`);
const editorTop = () => page.run(`document.querySelector(".cm-scroller").scrollTop`);
const wheel = async y => { await page.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: 300, y: 500, deltaX: 0, deltaY: y }); await frames(); };
const open = async (width = "fit") => {
  await page.open(`${admin.url}admin.css`, { width: 1400 });   // 不运行后台的一页：在后台里清，它刚启动，会把上一个测试的状态又写回来
  await page.run(`sessionStorage.clear(); localStorage.setItem("admin-prefs", '{"width":"${width}"}')`);
  await page.open(`${admin.url}#${encodeURIComponent(A)}`, { width: 1400 });
  await ready();
};

test("按钮进出：铺满窗口、按原大显示，补充收起来；回来都恢复", { timeout: 20000 }, async () => {
  await open("desktop");
  assert.equal(await inPage("w.innerWidth"), 1440);
  assert.equal(await noteShown(), true);
  await page.click("#btn-browse");
  await frames();
  assert.equal(await isBrowsing(), true);
  assert.equal(await inPage("w.innerWidth"), 1400);
  assert.equal(await page.run(`document.querySelector("#preview").style.transform`), "");
  assert.equal(await noteShown(), false);
  assert.equal(await inPage(`d.body.classList.contains("with-margin-toc")`), true);
  await page.click("#btn-browse");
  await frames();
  assert.equal(await isBrowsing(), false);
  assert.equal(await inPage("w.innerWidth"), 1440);
  assert.equal(await noteShown(), true);
  assert.deepEqual(page.errors, []);
});

test("进出时读到的地方不变，在长证明中间也一样；浏览时往下读，编辑器跟到那里", { timeout: 20000 }, async () => {
  await open();
  await wheel(2600);
  const at = await reading(), ed = await editorTop();
  assert.match(at, /^证明的第 \d+ 步/);
  await page.click("#btn-browse");
  await frames();
  assert.equal(await reading(), at);
  assert.equal(await editorTop(), ed);
  await wheel(1500);
  const next = await reading();
  assert.notEqual(next, at);
  await page.click("#btn-browse");
  await frames();
  assert.equal(await reading(), next);
  assert.ok(await editorTop() > ed);
});

test("停在补充里面时进入：补充收起来，停在它的入口", { timeout: 20000 }, async () => {
  await open();
  await inPage(`d.querySelectorAll(".sb-note-body p")[6].scrollIntoView()`);
  await frames();
  await page.click("#btn-browse");
  await frames();
  const y = await inPage(`d.querySelector(".sb-note").getBoundingClientRect().top`);
  assert.ok(y >= 0 && y < 100, String(y));
});

test("快捷键：焦点在哪边都能进出、能保存；在标题那里进出不挪位置", { timeout: 20000 }, async () => {
  await open();
  await page.run(`document.querySelector(".cm-content").focus()`);
  await page.key("e", { ctrl: true });
  await frames();
  assert.equal(await isBrowsing(), true);
  assert.equal(await page.run("document.activeElement.id"), "preview");
  assert.equal(await inPage("w.scrollY"), 0);
  await page.key("s", { ctrl: true });
  await page.wait(`document.querySelector("#save-state").textContent.startsWith("已保存")`, "保存");
  await page.key("e", { ctrl: true });
  await frames();
  assert.equal(await isBrowsing(), false);
  assert.ok(await page.run(`!!document.activeElement.closest(".cm-editor")`));
  await page.key("o", { ctrl: true });
  await page.key("e", { ctrl: true });
  assert.equal(await isBrowsing(), false, "列表开着时不切换");
});

test("浏览时和网站一样：引用在右边打开，双击、拖插图都不改编辑器；回去时侧栏关上", { timeout: 20000 }, async () => {
  await open();
  const state = () => page.run(`[document.querySelector(".cm-content").textContent.includes("A = (1, 1)"), document.querySelector("#save-state").textContent].join()`);
  await inPage(`d.querySelector("#f").scrollIntoView()`);
  const free = `(() => { const s = ${W}.document.querySelector(".fig-stage"), r = s.getBoundingClientRect(), v = document.querySelector("#preview").getBoundingClientRect(); return { x: v.x + r.x + r.width * .75, y: v.y + r.y + r.height * .25 }; })()`;
  const drag = async () => {
    await frames();
    const p = await page.run(free);
    const move = (type, dx, more) => page.call("Input.dispatchMouseEvent", { type, x: p.x + dx, y: p.y, button: "left", ...more });
    await move("mousePressed", 0, { buttons: 1, clickCount: 1 });
    await move("mouseMoved", 30, { buttons: 1 });
    await move("mouseReleased", 30, { clickCount: 1 });
    await frames();
  };
  await page.click("#btn-browse");
  await drag();
  assert.equal(await state(), "true,已保存");
  await inPage(`d.querySelector("#t .sb-label").dispatchEvent(new w.MouseEvent("dblclick", { bubbles: true }))`);
  await frames();
  assert.equal(await page.run("document.activeElement.id"), "preview");
  await inPage(`d.querySelector('#prose [href="#t"]').click()`);
  assert.equal(await inPage(`!!d.querySelector("#rnote.is-open") && d.documentElement.dataset.rnMode`), "shift");
  await page.click("#btn-browse");
  await frames();
  assert.equal(await inPage(`!!d.querySelector("#rnote.is-open")`), false);
  await inPage(`d.querySelector("#f").scrollIntoView()`);
  await drag();
  assert.match(await state(), /^false/);   // 编辑时照常能拖
});

test("刷新页面还在浏览；新文章直接回到编辑", { timeout: 20000 }, async () => {
  await open();
  await page.click("#btn-browse");
  await page.open(`${admin.url}#${encodeURIComponent(A)}`, { width: 1400 });
  await ready();
  await frames();
  assert.equal(await isBrowsing(), true);
  assert.equal(await noteShown(), false);
  assert.equal(await page.run(`document.querySelector("#btn-browse").textContent`), "编辑");
  await page.key("o", { ctrl: true });
  await page.click(`[data-new="blog"]`);
  await frames();
  assert.equal(await isBrowsing(), false);
  assert.equal(await page.run("document.activeElement.name"), "title");
});
