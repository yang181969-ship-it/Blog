// ============================================================
// 写作后台的「存储层」：文章文件的读写、git 状态、发布（commit + push）
//
// 后台页面只通过 admin.mjs 的几个接口和这里打交道。
// 以后如果要把后台搬到线上，只需要换掉这一个文件（比如改成通过 GitHub API 读写和提交），
// 页面和编辑器都不用动。
//
// 路径约定：对外一律用相对仓库根目录的 posix 路径，例如 content/notes/math/combinatorics/Gosper 算法.md
// ============================================================

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseFrontMatter, isDraft } from "./build.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTENT = path.join(ROOT, "content");

export function createCategory({ name, parent = "", slug = "" }) {
  if (typeof name !== "string" || typeof parent !== "string" || typeof slug !== "string") {
    throw new Error("栏目参数无效");
  }
  name = name.trim();
  if (!name || name.length > 40 || /[\\/<>\x00-\x1f]/.test(name)) throw new Error("栏目名请用 1–40 个字符，避开斜杠和尖括号");
  const file = path.join(CONTENT, "notes", "_categories.json");
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  if (parent && (!Object.hasOwn(raw, parent) || !/^[\w-]+$/.test(parent))) throw new Error("请选择已有的一级栏目");
  const key = slug.trim().toLowerCase() || "cat-" + crypto.createHash("sha256").update(name).digest("hex").slice(0, 10);
  if (!/^[a-z][a-z0-9-]{0,47}$/.test(key) || /^(con|prn|aux|nul|com\d|lpt\d|constructor)$/.test(key)) {
    throw new Error("网址标识请以英文字母开头，最多 48 位，可含数字和短横线，请避开系统保留名");
  }
  const folder = parent ? parent + "/" + key : key;
  if (folder === "diary" || (!parent && name === "日记")) throw new Error("日记已有独立入口");
  for (const [pathKey, label] of Object.entries(raw)) {
    if (pathKey.toLowerCase() === folder) throw new Error("栏目网址已使用，请换一个标识");
    const group = pathKey.includes("/") ? pathKey.split("/")[0] : "";
    if (group === parent && label === name) throw new Error("同级已有这个栏目");
  }
  raw[folder] = name;
  const temp = file + "." + crypto.randomUUID() + ".tmp";
  try {
    fs.writeFileSync(temp, JSON.stringify(raw, null, 2) + "\n");
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return folder;
}
const IMAGES = "src/assets/img";   // 文章图片：src/assets/img/<年份>/<名字>-<指纹>.<扩展名>，网址是 /assets/img/…
const BRANCH = "main";
const REMOTE = "origin";

// 只有这些目录下的改动会被「发布」提交；其他文件（代码、样式）的改动留在本地，不会顺带推上线
const PUBLISHABLE = ["content/", "src/assets/"];
const isPublishable = rel => PUBLISHABLE.some(p => rel.startsWith(p));

const toPosix = p => p.split(path.sep).join("/");

// 文件头字段的固定顺序；没列出来的字段保持原样，排在后面
const FIELD_ORDER = ["title", "slug", "date", "updated", "summary", "written", "place", "related", "draft"];

// ------------------------------------------------------------
// git
// ------------------------------------------------------------
function git(args, { input } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile("git", ["-c", "core.quotepath=false", ...args], { cwd: ROOT, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) reject(Object.assign(new Error((stderr || err.message).trim()), { stdout, stderr }));
        else resolve(stdout);
      });
    if (input !== undefined) child.stdin.end(input);
  });
}

// ------------------------------------------------------------
// 路径安全：只允许 content/ 下的 .md 文件
// ------------------------------------------------------------
function resolvePost(rel) {
  const file = path.resolve(ROOT, rel);
  if (!file.startsWith(CONTENT + path.sep) || !file.endsWith(".md")) throw new Error(`不允许的路径：${rel}`);
  return file;
}

// 文件名里不能出现的字符换成空格
const safeName = s => s.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

// ------------------------------------------------------------
// 文件头：读的时候不抛错（后台要能打开写了一半的文章），写的时候按固定顺序输出
// ------------------------------------------------------------
function looseParse(source, rel) {
  try {
    return parseFrontMatter(source, rel);
  } catch {
    // 没有文件头或文件头有看不懂的行：整个文件当正文
    return { data: {}, body: source.replace(/^﻿/, "").replace(/\r\n?/g, "\n") };
  }
}

