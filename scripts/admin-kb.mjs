// ============================================================
// 写作后台：知识库的读写和 git（需求见 协作记录/需求/知识库与右侧栏需求.md 第 4 节）
//   条目在私有仓库 Knowledge（../Knowledge 或 KB_DIR）的 entries/<学科>/<id>.md；格式见 scripts/kb.mjs
//   读写条目文件、在 Knowledge 里运行 git 都只在这里（和 admin-store.mjs 管 Blog 一样），以后上线时换成 GitHub 接口
//   引用关系：扫描文章和条目源文件里的 [[…]]（公式、代码里的不算），用 kb.resolve 对应到条目
// ============================================================
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseFrontMatter, isDraft, loadTaxonomy, postIndex, findPost, problemRef } from "./build.mjs";
import { loadKnowledge, parseEntry, kbDir, snapshotFile, KB_KINDS, kbKey } from "./kb.mjs";
import { checkDelete, checkRev, revOf, fileRev } from "./file-guard.mjs";
import { problemNo } from "./problem.mjs";
import { namedBlocks } from "./blocks.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTENT = path.join(ROOT, "content");
const BRANCH = "main";
const REMOTE = "origin";
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FIELD_ORDER = ["title", "en", "aliases", "kind", "tags", "see", "links"];

const dir = () => kbDir(ROOT);
const entriesDir = () => path.join(dir(), "entries");
export const available = () => fs.existsSync(entriesDir());
const toPosix = p => p.split(path.sep).join("/");

function git(args, { input } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile("git", ["-c", "core.quotepath=false", ...args], { cwd: dir(), maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) reject(Object.assign(new Error((stderr || err.message).trim()), { stdout, stderr }));
        else resolve(stdout);
      });
    if (input !== undefined) child.stdin.end(input);
  });
}

// 条目路径：相对 Knowledge 仓库，只允许 entries/<学科>/<id>.md
function resolveEntry(rel) {
  const file = path.resolve(dir(), rel);
  if (!file.startsWith(entriesDir() + path.sep) || !file.endsWith(".md") || toPosix(path.relative(entriesDir(), file)).split("/").length !== 2) {
    throw new Error(`不允许的条目路径：${rel}`);
  }
  return file;
}

const list = value => String(value || "").split(/[,，、]/).map(s => s.trim()).filter(Boolean);

function serialize(data, body) {
  const keys = [...FIELD_ORDER, ...Object.keys(data).filter(k => !FIELD_ORDER.includes(k))];
  const lines = keys.filter(k => String(data[k] ?? "").trim()).map(k => `${k}: ${String(data[k]).replace(/\s*\n\s*/g, " ").trim()}`);
  const text = body.replace(/\r\n?/g, "\n").replace(/^\n+/, "");
  return `---\n${lines.join("\n")}\n---\n${text.endsWith("\n") || !text ? text : text + "\n"}`;
}

