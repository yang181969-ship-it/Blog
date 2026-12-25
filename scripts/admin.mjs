// ============================================================
// 写作后台：npm run admin → http://localhost:4322
//
//   右边写 Markdown + 公式，左边是真实的文章页面（同一个 parsePost / postPage、同一套样式），
//   保存写进 content/，发布 = 构建检查 + git commit + push（之后 Cloudflare 自动上线）
//
// 只监听本机（127.0.0.1），不需要登录。读写文件和 git 都在 admin-store.mjs 里；日记只存在本机，另有 admin-diary.mjs。
//
// 启动参数（桌面快捷方式 scripts/admin-launch.vbs 用的就是这两个）：
//   --open        启动后用 Chrome / Edge 的「应用窗口」打开后台；已经在运行时只打开窗口，不重复启动
//   --idle-exit   后台页面全部关掉 5 分钟后自动退出（页面每 45 秒报一次「还开着」）
// 所有后台地址都从 BASE 出发：本地是「/」；以后挂到 admin.yang181969.com/blog/ 时改成「/blog/」。
// 预览页里网站自己的资源（/css/、/js/、/assets/ …）仍然在根目录，直接用 dist/ 里的文件。
// ============================================================

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import * as sass from "sass";
import {
  build, siteAssets, createMarkdown, parsePost, postPage, loadTaxonomy, STATUSES,
  prepareKnowledge, linkExternal, buildExtIndex, problemRef, kbPanelHtml, kbPreviewPage,
  parseFrontMatter, isDraft, fontFaces, SITE,
} from "./build.mjs";
import { KB_KINDS, kbKey, loadKnowledge } from "./kb.mjs";
import * as store from "./admin-store.mjs";
import * as kbStore from "./admin-kb.mjs";
import * as diary from "./admin-diary.mjs";
import { backup } from "./file-guard.mjs";
import { parseRequest } from "./request-url.mjs";
import katex from "katex";
import { cheatsheetPage } from "./admin-cheatsheet.mjs";
import { leadOf, leadText, problemNo } from "./problem.mjs";
import { countHtml } from "./word-count.mjs";
import { blocksIn, newBlockId } from "./blocks.mjs";
import { SAMPLE_TEX } from "../admin/toolbar-items.js";
import { figureSheetPage } from "./admin-figsheet.mjs";
import { appendix, exportName, exportPage, figureBlocks, findBrowser, printPdf, shootPage } from "./admin-pdf.mjs";
import { collector, portableDoc, shotPath, zip } from "./admin-md.mjs";
import { renderFigure } from "./figure.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const ADMIN = path.join(ROOT, "admin");
const PORT = Number(process.env.PORT) || 4322;
const BASE = process.env.ADMIN_BASE || "/";
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const OPEN = process.argv.includes("--open");
const IDLE_EXIT = process.argv.includes("--idle-exit");
const IDLE_MS = Number(process.env.ADMIN_IDLE_MS) || 5 * 60 * 1000;   // 环境变量只是给测试用的
const APP_URL = `http://localhost:${PORT}${BASE}`;

// 用快捷方式启动时没有命令行窗口：输出同时记进 %TEMP%\blog-admin.log，出问题时有据可查
if (OPEN || IDLE_EXIT) {
  const LOG = path.join(os.tmpdir(), "blog-admin.log");
  for (const level of ["log", "warn", "error"]) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      original(...args);
      try { fs.appendFileSync(LOG, `[${new Date().toLocaleString("zh-CN")}] ${args.join(" ")}\n`); } catch { /* 记不了日志也不影响使用 */ }
    };
  }
}

// ------------------------------------------------------------
// 打开后台窗口：优先 Chrome / Edge 的应用窗口（没有地址栏和标签页，像一个独立软件），都没有就用默认浏览器
// ------------------------------------------------------------
function openWindow() {
  const exe = process.platform === "win32" ? findBrowser() : "";
  const [cmd, args] = exe ? [exe, [`--app=${APP_URL}`]]
    : process.platform === "win32" ? ["cmd", ["/c", "start", "", APP_URL]]
    : [process.platform === "darwin" ? "open" : "xdg-open", [APP_URL]];
  spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true }).unref();
}