export function serialize(data, body) {
  const keys = [...FIELD_ORDER, ...Object.keys(data).filter(k => !FIELD_ORDER.includes(k))];
  const lines = keys
    .filter(k => k !== "draft" ? String(data[k] ?? "").trim() : isDraft(data))
    .map(k => `${k}: ${k === "draft" ? "true" : String(data[k]).replace(/\s*\n\s*/g, " ").trim()}`);
  const text = body.replace(/\r\n?/g, "\n").replace(/^\n+/, "");
  return `---\n${lines.join("\n")}\n---\n\n${text.endsWith("\n") || !text ? text : text + "\n"}`;
}

function describe(rel, source) {
  const { data, body } = looseParse(source, rel);
  const kind = rel.startsWith("content/diary/") ? "diary" : "blog";
  const folder = kind === "diary" ? "diary" : path.posix.dirname(rel.slice("content/notes/".length));
  // 文件头后面的空行不放进编辑器（保存时 serialize 会补回一个空行）
  return { path: rel, kind, folder, data, body: body.replace(/^\n+/, "") };
}

// ------------------------------------------------------------
// 已发布：远端 main 上存在、而且不是草稿的文章。已发布的文章锁住 slug 和分类
// （改 slug 会让网址失效；改分类会改文件路径，让旧站链接的跳转失效）
// ------------------------------------------------------------
async function publishedPaths() {
  let list;
  try {
    list = (await git(["ls-tree", "-r", "-z", "--name-only", `${REMOTE}/${BRANCH}`, "--", "content"])).split("\0").filter(f => f.endsWith(".md"));
  } catch {
    return new Set();   // 还没有远端分支
  }
  const published = new Set();
  await Promise.all(list.map(async rel => {
    try {
      const { data } = looseParse(await git(["show", `${REMOTE}/${BRANCH}:${rel}`]), rel);
      if (!isDraft(data) && !path.posix.basename(rel).startsWith("_")) published.add(rel);
    } catch { /* 读不到就当没发布 */ }
  }));
  return published;
}

// git status：改动过的文件（相对仓库根目录）
async function changedFiles() {
  const out = await git(["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
  const parts = out.split("\0").filter(Boolean);
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i].slice(0, 2), rel = parts[i].slice(3);
    const entry = { path: rel, code: code.trim() || code };
    if (code.includes("R") || code.includes("C")) entry.from = parts[++i];   // 改名：下一项是原路径
    files.push(entry);
  }
  return files;
}

// ------------------------------------------------------------
// 对外接口
// ------------------------------------------------------------

// 文章列表：博客 + 日记（不含 _ 开头的模板），带上草稿 / 已发布 / 有未发布改动的标记
export async function listPosts() {
  const [published, changed] = await Promise.all([publishedPaths(), changedFiles().catch(() => [])]);
  const changedSet = new Set(changed.map(c => c.path));
  const walk = dir => !fs.existsSync(dir) ? [] : fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".md") ? [path.join(dir, e.name)] : []);
  return walk(CONTENT)
    .filter(file => !path.basename(file).startsWith("_"))
    .map(file => {
      const rel = toPosix(path.relative(ROOT, file));
      const { kind, folder, data } = describe(rel, fs.readFileSync(file, "utf8"));
      return {
        path: rel, kind, folder,
        title: data.title || path.basename(rel, ".md"),
        slug: data.slug || "",
        date: data.date || "",
        draft: isDraft(data),
        published: published.has(rel),
        changed: changedSet.has(rel),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, "zh"));
}

export async function readPost(rel) {
  const file = resolvePost(rel);
  const post = describe(rel, fs.readFileSync(file, "utf8"));
  post.published = (await publishedPaths()).has(rel);
  post.tracked = await isTracked(rel);
  return post;
}

// 文件有没有提交过：提交过的删了还能从 git 恢复，没提交过的删了就找不回来
async function isTracked(rel) {
  try { return (await git(["ls-files", "--", rel])).trim() !== ""; } catch { return false; }
}

// 删掉一篇文章后，它所在的分类文件夹空了就一起删掉（content/notes、content/diary 本身保留）
function removeFile(rel) {
  const file = resolvePost(rel);
  fs.rmSync(file);
  const deep = dir => path.relative(CONTENT, dir).split(path.sep).length >= 2;
  for (let dir = path.dirname(file); deep(dir) && !fs.readdirSync(dir).length; dir = path.dirname(dir)) fs.rmdirSync(dir);
}