// ------------------------------------------------------------
// 源文件里的 [[…]]：公式、代码换成等长的空格（行号不变）后再找
// ------------------------------------------------------------
export function refsInSource(text) {
  const blank = s => s.replace(/[^\n]/g, " ");
  const clean = text.replace(/\r\n?/g, "\n")
    .replace(/^---\n[\s\S]*?\n---\n/, blank)
    .replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, blank)
    .replace(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]/g, blank)
    .replace(/`[^`\n]*`|\$[^$\n]*\$|\\\([\s\S]*?\\\)/g, blank);
  const out = [];
  for (const m of clean.matchAll(/\[\[([^[\]\n]+)\]\]/g)) {
    const inner = m[1].replace(/\\\|/g, "|");
    const bar = inner.indexOf("|");
    const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
    if (target) out.push({ target, line: clean.slice(0, m.index).split("\n").length - 1 });
  }
  return out;
}

const walk = d => !fs.existsSync(d) ? [] : fs.readdirSync(d, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".md") && !e.name.startsWith("_") ? [path.join(d, e.name)] : []);

// 全部文章（含草稿）和条目里的引用；只看知识库引用（不以 # 开头、不含 slug#id，也不是整篇文章、整道杂题，
//   也不是按名称引用文章里的定义、定理）
//   行号相对正文（去掉文件头和开头的空行），和后台编辑器里的一致，点「被引用」能跳到那一行
function allRefs(kb) {
  const refs = [], posts = postIndex();
  const isPost = r => kb.resolve(r.target).status === "missing" && (problemRef(r.target) || findPost(posts, r.target) || r.own || posts.names.has(kbKey(r.target)));
  for (const file of walk(CONTENT)) {
    const rel = toPosix(path.relative(ROOT, file));
    const text = fs.readFileSync(file, "utf8");
    let data = {}, body = text;
    try { ({ data, body } = parseFrontMatter(text, rel)); } catch { /* 写了一半：整个当正文 */ }
    const from = { type: "post", path: rel, title: data.title || (rel.startsWith("content/problems/") ? `杂题 ${problemNo(path.basename(rel, ".md"))}` : path.basename(rel, ".md")), draft: isDraft(data) };
    const own = new Set(namedBlocks(body).map(b => kbKey(b.name)));
    for (const r of refsInSource(body.replace(/^\n+/, ""))) if (!r.target.includes("#")) refs.push({ ...r, from, own: own.has(kbKey(r.target)) });
  }
  for (const e of kb.entries.values()) {
    const from = { type: "entry", path: `entries/${e.discipline}/${e.id}.md`, id: e.id, title: e.title };
    for (const r of refsInSource(e.body.replace(/^\n+/, ""))) if (!r.target.includes("#")) refs.push({ ...r, from });
  }
  for (const r of refs) {
    const hit = kb.resolve(r.target);
    r.id = hit.status === "ok" ? hit.id : null;
    r.status = hit.status;
  }
  return refs.filter(r => !isPost(r));
}

function snapshotIds() {
  try { return new Set(JSON.parse(fs.readFileSync(snapshotFile(ROOT), "utf8")).entries.map(e => e.id)); }
  catch { return new Set(); }
}

async function changedFiles() {
  try {
    const out = await git(["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
    const parts = out.split("\0").filter(Boolean);
    const files = [];
    for (let i = 0; i < parts.length; i++) {
      const code = parts[i].slice(0, 2), rel = parts[i].slice(3);
      const entry = { path: rel, code: code.trim() || code };
      if (code.includes("R") || code.includes("C")) entry.from = parts[++i];
      files.push(entry);
    }
    return files;
  } catch { return []; }
}

const load = () => loadKnowledge(ROOT, parseFrontMatter, []);

// ------------------------------------------------------------
// 对外接口
// ------------------------------------------------------------

// 条目列表 + 待补清单（文章里引用了、但没有条目的名称；有歧义的也列出来）
export async function listEntries() {
  if (!available()) return { available: false, dir: dir(), entries: [], missing: [], blocks: [], kinds: KB_KINDS };
  const kb = load();
  const refs = allRefs(kb);
  const changed = new Set((await changedFiles()).map(c => c.path));
  const pub = snapshotIds();
  const entries = [...kb.entries.values()].map(e => {
    const rel = `entries/${e.discipline}/${e.id}.md`;
    const mine = refs.filter(r => r.id === e.id && r.from.path !== rel);
    return {
      path: rel, id: e.id, discipline: e.discipline, title: e.title, en: e.en, aliases: e.aliases, kind: e.kind, tags: e.tags, links: e.links,
      posts: new Set(mine.filter(r => r.from.type === "post").map(r => r.from.path)).size,
      entries: new Set(mine.filter(r => r.from.type === "entry").map(r => r.from.path)).size,
      public: pub.has(e.id),
      changed: changed.has(rel),
    };
  }).sort((a, b) => a.title.localeCompare(b.title, "zh"));
  const missing = new Map();
  for (const r of refs) {
    if (r.id) continue;
    const key = r.target;
    if (!missing.has(key)) missing.set(key, { name: key, status: r.status, from: [] });
    const m = missing.get(key);
    if (!m.from.some(f => f.path === r.from.path)) m.from.push({ path: r.from.path, title: r.from.title, type: r.from.type, line: r.line });
  }
  // 文章中的定义、定理：只读，不用另写条目就能按名称引用；有同名条目的以条目为准，不列
  const blocks = [...postIndex().names.values()].flat().filter(b => kb.resolve(b.name).status === "missing")
    .sort((a, b) => a.name.localeCompare(b.name, "zh"));
  return { available: true, entries, blocks, missing: [...missing.values()].sort((a, b) => b.from.length - a.from.length || a.name.localeCompare(b.name, "zh")), kinds: KB_KINDS };
}

// 一个条目：文件头、正文、谁引用了它
export async function readEntry(rel) {
  const file = resolveEntry(rel);
  const text = fs.readFileSync(file, "utf8");
  let data = {}, body = text;
  try { ({ data, body } = parseFrontMatter(text, rel)); } catch { /* 文件头坏了：整个当正文 */ }
  const [, discipline, name] = toPosix(rel).split("/");
  const id = name.replace(/\.md$/, "");
  return { path: toPosix(rel), id, discipline, rev: revOf(text), data, body: body.replace(/^\n+/, ""), backlinks: backlinks(id), public: snapshotIds().has(id) };
}

//   names：还没保存的新条目按名称、别名去对没找到的引用（「新建条目」时能看到是哪篇文章要用它）
export function backlinks(id, names = []) {
  if (!available()) return [];
  const keys = new Set(names.filter(Boolean).map(kbKey));
  const seen = new Map();
  for (const r of allRefs(load())) {
    const mine = (id && r.id === id) || (!r.id && keys.has(kbKey(r.target)));
    if (!mine || (r.from.type === "entry" && r.from.id === id)) continue;
    if (!seen.has(r.from.path)) seen.set(r.from.path, { ...r.from, lines: [] });
    seen.get(r.from.path).lines.push(r.line);
  }
  return [...seen.values()].sort((a, b) => (a.type === b.type ? 0 : a.type === "post" ? -1 : 1) || a.title.localeCompare(b.title, "zh"));
}

// 把文章、条目里写成 [[旧 id]] / [[旧 id|文字]] 的引用和 see 里的旧 id 换成新 id；返回改了几个文件
function renameRefs(oldId, newId) {
  const ref = new RegExp(String.raw`\[\[\s*${oldId}\s*(\]\]|\\?\|)`, "g");
  let files = 0;
  for (const file of [...walk(CONTENT), ...walk(entriesDir())]) {
    const text = fs.readFileSync(file, "utf8");
    let next = text.replace(ref, `[[${newId}$1`);
    if (file.startsWith(entriesDir())) {
      next = next.replace(/^(see:[ \t]*)(.*)$/m, (_, head, value) => head + list(value).map(s => s === oldId ? newId : s).join(", "));
    }
    if (next !== text) { fs.writeFileSync(file, next); files++; }
  }
  return files;
}

// 新建、改 id、换学科前：硬盘上（任何学科里）已经有这个 id 的文件就报错，不盖掉它
//   写坏的条目 loadKnowledge 会跳过，列表里看不到，所以要看文件，不能只看读进来的条目
function assertFreeId(id, except) {
  for (const e of fs.readdirSync(entriesDir(), { withFileTypes: true })) {
    const rel = `${e.name}/${id}.md`, file = path.join(entriesDir(), rel);
    if (!e.isDirectory() || `entries/${rel}` === except || !fs.existsSync(file)) continue;
    let title;
    try { ({ title } = parseEntry(fs.readFileSync(file, "utf8"), rel, parseFrontMatter)); }
    catch (err) { throw new Error(`entries/${rel} 已经有了，只是写坏了、没有列出来。请换一个 id，或先改好那个文件（${err.message}）`); }
    throw new Error(`条目 id「${id}」已经有了（${title}，entries/${rel}）`);
  }
}

// 保存：新条目、改学科（挪文件夹）、改 id（同时改掉所有 [[旧 id]]）；rev、overwrite 见 file-guard.mjs
export async function saveEntry({ path: rel, id, discipline, data, body, rev, overwrite }) {
  if (!available()) throw new Error(`找不到知识库仓库：${dir()}`);
  if (!ID.test(id || "")) throw new Error("条目 id 只能用小写英文、数字和连字符，例如 gauss-sum");
  if (!Object.hasOwn(loadTaxonomy().disciplines, discipline)) throw new Error(`没有这个学科：${discipline || "（未选）"}`);
  if (!String(data.title || "").trim()) throw new Error("条目要有名称");
  if (!KB_KINDS[data.kind]) throw new Error("请选条目类型");
  const target = `entries/${discipline}/${id}.md`;
  const from = rel ? toPosix(rel) : null, old = rel ? readEntryId(rel) : null;
  if (target !== from) assertFreeId(id, from);
  const clean = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v ?? "").trim()]));
  resolveEntry(target);
  const source = serialize(clean, body);
  if (rel) {
    const conflict = checkRev(resolveEntry(rel), rev, source, overwrite);
    if (conflict) return conflict;
  }
  fs.mkdirSync(path.dirname(path.join(dir(), target)), { recursive: true });
  fs.writeFileSync(path.join(dir(), target), source);
  let rewritten = 0;
  if (rel && from !== target) {
    fs.rmSync(resolveEntry(rel), { force: true });
    const folder = path.dirname(resolveEntry(rel));
    if (fs.existsSync(folder) && !fs.readdirSync(folder).length) fs.rmdirSync(folder);
    if (old && old !== id) rewritten = renameRefs(old, id);
  }
  return { path: target, id, rewritten, rev: fileRev(path.join(dir(), target)) };
}
const readEntryId = rel => path.posix.basename(toPosix(rel), ".md");

// 删除：被引用的条目不能删，先列出引用它的地方；在页面打开以后被别处改过也不删，返回 { conflict }
export async function deleteEntry({ path: rel, rev }) {
  const file = resolveEntry(rel);
  if (!fs.existsSync(file)) throw new Error("条目不存在");
  const uses = backlinks(readEntryId(rel));
  if (uses.length) throw new Error(`还有 ${uses.length} 处引用了这个条目，先改掉这些引用：${uses.map(u => u.title).join("、")}`);
  const conflict = checkDelete(file, rev);
  if (conflict) return conflict;
  fs.rmSync(file);
  return { path: rel };
}

// Knowledge 仓库的改动；publicChanged：改动的条目里已经公开（在快照里）的有几个
export async function status() {
  if (!available()) return { available: false, changed: [], ahead: [], publicChanged: 0 };
  const changed = await changedFiles();
  let ahead = [];
  try { ahead = (await git(["log", "--format=%s", `${REMOTE}/${BRANCH}..HEAD`])).split("\n").filter(Boolean); }
  catch { ahead = (await git(["log", "--format=%s"]).catch(() => "")).split("\n").filter(Boolean); }   // 还没推送过
  const pub = snapshotIds();
  const publicChanged = changed.filter(c => /^entries\/[^/]+\/[^/]+\.md$/.test(c.path) && pub.has(readEntryId(c.path))).length;
  return { available: true, changed, ahead, publicChanged };
}

// 同步：提交 Knowledge 里的全部改动并推送到私有远端（只是备份，不影响网站）
export async function sync({ message }) {
  const s = await status();
  if (!s.available) throw new Error(`找不到知识库仓库：${dir()}`);
  const log = [];
  if (s.changed.length) {
    await git(["add", "-A"]);
    await git(["commit", "-F", "-"], { input: (message || "知识库：更新条目").trim() + "\n" });
    log.push(`知识库：已提交 ${s.changed.length} 个文件`);
  } else if (!s.ahead.length) {
    return { log: ["知识库没有改动"], files: [] };
  }
  await git(["push", "-u", REMOTE, BRANCH]).catch(err => {
    throw new Error(`知识库已提交，但推送失败（下次会重新推送）：\n${err.message}`);
  });
  log.push("知识库：已推送到私有仓库");
  return { log, files: s.changed };
}
