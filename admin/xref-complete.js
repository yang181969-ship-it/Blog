// ============================================================
// 引用的补全：能引用什么、和打的字对不对得上（只算，不碰编辑器；测试 xref-complete.test.mjs，跟着 npm run test:kb 跑）
//   两个入口：[[…  列出全部；【…】  当普通括号用，里面的字对上了已有的内容才弹出来，选中后整个换成 [[…]]
//   能引用：知识库条目、整篇文章、整道杂题、本文的块和章节、别的文章的块
//   没写 {#id} 的块也列出来：选中时顺便给它补一个（make），编号以后变了引用也不会错
// ============================================================
import { blocksIn, newBlockId, blockIdInsert, isNamed, nameKey, hasNames } from "../scripts/blocks.mjs";

// 查找时不分大小写、全角半角，不管空格
export const norm = s => String(s || "").normalize("NFKC").toLowerCase().replace(/[\s·《》]+/g, "");

// 没编号的证明、没写名称的结论说不清是哪一个，没写 id 就不列
const listable = b => b.id || (b.type !== "proof" && (b.type !== "result" || b.name));
const blockLabel = b => b.name && b.name !== b.label ? `${b.label} · ${b.name}` : b.label;

// targets：api/xref-targets 的 { entries, posts }；here：{ slug 这一篇的, body 正文, headings }
// 返回 [{ label, detail, type, keys 用来匹配的, insert [[ ]] 里写的, boost, make? }]
export function refItems({ entries = [], posts = [] }, here, disciplines = {}) {
  const out = [];
  for (const e of entries) {
    const names = [...e.aliases, e.en, e.id].filter(a => a && a !== e.title);
    out.push({ label: e.title, detail: `${e.kind} · ${disciplines[e.discipline] || e.discipline}`, type: "class", keys: [e.title], insert: e.title, boost: 3, group: e.id });
    for (const a of names) out.push({ label: a, detail: `→ ${e.title}`, type: "text", keys: [a], insert: a, boost: 0, group: e.id });
  }
  const blocks = blocksIn(here.body || "");
  for (const b of blocks.filter(listable)) {
    const id = b.id || newBlockId(blocks, b);
    out.push({
      label: blockLabel(b), detail: "本文", type: "keyword", keys: [b.label, b.name, b.id && "#" + b.id, b.id], insert: "#" + id, boost: 2,
      make: b.id ? null : { here: blockIdInsert(b, id) },
    });
  }
  for (const h of here.headings || []) {
    out.push({ label: h.label, detail: "本文 · 章节", type: "keyword", keys: [h.label, "#" + h.id], insert: "#" + h.id, boost: 1 });
  }
  // 别的文章里的定义：名称没有重复时直接写 [[名称]]，正文里显示的就是名称；引理、定理仍写 slug#id，显示「定理 1」
  const count = new Map();
  const add = name => count.set(nameKey(name), (count.get(nameKey(name)) || 0) + 1);
  for (const e of entries) new Set([e.title, e.en, e.id, ...e.aliases].filter(Boolean).map(nameKey)).forEach(add);
  for (const b of [...blocks, ...posts.filter(p => p.slug !== here.slug && hasNames(p.path)).flatMap(p => p.blocks)]) if (isNamed(b)) add(b.name);
  const byName = (p, b) => hasNames(p.path) && b.type === "definition" && isNamed(b) && count.get(nameKey(b.name)) === 1;
  for (const p of posts) {
    if (p.slug === here.slug) continue;
    const problem = p.kind === "problem", name = problem ? `杂题 ${p.number}` : p.title || p.slug;
    const about = problem ? p.title || p.lead : "文章";
    // 文章写上标题：源文件里看得懂，摘要、搜索里也是标题；标题里有 | 或方括号时只写 slug
    out.push({
      label: problem && about ? `${name} · ${about}` : name, detail: problem ? "杂题" : about, type: "namespace",
      keys: [name, about !== "文章" && about, p.slug], insert: problem ? name : /[|[\]]/.test(name) ? p.slug : `${p.slug}|《${name}》`, boost: 2,
    });
    for (const b of p.blocks.filter(listable)) {
      const id = b.id || b.newId;
      out.push({
        label: blockLabel(b), detail: problem ? name : `《${name}》`, type: "variable",
        keys: [b.name, b.label, `${name}${b.label}`, `${p.slug}#${id}`, b.id], insert: byName(p, b) ? b.name : `${p.slug}#${id}`, boost: -1,
        make: b.id || byName(p, b) ? null : { path: p.path, type: b.type, n: b.n, name: b.name },
      });
    }
  }
  return out;
}

// 0 完全一样，1 开头对上，2 中间有，3 字母按顺序都有（只给 [[ 用）；对不上是 -1
function rank(key, q, loose) {
  if (key === q) return 0;
  if (key.startsWith(q)) return 1;
  if (key.includes(q)) return 2;
  if (!loose || q.length < 2 || !/^[\x21-\x7e]+$/.test(q)) return -1;
  let i = 0;
  for (const c of key) if (c === q[i]) i++;
  return i === q.length ? 3 : -1;
}

// strict：【…】里用。没打字不弹；只打了一个字时要从开头对上；同一个条目只留最像的一行
export function matchRefs(items, text, { strict = false } = {}) {
  const q = norm(text);
  if (!q) return strict ? [] : [...items].sort((a, b) => b.boost - a.boost);
  const hits = [];
  items.forEach((item, at) => {
    let best = -1;
    for (const k of item.keys) {
      const r = k ? rank(norm(k), q, !strict) : -1;
      if (r >= 0 && (best < 0 || r < best)) best = r;
    }
    if (best >= 0 && !(strict && q.length === 1 && best > 1)) hits.push({ item, best, at });
  });
  hits.sort((a, b) => a.best - b.best || b.item.boost - a.item.boost || a.at - b.at);
  const seen = new Set();
  return hits.map(h => h.item).filter(i => !strict || !i.group || (!seen.has(i.group) && seen.add(i.group)));
}