// 删除：只删本地文件。已发布的文章要再点「发布」才会从网站上消失；发布前都可以用 git 恢复
export async function deletePost({ path: rel }) {
  if (!rel || !fs.existsSync(resolvePost(rel))) throw new Error("文件不存在");
  removeFile(rel);
  return { path: rel };
}

// 保存：新文章按分类放进对应文件夹，文件名用标题；已有文章换了分类就移动文件（已发布的不允许）
export async function savePost({ path: rel, kind, folder, data, body }) {
  if (kind !== "blog" && kind !== "diary") throw new Error("kind 只能是 blog 或 diary");
  const dir = kind === "diary" ? "content/diary" : `content/notes/${folder}`;
  if (kind === "blog" && (!folder || folder.split("/").some(s => !/^[\w-]+$/.test(s)))) throw new Error(`分类文件夹不对：${folder}`);
  const source = serialize(data, body);

  let target;
  if (rel) {
    const current = describe(rel, "");
    const moved = current.kind !== kind || current.folder !== folder;
    if (moved && (await publishedPaths()).has(rel)) throw new Error("已发布的文章不能换分类（会让旧链接的跳转失效）");
    target = moved ? uniquePath(dir, path.posix.basename(rel, ".md")) : rel;
    resolvePost(target);
    fs.mkdirSync(path.dirname(path.join(ROOT, target)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, target), source);
    if (moved) removeFile(rel);
  } else {
    target = uniquePath(dir, safeName(data.title || "") || safeName(data.slug || "") || "未命名");
    resolvePost(target);
    fs.mkdirSync(path.dirname(path.join(ROOT, target)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, target), source);
  }
  return { path: target };
}

function uniquePath(dir, name) {
  let rel = `${dir}/${name}.md`;
  for (let n = 2; fs.existsSync(path.join(ROOT, rel)); n++) rel = `${dir}/${name}-${n}.md`;
  return rel;
}

// ------------------------------------------------------------
// 图片：文件名带内容指纹（同一张图只存一份；换了图网址就变，不会被 30 天的缓存挡住）
// ------------------------------------------------------------
const IMAGE_TYPES = {
  "image/png": { ext: "png", magic: b => b[0] === 0x89 && b.toString("latin1", 1, 4) === "PNG" },
  "image/jpeg": { ext: "jpg", magic: b => b[0] === 0xff && b[1] === 0xd8 },
  "image/gif": { ext: "gif", magic: b => b.toString("latin1", 0, 4) === "GIF8" },
  "image/webp": { ext: "webp", magic: b => b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP" },
  "image/svg+xml": { ext: "svg", magic: b => /<svg[\s>]/i.test(b.toString("utf8", 0, Math.min(b.length, 4096))) },
};
const MAX_IMAGE = 20 * 1024 * 1024;

export async function saveImage({ bytes, type, name = "" }) {
  const kind = IMAGE_TYPES[type];
  if (!kind) throw new Error(`不支持的图片格式：${type || "未知"}（支持 png、jpg、gif、webp、svg）`);
  if (!bytes.length || bytes.length > MAX_IMAGE) throw new Error("图片是空的，或者超过了 20 MB");
  if (!kind.magic(bytes)) throw new Error("文件内容和图片格式对不上");
  const digest = crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 8);
  // 原文件名保留可读的部分；截图粘贴进来的叫 image.png 之类，只用指纹
  const base = name.replace(/\.[^.]*$/, "").normalize("NFC").replace(/[^\w一-龥-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  const file = `${base && !/^(image|img|screenshot|clipboard|untitled)$/i.test(base) ? base + "-" : ""}${digest}.${kind.ext}`;
  const rel = `${IMAGES}/${new Date().getFullYear()}/${file}`;
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) {
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, bytes);
  }
  return { path: rel, url: "/" + rel.slice("src/".length), bytes: bytes.length };
}

// ------------------------------------------------------------
// 无用图片：src/assets/img/ 下没有被任何地方引用的图片
//   引用 = 文章（含草稿、_ 开头的模板）、网站模板 / 样式 / 脚本里出现的 assets/img/… 地址，
//   再加上后台传来的「还没保存的编辑内容」（刚粘贴、还没保存的图片不能算无用）
// ------------------------------------------------------------
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg)$/i;
const walkFiles = dir => !fs.existsSync(dir) ? [] : fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walkFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]);

