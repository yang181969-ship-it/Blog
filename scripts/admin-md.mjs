// ============================================================
// 导出 Markdown（写作后台的「导出」，admin.mjs 调用）
//   原文    就是文章文件（store.sourceOf），这里不管
//   通用版  给 Typora、Obsidian 这类软件看：本站自己的写法换成标准 Markdown
//     ::: theorem     → 引用块，第一行「定理 1（名称）」；证明结尾 □
//     ```figure       → 图片（浏览器截图，admin-pdf.mjs 的 shootPage）；作图动画一步一张，说明写在图下面
//     [[引用]]        → 文字；整篇文章、别的文章的块 → 指向网站的链接
//     [文字]{red}     → 文字
//     \(…\) \[…\]     → $…$ $$…$$；行间公式前后空一行
//     一段里的换行    → 行尾两个空格（网站上换行就是换行，别的软件不一定）
//     文件头          → 标题和一行说明
//   哪里是代码、公式、语义块，编号是多少，都用 build.mjs 的解析结果（tokens），不另写一套
// ============================================================

import zlib from "node:zlib";
import { SITE, findMathEnd } from "./build.mjs";
import { BLOCK_TYPES } from "./blocks.mjs";
import { styleAt } from "./text-style.mjs";
import { halfWidthTex } from "./tex-chars.mjs";
import { evaluate } from "./figure.mjs";

// 一次导出要收集的东西：插图、用到的图片、引用过的条目
export const collector = ({ steps = false } = {}) => ({ steps, figures: [], assets: new Map(), entries: new Set() });

