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
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseFrontMatter, isDraft } from "./build.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTENT = path.join(ROOT, "content");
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
