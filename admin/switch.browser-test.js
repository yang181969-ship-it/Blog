// 保存还没完成就换到别的文章、条目、日记：不能把后一篇写进前一篇的文件；
// 删除时文件在别处改过：不能不问就删（npm run test:switch）
//   在无头浏览器里运行真正的 admin.js，服务器换成内存里的假的：不读写任何文件，也碰不到日记
import { EditorView } from "@codemirror/view";

const sleep = ms => new Promise(r => setTimeout(r, ms));
const $ = s => document.querySelector(s);

// ----- 假的服务器：files 是「磁盘」，saves 记下每次写了什么 -----
let files, saves, wait, conflictOn, failOpen, preview, atPublish, revs = 0, refLoads = 0;
const A = "content/notes/math/A.md", B = "content/notes/math/B.md", K = "entries/math/kk.md", D = "日记/2026-01-05.md";
function reset() {
  files = {
    [A]: { title: "甲", body: "甲的正文\n", rev: "a0" }, [B]: { title: "乙", body: "乙的正文\n", rev: "b0" },
    [K]: { title: "条目", body: "条目的正文\n", rev: "k0" }, [D]: { body: "日记的正文\n", rev: "d0" },
  };
  saves = [];
  wait = {};           // 接口名 → 要等多久
  conflictOn = "";     // 保存这个文件时报「在别处改过」
  failOpen = "";
  preview = false;     // 预览接口平时不回结果
  atPublish = null;    // 点发布以后开始检查改动时，磁盘上的甲
}
const put = (path, title, b) => {
  if (path === conflictOn) return { conflict: true, theirs: "别处的\n", mine: b.body, rev: "x" };
  if (files[path] && files[path].rev !== b.rev) return { conflict: true, theirs: files[path].body, mine: b.body, rev: files[path].rev };
  files[path] = { title, body: b.body, rev: `r${++revs}` };
  saves.push(path);
  return { path, rev: files[path].rev };
};
const drop = b => {
  if (files[b.path].rev !== b.rev) return { conflict: true, theirs: `---\ntitle: x\n---\n\n${files[b.path].body}`, rev: files[b.path].rev };
  delete files[b.path];
  return { path: b.path };
};
const read = path => {
  if (path === failOpen || !files[path]) throw new Error("打不开");
  return { path, rev: files[path].rev, body: files[path].body };
};
const API = {
  posts: () => ({ posts: [], taxonomy: { disciplines: { math: "数学" }, types: { topic: "专题" } }, statuses: { solved: "已解决", unsolved: "未解决" } }),
  post: (_b, p) => ({ ...read(p), kind: "blog", folder: "math", data: { title: files[p].title, slug: "s", date: "2026-01-01", type: "topic" }, published: false, tracked: true }),
  "kb-entry": (_b, p) => ({ ...read(p), id: "kk", discipline: "math", data: { title: files[p].title, kind: "definition" }, public: false }),
  "diary/entry": (_b, p) => ({ ...read(p), date: "2026-01-05", exists: true, data: { date: "2026-01-05" } }),
  save: b => put(b.path || "content/notes/math/新.md", b.data.title, b),
  "kb-save": b => ({ ...put(b.path || `entries/math/${b.id}.md`, b.data.title, b), id: b.id, rewritten: 0 }),
  "diary/save": b => put(b.path, undefined, b),
  delete: b => drop(b), "kb-delete": b => drop(b), "diary/delete": b => drop(b),
  kb: () => ({ available: true, entries: [], missing: [], blocks: [] }),
  diary: () => ({ entries: [] }),
  "xref-targets": () => { refLoads++; return { entries: [], posts: [], blocks: [] }; },
  writing: () => ({ prefs: {}, stored: true }),
  status: () => { atPublish ??= files[A].body; return { branch: "main", expectedBranch: "main", selectable: true, publish: [], ahead: [], other: [], kb: { available: true, changed: [], ahead: [] } }; },
  render: () => preview ? { ok: true, html: "", words: 1, formulas: 0, errors: [], warnings: [], blocks: [], xrefs: [], targets: [] } : { ok: false, error: "" },
  ping: () => ({ app: "blog-admin", boot: "1" }),
};
window.fetch = async (url, init) => {
  const u = new URL(url, "http://x/"), name = u.pathname.replace(/^.*?\/api\//, "");
  const b = typeof init?.body === "string" ? JSON.parse(init.body) : {};
  let status = 200, out = {};
  await sleep(wait[name] || 5);
  try { out = API[name] ? API[name](b, u.searchParams.get("path")) : { ok: false, error: "" }; }
  catch (err) { status = 500; out = { error: err.message }; }
  return new Response(JSON.stringify(out), { status, headers: { "Content-Type": "application/json" } });
};

// ----- 像人一样操作 -----
let answer = true, asked = 0;
window.confirm = () => { asked++; return answer; };
const view = () => EditorView.findFromDOM($(".cm-editor"));
const text = () => view().state.doc.toString();
const type = s => { const v = view(); v.dispatch({ changes: { from: v.state.doc.length, insert: s }, userEvent: "input.type" }); };
function open(path) {   // 点抽屉里的一项
  const b = document.createElement("button");
  b.dataset.path = path;
  $("#drawer").append(b);
  b.click();
  b.remove();
}
const saveKey = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true }));
const at = () => decodeURIComponent(location.hash.slice(1));
const state = () => $("#save-state").textContent;