function referencedImages(texts) {
  const sources = [
    ...walkFiles(CONTENT).filter(f => f.endsWith(".md")),
    ...["templates", "scss", "js"].flatMap(d => walkFiles(path.join(ROOT, "src", d))),
  ].map(f => fs.readFileSync(f, "utf8"));
  const refs = new Set();
  for (const text of [...sources, ...texts]) {
    for (const [ref] of String(text).matchAll(/assets\/img\/[^\s)"'<>\]]+/g)) {
      const clean = ref.replace(/[?#].*$/, "");
      refs.add(clean.normalize("NFC"));
      try { refs.add(decodeURIComponent(clean).normalize("NFC")); } catch { /* 不是合法的百分号编码 */ }
    }
  }
  return refs;
}

export async function unusedImages({ texts = [] } = {}) {
  const refs = referencedImages(texts);
  const tracked = new Set((await git(["ls-files", "-z", "--", IMAGES]).catch(() => "")).split("\0").filter(Boolean).map(f => f.normalize("NFC")));
  return walkFiles(path.join(ROOT, IMAGES))
    .filter(f => IMAGE_EXT.test(f))
    .map(f => ({ rel: toPosix(path.relative(ROOT, f)).normalize("NFC"), stat: fs.statSync(f) }))
    .filter(({ rel }) => !refs.has(rel.slice("src/".length)))
    .map(({ rel, stat }) => ({ path: rel, url: "/" + rel.slice("src/".length), bytes: stat.size, mtime: stat.mtimeMs, tracked: tracked.has(rel) }))
    .sort((a, b) => b.mtime - a.mtime);
}

// 删除前再查一遍：仍被引用的（比如刚刚又被用上了）一张都不删
export async function deleteImages({ paths = [], texts = [] }) {
  const unused = new Set((await unusedImages({ texts })).map(i => i.path));
  const blocked = paths.filter(p => !unused.has(String(p).normalize("NFC")));
  if (blocked.length) throw new Error(`这些图片现在有文章在用，或者已经不存在，没有删除：${blocked.join("、")}`);
  const base = path.join(ROOT, IMAGES);
  for (const rel of paths) {
    const file = path.join(ROOT, rel);
    if (!file.startsWith(base + path.sep)) throw new Error(`不允许的路径：${rel}`);
    fs.rmSync(file);
    // 年份文件夹空了就删掉（src/assets/img 本身保留）
    for (let dir = path.dirname(file); dir.startsWith(base + path.sep) && !fs.readdirSync(dir).length; dir = path.dirname(dir)) fs.rmdirSync(dir);
  }
  return { deleted: paths.length };
}

// 发布前的状态：哪些改动会被提交、哪些不会、本地有没有还没推送的提交
export async function status() {
  const branch = (await git(["rev-parse", "--abbrev-ref", "HEAD"])).trim();
  const changed = await changedFiles();
  let ahead = [];
  try {
    ahead = (await git(["log", "--format=%s", `${REMOTE}/${BRANCH}..HEAD`])).split("\n").filter(Boolean);
  } catch { /* 没有远端分支 */ }
  return {
    branch,
    expectedBranch: BRANCH,
    publish: changed.filter(c => isPublishable(c.path) || (c.from && isPublishable(c.from))),
    other: changed.filter(c => !isPublishable(c.path) && !(c.from && isPublishable(c.from))),
    ahead,
  };
}

// 发布：只提交 content/ 和 src/assets/ 下的改动，然后推送。构建检查由 admin.mjs 在调用前完成
export async function publish({ message }) {
  const s = await status();
  if (s.branch !== BRANCH) throw new Error(`当前在分支「${s.branch}」，发布只能在 ${BRANCH} 上进行`);
  const files = [...new Set(s.publish.flatMap(c => c.from ? [c.path, c.from] : [c.path]))];
  const log = [];
  if (files.length) {
    await git(["add", "-A", "--", ...files]);
    // --only：只提交这些文件，即使暂存区里还有别的改动也不会带上
    await git(["commit", "--only", "-F", "-", "--", ...files], { input: message.trim() + "\n" });
    log.push(`已提交 ${files.length} 个文件`);
  } else if (!s.ahead.length) {
    throw new Error("没有需要发布的改动");
  }
  const out = await git(["push", REMOTE, BRANCH]).catch(err => {
    throw new Error(`提交已完成，但推送失败（下次发布会重新推送）：\n${err.message}`);
  });
  log.push("已推送到 GitHub，Cloudflare 正在构建，大约 1 分钟后上线");
  if (out.trim()) log.push(out.trim());
  return { log, files };
}
