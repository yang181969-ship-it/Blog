// 发布时挑文章（admin-store.mjs 的 tryPublish、publish，admin.js 的 openPublish），npm run test:publish
//   在临时目录里把假的网站变成 Git 仓库，「远端」是旁边的空仓库，真的提交、推送；碰不到真的文章、知识库和 GitHub
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startAdmin } from "./test-site.mjs";
import { openBrowser } from "./test-browser.mjs";

const md = (title, slug, body, more = "") => `---\ntitle: ${title}\nslug: ${slug}\ndate: 2026-01-01\ntype: topic\n${more}---\n\n${body}\n`;
const N = name => `content/notes/math/${name}.md`;
const A = N("a"), B = N("b"), C = N("c"), P = "content/problems/0001.md", KB = "content/_kb.json";
const OLD_IMG = "src/assets/img/2026/old.png", NEW_IMG = "src/assets/img/2026/new.png", B_IMG = "src/assets/img/2026/b.png";
const FILES = {
  [A]: md("甲", "a", "甲的正文，见[[公开条目]]。"), [B]: md("乙", "b", "乙的正文。\n\n![](/assets/img/2026/old.png)"),
  [P]: "---\ndate: 2026-01-01\ndiscipline: math\nstatus: solved\n---\n\n## 题目\n\n求 $x$。\n",
  [OLD_IMG]: "old",
  "../Knowledge/entries/math/open.md": "---\ntitle: 公开条目\nkind: definition\n---\n公开的内容。\n",
  "../Knowledge/entries/math/hidden.md": "---\ntitle: 没公开的条目\nkind: definition\n---\n不能提前公开的内容。\n",
};

let s, page, clean;
before(async () => {
  [s, page] = await Promise.all([startAdmin(FILES, { repo: true }), openBrowser()]);
  const first = await publish([], { force: true });   // 知识库快照第一次生成
  assert.equal(first.ok, true, JSON.stringify(first));
  clean = s.git("rev-parse", "HEAD").trim();
});
after(async () => { await page?.close(); await s?.stop(); });
beforeEach(() => {
  s.git("reset", "-q", "--hard", clean);
  s.git("clean", "-fdq", "--", "content", "src");
  s.git("push", "-qf", "origin", "main");
});

const publish = (paths, more = {}) => s.api("publish", { paths, message: "测试", kbMessage: "", force: true, ...more });
const write = (rel, text) => { fs.mkdirSync(path.dirname(s.at(rel)), { recursive: true }); fs.writeFileSync(s.at(rel), text); };
const online = rel => { try { return s.git("show", `origin/main:${rel}`); } catch { return null; } };
const committed = () => s.git("show", "--format=", "--name-only", "--no-renames", "origin/main").trim().split("\n").filter(f => f !== "activity.json" && f !== "version.json").sort();
const left = () => s.git("status", "--porcelain", "--untracked-files=all", "--", "content", "src", "activity.json", "version.json").trimEnd().split("\n").filter(Boolean).map(l => l.trim()).sort();
const tidy = () => assert.ok(!fs.existsSync(s.at(".admin/publish")), "临时文件夹删掉了");

test("只提交勾选的；没勾的留在本地，写坏了也不挡", { timeout: 40000 }, async () => {
  write(A, md("甲", "a", "甲改过，见[[公开条目]]。"));
  write(B, "写坏了，连文件头都没有");
  write(C, md("丙", "c", "没写完", "draft: true\n"));
  const r = await publish([A]);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(committed(), [A]);
  assert.match(online(A), /甲改过/);
  assert.match(online(B), /乙的正文/);
  assert.equal(online(C), null);
  assert.deepEqual(left(), [`?? ${C}`, `M ${B}`]);
  assert.match(fs.readFileSync(s.at(B), "utf8"), /写坏了/);
  assert.match(r.log[0], /^已提交：1 篇文章$/);
  tidy();
});

test("勾选的写坏了：不提交，说清楚哪里错；真的 node_modules 还在", { timeout: 40000 }, async () => {
  write(B, "写坏了，连文件头都没有");
  const r = await publish([B]);
  assert.equal(r.stage, "build");
  assert.match(r.error, /b\.md：缺少文件头/);
  assert.equal(s.git("rev-parse", "origin/main").trim(), clean);
  assert.deepEqual(left(), [`M ${B}`]);
  assert.ok(fs.existsSync(s.at("node_modules/katex/package.json")));
  tidy();
});

test("知识库快照：没勾的文章引用的条目不提前公开；勾了才带上", { timeout: 40000 }, async () => {
  write(A, md("甲", "a", "甲改过，见[[公开条目]]。"));
  write(B, md("乙", "b", "乙见[[没公开的条目]]。"));
  await publish([A]);
  assert.deepEqual(committed(), [A]);
  assert.ok(!online(KB).includes("不能提前公开"));
  await publish([B]);
  assert.deepEqual(committed(), [KB, B].sort());
  assert.match(online(KB), /不能提前公开/);
  assert.deepEqual(left(), []);
});

test("图片：用到的自动带上，没勾的文章的留着；删掉的图片等没地方用了才删", { timeout: 40000 }, async () => {
  write(NEW_IMG, "new"); write(B_IMG, "b");
  fs.rmSync(s.at(OLD_IMG));
  write(A, md("甲", "a", "![](/assets/img/2026/new.png)"));
  write(B, md("乙", "b", "![](/assets/img/2026/b.png)"));
  await publish([A]);
  assert.ok(committed().includes(NEW_IMG));
  assert.equal(online(B_IMG), null);
  assert.equal(online(OLD_IMG), "old");
  await publish([B]);
  assert.equal(online(B_IMG), "b");
  assert.equal(online(OLD_IMG), null);
  assert.deepEqual(left(), []);
});

