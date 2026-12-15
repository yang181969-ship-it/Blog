// ============================================================
// 知识库：自己写的数学词典（需求见 协作记录/需求/知识库与右侧栏需求.md 第 3 节）
//
//   条目在单独的私有仓库 Knowledge 里：Knowledge/entries/<学科>/<id>.md，一个条目一个文件
//   本机通过 KB_DIR 找到它（默认和 Blog 并排的 ../Knowledge）
//   Blog 仓库是公开的，只放快照 content/_kb.json：已发布文章引用的条目 + 这些条目正文里 [[…]] 链到的条目
//     本机有 Knowledge 时，构建读条目原文并自动更新快照；Cloudflare 上没有 Knowledge，构建读快照
//   条目文件头：title、kind 必填；en、aliases、tags、see、links 可选（逗号分隔）
//   正文和文章一样是 Markdown + 公式 + 语义块；::: proof 在侧栏里默认折叠
// ============================================================
import fs from "node:fs";
import path from "node:path";

export const KB_KINDS = { definition: "定义", theorem: "定理", formula: "公式", notation: "记号" };

export const kbDir = root => process.env.KB_DIR ? path.resolve(process.env.KB_DIR) : path.resolve(root, "..", "Knowledge");
export const snapshotFile = root => path.join(root, "content", "_kb.json");

const list = value => [...new Set(String(value || "").split(/[,，、]/).map(s => s.trim()).filter(Boolean))];
// 查名称时不分大小写、不管空格：「Gauss 和」「gauss和」是同一个
export const kbKey = name => String(name).normalize("NFKC").toLowerCase().replace(/\s+/g, "");

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// 读一个条目文件 → { id, discipline, title, en, aliases, kind, tags, see, links, body }
export function parseEntry(source, rel, parseFrontMatter) {
  const where = `Knowledge/entries/${rel}`;
  const { data, body } = parseFrontMatter(source, where);
  const parts = rel.split("/");
  const id = path.posix.basename(rel, ".md");
  if (parts.length !== 2) throw new Error(`${where}：条目要放在 entries/<学科>/ 下，只有一层文件夹`);
  if (!ID.test(id)) throw new Error(`${where}：文件名（条目 id）只能用小写英文、数字和连字符，例如 gauss-sum.md`);
  if (!data.title) throw new Error(`${where}：文件头缺少 title`);
  const kind = (data.kind || "").replace(/\s+#.*$/, "");
  if (!KB_KINDS[kind]) throw new Error(`${where}：kind 要是 ${Object.entries(KB_KINDS).map(([k, v]) => `${k}（${v}）`).join("、")} 之一`);
  return {
    id, discipline: parts[0], title: data.title, en: data.en || "", kind,
    aliases: list(data.aliases), tags: list(data.tags), see: list(data.see), links: list(data.links),
    body: body.replace(/\s+$/, "") + "\n",
  };
}

// 读知识库：有 Knowledge 仓库读原文（live），否则读快照（snapshot），都没有就是空的
//   写坏的条目跳过并记进 warnings，不让整个构建失败（引用它的地方显示「条目整理中」）
export function loadKnowledge(root, parseFrontMatter, warnings = []) {
  const dir = path.join(kbDir(root), "entries");
  const entries = new Map();
  let source = "none", titles = {};
  if (fs.existsSync(dir)) {
    source = "live";
    for (const discipline of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!discipline.isDirectory()) continue;
      for (const file of fs.readdirSync(path.join(dir, discipline.name))) {
        if (!file.endsWith(".md") || file.startsWith("_")) continue;
        const rel = `${discipline.name}/${file}`;
        let entry;
        try { entry = parseEntry(fs.readFileSync(path.join(dir, rel), "utf8"), rel, parseFrontMatter); }
        catch (err) { warnings.push(err.message); continue; }
        if (entries.has(entry.id)) { warnings.push(`Knowledge/entries/${rel}：条目 id「${entry.id}」重复（另一个在 ${entries.get(entry.id).discipline}/），这一个没有读入`); continue; }
        entries.set(entry.id, entry);
      }
    }
  } else if (fs.existsSync(snapshotFile(root))) {
    source = "snapshot";
    const snap = JSON.parse(fs.readFileSync(snapshotFile(root), "utf8"));
    for (const e of snap.entries || []) entries.set(e.id, e);
    titles = snap.titles || {};
  }

  // 名称索引：id、名称、英文名、别名 → 条目 id（可能有多个：歧义）
  const index = new Map();
  const add = (name, id) => {
    const key = kbKey(name);
    if (!key) return;
    if (!index.has(key)) index.set(key, new Set());
    index.get(key).add(id);
  };
  for (const e of entries.values()) [e.id, e.title, e.en, ...e.aliases].forEach(n => add(n, e.id));

  return {
    source, entries,
    // 快照里不带没公开的条目，「相关」里要显示它们的名称（灰色、不能点）
    titleOf: id => entries.get(id)?.title || titles[id] || id,
    resolve(name) {
      const ids = index.get(kbKey(name));
      if (!ids) return { status: "missing" };
      if (ids.size > 1) return { status: "ambiguous", ids: [...ids].sort() };
      return { status: "ok", id: [...ids][0] };
    },
  };
}

// 快照：只写给定的条目，按 id 排序；内容没变就不写（不产生无意义的改动）
export function writeSnapshot(root, kb, ids) {
  const keep = [...ids].sort().map(id => kb.entries.get(id)).filter(Boolean);
  const titles = {};
  for (const e of keep) for (const id of e.see) if (!ids.has(id)) titles[id] = kb.titleOf(id);
  const json = JSON.stringify({
    _说明: "自动生成，不要手改：本机构建时从 Knowledge 仓库生成，只含已发布文章引用到的条目（见 scripts/kb.mjs）",
    entries: keep.map(({ id, discipline, title, en, aliases, kind, tags, see, links, body }) => ({ id, discipline, title, en, aliases, kind, tags, see, links, body })),
    titles: Object.fromEntries(Object.entries(titles).sort(([a], [b]) => a.localeCompare(b))),
  }, null, 2) + "\n";
  const file = snapshotFile(root);
  const old = fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n") : "";
  if (old === json) return false;
  if (!keep.length && !old) return false;
  fs.writeFileSync(file, json);
  return true;
}

// 从一组起点沿着 edges 走到底（广度优先），返回走到的全部节点
export function closure(starts, edges) {
  const seen = new Set();
  const queue = [...starts];
  while (queue.length) {
    const node = queue.shift();
    if (seen.has(node)) continue;
    seen.add(node);
    for (const next of edges(node) || []) if (!seen.has(next)) queue.push(next);
  }
  return seen;
}
