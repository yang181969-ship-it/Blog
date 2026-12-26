// 后台的双文章（admin/compare.js），npm run test:server
//   在临时目录里真的启动写作后台，用本机的 Chrome / Edge 打开，像人一样点、选、滚动；碰不到真的文章
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { startAdmin } from "./test-site.mjs";
import { openBrowser } from "./test-browser.mjs";

const long = (title, slug, more = "") => `---\ntitle: ${title}\nslug: ${slug}\ndate: 2026-01-01\ntype: topic\n${more}---\n\n## ${title}的开头\n\n::: note 补一句\n补充的内容。\n:::\n\n` +
  Array.from({ length: 60 }, (_, i) => `${title}的第 ${i + 1} 段。\n\n$$\nx_{${i + 1}}=1.\n$$`).join("\n\n") + "\n";
const N = name => `content/notes/math/${name}.md`;
const A = N("a"), B = N("b"), P = "content/problems/0003.md";
const FILES = {
  [A]: long("甲", "a"), [B]: long("乙", "b", "draft: true\n"),
  [P]: "---\ndate: 2026-01-01\ndiscipline: math\nstatus: solved\n---\n\n## 题目\n\n求 $x$。\n",
};

let s, page;
before(async () => { [s, page] = await Promise.all([startAdmin(FILES), openBrowser()]); });
after(async () => { await page?.close(); await s?.stop(); });

const SIDE = { left: `document.querySelector("#cmp-left")`, right: `document.querySelector("#cmp-right")` };
const inPage = (side, code) => page.run(`(w => { const d = w.document; return ${code}; })(${SIDE[side]}.querySelector("iframe").contentWindow)`);
const inSource = (side, code) => page.run(`(v => ${code})(${SIDE[side]}.querySelector(".cmp-source"))`);
const visible = sel => page.run(`(e => !!e && getComputedStyle(e).visibility === "visible" && !!e.getClientRects().length)(document.querySelector(${JSON.stringify(sel)}))`);
const pick = (side, rel) => page.run(`(e => { e.value = ${JSON.stringify(rel)}; e.dispatchEvent(new Event("change", { bubbles: true })); })(document.querySelector("#pick-${side}"))`);
const loaded = (side, text) => page.wait(`${SIDE[side]}.querySelector("iframe").contentWindow.previewLine && ${SIDE[side]}.querySelector("iframe").contentDocument.querySelector("h1")?.textContent.includes("${text}")`, `${side} 边的效果`);
const top = side => inPage(side, `[...d.querySelectorAll("#prose > p")].find(p => p.getBoundingClientRect().bottom > 24).textContent`);
// 源码里最上面看得见的那一行
const topLine = side => inSource(side, `(t => [...v.querySelectorAll(".cm-line")].find(l => l.getBoundingClientRect().bottom > t + 6).textContent)(v.querySelector(".cm-scroller").getBoundingClientRect().top)`);
const open = async (rel = A) => {
  await page.open(`${s.url}#${encodeURIComponent(rel)}`, { width: 1400 });
  await page.wait(`document.querySelector("#save-state").textContent === "已保存" && document.querySelector("#preview").contentWindow.previewBrowse`, "打开文章");
};
beforeEach(async () => {
  for (const [rel, text] of Object.entries(FILES)) fs.writeFileSync(s.at(rel), text);
  await page.open(`${s.url}admin.css`);   // 同一个网址下、不运行后台的一页：在后台里清，它刚启动，会把上一个测试的「正在对比」又写回来
  await page.run("sessionStorage.clear()");
});