// Markdown 正文 → 通用版。md 是 createMarkdown() 的结果
export function portable(body, { md, kb = null, ext = null, out }) {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const tokens = md.parse(lines.join("\n"), { headings: [], warnings: [], errors: [], blocks: [], kb });
  const refs = new Map();
  for (const t of tokens) for (const c of t.children || []) if (c.type === "xref") refs.set(c.meta.raw.replace(/\\\|/g, "|"), c.meta);
  const inline = (text, breaks = false) => rewriteInline(text, { refs, ext, out, breaks });

  const made = lines.map(line => [line]);         // 每一行换成哪几行
  const prefix = lines.map(() => ""), block = lines.map(() => -1);   // 引用块的行首；属于哪个引用块（开头的行号）
  const gapBefore = new Set(), gapAfter = new Set();   // 这一行前面、后面要空一行
  const put = (from, to, list) => { for (let i = from; i < to; i++) made[i] = []; made[from] = list; };

  let figure = null;   // 正在 ::: figure 里
  for (const t of tokens) {
    if (!t.map) continue;
    const [from, to] = t.map;
    if (t.type === "inline") {
      put(from, to, inline(lines.slice(from, to).join("\n"), true).split("\n"));
    } else if (t.type === "table_open") {
      for (let i = from; i < to; i++) made[i] = [inline(lines[i])];
    } else if (t.type === "math_block") {
      let tex = halfWidthTex(lines.slice(from, to).join("\n"));
      if (/\$\$|\\\[/.exec(tex)[0] === "\\[") {
        const end = tex.lastIndexOf("\\]");
        tex = (tex.slice(0, end) + "$$" + tex.slice(end + 2)).replace("\\[", () => "$$");
      }
      put(from, to, tex.split("\n"));
      gapBefore.add(from); gapAfter.add(to - 1);
    } else if (t.type === "fence" && t.info.trim().split(/\s+/)[0] === "figure") {
      const pad = /^\s*/.exec(lines[from])[0];
      put(from, to, figureLines(t.content, figure?.label || "", inline).map(l => l && pad + l));
      gapBefore.add(from); gapAfter.add(to - 1);
    } else if (t.type === "semantic_open") {
      const { type, name, label, closed, qed } = t.meta;
      const pad = /^\s*/.exec(lines[from])[0], def = BLOCK_TYPES[type], title = inline(name);
      figure = type === "figure" ? { label } : null;
      const head = figure ? `**${label}**${title && ` · ${title}`}`
        : def?.headless ? title && `**${title}**`
        : def?.aside ? `**${def.label}**${title && `：${title}`}`
        : `**${label}**${title && `（${title}）`}`;
      made[from] = head ? [pad + head, ""] : [];
      const last = closed ? to - 1 : to;
      if (closed) made[last] = [];
      if (qed) made[closed ? last : last - 1].push("", pad + "□");
      if (!figure) for (let i = from; i < to; i++) { prefix[i] = pad + "> "; block[i] = from; }
      gapBefore.add(from); gapAfter.add(to - 1);
    }
  }

  const result = [];
  let pending = false, quoted = -1;   // quoted：上一行在哪个引用块里
  const push = (line, pre, id) => {
    const bare = pre && line.startsWith(pre.slice(0, -2)) ? line.slice(pre.length - 2) : line;
    result.push(bare.trim() || !pre ? pre + bare : pre.trimEnd());
    quoted = id;
  };
  const blank = () => !result.length || !result.at(-1).replace(/^\s*>/, "").trim();
  lines.forEach((_, i) => {
    if (gapBefore.has(i)) pending = true;
    for (const line of made[i]) {
      if (line.trim() === "" && blank() && prefix[i]) continue;   // 引用块里不留多余的空行
      if (quoted >= 0 && block[i] !== quoted) {   // 引用块结束：空行不能带 >，否则和后面的块连成一个
        if (result.at(-1).trim() === ">") result.pop();
        result.push("");
        quoted = -1;
        if (!line.trim()) continue;
      } else if (pending && line.trim() && !blank()) push("", block[i] === quoted ? prefix[i] : "", quoted);
      if (line.trim()) pending = false;
      push(line, prefix[i], block[i]);
    }
    if (gapAfter.has(i)) pending = true;
  });
  return result.join("\n").replace(/\s+$/, "") + "\n";

  function figureLines(src, label, text) {
    const n = out.figures.length + 1;
    let captions = [];
    try { captions = evaluate(src).captions; }
    catch { out.figures.push({ n, src, shots: [] }); return ["（这张插图的代码有误，没有导出）"]; }
    const alt = label || `插图 ${n}`;
    const shots = out.steps && captions.length ? captions.map((_, i) => `${n}-${i + 1}`) : [String(n)];
    out.figures.push({ n, src, shots });
    if (shots.length === 1 && !(out.steps && captions.length)) return [`![${alt}](${shotPath(shots[0])})`];
    return shots.flatMap((s, i) => [...(i ? [""] : []), `![${alt} 第 ${i + 1} 步](${shotPath(s)})`, "", `第 ${i + 1} 步：${text(captions[i])}`]);
  }
}
export const shotPath = shot => `images/fig-${shot}.png`;

// 一段文字里的本站写法。代码和公式里的不动（公式只统一成 $）
function rewriteInline(src, { refs, ext, out, breaks }) {
  const parts = [], open = [];   // open：还没配对的 [ 在 parts 里的位置
  for (let i = 0; i < src.length;) {
    const ch = src[i];
    const math = [["$$", "$$", "$$"], ["$", "$", "$"], ["\\(", "\\)", "$"], ["\\[", "\\]", "$$"]].find(([left]) => src.startsWith(left, i));
    if (math) {
      const [left, right, mark] = math, end = findMathEnd(src, right, i + left.length, src.length);
      if (end >= 0) {
        parts.push(mark + halfWidthTex(src.slice(i + left.length, end)).trim() + mark);
        i = end + right.length;
        continue;
      }
    }
    if (ch === "\\") { parts.push(src.slice(i, i + 2)); i += 2; continue; }
    if (ch === "`") {
      const run = /^`+/.exec(src.slice(i))[0];
      const close = [...src.slice(i + run.length).matchAll(/`+/g)].find(m => m[0].length === run.length);
      const end = close ? i + run.length + close.index + run.length : i + run.length;
      parts.push(src.slice(i, end));
      i = end;
      continue;
    }
    const ref = ch === "[" && /^\[\[((?:[^[\]\n])+)\]\]/.exec(src.slice(i));
    if (ref) { parts.push(refText(ref[1].replace(/\\\|/g, "|"))); i += ref[0].length; continue; }
    if (ch === "[") { open.push(parts.length); parts.push(ch); i++; continue; }
    if (ch === "]") {
      const at = open.pop(), style = at === undefined ? null : styleAt(src, i + 1);
      if (style) { parts[at] = ""; i += 1 + style.length; continue; }
      const link = at !== undefined && /^\]\((<[^>\n]*>|[^\s()]*)/.exec(src.slice(i));
      if (link) { parts.push("](" + target(link[1].replace(/^<|>$/g, ""))); i += link[0].length; continue; }
    }
    if (ch === "\n" && breaks && !/(?: {2}|\\)$/.test(src.slice(0, i))) { parts.push("  \n"); i++; continue; }
    parts.push(ch);
    i++;
  }
  return parts.join("");

  function refText(raw) {
    const m = refs.get(raw), bar = raw.indexOf("|");
    if (!m) return bar < 0 ? raw.replace(/^#/, "") : raw.slice(bar + 1);
    if (m.kind === "kb") out.entries.add(m.id);
    if (m.kind === "post") return `[${m.display}](${SITE.url}${m.url})`;
    if (m.kind === "ext") {
      const hit = ext?.get(`${m.slug}#${m.id}`);
      return hit ? `[${m.text || `《${hit.title}》${hit.label}`}](${SITE.url}${hit.url}#${encodeURIComponent(m.id)})` : m.text || `${m.slug}#${m.id}`;
    }
    return rewriteInline(m.display, { refs: new Map(), ext, out, breaks: false });
  }
  // 网站自己的图片放进 images/，其余站内链接补全域名
  function target(url) {
    if (!/^\/(?!\/)/.test(url)) return url;
    if (!url.startsWith("/assets/")) return SITE.url + url;
    let name = out.assets.get(url);
    if (!name) {
      const base = url.split("/").pop().split(/[?#]/)[0], used = new Set(out.assets.values());
      name = base;
      for (let k = 2; used.has(name); k++) name = base.replace(/(\.\w+)?$/, `-${k}$1`);
      out.assets.set(url, name);
    }
    return `images/${name}`;
  }
}

// 整篇：标题 + 一行说明 + 正文 + 附录（引用过的条目，条目里再引用的不往下找）
export function portableDoc(post, body, { md, kb, ext, out, appendix = false }) {
  const dot = d => d.replace(/-/g, ".");
  const inline = s => portable(s, { md, kb, ext, out: collector() }).trim();
  const isProblem = post.kind === "problem";
  const title = isProblem ? `杂题 ${post.number}${post.name ? ` ${post.name}` : ""}` : post.title;
  const info = [
    SITE.name,
    isProblem ? post.statusName : [post.disciplineName, post.typeName].filter(Boolean).join(" · "),
    dot(post.date) + (post.updated ? `（修订于 ${dot(post.updated)}）` : ""),
    post.difficulty ? `难度 ${"★".repeat(post.difficulty)}${"☆".repeat(5 - post.difficulty)}` : "",
    /^\d+$/.test(post.time) ? `${post.time} 分钟` : post.time,
    post.source ? `来源：${post.source}${post.sourceVerified ? "" : "（待核实）"}` : "",
    post.tags.length ? `标签：${post.tags.join("、")}` : "",
  ].filter(Boolean).join(" · ");
  let text = `# ${inline(title)}\n\n${inline(info)}\n\n${portable(body, { md, kb, ext, out })}`;
  const ids = appendix ? [...out.entries].filter(id => kb?.entries.has(id)) : [];
  if (ids.length) {
    text += "\n---\n\n## 附录：文中引用的条目\n" + ids.map(id => {
      const e = kb.entries.get(id);
      return `\n### ${e.title}${e.en ? `（${e.en}）` : ""}\n\n${portable(e.body, { md, kb, ext, out })}`;
    }).join("");
  }
  return text;
}

// 最小的 zip：[{ name, data }]。文件名是 UTF-8（标志位 11）；PNG 已经压过，压了不变小就原样存
export function zip(files, now = new Date()) {
  const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1;
  const date = Math.max(0, now.getFullYear() - 1980) << 9 | now.getMonth() + 1 << 5 | now.getDate();
  const locals = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8"), raw = Buffer.from(f.data), packed = zlib.deflateRawSync(raw);
    const deflated = packed.length < raw.length, data = deflated ? packed : raw;
    const head = Buffer.alloc(26);   // 本地文件头和目录里相同的一段（从「需要的版本」起）
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(0x0800, 2);
    head.writeUInt16LE(deflated ? 8 : 0, 4);
    head.writeUInt16LE(time, 6);
    head.writeUInt16LE(date, 8);
    head.writeUInt32LE(zlib.crc32(raw), 10);
    head.writeUInt32LE(data.length, 14);
    head.writeUInt32LE(raw.length, 18);
    head.writeUInt16LE(name.length, 22);
    locals.push(Buffer.from("PK\x03\x04", "latin1"), head, name, data);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), head, tail, name);
    offset += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}
