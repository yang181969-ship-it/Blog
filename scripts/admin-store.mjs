// ============================================================
// 写作后台的「存储层」：文章文件的读写、git 状态、发布（commit + push）
//
// 后台页面只通过 admin.mjs 的几个接口和这里打交道。
// 以后如果要把后台搬到线上，只需要换掉这一个文件（比如改成通过 GitHub API 读写和提交），
// 页面和编辑器都不用动。
//
// 路径约定：对外一律用相对仓库根目录的 posix 路径，例如 content/notes/math/Gosper 算法.md
//   博客 content/notes/<学科>/*.md（文件夹就是学科）；杂题 content/problems/0001.md（学科写在文件头）
//   日记不在这里：只存在本机的另一个文件夹，见 admin-diary.mjs
// ============================================================

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile, fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseFrontMatter, isDraft, loadTaxonomy, parseTags, problemRef, slugReserved } from "./build.mjs";
import { leadText, problemNo } from "./problem.mjs";
import { blocksIn, newBlockId, blockIdInsert } from "./blocks.mjs";
import { kbDir, snapshotFile } from "./kb.mjs";
import { BACKUP, checkDelete, checkRev, revOf, fileRev } from "./file-guard.mjs";
import { writingPreferences } from "../admin/writing.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTENT = path.join(ROOT, "content");

// ------------------------------------------------------------
// 学科 / 类型：写进 content/_taxonomy.json（发布时随文章一起提交）
//   key 是英文标识：学科的 key 同时是文件夹名和网址 /category/<key>/，类型的 key 写在文章的 type 里
// ------------------------------------------------------------
const TAXONOMY_FILE = path.join(CONTENT, "_taxonomy.json");
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d|constructor|prototype|diary|problems|notes|category|archive|assets|fonts|css|js)$/;