test("效果：左边是正在写的，右边自己选；和网站上一样，只能看", { timeout: 30000 }, async () => {
  await open();
  await page.click("#btn-compare");
  await loaded("left", "甲");
  assert.equal(await page.run(`document.querySelector("#pick-left").value`), A);
  assert.equal(await page.run(`document.activeElement.id`), "pick-right");
  assert.equal(await page.run(`document.querySelector("#cmp-right").innerText.trim()`), "在上面选一篇文章");
  assert.deepEqual(await page.run(`[...document.querySelectorAll("#pick-right optgroup")].map(g => [g.label, ...[...g.children].map(o => o.textContent)])`),
    [["数学", "甲", "假文章", "乙（草稿）"], ["杂题", "3. 求 x"]]);
  await pick("right", B);
  await loaded("right", "乙");
  for (const side of ["left", "right"]) assert.equal(await inPage(side, `getComputedStyle(d.querySelector(".sb-note-body")).display`), "none");
  assert.equal(await inPage("left", "w.innerWidth"), await inPage("right", "w.innerWidth"));
  for (const sel of [".sheet", "#preview", "#btn-save", "#btn-publish", "#crumb"]) assert.equal(await visible(sel), false, sel);
  await page.run(`document.querySelector('#seg-mode [data-v="dark"]').click()`);
  await page.sleep(200);
  for (const side of ["left", "right"]) assert.equal(await inPage(side, "d.documentElement.dataset.mode || d.documentElement.className"), await inPage("left", "d.documentElement.dataset.mode || d.documentElement.className"));
  assert.match(await inPage("right", "getComputedStyle(d.body).backgroundColor + getComputedStyle(d.documentElement).backgroundColor"), /rgb\((3\d|2\d|5\d)/);
  assert.deepEqual(page.errors, []);
});

test("源码：两边都是源码，打字、保存都改不了文件；来回换停在同一处", { timeout: 30000 }, async () => {
  await open();
  await page.click("#btn-compare");
  await pick("right", B);
  await loaded("left", "甲"); await loaded("right", "乙");
  await inPage("right", `w.scrollBy(0, [...d.querySelectorAll("#prose > p")].find(p => p.textContent === "乙的第 30 段。").getBoundingClientRect().top - 20)`);
  await page.sleep(200);
  await page.click(`#seg-compare [data-v="source"]`);
  await page.wait(`document.querySelector("#cmp-right .cm-content").textContent.includes("乙的第 30 段")`, "源码");
  await page.sleep(200);
  assert.equal(await topLine("right"), "乙的第 30 段。");
  assert.equal(await topLine("left"), "## 甲的开头");
  assert.equal(await visible("#cmp-left iframe"), false);
  for (let i = 0; i < 3; i++) {
    await page.click(`#seg-compare [data-v="page"]`); await page.sleep(150);
    assert.equal(await top("right"), "乙的第 30 段。");
    assert.equal(await inPage("left", "w.scrollY"), 0);
    await page.click(`#seg-compare [data-v="source"]`); await page.sleep(150);
  }
  assert.equal(await topLine("right"), "乙的第 30 段。");
  await page.run(`document.querySelector("#cmp-left .cm-content").focus()`);
  await page.type("乱写");
  await page.key("Enter");
  await page.key("s", { ctrl: true });
  await page.sleep(300);
  assert.ok(!(await inSource("left", "v.textContent")).includes("乱写"));
  assert.equal(fs.readFileSync(s.at(A), "utf8"), FILES[A]);
  assert.deepEqual(page.errors, []);
});

test("进去前先存好正在写的；退出后还是原来那篇、原来的位置；再进去读到新的文件", { timeout: 30000 }, async () => {
  await open();
  await page.run(`document.querySelector("#editor .cm-content").focus()`);
  await page.type("新写的开头。");
  await page.run(`document.querySelector("#editor .cm-scroller").scrollTop = 900`);
  await page.sleep(100);
  const at = await page.run(`document.querySelector("#editor .cm-scroller").scrollTop`);
  await page.click("#btn-compare");
  await loaded("left", "甲");
  assert.match(fs.readFileSync(s.at(A), "utf8"), /新写的开头。/);
  assert.match(await inPage("left", `d.querySelector("#prose").textContent`), /新写的开头。/);
  await pick("left", P);
  await loaded("left", "杂题 3");
  await inPage("left", "w.focus()");
  await page.key("e", { ctrl: true });
  await page.wait(`!document.body.classList.contains("is-comparing")`, "退出对比");   // 预览页里按的键，要传给后台才算数
  assert.equal(await visible("#cmp-left"), false);
  assert.equal(await visible(".sheet"), true);
  assert.equal(await page.run(`document.querySelector("#editor .cm-scroller").scrollTop`), at);
  assert.equal(await page.run("decodeURIComponent(location.hash.slice(1))"), A);
  fs.writeFileSync(s.at(B), long("乙", "b").replace("乙的第 1 段", "别处改过的第 1 段"));
  await page.click("#btn-compare");
  await pick("right", B);
  await loaded("right", "乙");
  assert.match(await inPage("right", `d.querySelector("#prose").textContent`), /别处改过的第 1 段/);
});

test("刷新页面还在对比；浏览模式里也能直接进来，退出后是编辑", { timeout: 30000 }, async () => {
  await open();
  await page.click("#btn-browse");
  await page.click("#btn-compare");
  await pick("right", B);
  await page.click(`#seg-compare [data-v="source"]`);
  await page.wait(`document.querySelector("#cmp-right .cm-content").textContent.includes("乙的开头")`, "源码");
  await open();
  await page.wait(`document.querySelector("#cmp-right .cm-content").textContent.includes("乙的开头")`, "刷新后的源码");
  assert.deepEqual(await page.run(`["left", "right"].map(n => document.querySelector("#pick-" + n).value)`), [A, B]);
  await page.click("#btn-compare");
  assert.equal(await visible(".sheet"), true);
  assert.equal(await page.run(`document.querySelector("#btn-browse").textContent + document.querySelector("#btn-compare").textContent`), "浏览对比");
});