const fails = [];
let what = "";
const same = (got, want, about) => { if (got !== want) fails.push(`${about}：期望 ${JSON.stringify(want)}，实际 ${JSON.stringify(got)}`); };

// 从 from 改几个字、开始保存，没等存完就换到 to，再在 to 里写字，等自动保存
async function leaveWhileSaving(from, to, api) {
  open(from); await sleep(100);
  const before = files[to].body;
  type("改");
  wait[api] = 1500;
  saveKey(); await sleep(100);
  open(to); await sleep(200);
  same(text(), before, "切换后编辑器里是后一篇");
  await sleep(2000);
  same(at(), to, "存完以后地址还是后一篇");
  same(state(), "已保存", "状态栏");
  type("新写的"); await sleep(6000);
  same(files[from].body.includes("新写的"), false, "后一篇的字进了前一篇的文件");
  same(files[from].body.replace(/\s/g, ""), { [A]: "甲的正文改", [K]: "条目的正文改", [D]: "日记的正文改" }[from], "前一篇的文件");
  same(files[to].body.includes("新写的"), true, "后一篇存进了自己的文件");
  if (from === A) same(files[A].title, "甲", "前一篇的标题");
}

// 打开以后别处改了：先不删、列出差别；取消以后再来还是要问；看过的那一版才删得掉
const confirmBtn = () => $("#delete [data-confirm]");
async function deleteChanged(path) {
  open(path); await sleep(100);
  files[path] = { ...files[path], body: files[path].body + "别处写的\n", rev: "别处1" };
  $("#btn-delete").click(); confirmBtn().click(); await sleep(100);
  same(!!files[path], true, "没问就删了");
  if (!files[path]) return;
  same($("#delete-body .diff .del")?.textContent, "− 别处写的", "列出的差别");
  same(confirmBtn().textContent, "仍然删除", "按钮");
  $("#delete [data-close]").click();
  $("#btn-delete").click();
  same(confirmBtn().textContent, "删除", "重新打开以后的按钮");
  confirmBtn().click(); await sleep(100);
  same(!!files[path], true, "取消过，再来没问就删了");
  files[path] = { ...files[path], rev: "别处2" };
  confirmBtn().click(); await sleep(100);
  same(!!files[path], true, "看过以后又被改过，没问就删了");
  confirmBtn().click(); await sleep(300);
  same(!!files[path], false, "看过的这一版没删掉");
}