export function addTaxonomy({ group, name, key }) {
  const label = { disciplines: "学科", types: "类型" }[group];
  if (!label || typeof name !== "string" || typeof key !== "string") throw new Error("参数无效");
  name = name.trim();
  key = key.trim().toLowerCase();
  if (!name || name.length > 20 || /[\\/<>,，、\x00-\x1f]/.test(name)) throw new Error(`${label}名请用 1–20 个字符，避开斜杠、尖括号和逗号`);
  if (!/^[a-z][a-z0-9-]{0,47}$/.test(key) || RESERVED.test(key)) {
    throw new Error("英文标识请以小写字母开头，最多 48 位，可含数字和短横线，并避开网站已用的名字（diary、problems 等）");
  }
  if (name === "日记" || name === "杂题") throw new Error(`「${name}」已有独立入口`);
  const raw = JSON.parse(fs.readFileSync(TAXONOMY_FILE, "utf8"));
  const table = raw[group] ||= {};
  if (Object.hasOwn(table, key)) throw new Error(`英文标识「${key}」已经用过了`);
  if (Object.values(table).includes(name)) throw new Error(`已经有「${name}」这个${label}了`);
  table[key] = name;
  const temp = TAXONOMY_FILE + "." + crypto.randomUUID() + ".tmp";
  try {
    fs.writeFileSync(temp, JSON.stringify(raw, null, 2) + "\n");
    fs.renameSync(temp, TAXONOMY_FILE);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return { group, key };
}

// ------------------------------------------------------------
// 写作偏好（首选符号、检查开关）：写进 content/_writing.json，和学科表一样随「发布」提交，
// 换浏览器、换电脑都还在。文件不存在时用 admin/writing.js 里的默认值
// ------------------------------------------------------------
const WRITING_FILE = path.join(CONTENT, "_writing.json");

export function readWritingPrefs() {
  if (!fs.existsSync(WRITING_FILE)) return { saved: false, prefs: writingPreferences() };
  const raw = JSON.parse(fs.readFileSync(WRITING_FILE, "utf8"));
  return { saved: true, prefs: writingPreferences(raw.prefs) };
}

export function saveWritingPrefs(stored) {
  const prefs = writingPreferences(stored);
  const raw = { _说明: "写作后台的写作偏好（首选符号、检查开关），在后台「写作偏好」里修改。", prefs };
  const temp = WRITING_FILE + "." + crypto.randomUUID() + ".tmp";
  try {
    fs.writeFileSync(temp, JSON.stringify(raw, null, 2) + "\n");
    fs.renameSync(temp, WRITING_FILE);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return { saved: true, prefs };
}

// 杂题编号：content/problems/ 里已有的最大编号 + 1（草稿也算，编号不重复使用）
export function nextProblemNumber() {
  const dir = path.join(CONTENT, "problems");
  const used = !fs.existsSync(dir) ? [] : fs.readdirSync(dir).map(f => /^(\d{4})\.md$/.exec(f)?.[1]).filter(Boolean).map(Number);
  const next = Math.max(0, ...used) + 1;
  if (next > 9999) throw new Error("杂题编号已经用完了（最多 9999）");
  return String(next).padStart(4, "0");
}

const IMAGES = "src/assets/img";   // 文章图片：src/assets/img/<年份>/<名字>-<指纹>.<扩展名>，网址是 /assets/img/…
const BRANCH = "main";
const REMOTE = "origin";

// 只有这些目录下的改动会被「发布」提交；其他文件（代码、样式）的改动留在本地，不会顺带推上线
const PUBLISHABLE = ["content/", "src/assets/"];
const isPublishable = rel => PUBLISHABLE.some(p => rel.startsWith(p));

const toPosix = p => p.split(path.sep).join("/");

// 文件头字段的固定顺序；没列出来的字段保持原样，排在后面
const FIELD_ORDER = [
  "title", "slug", "date", "updated", "revisions", "type", "tags",
  "discipline", "status", "source", "sourceVerified", "difficulty", "time", "article",   // 杂题
  "summary", "written", "place", "related", "draft",
];

// ------------------------------------------------------------
// git
// ------------------------------------------------------------
function git(args, { input, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile("git", ["-c", "core.quotepath=false", ...args], { cwd: ROOT, maxBuffer: 16 * 1024 * 1024, windowsHide: true, env: { ...process.env, ...env } },
      (err, stdout, stderr) => {
        if (err) reject(Object.assign(new Error((stderr || err.message).trim()), { stdout, stderr }));
        else resolve(stdout);
      });
    if (input !== undefined) child.stdin.end(input);
  });
}

// ------------------------------------------------------------
// 画板的草图：.admin/figures/<名称>.txt，内容就是插图代码。只留在本机（.gitignore），不随发布提交
// ------------------------------------------------------------
const FIGURES = path.join(ROOT, ".admin", "figures");
function figureFile(name) {
  const safe = typeof name === "string" ? safeName(name) : "";
  if (!safe || safe.startsWith(".")) throw new Error("给草图起个名字");
  return { safe, file: path.join(FIGURES, safe + ".txt") };
}
export function listFigures() {
  if (!fs.existsSync(FIGURES)) return [];
  return fs.readdirSync(FIGURES).filter(f => f.endsWith(".txt")).map(f => {
    const file = path.join(FIGURES, f);
    return { name: f.slice(0, -4), code: fs.readFileSync(file, "utf8"), time: fs.statSync(file).mtimeMs };
  }).sort((a, b) => b.time - a.time);
}
// 同名的已经有了：没说 overwrite 就不写，让页面先问一句
export function saveFigure({ name, code, overwrite }) {
  const { safe, file } = figureFile(name);
  if (typeof code !== "string" || code.length > 200000) throw new Error("草图内容无效");
  if (!overwrite && fs.existsSync(file)) return { exists: true, name: safe };
  fs.mkdirSync(FIGURES, { recursive: true });
  fs.writeFileSync(file, code);
  return { name: safe };
}
export function deleteFigure({ name }) {
  fs.rmSync(figureFile(name).file, { force: true });
  return { ok: true };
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
  const value = k => k === "draft" ? "true" : String(data[k]).replace(/\s*\n\s*/g, " ").trim();
  // 修订记录：一行一条，写成 YAML 的列表；有了它，「修订于」取最新一条，不再另写 updated
  const revisions = String(data.revisions ?? "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const lines = keys
    .filter(k => k === "draft" ? isDraft(data) : k === "updated" && revisions.length ? false : String(data[k] ?? "").trim())
    .map(k => k === "revisions" ? ["revisions:", ...revisions.map(r => `  - ${r}`)].join("\n") : `${k}: ${value(k)}`);
  const text = body.replace(/\r\n?/g, "\n").replace(/^\n+/, "");
  return `---\n${lines.join("\n")}\n---\n\n${text.endsWith("\n") || !text ? text : text + "\n"}`;
}

// 导出原文：和磁盘上的文件内容一致就照抄文件（字段顺序、空行都不动），有没保存的改动才重新拼
export function sourceOf({ path: rel, data, body }) {
  const text = serialize(data, body), file = rel && resolvePost(rel);
  if (!file || !fs.existsSync(file)) return text;
  const source = fs.readFileSync(file, "utf8"), saved = describe(rel, source);
  return serialize(saved.data, saved.body) === text ? source : text;
}

function describe(rel, source) {
  const { data, body } = looseParse(source, rel);
  const kind = rel.startsWith("content/problems/") ? "problem" : "blog";
  // folder：博客是学科文件夹；杂题是文件头里的学科
  const folder = kind === "problem" ? data.discipline || "" : path.posix.dirname(rel.slice("content/notes/".length));
  // 文件头后面的空行不放进编辑器（保存时 serialize 会补回一个空行）
  return { path: rel, kind, folder, data, body: body.replace(/^\n+/, "") };
}

// ------------------------------------------------------------
// 已发布：远端 main 上存在、而且不是草稿的文章。已发布的文章锁住 slug（网址会变）；换学科可以：只是挪文件夹，网址 /notes/<slug>/ 不变
// ------------------------------------------------------------
//   判断依据有两个：文件路径在远端存在，或者同一种文章里有同一个网址（slug / 杂题编号）已经发布。
//   第二条是为了文件挪过位置（比如换了学科文件夹）还没推送时，仍然认得出它已经发布；
//   已发布的那个文件还在原处、网址也没变，就只是撞名，不算（不然新稿的 slug 会被锁住，改不回来）
const slugOf = (rel, data) => data.slug || path.posix.basename(rel, ".md");
const urlKey = (rel, data) => {
  const kind = rel.startsWith("content/problems/") ? "problem" : "blog";
  return `${kind}:${kind === "problem" ? path.posix.basename(rel, ".md") : slugOf(rel, data)}`;
};
const urlKeyNow = rel => {
  const file = path.join(ROOT, rel);
  return fs.existsSync(file) ? urlKey(rel, looseParse(fs.readFileSync(file, "utf8"), rel).data) : "";
};
async function publishedIndex() {
  let list;
  const paths = new Set(), urls = new Map();
  try {
    list = (await git(["ls-tree", "-r", "-z", "--name-only", `${REMOTE}/${BRANCH}`, "--", "content"])).split("\0").filter(f => f.endsWith(".md"));
  } catch {
    list = [];   // 还没有远端分支
  }
  await Promise.all(list.map(async rel => {
    try {
      const { data } = looseParse(await git(["show", `${REMOTE}/${BRANCH}:${rel}`]), rel);
      if (!isDraft(data) && !path.posix.basename(rel).startsWith("_")) { paths.add(rel); urls.set(urlKey(rel, data), rel); }
    } catch { /* 读不到就当没发布 */ }
  }));
  return {
    has(rel, data) {
      const key = urlKey(rel, data);
      return paths.has(rel) || (urls.has(key) && urlKeyNow(urls.get(key)) !== key);
    },
  };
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

// 文章列表：博客 + 杂题（不含 _ 开头的模板），带上草稿 / 已发布 / 有未发布改动的标记
export async function listPosts() {
  const [published, changed] = await Promise.all([publishedIndex(), changedFiles().catch(() => [])]);
  const changedSet = new Set(changed.map(c => c.path));
  const walk = dir => !fs.existsSync(dir) ? [] : fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".md") ? [path.join(dir, e.name)] : []);
  return walk(CONTENT)
    .filter(file => !path.basename(file).startsWith("_"))
    .map(file => {
      const rel = toPosix(path.relative(ROOT, file));
      const { kind, folder, data, body } = describe(rel, fs.readFileSync(file, "utf8"));
      return {
        path: rel, kind, folder,
        title: data.title || (kind === "problem" && leadText(body)) || path.basename(rel, ".md"),   // 杂题可以不写标题，显示题目的第一句
        slug: kind === "problem" ? "" : data.slug || "",
        number: kind === "problem" ? problemNo(path.posix.basename(rel, ".md")) : "",
        type: data.type || "",
        status: data.status || "",
        tags: parseTags(data.tags),
        date: data.date || "",
        draft: isDraft(data),
        published: published.has(rel, data),
        changed: changedSet.has(rel),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, "zh"));
}

export async function readPost(rel) {
  const file = resolvePost(rel);
  const source = fs.readFileSync(file, "utf8");
  const post = describe(rel, source);
  post.rev = revOf(source);
  post.published = (await publishedIndex()).has(rel, post.data);
  post.tracked = await isTracked(rel);
  return post;
}

// 文件有没有提交过：提交过的删了还能从 git 恢复，没提交过的删了就找不回来
async function isTracked(rel) {
  try { return (await git(["ls-files", "--", rel])).trim() !== ""; } catch { return false; }
}

// 删掉一篇文章后，它所在的学科文件夹空了就一起删掉（content/notes、content/problems 本身保留）
function removeFile(rel) {
  const file = resolvePost(rel);
  fs.rmSync(file);
  const deep = dir => path.relative(CONTENT, dir).split(path.sep).length >= 2;
  for (let dir = path.dirname(file); deep(dir) && !fs.readdirSync(dir).length; dir = path.dirname(dir)) fs.rmdirSync(dir);
}

// 删除：只删本地文件。已发布的文章要再点「发布」才会从网站上消失；发布前都可以用 git 恢复
//   文件在页面打开以后被别处改过就不删，返回 { conflict }
export async function deletePost({ path: rel, rev }) {
  if (!rel || !fs.existsSync(resolvePost(rel))) throw new Error("文件不存在");
  const conflict = checkDelete(resolvePost(rel), rev);
  if (conflict) return conflict;
  removeFile(rel);
  return { path: rel };
}

// 新文章、改 slug 前：不能占用杂题编号的写法，也不能和别的博客（草稿也算）一样
function assertFreeSlug(slug, except) {
  if (problemRef(slug)) throw new Error(slugReserved(slug));
  const notes = path.join(CONTENT, "notes");
  for (const file of walkFiles(notes)) {
    const rel = toPosix(path.relative(ROOT, file));
    if (!rel.endsWith(".md") || path.basename(rel).startsWith("_") || rel === except) continue;
    const { data } = looseParse(fs.readFileSync(file, "utf8"), rel);
    if (slugOf(rel, data) === slug) throw new Error(`slug「${slug}」已经被《${data.title || path.basename(rel, ".md")}》用了，请换一个`);
  }
}

//   rev、overwrite：检查文件有没有被别处改过（file-guard.mjs），改过就不写，返回 { conflict }
// 保存：新博客放进学科文件夹，文件名用标题；新杂题取下一个编号；博客换了学科就移动文件
export async function savePost({ path: rel, kind, folder, data, body, rev, overwrite }) {
  if (!["blog", "problem"].includes(kind)) throw new Error("kind 只能是 blog 或 problem");
  if (!Object.hasOwn(loadTaxonomy().disciplines, folder)) throw new Error(`没有这个学科：${folder || "（未选）"}`);
  if (kind === "problem") {
    data = { ...data, discipline: folder };   // 杂题的学科写在文件头，编号就是文件名，不写 slug
    delete data.slug;
  }
  const dir = kind === "problem" ? "content/problems" : `content/notes/${folder}`;
  const source = serialize(data, body);

  let target;
  if (rel) {
    const file = resolvePost(rel);
    const current = describe(rel, fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
    if ((current.kind === "problem") !== (kind === "problem")) throw new Error("杂题和文章之间不能互相转换");
    if ((await publishedIndex()).has(rel, current.data)) {
      if (kind !== "problem" && (data.slug || "") !== (current.data.slug || "")) throw new Error("已发布的文章不能改网址（slug）");
    }
    const moved = kind === "blog" && current.folder !== folder;
    target = moved ? uniquePath(dir, path.posix.basename(rel, ".md")) : rel;
    resolvePost(target);
    // slug 没动就不查：早就撞名的文章，正文也要能存
    if (kind === "blog" && slugOf(target, data) !== slugOf(rel, current.data)) assertFreeSlug(slugOf(target, data), rel);
    const conflict = checkRev(file, rev, source, overwrite);   // 紧挨着写文件，中间不能有 await
    if (conflict) return conflict;
    fs.mkdirSync(path.dirname(path.join(ROOT, target)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, target), source);
    if (moved && fs.existsSync(file)) removeFile(rel);
  } else {
    target = kind === "problem" ? `${dir}/${nextProblemNumber()}.md`
      : uniquePath(dir, safeName(data.title || "") || safeName(data.slug || "") || "未命名");
    resolvePost(target);
    if (kind === "blog") assertFreeSlug(slugOf(target, data));
    fs.mkdirSync(path.dirname(path.join(ROOT, target)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, target), source);
  }
  return { path: target, rev: fileRev(path.join(ROOT, target)) };
}

// 引用别的文章里没写 {#id} 的块时，给那一行补上 id（不写 id 的编号会随增删变）。只改那一行，别的原样
//   type、n：同类里的第几个；name：列表里看到的名称，对不上说明文章已经改过，不动
export function addBlockId({ path: rel, type, n, name }) {
  const file = resolvePost(rel);
  const source = fs.readFileSync(file, "utf8");
  const head = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(source)?.[0].length || 0;
  const blocks = blocksIn(source.slice(head));
  const block = blocks.find(b => b.type === type && b.n === n);
  if (!block || block.name !== name) throw new Error("那篇文章刚刚改过，找不到这个块，请重新选一次");
  if (block.id) return { id: block.id };
  const id = newBlockId(blocks, block), { from, insert } = blockIdInsert(block, id);
  fs.writeFileSync(file, source.slice(0, head + from) + insert + source.slice(head + from));
  return { id, added: true };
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

export function checkImage({ bytes, type }) {
  const kind = IMAGE_TYPES[type];
  if (!kind) throw new Error(`不支持的图片格式：${type || "未知"}（支持 png、jpg、gif、webp、svg）`);
  if (!bytes.length || bytes.length > MAX_IMAGE) throw new Error("图片是空的，或者超过了 20 MB");
  if (!kind.magic(bytes)) throw new Error("文件内容和图片格式对不上");
  return kind.ext;
}
export async function saveImage({ bytes, type, name = "" }) {
  const ext = checkImage({ bytes, type });
  const digest = crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 8);
  // 原文件名保留可读的部分；截图粘贴进来的叫 image.png 之类，只用指纹
  const base = name.replace(/\.[^.]*$/, "").normalize("NFC").replace(/[^\w一-龥-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  const file = `${base && !/^(image|img|screenshot|clipboard|untitled)$/i.test(base) ? base + "-" : ""}${digest}.${ext}`;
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
//   引用 = 文章（含草稿、_ 开头的模板）、知识库条目、冲突备份、网站模板 / 样式 / 脚本里出现的 assets/img/… 地址，
//   再加上后台传来的「还没保存的编辑内容」（刚粘贴、还没保存的图片不能算无用）
// ------------------------------------------------------------
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg)$/i;
const walkFiles = dir => !fs.existsSync(dir) ? [] : fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walkFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]);

function referencedImages(texts) {
  const sources = [
    ...[CONTENT, BACKUP, path.join(kbDir(ROOT), "entries")].flatMap(walkFiles).filter(f => f.endsWith(".md")),
    ...[snapshotFile(ROOT)].filter(f => fs.existsSync(f)),   // 这台电脑上没有知识库时，公开的条目在快照里
    ...["templates", "scss", "js"].flatMap(d => walkFiles(path.join(ROOT, "src", d))),
  ].map(f => fs.readFileSync(f, "utf8"));
  return imageRefs([...sources, ...texts]);
}
// 这些文字里写到的图片：assets/img/…
function imageRefs(texts) {
  const refs = new Set();
  for (const text of texts) {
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
  if (blocked.length) throw new Error(`这些图片现在有文章、知识库条目或冲突备份在用，或者已经不存在，没有删除：${blocked.join("、")}`);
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

// ------------------------------------------------------------
// 发布：选中的文章 → 在「发布以后的样子」里构建检查（tryPublish）→ 提交、推送（publish）
//   没选中的改动留在本地：不会被带上，写坏了也不挡别的文章，只有它引用的知识库条目不会跟着公开
// ------------------------------------------------------------
const SNAPSHOT = "content/_kb.json";
const kindOf = rel => rel === SNAPSHOT ? "snapshot" : rel.startsWith("src/assets/") ? "image" : rel.endsWith(".md") ? "article" : "setting";
const headFile = rel => git(["show", `HEAD:${rel}`]).catch(() => null);
const unix = text => text?.replace(/\r\n/g, "\n");

// 改动过的文章：加上标题、是不是草稿；换了学科文件夹的（一删一增、网址没变）合成一条
//   只有换行符不一样的不算改过（Git 按文件大小判断，会报成改过，提交时又没有东西可提交）
async function describeChanges(changed) {
  const list = (await Promise.all(changed.map(async c => {
    const kind = kindOf(c.path);
    if (kind === "image") return { ...c, kind };
    const file = path.join(ROOT, c.path), gone = !fs.existsSync(file);
    const old = await headFile(c.path), source = gone ? old : fs.readFileSync(file, "utf8");
    if (source === null || (!gone && unix(source) === unix(old))) return null;   // 没提交过就删了，或者内容没变
    if (kind !== "article") return { ...c, kind };
    const { data, body } = looseParse(source, c.path);
    const problem = c.path.startsWith("content/problems/") ? `杂题 ${problemNo(path.posix.basename(c.path, ".md"))}` : "";
    return {
      ...c, kind, gone, draft: isDraft(data), key: urlKey(c.path, data), name: problem,
      title: data.title || (problem && leadText(body)) || path.posix.basename(c.path, ".md"),
    };
  }))).filter(Boolean);
  for (const c of list.filter(c => c.kind === "article" && !c.gone && !c.from)) {
    const old = list.find(o => o.gone && o.key === c.key);
    if (old) { c.from = old.path; c.code = "R"; list.splice(list.indexOf(old), 1); }
  }
  return list.map(({ key, ...c }) => c);
}

// 发布前的状态：publish 是可以发布的改动（kind：article 由作者挑，setting、image、snapshot 跟着走），other 是留在本地的，
// ahead 是本地还没推送的提交。selectable：告诉页面这个服务器会按 paths 发布
export async function status() {
  const branch = (await git(["rev-parse", "--abbrev-ref", "HEAD"])).trim();
  const changed = await changedFiles();
  const mine = c => isPublishable(c.path) || (c.from && isPublishable(c.from));
  let ahead = [];
  try {
    ahead = (await git(["log", "--format=%s", `${REMOTE}/${BRANCH}..HEAD`])).split("\n").filter(Boolean);
  } catch { /* 没有远端分支 */ }
  return {
    branch,
    expectedBranch: BRANCH,
    selectable: true,
    publish: await describeChanges(changed.filter(mine)),
    other: changed.filter(c => !mine(c)),
    ahead,
  };
}

const TRIAL = path.join(ROOT, ".admin", "publish");   // 不进仓库，用完就删
function clearTrial() {
  const link = path.join(TRIAL, "node_modules");
  if (fs.lstatSync(link, { throwIfNoEntry: false })) fs.unlinkSync(link);   // 先拆掉指向真 node_modules 的链接，再删文件夹
  fs.rmSync(TRIAL, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
const runBuild = () => new Promise(resolve => {
  const child = fork(path.join(ROOT, "scripts", "publish-build.mjs"), [TRIAL], {
    cwd: TRIAL, env: { ...process.env, KB_DIR: kbDir(ROOT) }, silent: true, windowsHide: true,
  });
  let out = null, log = "";
  child.stdout.resume();
  child.stderr.on("data", d => { log += d; });
  child.on("message", m => { out = m; });
  child.on("error", err => resolve({ error: err.message }));
  child.on("close", () => resolve(out || { error: log.trim() || "构建检查中途退出了" }));
});

// 把 HEAD 加上选中的文章放进临时文件夹，完整构建一遍。paths：选中的文章（status 里的 path）
//   返回 { error } 或 { warnings, publicKb, files, counts, snapshot }：files 是要提交的文件，snapshot 是要换上的知识库快照
export async function tryPublish(paths) {
  const s = await status();
  if (s.branch !== BRANCH) throw new Error(`当前在分支「${s.branch}」，发布只能在 ${BRANCH} 上进行`);
  const of = kind => s.publish.filter(c => c.kind === kind);
  const picked = paths.map(p => of("article").find(c => c.path === p) || p);
  const lost = picked.filter(c => typeof c === "string");
  if (lost.length) throw new Error(`这些文章现在没有改动了，请重新打开「发布」：${lost.join("、")}`);
  const pathsOf = list => list.flatMap(c => c.from ? [c.path, c.from] : [c.path]);
  const settings = of("setting");
  try {
    clearTrial();
    fs.mkdirSync(TRIAL, { recursive: true });
    const env = { GIT_INDEX_FILE: path.join(TRIAL, ".index") };   // 另用一份暂存区，不动真的
    await git(["read-tree", "HEAD"], { env });
    await git(["checkout-index", "-a", "-f", `--prefix=${toPosix(path.relative(ROOT, TRIAL))}/`], { env });
    for (const rel of pathsOf([...picked, ...settings])) {
      const from = path.join(ROOT, rel), to = path.join(TRIAL, rel);
      if (!fs.existsSync(from)) { fs.rmSync(to, { force: true }); continue; }
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
    fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(TRIAL, "node_modules"), "junction");
    const out = await runBuild();
    if (out.error) return out;

    // 图片：发布以后有文章、公开的条目在用的才带上；删掉的图片，等没有地方用了再从网站上删
    const texts = [...walkFiles(path.join(TRIAL, "content")), ...["templates", "scss", "js"].flatMap(d => walkFiles(path.join(TRIAL, "src", d)))];
    const used = imageRefs(texts.map(f => fs.readFileSync(f, "utf8")));
    const images = of("image").filter(c => fs.existsSync(path.join(ROOT, c.path)) === used.has(c.path.slice("src/".length).normalize("NFC")));
    // 快照：和已提交的一样就不用动（本地那份可能多出没选中的文章引用的条目）
    const file = path.join(TRIAL, SNAPSHOT), now = fs.existsSync(file) ? unix(fs.readFileSync(file, "utf8")) : null;
    const snapshot = now !== null && now !== unix(await headFile(SNAPSHOT)) ? now : null;
    return {
      ...out, snapshot,
      files: [...new Set([...pathsOf([...picked, ...settings, ...images]), ...(snapshot ? [SNAPSHOT] : [])])],
      counts: [[picked.length, "篇文章"], [images.length, "张图片"], [settings.length, "项设置"]].filter(([n]) => n).map(([n, what]) => `${n} ${what}`)
        .concat(snapshot ? ["知识库快照"] : []),
    };
  } finally {
    try { clearTrial(); } catch (err) { console.warn(`发布用的临时文件夹没删掉，下次发布时再删：${err.message}`); }
  }
}

// 提交 tryPublish 查过的那些文件，然后推送；没有要提交的、也没有要推送的，log 是空的
export async function publish({ message, files, counts, snapshot }) {
  const s = await status();
  const log = [];
  if (files.length) {
    if (snapshot) fs.writeFileSync(path.join(ROOT, SNAPSHOT), snapshot);
    await git(["add", "-A", "--", ...files]);
    // --only：只提交这些文件，即使暂存区里还有别的改动也不会带上
    await git(["commit", "--only", "-F", "-", "--", ...files], { input: message.trim() + "\n" });
    // 钩子写的 activity.json 已进了提交，但 --only 不更新暂存区里的那份，这里对齐，免得留下一条多余的改动
    await git(["reset", "-q", "--", "activity.json"]);
    log.push(`已提交：${counts.join("、")}`);
  } else if (!s.ahead.length) return { log, files };
  const out = await git(["push", REMOTE, BRANCH]).catch(err => {
    throw new Error(`提交已完成，但推送失败（下次发布会重新推送）：\n${err.message}`);
  });
  log.push("已推送到 GitHub，Cloudflare 正在构建，大约 1 分钟后上线");
  if (out.trim()) log.push(out.trim());
  return { log, files };
}