test("换学科算一条；删除、新建杂题也能挑；学科表跟着走", { timeout: 40000 }, async () => {
  const moved = "content/notes/physics/a.md";
  write("content/_taxonomy.json", fs.readFileSync(s.at("content/_taxonomy.json"), "utf8").replace(/"disciplines": \{/, `"disciplines": {\n    "physics2": "新学科",`));
  write(moved.replace("physics", "physics2"), fs.readFileSync(s.at(A), "utf8"));
  fs.rmSync(s.at(A)); fs.rmSync(s.at(B));
  write("content/problems/0002.md", fs.readFileSync(s.at(P), "utf8"));
  const list = (await s.api("status")).publish.filter(c => c.kind === "article");
  assert.deepEqual(list.map(c => [c.path, c.from || "", c.title, c.name, !!c.gone]).sort(), [
    [B, "", "乙", "", true],
    ["content/notes/physics2/a.md", A, "甲", "", false],
    ["content/problems/0002.md", "", "求 x", "杂题 2", false],
  ].sort());
  await publish(["content/notes/physics2/a.md"]);
  assert.deepEqual(committed(), [A, "content/_taxonomy.json", "content/notes/physics2/a.md"].sort());
  assert.match(online(B), /乙的正文/);
  await publish([B]);
  assert.equal(online(B), null);
  assert.deepEqual(left(), ["?? content/problems/0002.md"]);
});

test("一篇不勾：没有要提交的就不动；名单变了、旧页面不带名单时不发布；只换了换行符不算改过", { timeout: 40000 }, async () => {
  write(P, fs.readFileSync(s.at(P), "utf8").replace(/\r?\n/g, "\r\n"));
  write("content/_writing.json", fs.readFileSync(s.at("content/_writing.json"), "utf8").replace(/\r?\n/g, "\r\n"));
  assert.ok(left().includes(`M ${P}`), "Git 把它报成改过");
  assert.deepEqual((await s.api("status")).publish, []);
  write(A, md("甲", "a", "甲改过，见[[公开条目]]。"));
  assert.match((await publish([])).log.join(), /不用重新上线/);
  assert.match((await publish([B])).error, /现在没有改动了/);
  await assert.rejects(s.api("publish", { message: "旧页面" }), /刷新/);
  assert.equal(s.git("rev-parse", "origin/main").trim(), clean);
});

const dlg = code => page.run(`(d => ${code})(document.querySelector("#publish"))`);
const rows = () => dlg(`[...d.querySelectorAll(".pick")].map(l => [l.querySelector("input").value, l.querySelector("input").checked])`);
const openDialog = async rel => {
  await page.open("about:blank#");
  await page.open(`${s.url}#${encodeURIComponent(rel)}`, { width: 1400 });
  await page.wait(`document.querySelector("#save-state").textContent === "已保存"`, "打开文章");
  await page.click("#btn-publish");
  await page.wait(`document.querySelector("#publish [data-run]")`, "发布窗口");
};

test("窗口：默认只勾正在写的这篇，说明跟着变；退回来勾选还在；发布以后只有勾的上线", { timeout: 40000 }, async () => {
  write(A, md("甲", "a", "甲改过，见[[公开条目]]、[[写错的条目]]。"));
  write(B, md("乙", "b", "乙改过。", "draft: true\n"));
  write(C, md("丙", "c", "没写完", "draft: true\n"));
  await openDialog(A);
  assert.deepEqual(await rows(), [[A, true], [B, false], [C, false]]);
  assert.match(await dlg(`d.querySelectorAll(".pick")[1].textContent`), /会从网站上撤下/);
  assert.match(await dlg(`d.querySelectorAll(".pick")[2].textContent`), /源文件会公开/);
  const msg = () => dlg(`d.querySelector("#publish-msg").value`);
  assert.equal(await msg(), "文章：甲");
  await page.click(`#publish .pick input[value="${A}"]`);
  assert.equal(await dlg(`d.querySelector("[data-run]").disabled`), true);
  await page.click("#publish [data-pick-all]");
  assert.equal(await msg(), "文章：更新 3 篇");
  await page.click(`#publish .pick input[value="${B}"]`);
  await page.click("#publish [data-run]");
  await page.wait(`document.querySelector("#publish [data-force]")`, "提示");
  assert.match(await dlg("d.textContent"), /写错的条目/);
  await page.click("#publish [data-back]");
  await page.wait(`document.querySelector("#publish [data-run]")`, "退回来");
  assert.deepEqual(await rows(), [[A, true], [B, false], [C, true]]);
  await page.click(`#publish .pick input[value="${C}"]`);
  assert.equal(await msg(), "文章：甲");
  await page.click("#publish [data-run]");
  await page.wait(`document.querySelector("#publish [data-force]")`, "提示");
  await page.click("#publish [data-force]");
  await page.wait(`document.querySelector("#publish .good")`, "发布完");
  assert.match(await dlg(`d.querySelector("a").href`), /\/notes\/a\/$/);
  assert.deepEqual(committed(), [A]);
  assert.equal(s.git("log", "-1", "--format=%s", "origin/main").trim(), "文章：甲");
  assert.deepEqual(left(), [`?? ${C}`, `M ${B}`]);
  assert.deepEqual(page.errors, []);
});