// 用快捷方式启动时没有命令行窗口，出错要弹一个对话框，不然只会「双击没反应」
function alertUser(message) {
  console.error(message);
  if (!OPEN || process.platform !== "win32") return;
  const text = message.replace(/'/g, "''");
  spawn("powershell", ["-NoProfile", "-Command",
    `Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('${text}', '写作后台') | Out-Null`],
  { detached: true, stdio: "ignore", windowsHide: true }).unref();
}

// 已经有一个后台在运行：只打开窗口，不再构建、不再启动
async function alreadyRunning() {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}${BASE}api/ping`, { signal: AbortSignal.timeout(1500) });
    return (await res.json()).app === "blog-admin";
  } catch {
    return false;
  }
}
if (!process.env.ADMIN_CHILD && await alreadyRunning()) {
  console.log(`写作后台已经在运行：${APP_URL}`);
  if (OPEN) openWindow();
  process.exit(0);
}

// ------------------------------------------------------------
// 守护进程：npm run admin（或桌面快捷方式）起的是它，真正的服务器是它拉起的子进程（ADMIN_CHILD）
// 后台页面点「刷新」（api/restart）时子进程以退出码 75 退出，守护进程马上拉起一个新的：
// 重新读所有代码、重新完整构建，改了 build.mjs、figure.mjs、样式、代码表都不用手动重启。
// 子进程因为别的原因退出（Ctrl+C、空闲退出、启动失败）时，守护进程跟着退出
// ------------------------------------------------------------
const RESTART_CODE = 75;
if (!process.env.ADMIN_CHILD) {
  const start = first => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], {
      stdio: "inherit", windowsHide: true, env: { ...process.env, ADMIN_CHILD: first ? "first" : "restart" },
    });
    child.on("exit", (code, signal) => {
      if (code === RESTART_CODE) { console.log("  正在刷新后台……"); start(false); }
      else process.exit(code ?? (signal ? 1 : 0));
    });
  };
  start(true);
  await new Promise(() => {});   // 守护进程停在这里（子进程退出时 process.exit），下面都是子进程的代码
}
const BOOT = String(Date.now());   // 这一次启动的标记：页面靠它知道刷新后的新服务器起来了

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

// ------------------------------------------------------------
// 启动：完整构建一次（预览页要用 dist/ 里的样式、脚本、纸纹、搜索索引）
// 有文章写坏了导致构建失败时，只生成资源，后台照样能打开去修
// ------------------------------------------------------------
let base;
try {
  base = (await build({ quiet: true })).ctx;
} catch (err) {
  console.warn(`⚠ 完整构建失败（后台仍可使用，发布前需要修好）：${err.message}`);
  base = siteAssets();
}

const fonts = fontFaces(null, `${BASE}fonts/`);   // 全部字体切片：新字也能用正式字体显示
const previewMd = createMarkdown({ lines: true });
let latestPreview = "";

// related（延伸阅读）、杂题的 article（成文）要用到其他文章的标题和网址；
// 文章页的「相关杂题」要知道哪些杂题指向它。都只读文件头，不渲染
const walkMd = dir => !fs.existsSync(dir) ? [] : fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walkMd(path.join(dir, e.name)) : e.name.endsWith(".md") && !e.name.startsWith("_") ? [path.join(dir, e.name)] : []);
const readMd = file => {
  try { return parseFrontMatter(fs.readFileSync(file, "utf8"), file); } catch { return null; }   // 写了一半的文件跳过
};
const readHead = file => readMd(file)?.data || null;
function slugIndex() {
  const map = new Map();
  for (const file of walkMd(path.join(ROOT, "content", "notes"))) {
    const data = readHead(file);
    if (!data) continue;
    const slug = data.slug || path.basename(file, ".md");
    map.set(slug, { slug, title: data.title || slug, url: `/notes/${slug}/` });
  }
  return map;
}
function problemIndex() {
  return walkMd(path.join(ROOT, "content", "problems")).map(file => {
    const post = readMd(file);
    const slug = path.basename(file, ".md");
    return post && !isDraft(post.data) && post.data.article
      ? { number: problemNo(slug), name: post.data.title || "", leadHtml: previewMd.renderInline(leadOf(post.body), { warnings: [] }), article: post.data.article, url: `/problems/${slug}/` } : null;
  }).filter(Boolean).sort((a, b) => a.number - b.number);
}
let bySlug = slugIndex();
let problems = problemIndex();
const refreshIndexes = () => { bySlug = slugIndex(); problems = problemIndex(); };

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// 编辑器里的内容 → 解析好的文章 + 渲染页面要用的 ctx。预览和导出共用；和构建走同一条路，只是字体用全量切片
function preparePost({ path: rel, kind, folder, data, body }, markdown) {
  const warnings = [];
  const taxonomy = loadTaxonomy();
  const fields = { ...data, title: data.title || (kind === "problem" ? "" : "（未命名）") };   // 杂题可以不写标题
  if (!fields.date) fields.date = today();
  let postRel;
  if (kind === "problem") {
    // 新杂题还没有文件：用保存时会分到的编号预览
    postRel = rel ? path.posix.basename(rel) : `${store.nextProblemNumber()}.md`;
    fields.discipline = folder;
  } else if (kind === "diary") {
    fields.title = diary.dayTitle(fields.date);   // 日记没有标题，用日期
    fields.slug = fields.date;
    postRel = `${fields.date}.md`;
  } else {
    postRel = `${folder}/${rel ? path.posix.basename(rel) : "preview.md"}`;
  }
  const { kb, ext } = freshKnowledge(warnings);
  const post = parsePost({ data: fields, body, kind, rel: postRel, taxonomy, warnings, markdown, kb });
  post.html = linkExternal(post.html, ext, warnings, post.where);
  post.revHtml = linkExternal(post.revHtml, ext, warnings, post.where);
  const ctx = { ...base, taxonomy, bySlug, problems, warnings, kb, ext, publicKb: base.publicKb || new Set(), assets: { ...base.assets, fonts: `${BASE}fonts.css` } };
  return { post, ctx, kb, ext, warnings };
}

// 预览：Markdown 带行号
function renderPreview(input) {
  const { post, ctx, kb, ext, warnings } = preparePost(input, previewMd);
  const html = postPage(post, ctx);
  // 构建警告以「content/…/xxx.md：」开头，后台里去掉文件名
  const clean = w => w.replace(/^(?:content|日记)\/[^：]*：/, "");
  const seen = new Set();
  return {
    html,
    words: post.words,
    formulas: post.formulas,
    blocks: post.blocks,
    errors: post.mathErrors.filter(e => {
      const key = `${e.line}:${e.message}`;
      return seen.has(key) ? false : seen.add(key);
    }),
    warnings: warnings.filter(w => !/(公式|插图)有误/.test(w)).map(clean),
    ...refHints(post.xrefs, kb, ext),
    targets: [...post.targets].map(([id, t]) => ({ id, kind: t.kind, label: t.label, explicit: !!t.explicit })),
  };
}

// 导出（admin-pdf.mjs、admin-md.mjs）：{ format, options: { steps, appendix } }，其余和预览一样；没保存的内容、草稿也能导出
//   format：pdf；md 通用的 Markdown，有插图、图片时打成 zip；raw 原文，和文章文件一字不差（有没保存的改动时，是保存后会写进文件的内容）
//   给无头浏览器的页面和做好的文件只放在内存里，留最近 3 份
const exportsById = new Map();
const exportMd = createMarkdown();
async function exportPost({ format = "pdf", options = {}, ...input }) {
  const { post, ctx, kb, ext } = preparePost(input, exportMd);
  ctx.assets.app = `${BASE}export.js`;
  const id = crypto.randomUUID(), name = exportName(post);
  const job = { html: "", name: "", file: null, done: false, error: "", notes: [] };
  exportsById.set(id, job);
  for (const [old] of [...exportsById].filter(([, j]) => j.file).slice(0, -2)) exportsById.delete(old);   // 正在做的不清
  const page = `http://127.0.0.1:${PORT}${BASE}export/${id}/`;
  const finish = (file, filename) => Object.assign(job, { file: Buffer.from(file), name: filename });
  try {
    if (format === "raw") {
      const data = input.kind === "problem" ? { ...input.data, discipline: input.folder } : input.data;
      finish(store.sourceOf({ path: input.path, data, body: input.body }), input.path ? path.posix.basename(input.path) : `${name}.md`);
    } else if (format === "md") {
      const out = collector({ steps: !!options.steps });
      const text = portableDoc(post, input.body, { md: exportMd, kb, ext, out, appendix: !!options.appendix });
      const files = [];
      if (out.figures.some(f => f.shots.length)) {
        const html = figureBlocks(out.figures.map(f => ({ n: f.n, html: renderFigure(f.src, { katex }).html })));
        job.html = exportPage(postPage({ ...post, html, revHtml: "" }, ctx), { base: BASE, options });
        const shots = await shootPage(page);
        for (const shot of out.figures.flatMap(f => f.shots)) {
          if (shots.has(shot)) files.push({ name: shotPath(shot), data: shots.get(shot) });
          else job.notes.push(`插图 ${shot} 没有生成`);
        }
      }
      for (const [url, file] of out.assets) {
        const from = path.join(ROOT, "src", decodeURIComponent(url.split(/[?#]/)[0]));
        if (from.startsWith(path.join(ROOT, "src", "assets") + path.sep) && fs.existsSync(from)) files.push({ name: `images/${file}`, data: fs.readFileSync(from) });
        else job.notes.push(`找不到图片 ${url}`);
      }
      if (files.length) finish(zip([{ name: `${name}.md`, data: text }, ...files]), `${name}.zip`);
      else finish(text, `${name}.md`);
    } else {
      job.html = exportPage(postPage(post, ctx), { base: BASE, options, appendixHtml: options.appendix ? appendix(post.html, { kb, ext }) : "" });
      const pdf = await printPdf(page);
      if (job.error || !job.done) throw new Error(`排版没有完成：${job.error || "页面脚本没有跑完"}`);
      finish(pdf, `${name}.pdf`);
    }
  } catch (err) {
    exportsById.delete(id);
    throw err;
  }
  const bad = format === "raw" ? 0 : new Set(post.mathErrors.map(e => `${e.line}:${e.message}`)).size;
  return { url: `${BASE}export/${id}/file`, name: job.name, size: job.file.length, notes: [...(bad ? [`有 ${bad} 处公式或插图写错了，导出的文件里也是错的`] : []), ...job.notes] };
}

// 知识库每次重新读（条目改了马上看得到）；别的文章的块、公开的条目用最近一次完整构建的结果
//   条目自己的问题不放进文章的问题栏
function freshKnowledge(warnings) {
  const kbWarnings = [];
  let kb = null;
  try { kb = prepareKnowledge(kbWarnings); } catch (err) { warnings.push(`知识库读取失败：${err.message}`); }
  const ext = base.ext || new Map();
  if (kb) for (const r of kb.rendered.values()) { r.html = linkExternal(r.html, ext, kbWarnings, r.where); r.proof = linkExternal(r.proof, ext, kbWarnings, r.where); }
  return { kb, ext, kbWarnings };
}

// 引用补全要用的文章和杂题，连同里面的块（直接读源文件，刚保存的也在；草稿不算）
function postTargets() {
  return Object.entries({ blog: "notes", problem: "problems" }).flatMap(([kind, dir]) => walkMd(path.join(ROOT, "content", dir)).map(file => {
    const post = readMd(file);
    if (!post || isDraft(post.data)) return null;
    const name = path.basename(file, ".md"), isProblem = kind === "problem";
    const blocks = blocksIn(post.body);
    return {
      kind, path: path.relative(ROOT, file).split(path.sep).join("/"), slug: isProblem ? name : post.data.slug || name,
      number: isProblem ? problemNo(name) : "", title: post.data.title || "", lead: isProblem ? leadText(post.body) : "",
      blocks: blocks.map(b => ({ type: b.type, n: b.n, name: b.name, label: b.label, id: b.id, newId: b.id ? "" : newBlockId(blocks, b) })),
    };
  }).filter(Boolean));
}
const leadOfProblem = slug => { const post = readMd(path.join(ROOT, "content", "problems", `${slug}.md`)); return post ? leadText(post.body) : ""; };

// 一篇文章存过以后，重新读它的块：别的文章里的 [[slug#id]] 马上认得（不用等下一次完整构建）
function refreshExt(rel) {
  const m = /^content\/(notes|problems)\/(.+)$/.exec(rel);
  const post = m && base.ext && readMd(path.join(ROOT, rel));
  if (!post) return;
  try {
    const { kb } = freshKnowledge([]);
    const kind = { notes: "blog", problems: "problem" }[m[1]];
    const p = parsePost({ ...post, kind, rel: m[2], taxonomy: loadTaxonomy(), warnings: [], kb });
    for (const key of [...base.ext.keys()]) if (key.startsWith(p.slug + "#")) base.ext.delete(key);
    if (isDraft(post.data)) return;
    const fresh = buildExtIndex([p]);
    for (const [key, x] of fresh) base.ext.set(key, x);
    for (const x of fresh.values()) x.html = linkExternal(x.html, base.ext, [], "");
    base.ext.slugs?.set(p.slug, p.title);
  } catch { /* 文章写了一半、解析不了：沿用上一次的 */ }
}

// 编辑器里 [[…]] 后面的灰色提示（「→ 定理 1」「→ 条目整理中」），和问题栏里「新建条目」要用的缺失名称
function refHints(xrefs, kb, ext) {
  const hint = x => {
    if (x.kind === "block") return x.label || "块";
    if (x.kind === "heading") return "章节";
    if (x.kind === "kb") {
      const e = kb?.entries.get(x.id);
      return !e ? "条目" : kbKey(x.target) === kbKey(e.title) ? KB_KINDS[e.kind] : `${KB_KINDS[e.kind]} · ${e.title}`;
    }
    if (x.kind === "ext") {
      const h = ext.get(`${x.slug}#${x.id}`);
      return h ? `${h.label} ·《${h.title}》` : "找不到";
    }
    if (x.kind === "post") return kb.posts.get(x.slug).kind === "problem" ? leadOfProblem(x.slug) || "杂题" : "文章";
    return x.target.startsWith("#") || problemRef(x.target) ? "找不到" : x.ambiguous ? "有歧义" : "条目整理中";
  };
  const missing = [...new Set(xrefs.filter(x => x.kind === "missing" && !x.target.startsWith("#") && !problemRef(x.target) && !x.ambiguous).map(x => x.target))];
  return { xrefs: xrefs.map(x => ({ line: x.line, raw: x.raw, hint: hint(x) })), missing };
}

// 条目预览：侧栏里的样子。证明直接展开；「相关」里没公开的是灰色
function renderEntryPreview({ id, data, body }) {
  const warnings = [];
  const { kb, ext } = freshKnowledge(warnings);
  const env = { warnings: [], errors: [], blocks: [], kb, xrefs: [] };
  let html = linkExternal(previewMd.render(body, env), ext, warnings, "");
  html = html.replace(/<section class="sb sb-proof[^"]*"[\s\S]*?<\/section>\n?/g,
    m => `<details class="rnote-proof" open><summary>证明（网站上默认折叠）</summary>${m}</details>\n`);
  const listOf = v => String(v || "").split(/[,，、]/).map(s => s.trim()).filter(Boolean);
  const publicKb = base.publicKb || new Set();
  const see = listOf(data.see).map(s => {
    if (!kb?.entries.has(s)) warnings.push(`相关里的「${s}」不是已有条目的 id`);
    return { id: s, title: kb?.titleOf(s) || s, on: !!kb?.entries.has(s) && publicKb.has(s) };
  });
  if (id && see.some(s => s.id === id)) warnings.push("相关里写了这个条目自己");
  const panel = kbPanelHtml({ title: data.title || "（未命名）", en: data.en, html, proof: "", see, links: listOf(data.links) }, { proseId: "prose", bySlug });
  const ctx = { ...base, assets: { ...base.assets, fonts: `${BASE}fonts.css` } };
  const seen = new Set();
  return {
    html: kbPreviewPage({ title: data.title, kind: KB_KINDS[data.kind] || "条目", panel }, ctx),
    ...countHtml(html),
    blocks: env.blocks,
    errors: env.errors.filter(e => { const key = `${e.line}:${e.message}`; return seen.has(key) ? false : seen.add(key); }),
    warnings: [...env.warnings, ...warnings].filter(w => !/(公式|插图)有误/.test(w)),
    ...refHints(env.xrefs, kb, ext),
    targets: [],
    backlinks: kbStore.backlinks(id, [data.title, data.en, id, ...listOf(data.aliases)]),
  };
}

// 发布：先完整构建（和 Cloudflare 上跑的是同一条命令），有错误就停；有警告时要求确认
//   一次做完两件事：知识库（私有仓库）提交并推送，作为备份；网站（构建时已更新知识库快照）提交并推送
async function publish({ message, kbMessage, force }) {
  let result;
  try {
    result = await build({ quiet: true });
    base = result.ctx;   // 预览里别的文章的块、公开的条目跟着更新
  } catch (err) {
    return { ok: false, stage: "build", error: err.message };
  } finally {
    refreshIndexes();
  }
  if (result.warnings.length && !force) return { ok: false, stage: "warnings", warnings: result.warnings };
  const log = [];
  try {
    const k = await kbStore.status();
    if (k.available && (k.changed.length || k.ahead.length)) log.push(...(await kbStore.sync({ message: kbMessage })).log);
  } catch (err) {
    return { ok: false, stage: "git", error: err.message };
  }
  try {
    const s = await store.status();
    if (s.publish.length || s.ahead.length || !log.length) log.push(...(await store.publish({ message })).log);
    else log.push("网站没有改动，不用重新上线");
    return { ok: true, log, site: SITE.url };
  } catch (err) {
    return { ok: false, stage: "git", error: (log.length ? log.join("\n") + "\n" : "") + err.message };
  }
}

// ------------------------------------------------------------
// HTTP
// ------------------------------------------------------------
const API = {
  "GET posts": async () => ({ posts: await store.listPosts(), taxonomy: loadTaxonomy(), statuses: STATUSES }),
  // 新增学科或类型：{ group: "disciplines" | "types", name: "数学", key: "math" }
  "POST taxonomy": body => ({ ...store.addTaxonomy(body), taxonomy: loadTaxonomy() }),
  // 写作偏好：{ prefs }，存在 content/_writing.json
  "GET writing": () => store.readWritingPrefs(),
  "POST writing": body => store.saveWritingPrefs(body.prefs),
  "GET post": async (_body, url) => store.readPost(url.searchParams.get("path") || ""),
  "POST render": async body => {
    try {
      // 页面也存一份：预览需要整页重新加载时，加载的就是最新这一版
      const out = renderPreview(body);
      latestPreview = out.html;
      return { ...out, ok: true };
    } catch (err) {
      return { ok: false, error: err.message.replace(/^(?:content|日记)\/[^：]*：/, "") };
    }
  },
  "POST save": async body => {
    const out = await store.savePost(body);
    if (!out.conflict) { refreshIndexes(); refreshExt(out.path); }
    return out;
  },
  // 保存冲突时作者选了用别处的版本：他自己的这一份先留个底
  "POST backup": body => diary.isDiary(body.path) ? diary.keep(body.path, String(body.text || ""))
    : { path: backup(String(body.path || "未命名"), String(body.text || "")) },
  // 日记：只读写本机的日记文件夹，和发布、Git 无关；预览也走 POST render
  "GET diary": () => diary.listDays(),
  "GET diary/entry": (_body, url) => diary.readDay(url.searchParams.get("path") || ""),
  "POST diary/save": body => diary.saveDay(body),
  "POST diary/delete": body => diary.deleteDay(body),
  "POST diary/upload": async (_body, url, req) => diary.saveImage({ bytes: await readRaw(req, 21 * 1024 * 1024), type: url.searchParams.get("type") || "" }),
  "POST delete": async body => {
    const out = await store.deletePost(body);
    refreshIndexes();
    return out;
  },
  // 无用图片：texts 是后台里还没保存的编辑内容，里面引用的图片不算无用
  "POST images/unused": async body => ({ images: await store.unusedImages({ texts: body.texts || [] }) }),
  "POST images/delete": body => store.deleteImages({ paths: body.paths || [], texts: body.texts || [] }),
  // 图片：请求体就是图片本身（不是 JSON），文件名和类型放在地址里
  "POST upload": async (_body, url, req) => store.saveImage({
    bytes: await readRaw(req, 21 * 1024 * 1024),
    type: url.searchParams.get("type") || "",
    name: url.searchParams.get("name") || "",
  }),
  // 页面定时报「还开着」；--open 时用它判断端口上跑的是不是这个后台
  "GET ping": () => ({ app: "blog-admin", boot: BOOT }),
  // 页面的「刷新」：先回应，再以退出码 75 退出，守护进程拉起新的服务器
  "POST restart": () => {
    setTimeout(() => process.exit(RESTART_CODE), 100);
    return { ok: true };
  },
  "GET status": async () => ({ ...(await store.status()), kb: await kbStore.status() }),
  // 知识库：条目列表 + 待补清单；单个条目；预览；保存（改 id 时同时改掉所有引用）；删除；同步（只提交、推送 Knowledge）
  "GET kb": () => kbStore.listEntries(),
  "GET kb-entry": (_body, url) => kbStore.readEntry(url.searchParams.get("path") || ""),
  "POST kb-render": async body => {
    try {
      const out = renderEntryPreview(body);
      latestPreview = out.html;
      return { ...out, ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  },
  "POST kb-save": body => kbStore.saveEntry(body),
  "POST kb-delete": body => kbStore.deleteEntry(body),
  "POST kb-sync": body => kbStore.sync(body),
  // 引用的补全：知识库条目，全部文章、杂题和里面的块（本文的由编辑器自己找）
  "GET xref-targets": () => {
    const kb = kbStore.available() ? loadKnowledge(ROOT, parseFrontMatter, []) : { entries: new Map() };
    return {
      entries: [...kb.entries.values()].map(e => ({ id: e.id, title: e.title, en: e.en, aliases: e.aliases, kind: KB_KINDS[e.kind], discipline: e.discipline })),
      posts: postTargets(),
    };
  },
  // 引用了别的文章里没写 {#id} 的块：给它补上
  "POST block-id": body => {
    const out = store.addBlockId(body);
    refreshExt(body.path);
    return out;
  },
  "POST publish": body => publish(body),
  "POST export": body => exportPost(body),
  // 工具栏菜单里的示例
  "GET tool-samples": () => Object.fromEntries(SAMPLE_TEX.map(tex => [tex, katex.renderToString(tex, { output: "html", strict: false, throwOnError: false })])),
  // 画板的草图（只在本机）
  "GET figures": () => ({ figures: store.listFigures() }),
  "POST figures/save": body => store.saveFigure(body),
  "POST figures/delete": body => store.deleteFigure(body),
};

function send(res, status, type, body) {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}
const sendJson = (res, status, data) => send(res, status, TYPES[".json"], JSON.stringify(data));

function sendFile(res, file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
  send(res, 200, TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", fs.readFileSync(file));
  return true;
}

function readRaw(req, limit = 16 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", c => {
      size += c.length;
      if (size > limit) { reject(new Error("请求太大")); req.destroy(); }
      else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readBody(req) {
  const raw = await readRaw(req);
  try { return raw.length ? JSON.parse(raw.toString("utf8")) : {}; }
  catch { throw new Error("请求不是合法的 JSON"); }
}

// 编辑器脚本：每次请求时用 esbuild 打包（几十毫秒），改了 admin/ 里的文件刷新页面就生效
async function bundle(entry) {
  const out = await esbuild.build({
    entryPoints: [path.join(ADMIN, entry)],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    sourcemap: "inline",
    logLevel: "silent",
  });
  return out.outputFiles[0].contents;
}

const PLACEHOLDER = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><style>
html{height:100%;background:#E4E4E0;color:#686964;font:15px/1.6 system-ui,"Microsoft YaHei",sans-serif}
body{height:100%;margin:0;display:grid;place-items:center}</style></head><body><p>预览会出现在这里</p></body></html>`;

let lastSeen = Date.now();
const server = http.createServer(async (req, res) => {
  // 只接受本机地址：防止别的网页借浏览器访问这个服务（DNS 重绑定）
  if (!HOSTS.has(req.headers.host)) return send(res, 403, "text/plain; charset=utf-8", "forbidden");
  lastSeen = Date.now();
  const parsed = parseRequest(req.url);
  if (!parsed) return send(res, 400, TYPES[".txt"], "地址不对");
  const { url, pathname } = parsed;

  try {
    if (pathname.startsWith(`${BASE}api/`)) {
      // 写操作必须带自定义请求头、来源必须是本页：别的网站的页面发不出这样的请求
      if (req.method !== "GET") {
        const origin = req.headers.origin;
        if (req.headers["x-admin"] !== "1" || (origin && !HOSTS.has(origin.replace(/^https?:\/\//, "")))) {
          return sendJson(res, 403, { error: "forbidden" });
        }
      }
      const handler = API[`${req.method} ${pathname.slice(BASE.length + 4)}`];
      if (!handler) return sendJson(res, 404, { error: "没有这个接口" });
      const raw = pathname.endsWith("/upload");   // 上传图片：由接口自己读原始字节
      const body = req.method === "GET" || raw ? {} : await readBody(req);
      return sendJson(res, 200, await handler(body, url, req));
    }

    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "text/plain", "method not allowed");

    if (pathname === BASE || pathname === `${BASE}index.html`) {
      const html = fs.readFileSync(path.join(ADMIN, "index.html"), "utf8").replace("__BASE__", JSON.stringify(BASE)).replace("__KATEX__", base.assets.katexCss);
      return send(res, 200, TYPES[".html"], html);
    }
    if (pathname === `${BASE}admin.js`) return send(res, 200, TYPES[".js"], await bundle("admin.js"));
    // 画板：admin/board.html + board.js，后台里用 iframe 打开，也可以单独打开
    if (pathname === `${BASE}board/`) {
      const html = fs.readFileSync(path.join(ADMIN, "board.html"), "utf8")
        .replace("__BASE__", JSON.stringify(BASE)).replaceAll("__ROOT__", BASE).replace("__KATEX__", base.assets.katexCss);
      return send(res, 200, TYPES[".html"], html);
    }
    if (pathname === `${BASE}board.js`) return send(res, 200, TYPES[".js"], await bundle("board.js"));
    if (pathname === `${BASE}figure.css`) return send(res, 200, TYPES[".css"], sass.compile(path.join(ROOT, "src/scss/_figure.scss")).css);
    if (pathname === `${BASE}snippets.json`) {
      const file = path.join(ADMIN, "snippets.json");
      return send(res, 200, TYPES[".json"], fs.existsSync(file) ? fs.readFileSync(file) : "{}");
    }
    if (pathname === `${BASE}cheatsheet/`) {
      const file = path.join(ADMIN, "snippets.json");
      const snippets = (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")).snippets || [] : [])
        .filter(s => s && s.label && s.template);
      const html = cheatsheetPage({ snippets, prefs: store.readWritingPrefs().prefs, katexCss: base.assets.katexCss, base: BASE });
      return send(res, 200, TYPES[".html"], html);
    }
    if (pathname === `${BASE}figures/`) {
      return send(res, 200, TYPES[".html"], figureSheetPage({ katexCss: base.assets.katexCss, appJs: base.assets.app, base: BASE }));
    }
    // 导出：export/<id>/ 是给无头浏览器打开的页面，done 是它排完版的回报，file 是做好的文件
    const exp = pathname.startsWith(`${BASE}export/`) && /^([\w-]+)\/(done|file)?$/.exec(pathname.slice(BASE.length + 7));
    if (exp) {
      const job = exportsById.get(exp[1]);
      if (!job) return send(res, 404, TYPES[".txt"], "这份导出已经清掉了，请重新导出");
      if (exp[2] === "done") {
        job.done = true;
        job.error = url.searchParams.get("error") || "";
        job.notes = JSON.parse(decodeURIComponent(req.headers["x-notes"] || "%5B%5D"));
        return send(res, 200, TYPES[".txt"], "ok");
      }
      if (exp[2] !== "file") return send(res, 200, TYPES[".html"], job.html);
      if (!job.file) return send(res, 404, TYPES[".txt"], "文件还没做好");
      // 不写文件名和真实类型：迅雷会把看起来是 zip 下载的响应截走，网页只收到空的 204。文件名由 admin.js 保存时加
      return send(res, 200, "application/octet-stream", job.file);
    }
    if (pathname === `${BASE}export.css` || pathname === `${BASE}export.js`) return sendFile(res, path.join(ADMIN, pathname.slice(BASE.length)));
    if (pathname === `${BASE}admin.css` || pathname === `${BASE}board.css` || pathname === `${BASE}preview.js` || pathname === `${BASE}icon.ico`) {
      return sendFile(res, path.join(ADMIN, pathname.slice(BASE.length)));
    }
    if (pathname === `${BASE}preview/`) {
      const html = latestPreview
        ? latestPreview.replace("</body>", `<script src="${BASE}preview.js"></script>\n</body>`)
        : PLACEHOLDER;
      return send(res, 200, TYPES[".html"], html);
    }
    // 日记里的图片写的是相对地址「图片/…」，相对预览页就是 preview/图片/…
    if (pathname.startsWith(`${BASE}preview/图片/`)) {
      const file = diary.imageFile(pathname.slice(`${BASE}preview/图片/`.length));
      if (file && sendFile(res, file)) return;
    }
    if (pathname === `${BASE}fonts.css`) return send(res, 200, TYPES[".css"], fonts.css);
    if (pathname.startsWith(`${BASE}fonts/`)) {
      const [pkg, file] = pathname.slice(BASE.length + 6).split("/");
      const hit = fonts.files.find(f => f.pkg === pkg && f.file === file);
      if (hit) return sendFile(res, hit.from);
    }

    // 网站自己的资源：图片优先用 src/assets/ 里的原件（新放进去的图片不用重新构建），其余用 dist/
    if (pathname.startsWith("/assets/")) {
      const file = path.join(ROOT, "src", pathname);
      if (file.startsWith(path.join(ROOT, "src", "assets")) && sendFile(res, file)) return;
    }
    let file = path.join(DIST, pathname);
    if (!file.startsWith(DIST)) return send(res, 403, "text/plain", "forbidden");
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (sendFile(res, file)) return;
    send(res, 404, "text/plain; charset=utf-8", "not found");
  } catch (err) {
    console.error(err);
    if (pathname.startsWith(`${BASE}api/`)) sendJson(res, 500, { error: err.message });
    else send(res, 500, "text/plain; charset=utf-8", err.message);
  }
});

server.on("error", err => {
  alertUser(err.code === "EADDRINUSE"
    ? `端口 ${PORT} 被别的程序占用了，写作后台没能启动。`
    : `写作后台没能启动：${err.message}`);
  process.exit(1);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`\n  写作后台：${APP_URL}\n  只在本机可以打开；Ctrl+C 退出${IDLE_EXIT ? "（窗口全部关掉 5 分钟后也会自动退出）" : ""}\n`);
  if (OPEN && process.env.ADMIN_CHILD !== "restart") openWindow();   // 刷新时窗口已经开着
  // 空闲退出：5 分钟没有任何请求（页面每 45 秒报一次到）就退出。发布进行中会有请求在路上，不会被打断
  if (IDLE_EXIT) {
    setInterval(() => {
      if (Date.now() - lastSeen > IDLE_MS) {
        console.log("后台页面都已关闭，自动退出");
        process.exit(0);
      }
    }, 30 * 1000).unref();
  }
});