const CASES = {
  "保存、删除文章以后，「[[」的候选重新读": async () => {
    open(A); await sleep(100);
    type("改"); let before = refLoads;
    saveKey(); await sleep(300);
    same(refLoads > before, true, "保存以后");
    before = refLoads;
    $("#btn-delete").click(); confirmBtn().click(); await sleep(300);
    same(!!files[A], false, "删掉了");
    same(refLoads > before, true, "删除以后");
  },
  "文章 → 日记": () => leaveWhileSaving(A, D, "save"),
  "文章 → 文章": () => leaveWhileSaving(A, B, "save"),
  "文章 → 条目": () => leaveWhileSaving(A, K, "save"),
  "条目 → 日记": () => leaveWhileSaving(K, D, "kb-save"),
  "条目 → 文章": () => leaveWhileSaving(K, B, "kb-save"),
  "日记 → 文章": () => leaveWhileSaving(D, B, "diary/save"),
  "保存途中新建文章：新文章不会挂到旧文件上": async () => {
    open(A); await sleep(100);
    type("改"); wait.save = 1500; saveKey(); await sleep(100);
    const b = document.createElement("button"); b.dataset.new = "blog"; $("#drawer").append(b); b.click(); b.remove();
    await sleep(2000);
    type("新文章的字"); await sleep(6000);
    same(files[A].body.includes("新文章的字"), false, "新文章写进了旧文件");
    same(at(), "", "新文章还没有地址");
  },
  "选了放弃：不再自动保存": async () => {
    open(A); await sleep(100);
    type("不要的"); await sleep(2900);
    wait["diary/entry"] = 400;
    open(D); await sleep(3000);
    same(files[A].body, "甲的正文\n", "放弃的修改");
    same(text(), "日记的正文\n", "换到了日记");
  },
  "选了不放弃：留在原来的文章，照常自动保存": async () => {
    open(A); await sleep(100);
    type("要留的"); await sleep(1000);
    answer = false; open(D); answer = true;
    await sleep(4000);
    same(files[A].body.includes("要留的"), true, "自动保存");
    same(at(), A, "还在原来的文章");
  },
  "选了放弃但打不开：字还在，继续自动保存": async () => {
    open(A); await sleep(100);
    type("还在的"); failOpen = D;
    open(D); await sleep(5000);
    same(text().includes("还在的"), true, "编辑器里的字");
    same(files[A].body.includes("还在的"), true, "自动保存");
  },
  "换走以后才发现冲突：不对着后一篇弹窗，说明是哪一篇没存": async () => {
    open(A); await sleep(100);
    type("改"); wait.save = 1500; conflictOn = A; saveKey(); await sleep(100);
    open(B); await sleep(2000);
    same($("#conflict").open, false, "冲突弹窗");
    same(/甲.*没有保存/.test(state()), true, `状态栏「${state()}」`);
    same(text(), "乙的正文\n", "编辑器里还是乙");
  },
  "条目存完、列表还在刷新时换走：不被拉回去": async () => {
    open(A); await sleep(100);
    const n = document.createElement("button"); n.dataset.newEntry = "新词"; $("#issues").append(n); n.click(); n.remove(); await sleep(100);
    const f = $("#meta").elements; f.en.value = "new word"; type("解释");
    wait.kb = 1500; saveKey(); await sleep(300);
    open(D); await sleep(2500);
    same(at(), D, "留在日记");
  },
  "删除文章：别处改过": () => deleteChanged(A),
  "删除条目：别处改过": () => deleteChanged(K),
  "删除日记：别处改过": () => deleteChanged(D),
  "删除：没被改过，点一次就删": async () => {
    open(A); await sleep(100);
    $("#btn-delete").click(); confirmBtn().click(); await sleep(300);
    same(!!files[A], false, "文件还在");
    same($("#delete").open, false, "删除窗口还开着");
  },
  "删除：自动保存还没存完就点，不当成别处改过": async () => {
    open(A); await sleep(100);
    type("改"); wait.save = 1500; await sleep(3200);
    $("#btn-delete").click(); confirmBtn().click(); await sleep(3000);
    same(!!files[A], false, "文件还在");
    same($("#delete").open, false, "删除窗口还开着");
  },
  "正存着时又写了几个字，再点保存：等存完再存一次": async () => {
    open(A); await sleep(100);
    wait.save = 600; type("一"); saveKey(); await sleep(100);
    type("二"); saveKey(); await sleep(1500);
    same(files[A].body.replace(/\s/g, ""), "甲的正文一二", "后来写的字");
    same(saves.length, 2, "存了几次");
    same(state(), "已保存", "状态栏");
  },
  "正存着时点发布：等全部存完才检查改动": async () => {
    open(A); await sleep(100);
    wait.save = 600; type("一"); saveKey(); await sleep(100);
    type("二"); $("#btn-publish").click(); await sleep(1800);
    same(atPublish?.replace(/\s/g, ""), "甲的正文一二", "检查改动时文件里的内容");
  },
  "正存着时新建条目：写的字都存了，条目能回到原来的文章": async () => {
    open(A); await sleep(100);
    wait.save = 600; type("一"); saveKey(); await sleep(100);
    type("二");
    const n = document.createElement("button"); n.dataset.newEntry = "新词"; $("#issues").append(n); n.click(); n.remove(); await sleep(1800);
    same(files[A].body.replace(/\s/g, ""), "甲的正文一二", "离开前写的字");
    same($("#meta").elements.title.value, "新词", "打开了新条目");
  },
  "等着再存一次时换走：不替后一篇保存": async () => {
    open(A); await sleep(100);
    wait.save = 600; type("一"); saveKey(); await sleep(100);
    type("二"); saveKey(); open(B); await sleep(1500);
    same(saves.join(), A, "存过的文件");
    same(text(), "乙的正文\n", "编辑器里是乙");
  },
  "预览下面的字符数：和这次预览是同一份内容": async () => {
    open(A); await sleep(1000);
    preview = true; wait.render = 500; type("改"); await sleep(600);
    type("又写了"); await sleep(80);
    same(/源码 (\d+) 字符/.exec($("#issues").textContent)?.[1], "5", "先回来的那次");
    await sleep(1200);
    same(/源码 (\d+) 字符/.exec($("#issues").textContent)?.[1], "8", "后回来的那次");
  },
  "没有切换：照常保存，后面接着写也存得下": async () => {
    open(A); await sleep(100);
    type("一"); saveKey(); await sleep(200);
    same(state(), "已保存", "手动保存后的状态");
    type("二"); await sleep(4000);
    same(files[A].body.replace(/\s/g, ""), "甲的正文一二", "两次都存进去了");
    same(at(), A, "地址");
  },
};

reset();
const results = [];
const out = document.createElement("pre");
out.id = "result";
try {
  await import("./admin.js");
  for (const [name, run] of Object.entries(CASES)) {
    reset(); fails.length = 0; answer = true;
    try { await run(); } catch (err) { fails.push(String(err.stack || err)); }
    await sleep(fails.length ? 7000 : 2000);   // 等这一项的请求都结束，再换下一项；没通过的可能还留着一次自动保存，多等一会
    for (const id of ["#conflict", "#delete", "#drawer", "#publish"]) if ($(id).open) $(id).close();
    results.push({ name, ok: !fails.length, fails: [...fails] });
  }
} catch (err) { results.push({ name: "后台没能启动", ok: false, fails: [String(err.stack || err)] }); }
out.textContent = JSON.stringify(results);
document.body.append(out);
