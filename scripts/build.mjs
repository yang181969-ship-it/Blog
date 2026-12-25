// ============================================================
// 博客构建脚本：content/ + src/ → dist/
//
//   npm run build   完整构建一次（Cloudflare 也运行这一条）
//   npm run dev     本地预览：构建 + 本地服务器 + 改文件自动刷新（scripts/dev.mjs）
//   npm run admin   写作后台（scripts/admin.mjs）：复用这里导出的 parsePost / postPage 做实时预览
//
// 做的事情，按顺序：
//   1. 清空 dist/，复制静态文件和图片；生成两张纸纹小图（PNG）
//   2. 复制 KaTeX 的样式与字体；编译 SCSS，复制 JS；按文件内容算出版本号（?v=）
//   3. 读取 content/notes/<学科>/*.md（博客）、content/problems/*.md（杂题）：文件头 + Markdown 正文
//   4. Markdown → HTML，公式在这一步由 KaTeX 渲染好，目录也在这一步生成
//   5. 套进 src/templates/ 里手写的模板：每篇文章一个页面；文章索引按筛选状态输出多份
//        /  /notes/  /archive/  全部博客    /category/<学科>/  某学科    /problems/  杂题
//        （类型、标签、排序是地址参数 ?type= ?tags= ?sort=，由 app.js 在页内筛选）
//   6. 网页字体：按首页与正文分组裁剪汉字，保留标点和缺字切片
//   7. 给机器读的文件：
//        search-index.json  站内搜索
//        meta.json          给主站 yang181969.com 的统计页：文章数、字数
//        activity.json      给主站的统计页：每天更新了几次（原样复制仓库里的 activity.json）
//        redirects.json     旧站地址 → 新地址，给主站做旧链接跳转
//        feed.xml           RSS 订阅
//        sitemap.xml        给搜索引擎
// ============================================================

import fs from "node:fs";
import path from "node:path";
import { paperTexture } from "./paper.mjs";
import { buildFonts } from "./fonts.mjs";
export { fontFaces } from "./fonts.mjs";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import MarkdownIt from "markdown-it";
import katex from "katex";
import * as sass from "sass";
import { transform } from "esbuild";
import { loadKnowledge, writeSnapshot, closure, KB_KINDS, kbKey } from "./kb.mjs";
import { linkLabel } from "./link-label.mjs";
import { BLOCK_TYPES, PROOF_STATUS, BLOCK_OPEN, BLOCK_CLOSE, parseBlockInfo, isNamed, namedBlocks, hasNames } from "./blocks.mjs";
import { TEXT_COLORS, styleAt, styleClass } from "./text-style.mjs";
import { renderFigure } from "./figure.mjs";
import { gluePunct, noBreakMath } from "./no-break.mjs";
import { halfWidthTex } from "./tex-chars.mjs";
import { countHtml } from "./word-count.mjs";
import { texToHtml, withoutMathml } from "./tex-html.mjs";
import { lineText, searchBlocks, withoutLinks } from "./search-text.mjs";
import { isDay } from "./dates.mjs";
import { listSource, leadOf, leadText, problemNo, splitStatement } from "./problem.mjs";
import { parseRevisions } from "./revisions.mjs";
import { musicChanges, PLAYLIST } from "./music.mjs";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const CONTENT = path.join(ROOT, "content");
const SRC = path.join(ROOT, "src");

// 版本号由 git 钩子维护（见 scripts/version.mjs），这里只读
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8"));

export const SITE = {
  name: "Ethan Xu",
  title: "Notes & Essays",
  description: "关于数学、科学与思想的记录。",
  url: "https://blog.yang181969.com",
  hub: "https://yang181969.com",
  version: VERSION.version,
  updated: VERSION.date,
};

// ============================================================
// 小工具
// ============================================================
const escapeHtml = s => String(s ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const hash = content => crypto.createHash("sha256").update(content).digest("hex").slice(0, 8);

function write(rel, content) {
  const file = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function walk(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full, ext);
    return entry.name.endsWith(ext) ? [full] : [];
  });
}

const toPosix = p => p.split(path.sep).join("/");
const formatDate = d => d.replace(/-/g, ".");

// ============================================================
// 文件头：两行 --- 之间的 key: value
// 只支持本站用到的写法：字符串、日期、逗号分隔的 tags；不需要完整的 YAML 解析器
// ============================================================
export function parseFrontMatter(source, file) {
  const text = source.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const match = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) throw new Error(`${file}：缺少文件头（开头两行 --- 之间的 title / slug / date）`);
  const data = {};
  let last = "";
  for (const line of match[1].split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    // 「  - 一项」接在没写值的字段下面（修订记录 revisions）：各项用换行连起来
    const item = last && /^\s+-\s+(.*)$/.exec(line);
    if (item) { data[last] += (data[last] ? "\n" : "") + item[1].trim(); continue; }
    const m = line.match(/^([\w-]+):\s*(.*)$/);
    if (!m) throw new Error(`${file}：文件头这一行看不懂：「${line}」`);
    data[m[1]] = m[2].trim().replace(/^(["'])(.*)\1$/, "$2");
    last = data[m[1]] ? "" : m[1];
  }
  return { data, body: text.slice(match[0].length) };
}

// ============================================================
// Markdown：markdown-it + 公式规则（与旧站 js/notes.js 的规则一致，旧笔记写法完全兼容）
//   行内  $...$  \(...\)        块级  $$...$$  \[...\]
//   公式内部的 * _ \ 不会被 Markdown 处理；代码里的 $ 不受影响
// ============================================================
const MATH_INLINE = [["$$", "$$", true], ["$", "$", false], ["\\(", "\\)", false], ["\\[", "\\]", true]];
const MATH_BLOCK = [["$$", "$$"], ["\\[", "\\]"]];

// 与 KaTeX auto-render 相同的算法：花括号配平 + 反斜杠转义
export function findMathEnd(src, delimiter, start, max) {
  let braceLevel = 0;
  for (let i = start; i < max; i++) {
    const ch = src[i];
    if (braceLevel <= 0 && i + delimiter.length <= max && src.startsWith(delimiter, i)) return i;
    if (ch === "\\") i++;
    else if (ch === "{") braceLevel++;
    else if (ch === "}") braceLevel--;
  }
  return -1;
}

// line：公式在正文里的行号（从 0 数），给后台的报错列表定位用；不影响输出
// 公式里的颜色名换成网站自己的颜色（和作图、正文同一套，深色模式跟着换）
const TEX_COLOR = new RegExp(`(style="(?:[^"]*;)?)color:(${TEXT_COLORS.join("|")})(?=[;"])`, "g");
function renderTex(source, displayMode, env, line) {
  const tex = halfWidthTex(source);   // 漏改的全角括号、标点不影响渲染（后台照样提醒）
  try {
    return texToHtml(katex, tex, { displayMode, throwOnError: true, strict: false }).replace(TEX_COLOR, "$1color:var(--tx-$2)");
  } catch (err) {
    const message = err.message.split("\n")[0];
    env.warnings?.push(`公式有误：${message}\n      ${tex.trim().slice(0, 80)}`);
    env.errors?.push({ line, message, tex: tex.trim() });
    return texToHtml(katex, tex, { displayMode, throwOnError: false, strict: false });
  }
}

// lines: true 只给后台预览用：顶层的段落、标题、公式、表格等带上 data-line（对应正文第几行），
// 用来同步编辑器和预览的滚动位置。正式构建不加，线上 HTML 不变。
export function createMarkdown({ lines = false } = {}) {
  const md = new MarkdownIt({ html: false, breaks: true, linkify: false, typographer: false });
  const lineAttr = token => {
    const line = token.attrGet("data-line");
    return line === null ? "" : ` data-line="${line}"`;
  };

  md.inline.ruler.before("escape", "math_inline", (state, silent) => {
    const { src, pos } = state;
    const ch = src.charCodeAt(pos);
    if (ch !== 0x24 /* $ */ && ch !== 0x5c /* \ */) return false;
    const delimiter = MATH_INLINE.find(([left]) => src.startsWith(left, pos));
    if (!delimiter) return false;
    const [left, right, display] = delimiter;
    const end = findMathEnd(src, right, pos + left.length, state.posMax);
    if (end === -1) return false;
    if (!silent) {
      const token = state.push("math_inline", "", 0);
      token.content = src.slice(pos + left.length, end);
      // offset：公式在这一段里的第几行；加上段落的起始行就是正文行号（见下面的 math_lines）
      token.meta = { display, offset: src.slice(0, pos).split("\n").length - 1 };
      token.markup = left;
    }
    state.pos = end + right.length;
    return true;
  });

  md.block.ruler.before("fence", "math_block", (state, startLine, endLine, silent) => {
    if (state.sCount[startLine] - state.blkIndent >= 4) return false;
    const start = state.bMarks[startLine] + state.tShift[startLine];
    const delimiter = MATH_BLOCK.find(([left]) => state.src.startsWith(left, start));
    if (!delimiter) return false;
    const [left, right] = delimiter;
    const end = findMathEnd(state.src, right, start + left.length, state.eMarks[endLine - 1]);
    if (end === -1) return false;
    const close = end + right.length;
    let line = startLine;
    while (line < endLine && state.eMarks[line] < close) line++;
    if (state.src.slice(close, state.eMarks[line]).trim()) return false;
    if (silent) return true;
    const token = state.push("math_block", "div", 0);
    token.block = true;
    token.content = state.src.slice(start + left.length, end);
    token.map = [startLine, line + 1];
    state.line = line + 1;
    return true;
  }, { alt: ["paragraph", "reference", "blockquote", "list"] });

  // 行内公式的行号 = 所在段落的起始行 + 段内偏移
  md.core.ruler.push("math_lines", state => {
    for (const block of state.tokens) {
      if (block.type !== "inline" || !block.map || !block.children) continue;
      for (const child of block.children) {
        if (child.type === "math_inline") child.meta.line = block.map[0] + child.meta.offset;
      }
    }
  });

  semanticBlocks(md);
  crossRefs(md);
  textStyles(md);
  noBreakMath(md);   // 公式和紧贴的标点不分行；要放在最后

  if (lines) {
    // 顶层的块和语义块里的第一层都带行号（后台同步滚动用）
    md.core.ruler.push("source_lines", state => {
      let inBlock = 0;
      for (const token of state.tokens) {
        if (token.type === "semantic_open") inBlock++;
        if (token.type === "semantic_close") inBlock--;
        const top = token.level === 0 || (inBlock && token.level === 1);
        if (token.map && top && token.nesting !== -1 && token.type !== "inline") {
          token.attrSet("data-line", String(token.map[0]));
        }
      }
    });
  }

  md.renderer.rules.math_inline = (tokens, idx, _o, env) => {
    const { display, line, before = "", after = "" } = tokens[idx].meta;
    return gluePunct(renderTex(tokens[idx].content, display, env, line), escapeHtml(before), escapeHtml(after));
  };
  // 写了 \tag 的公式加 numbered：右边给编号留出位置（_reader.scss）
  md.renderer.rules.math_block = (tokens, idx, _o, env) => {
    const html = renderTex(tokens[idx].content, true, env, tokens[idx].map[0]);
    return `<div class="formula${html.includes('class="katex-tag"') ? " numbered" : ""}"${lineAttr(tokens[idx])}>${html}</div>\n`;
  };

  // 图的名字给读屏软件念：「图 1：单位圆」
  const figureName = (figure, env) => figure && figure.label + (figure.name ? `：${lineText(md.renderInline(figure.name, { warnings: [], kb: env.kb }))}` : "");
  // ```figure 代码块：插图（scripts/figure.mjs 画成 SVG）；其他代码块照常
  //   插图代码的错误：正式构建记进警告；后台另外记进 env.errors（带正文行号，编辑器里标红）
  //   后台预览（lines）里自由点可以拖动
  const fence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (token.info.trim().split(/\s+/)[0] !== "figure") return fence(tokens, idx, options, env, self);
    const start = token.map ? token.map[0] + 1 : 0;
    const { html, errors } = renderFigure(token.content, { katex, editable: lines, line: start, attrs: lineAttr(token), label: figureName(token.meta?.figure, env) });
    for (const e of errors) {
      const line = e.line ? start + e.line - 1 : start - 1;
      const code = e.line ? token.content.split("\n")[e.line - 1].trim() : "";
      env.warnings?.push(`插图有误：第 ${line + 1} 行，${e.message}${code ? `\n      ${code.slice(0, 80)}` : ""}`);
      env.errors?.push({ line, message: e.message, tex: code, kind: "figure" });
    }
    return html + "\n";
  };

  // 表格包一层：窄屏横向滚动，不撑破纸张
  md.renderer.rules.table_open = (tokens, idx) => `<div class="table-wrap"${lineAttr(tokens[idx])}><table>\n`;
  md.renderer.rules.table_close = () => "</table></div>\n";

  // 站外链接新标签页打开
  const defaultLink = md.renderer.rules.link_open || ((t, i, o, e, self) => self.renderToken(t, i, o));
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const href = tokens[idx].attrGet("href") || "";
    if (/^https?:\/\//.test(href) && !href.startsWith(SITE.url)) {
      tokens[idx].attrSet("target", "_blank");
      tokens[idx].attrSet("rel", "noopener");
    }
    return defaultLink(tokens, idx, options, env, self);
  };

  return md;
}

// 正文的颜色和字号：[文字]{red large}（名字见 scripts/text-style.mjs）。别的 [文字]{…} 原样显示
function textStyles(md) {
  md.inline.ruler.before("link", "text_style", (state, silent) => {
    const { src, pos, posMax } = state;
    if (src.charCodeAt(pos) !== 0x5b) return false;
    const end = state.md.helpers.parseLinkLabel(state, pos);
    if (end <= pos + 1) return false;
    const style = styleAt(src, end + 1);
    if (!style || end + 1 + style.length > posMax) return false;
    if (!silent) {
      state.push("text_style_open", "span", 1).attrSet("class", styleClass(style));
      state.pos = pos + 1;
      state.posMax = end;
      state.md.inline.tokenize(state);
      state.push("text_style_close", "span", -1);
      state.posMax = posMax;
    }
    state.pos = end + 1 + style.length;
    return true;
  });
}

// ============================================================
// 引用：[[…]]
//
//   [[#cs]]          本文里写了 {#cs} 的语义块 → 显示「定理 1」；也可以是标题的锚点 → 显示标题文字
//   [[#cs|文字]]      自定义显示的文字（表格里写 \| ）
//   [[高斯和]]        知识库条目：按 id、名称、英文名、别名查找（env.kb，见 scripts/kb.mjs）；显示你写的文字，写 id 时显示名称
//   [[旋转变换]]      没有这个条目时，找写了这个名称的定义、引理、定理：先找本文的，再找已发布文章里的（env.kb.posts.names）
//                    侧栏直接显示原文的那一块，不用另写条目；以后写了同名条目就优先用条目
//   [[slug#id]]      别的文章（杂题写编号）里写了 {#id} 的块 → 「定理 1」；编号要等全部文章读完才知道，
//                    渲染时先留一个占位注释，由 linkExternal 补上（构建和后台预览都调用它）
//   [[杂题 3]]、[[0003]]、[[文章slug]]  整道杂题、整篇文章 → 普通链接，显示「杂题 3」《标题》（env.kb.posts，见 postIndex；和条目重名时条目优先）
//   网页上点了引用，内容显示在右侧栏（app.js）；没有 JS 时 [[#…]]、[[slug#id]] 是普通链接
//   引用的编号、标题文字在这里解析，所以 h1–h3 的锚点也在这里生成（原来在渲染时生成）
//   显示文字以数字或字母结尾、后面紧跟中文时，加 xref--gr，在两者之间留出间距（前面同理 xref--gl）
// ============================================================
const HAN = /\p{Script=Han}/u;

function crossRefs(md) {
  md.inline.ruler.before("link", "xref", (state, silent) => {
    const { src, pos, posMax } = state;
    if (src.charCodeAt(pos) !== 0x5b || src.charCodeAt(pos + 1) !== 0x5b) return false;
    const end = src.indexOf("]]", pos + 2);
    if (end === -1 || end + 2 > posMax) return false;
    const inner = src.slice(pos + 2, end).replace(/\\\|/g, "|");
    if (!inner.trim() || /[\n[\]]/.test(inner)) return false;
    if (!silent) {
      const bar = inner.indexOf("|");
      const token = state.push("xref", "", 0);
      token.meta = {
        target: (bar < 0 ? inner : inner.slice(0, bar)).trim(), text: bar < 0 ? "" : inner.slice(bar + 1).trim(),
        raw: src.slice(pos + 2, end), offset: src.slice(0, pos).split("\n").length - 1,   // 后台在 ]] 后面显示提示用
      };
    }
    state.pos = end + 2;
    return true;
  });

  md.core.ruler.push("anchors_and_xrefs", state => {
    const { tokens, env } = state;
    const warnings = env.warnings || [];
    const plain = children => children.map(c => c.type === "math_inline" ? "" : c.type === "xref" ? (c.meta.text || "") : c.content).join("").trim();

    // h1–h3 加锚点并收集进目录；锚点 = 标题文字（重名时加 -2、-3），分享出去的链接能看懂
    const targets = new Map(), titles = [];
    if (env.headings) {
      for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        if (token.type !== "heading_open") continue;
        const level = Number(token.tag.slice(1));
        if (level > 3) continue;
        const text = plain(tokens[i + 1].children);
        const base = text.replace(/[\s.:：，,、]+/g, "-").replace(/[^\w一-龥-]/g, "")
          .replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || `section-${env.headings.length + 1}`;
        let id = base;
        for (let n = 2; env.headings.some(h => h.id === id); n++) id = `${base}-${n}`;
        token.attrSet("id", id);
        const heading = { level, id, html: "" };
        env.headings.push(heading);
        titles.push([heading, tokens[i + 1].children]);
        targets.set(id, { kind: "heading", label: text });
      }
    }
    for (const token of tokens) {
      if (token.type === "semantic_open" && token.meta.id) {
        targets.set(token.meta.id, { kind: "block", type: token.meta.type, name: token.meta.name, label: token.meta.label, refText: token.meta.refText, explicit: !!token.meta.attrs.id });
      }
    }

    if (!env.targets) env.targets = targets;   // 别的文章引用这篇的块时要用（buildExtIndex）；渲染时 renderInline 会再跑一遍，不能覆盖

    // 按名称找本文的定义、引理、定理
    const own = new Map();
    for (const [id, t] of [...(env.known || []), ...targets]) {
      if (t.kind !== "block" || !isNamed(t)) continue;
      const key = kbKey(t.name);
      own.set(key, new Set([...(own.get(key) || []), id]));
    }

    // 解析引用；env.xrefs（后台预览才有）记下每个引用在第几行、指向什么
    for (const inline of tokens) {
      if (inline.type !== "inline" || !inline.children) continue;
      inline.children.forEach((child, k, children) => {
        if (child.type !== "xref") return;
        const meta = child.meta;
        const line = inline.map ? inline.map[0] + meta.offset : null;
        const where = line === null ? "" : `第 ${line + 1} 行`;
        const hash = meta.target.indexOf("#");
        if (hash > 0) {
          meta.kind = "ext";
          meta.slug = meta.target.slice(0, hash).trim();
          meta.id = meta.target.slice(hash + 1).trim();
          meta.where = where;
        } else if (meta.target.startsWith("#")) {
          meta.id = meta.target.slice(1);
          const hit = targets.get(meta.id) || env.known?.get(meta.id);   // known：修订说明单独渲染，引用的是正文里的块和标题
          if (!hit) {
            meta.kind = "missing";
            warnings.push(`${where}：[[${meta.target}]] 找不到：本文没有这个 id 的块或标题`);
          } else {
            meta.kind = hit.kind;
            if (hit.kind === "block" && !hit.explicit) warnings.push(`${where}：[[${meta.target}]] 引用的块没写 {#id}，增删块后编号会变，请给它起个 id`);
          }
          meta.display = meta.text || (hit ? hit.refText || hit.label : meta.id);
        } else {
          const hit = env.kb ? env.kb.resolve(meta.target) : { status: "missing" };
          const post = hit.status === "missing" && findPost(env.kb?.posts, meta.target);
          const mine = hit.status === "missing" && !post ? [...(own.get(kbKey(meta.target)) || [])] : [];
          const named = hit.status === "missing" && !post && !mine.length ? env.kb?.posts?.names?.get(kbKey(meta.target)) || [] : [];
          if (post) {
            meta.kind = "post";
            meta.slug = post.slug;
            meta.url = post.url;
            meta.display = meta.text || post.label;
          } else if (hit.status === "ok") {
            meta.kind = "kb";
            meta.id = hit.id;
            meta.display = meta.text || (meta.target === hit.id ? env.kb.titleOf(hit.id) : meta.target);
          } else if (mine.length === 1) {
            meta.kind = "block";
            meta.id = mine[0];
            meta.display = meta.text || meta.target;
          } else if (named.length === 1) {
            Object.assign(meta, { kind: "ext", slug: named[0].slug, id: named[0].id, text: meta.text || meta.target, byName: true, where });
          } else if (mine.length || named.length) {
            meta.kind = "missing";
            meta.ambiguous = true;
            meta.display = meta.text || meta.target;
            warnings.push(`${where}：有 ${mine.length || named.length} 处定义、定理都叫「${meta.target}」，请写明是哪一个：` +
              (mine.length ? mine.map(id => `[[#${id}|${meta.target}]]`) : named.map(n => `[[${n.slug}#${n.id}|${meta.target}]]`)).join("、"));
          } else {
            meta.kind = "missing";
            meta.display = meta.text || meta.target;
            warnings.push(problemRef(meta.target) ? `${where}：[[${meta.target}]] 找不到：没有这道杂题，或者它还是草稿`
              : hit.status === "ambiguous"
              ? `${where}：「${meta.target}」对应多个知识库条目（${hit.ids.join("、")}），请改写成 [[id]] 或 [[id|文字]]`
              : `${where}：知识库里没有「${meta.target}」（暂时显示为「条目整理中」）`);
          }
        }
        const prev = children[k - 1], next = children[k + 1];
        const before = prev?.type === "text" ? prev.content.slice(-1) : "";
        const after = next?.type === "text" ? next.content.charAt(0) : "";
        meta.hanL = HAN.test(before);
        meta.hanR = HAN.test(after);
        if (env.xrefs && line !== null) {
          const kbHit = meta.kind === "missing" && env.kb && !meta.target.startsWith("#") ? env.kb.resolve(meta.target) : null;
          env.xrefs.push({
            line, raw: meta.raw, kind: meta.kind, target: meta.target, id: meta.id || "", slug: meta.slug || "",
            label: meta.kind === "block" ? meta.display && targets.get(meta.id)?.label : "",
            ambiguous: !!meta.ambiguous || kbHit?.status === "ambiguous",
          });
        }
        if (meta.kind === "ext") return;
        meta.gapL = meta.hanL && /^[A-Za-z0-9]/.test(meta.display);
        meta.gapR = meta.hanR && /[A-Za-z0-9]$/.test(meta.display);
      });
    }
    // 目录里的标题：要等标题里的引用解析完
    for (const [heading, children] of titles) heading.html = md.renderer.renderInline(children, md.options, env);
  });

  md.renderer.rules.xref = (tokens, idx, _options, env) => {
    const { kind, id, target, display, gapL, gapR } = tokens[idx].meta;
    if (kind === "ext") {
      const { slug, text, hanL, hanR, where, byName } = tokens[idx].meta;
      const info = { slug, id, where, hanL, hanR, byName, html: text ? md.renderInline(text, env) : "" };
      return `<!--xref:${encodeURIComponent(JSON.stringify(info))}-->`;
    }
    const cls = ["xref", `xref--${kind}`, gapL && "xref--gl", gapR && "xref--gr"].filter(Boolean).join(" ");
    const text = md.renderInline(display, env);
    if (kind === "kb") {
      return `<span class="${cls}" data-xref="kb" data-kb="${escapeHtml(id)}" role="button" tabindex="0">${text}</span>`;
    }
    if (kind === "missing") {
      return `<span class="${cls}" data-xref="missing" data-name="${escapeHtml(target)}" role="button" tabindex="0">${text}</span>`;
    }
    if (kind === "post") return `<a class="${cls}" href="${escapeHtml(tokens[idx].meta.url)}">${text}</a>`;
    return `<a class="${cls}" href="#${encodeURIComponent(id)}" data-xref="${kind}">${text}</a>`;
  };
}

// ============================================================
// 语义块：定义、引理、定理、证明、图、结论、补充
//
//   ::: theorem 名称 {#id}
//   正文（普通 Markdown，可以有公式、列表）
//   :::
//
//   类型用英文；每种类型各自编号（引理 1、定义 1、定理 1、引理 2……），编号不写进源文件
//   证明不编号，结尾自动加 □；{status=sketch | attempt | heuristic} 换成「证明概要 / 证明尝试 / 直觉解释」，不加 □
//   {#id} 是锚点（正文里写 [引理 2](#id) 跳过去）；不写时有编号的块用 theorem-3 这样的锚点
//   块不能嵌套。不认识的类型、没有结尾的 :::、写错的 status 都记进构建警告
//   图：::: figure 名称 {#id} 里放 ```figure 代码块（或图片），「图 1 · 名称」显示在图下面（_figure.scss）
//   以后加类型（命题、推论、例、注……）只要在 blocks.mjs 的 BLOCK_TYPES 里加一行，再在 _reader.scss 里给它样式
// ============================================================
export { BLOCK_TYPES, PROOF_STATUS };   // 类型和 ::: 那一行的解析在 blocks.mjs

function semanticBlocks(md) {
  md.block.ruler.before("fence", "semantic_block", (state, startLine, endLine, silent) => {
    if (state.sCount[startLine] - state.blkIndent >= 4) return false;
    const lineText = n => state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]);
    const m = BLOCK_OPEN.exec(lineText(startLine));
    if (!m || state.parentType === "semantic_block") return false;   // 不嵌套：块里的 ::: 当普通文字
    if (silent) return true;

    let close = startLine + 1;
    while (close < endLine && !(BLOCK_CLOSE.test(lineText(close)) && state.sCount[close] <= state.blkIndent)) close++;
    const closed = close < endLine;

    const { name, attrs } = parseBlockInfo(m[2]);
    const open = state.push("semantic_open", "section", 1);
    open.block = true;
    open.map = [startLine, closed ? close + 1 : close];
    open.meta = { type: m[1].toLowerCase(), name, attrs, closed };

    const oldParent = state.parentType, oldMax = state.lineMax;
    state.parentType = "semantic_block";
    state.lineMax = close;
    state.md.block.tokenize(state, startLine + 1, close);
    state.parentType = oldParent;
    state.lineMax = oldMax;

    state.push("semantic_close", "section", -1).block = true;
    state.line = closed ? close + 1 : close;
    return true;
  }, { alt: ["paragraph", "reference", "blockquote", "list"] });

  // 解析完以后统一编号，把标题放进块的第一段，给完整的证明加 □
  md.core.ruler.push("semantic_blocks", state => {
    const tokens = state.tokens;
    const warnings = state.env.warnings || [];
    // 没被当成块的 ::: 行会原样显示成文字：块里又写了块（不能嵌套），或者多了一行结尾
    for (const token of tokens) {
      if (token.type !== "inline" || !token.map) continue;
      if (/^:::[ \t]*[A-Za-z]/m.test(token.content)) warnings.push(`第 ${token.map[0] + 1} 行附近：语义块不能嵌套（也可能是上一个块少了结尾的 :::）`);
      else if (/^:::/m.test(token.content)) warnings.push(`第 ${token.map[0] + 1} 行附近：多了一行 :::，它不是任何语义块的开头或结尾`);
    }
    const ids = new Set();
    const counters = {};
    let notes = 0;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== "semantic_open") continue;
      const meta = tokens[i].meta;
      const def = BLOCK_TYPES[meta.type];
      const where = `第 ${tokens[i].map[0] + 1} 行`;
      if (!def) warnings.push(`${where}：不认识的块类型「${meta.type}」，可用的有 ${Object.keys(BLOCK_TYPES).join("、")}`);
      if (!meta.closed) warnings.push(`${where}：::: ${meta.type} 没有结尾的 :::，一直延续到了文末`);
      if (meta.attrs.status && (meta.type !== "proof" || !PROOF_STATUS[meta.attrs.status])) {
        warnings.push(`${where}：status 只能用在 proof 上，取值 ${Object.keys(PROOF_STATUS).join("、")}`);
      }
      const status = meta.type === "proof" && PROOF_STATUS[meta.attrs.status] ? meta.attrs.status : "";
      if (def?.numbered) meta.number = counters[meta.type] = (counters[meta.type] || 0) + 1;
      meta.status = status;
      meta.label = status ? PROOF_STATUS[status] : (def?.label || meta.type) + (meta.number ? ` ${meta.number}` : "");
      meta.qed = !!def?.qed && !status;
      if (def?.aside) notes++;
      meta.id = meta.attrs.id || (meta.number || def?.aside ? `${meta.type}-${meta.number || notes}` : "");
      if (meta.id && ids.has(meta.id)) warnings.push(`${where}：锚点 #${meta.id} 重复了`);
      ids.add(meta.id);
      // 写作后台在 ::: 行末尾显示编号（行号相对正文）
      if (meta.number) state.env.blocks?.push({ line: tokens[i].map[0], label: meta.label });

      let j = i + 1;
      while (tokens[j].type !== "semantic_close") j++;
      if (meta.type === "figure") for (const t of tokens.slice(i, j)) if (t.type === "fence") t.meta = { ...t.meta, figure: meta };

      // 补充：标题就是入口（semantic_open 里输出），引用时显示名称或「补充」
      if (def?.aside) {
        // 名称里有公式：纯文字的地方只写「补充」，本文的引用按名称渲染（crossRefs 用 refText）
        meta.refText = meta.name || def.label;
        meta.label = meta.name.includes("$") ? def.label : meta.name.replace(/[*_`\\]/g, "") || def.label;
        tokens[j].meta = meta;
        i = j;
        continue;
      }
      // 标题放在第一段开头；第一块不是段落（比如公式）就单独成一段
      // 结论块没写名称时没有标题
      if (def?.headless) {
        if (meta.name) meta.label = meta.name.replace(/[$*_`\\]/g, "");
        if (!meta.name) { i = j; continue; }
      }
      const head = new state.Token("semantic_head", "", 0);
      head.meta = meta;
      if (tokens[i + 1]?.type === "paragraph_open" && tokens[i + 2]?.type === "inline") {
        tokens[i + 2].children.unshift(head);
      } else {
        const inline = new state.Token("inline", "", 0);
        inline.children = [head];
        inline.content = "";
        const p = new state.Token("paragraph_open", "p", 1);
        p.attrSet("class", "sb-alone");
        tokens.splice(i + 1, 0, p, inline, new state.Token("paragraph_close", "p", -1));
        j += 3;
      }
      // □：最后一块是段落就放在这段的行尾，否则（公式、列表结尾）单独一行靠右
      if (meta.qed) {
        if (tokens[j - 1].type === "paragraph_close" && tokens[j - 2].type === "inline") {
          tokens[j - 2].children.push(new state.Token("semantic_qed", "", 0));
        } else {
          const line = new state.Token("semantic_qed_line", "", 0);
          line.block = true;
          tokens.splice(j, 0, line);
        }
      }
      i = j;
    }
  });

  const attr = s => escapeHtml(String(s));
  md.renderer.rules.semantic_open = (tokens, idx, _options, env) => {
    const { type, id, status, name } = tokens[idx].meta;
    const line = tokens[idx].attrGet("data-line");
    const cls = ["sb", `sb-${type}`, status && `sb-${status}`].filter(Boolean).map(attr).join(" ");
    return `<section class="${cls}"${id ? ` id="${attr(id)}"` : ""}${line === null ? "" : ` data-line="${line}"`}>\n${!BLOCK_TYPES[type]?.aside ? ""
      : `<p class="sb-note-entry"><span class="xref xref--note" data-xref="note" role="button" tabindex="0">${BLOCK_TYPES[type].label}` +
        `${name ? `：<span class="sb-note-name">${md.renderInline(name, env)}</span>` : ""}</span></p>\n<div class="sb-note-body">\n`}`;
  };
  md.renderer.rules.semantic_close = (tokens, idx) => BLOCK_TYPES[tokens[idx].meta?.type]?.aside ? "</div></section>\n" : "</section>\n";
  // 标题：定义、引理、定理「定理 3 · 名称」单独一行；证明「证明（名称）」接在正文前面
  md.renderer.rules.semantic_head = (tokens, idx, _options, env) => {
    const { type, label, name } = tokens[idx].meta;
    if (BLOCK_TYPES[type]?.headless) return `<span class="sb-head"><span class="sb-name">${md.renderInline(name, env)}</span></span>`;
    const nameHtml = !name ? ""
      : type === "proof" ? `（${md.renderInline(name, env)}）`
      : `<span class="sb-sep"> · </span><span class="sb-name">${md.renderInline(name, env)}</span>`;
    return `<span class="sb-head"><span class="sb-label">${attr(label)}</span>${nameHtml}</span>`;
  };
  const qed = '<span class="sb-qed" role="img" aria-label="证毕">□</span>';
  md.renderer.rules.semantic_qed = () => qed;
  md.renderer.rules.semantic_qed_line = () => `<p class="sb-qed-line">${qed}</p>\n`;
}

const md = createMarkdown();

// 摘要：文件头写了 summary 就用它，否则取正文第一段（保留行内公式），到紧跟着的下一个 ## 标题为止
function firstParagraph(markdown) {
  for (const block of markdown.replace(/^:::[ \t]*note\b[\s\S]*?^:::[ \t]*$/gm, "").split(/\n\s*\n/)) {
    const t = block.replace(/^:::.*$/gm, "").trim().replace(/\n#{1,6}\s[\s\S]*$/, "").trim();   // 文章以语义块开头：去掉 ::: 行，取块里的第一段
    if (!t || /^(#|\$\$|\\\[|```|\||>|-\s|\d+\.\s|!\[)/.test(t)) continue;
    return t;
  }
  return "";
}

// ============================================================
// 读取内容：博客（content/notes/<学科>/*.md）、杂题（content/problems/0001.md）
//   博客：学科 = 所在文件夹；文件头 title / slug / date / type 必填，tags / revisions / summary / related / written / place 可选
//   杂题：文件名就是编号；文件头 discipline / date 必填，title（有名字的题才写，列表里只显示题目）/ tags / status / source / sourceVerified /
//         difficulty / time / article / revisions 可选；正文从 ## 题目 开始，后面的小标题自己定
//   学科、类型的中文名在 content/_taxonomy.json；以 _ 开头的文件不发布（模板、说明）
//   revisions 是修订记录（scripts/revisions.mjs），「修订于」取最新一条的日期
//   文件头写了 draft: true 的是草稿：正式构建跳过（也不检查），只在后台里预览
// ============================================================
export function loadTaxonomy() {
  const raw = JSON.parse(fs.readFileSync(path.join(CONTENT, "_taxonomy.json"), "utf8"));
  return { disciplines: raw.disciplines || {}, types: raw.types || {} };
}

// 杂题状态：只有两种（「后来才解决」看修订记录，不单独设状态）
export const STATUSES = { solved: "已解决", unsolved: "未解决" };

export const isDraft = data => /^(true|yes)$/i.test(data.draft || "");

// 还有一种 diary 日记：只存在本机、不在这个仓库里，网站不读也不生成；只有后台预览会拿它来 parsePost / postPage（scripts/admin-diary.mjs）
const KIND_DIR = { blog: "notes", problem: "problems" };
const kindUrl = (kind, slug) => `/${KIND_DIR[kind]}/${slug}/`;
const choices = table => Object.entries(table).map(([k, v]) => `${k}（${v}）`).join("、");

// 标签：逗号分隔，中英文逗号、顿号都行；去掉空白和重复
export const parseTags = value => [...new Set(String(value || "").split(/[,，、]/).map(s => s.trim()).filter(Boolean))];

// 修订记录在侧栏里的样子；没有就是空的。本文的章节、块：点了直接跳过去（data-rev-go），不在侧栏里再打开一层
function revisionsHtml(list, { date, kb, targets, warn }) {
  if (!list.length) return "";
  const row = (d, text, fix) => `<li><p class="rev-date"><time datetime="${d}">${formatDate(d)}</time>${fix ? "<em>更正</em>" : ""}</p><p class="rev-text">${text}</p></li>`;
  const rows = list.map(r => {
    const env = { warnings: [], errors: [], kb, known: targets };
    const html = md.renderInline(r.text, env).replace(/ data-xref="(?:block|heading)"/g, " data-rev-go");
    new Set(env.warnings).forEach(w => warn(` ${r.date}：${w.replace(/^(第 \d+ 行)?：/, "")}`));
    return row(r.date, html, r.fix);
  });
  return `<h3 class="rnote-title">修订记录</h3><ol class="rev-list">${rows.join("")}${row(date, "发布。")}</ol>`;
}

// 一篇文章 / 一道杂题：文件头 + 正文 → 页面需要的全部字段。构建和后台预览共用这一个函数，预览才和线上一致
//   rel：相对 content/notes/ 或 content/problems/ 的路径；markdown：后台预览传入带行号的实例
//   这时别的文章的引用还是占位，字数、摘要、搜索文字都还没有：全部文章读完以后再调用 finalizePost
export function parsePost({ data, body, kind, rel, taxonomy, warnings, markdown = md, kb = null }) {
  const where = kind === "diary" ? `日记/${rel}` : `content/${KIND_DIR[kind]}/${rel}`;
  const { disciplines, types } = taxonomy;

  if (!data.title && kind !== "problem") throw new Error(`${where}：文件头缺少 title`);
  for (const [key, need] of [["date", true], ["updated"], ["written"]]) {
    if ((data[key] || need) && !isDay(data[key])) throw new Error(`${where}：${key} 要写成 2026-04-19 这样的格式，而且要是真有的一天${data[key] ? `（现在是「${data[key]}」）` : ""}`);
  }

  let slug, discipline = "", type = "";
  if (kind === "problem") {
    slug = path.posix.basename(rel, ".md");
    if (!/^\d{4}$/.test(slug) || rel.includes("/")) throw new Error(`${where}：杂题的文件名要是 4 位编号，例如 content/problems/0001.md`);
    discipline = data.discipline || "";
    if (!disciplines[discipline]) throw new Error(`${where}：discipline 要是 content/_taxonomy.json 里的学科之一：${choices(disciplines)}`);
    if (data.status && !STATUSES[data.status]) throw new Error(`${where}：status 只能是 ${choices(STATUSES)}`);
    if (data.difficulty && !/^[1-5]$/.test(data.difficulty)) throw new Error(`${where}：difficulty 写 1 到 5 的整数`);
  } else {
    if (kind === "blog") {
      discipline = path.posix.dirname(rel);
      if (discipline === "." || discipline.includes("/")) throw new Error(`${where}：博客文章要放在 content/notes/<学科>/ 下，只有一层文件夹`);
      if (!disciplines[discipline]) throw new Error(`${where}：文件夹「${discipline}」不是已有的学科，请在 content/_taxonomy.json 的 disciplines 里补一行（或在写作后台添加）`);
      type = data.type || "";
      if (!types[type]) throw new Error(`${where}：文件头的 type 要是 ${choices(types)} 之一`);
    }
    if (!data.slug) warnings.push(`${where}：没有写 slug，暂时用文件名作网址`);
    slug = data.slug || path.posix.basename(rel, ".md");
    if (!/^[\w一-龥-]+$/.test(slug)) throw new Error(`${where}：slug 只能用字母、数字、中文和 -`);
    if (kind === "blog" && problemRef(slug)) throw new Error(`${where}：${slugReserved(slug)}`);
  }

  const fresh = () => ({ headings: [], warnings: [], errors: [], blocks: [], kb });
  const env = { ...fresh(), xrefs: markdown === md ? null : [] };
  const html = markdown.render(body, env);
  const isProblem = kind === "problem";
  const summarySource = data.summary || (isProblem ? listSource(body) : firstParagraph(body));
  const lead = isProblem ? leadText(body) : "";
  env.warnings.forEach(w => warnings.push(`${where}：${w}`));
  const revisions = parseRevisions(data.revisions);
  revisions.warnings.forEach(w => warnings.push(`${where}：${w}`));

  return {
    kind,
    title: data.title || `杂题 ${problemNo(slug)}${lead ? `：${lead}` : ""}`,   // 没写标题的杂题：搜索、浏览器标签、引用里用这个
    name: data.title || "",
    leadHtml: isProblem ? md.renderInline(leadOf(body), { warnings: [] }) : "",
    slug,
    number: kind === "problem" ? problemNo(slug) : "",   // 显示用，不补零；网址仍是四位
    date: data.date,
    updated: revisions.list[0]?.date || data.updated || "",
    revHtml: revisionsHtml(revisions.list, { date: data.date, kb, targets: env.targets, warn: w => warnings.push(`${where}：修订记录${w}`) }),
    url: kind === "diary" ? "/" : kindUrl(kind, slug),
    discipline,
    disciplineName: disciplines[discipline] || "",
    type,
    typeName: types[type] || "",
    tags: kind === "diary" ? [] : parseTags(data.tags),
    status: data.status || "",
    statusName: STATUSES[data.status] || "",
    source: data.source || "",
    sourceVerified: !/^(false|no)$/i.test(data.sourceVerified || ""),
    difficulty: Number(data.difficulty) || 0,
    time: data.time || "",
    article: data.article || "",
    related: (data.related || "").split(/[,，]/).map(s => s.trim()).filter(Boolean),
    written: data.written || "",
    place: data.place || "",
    html,
    headings: env.headings,
    targets: env.targets || new Map(),
    xrefs: env.xrefs || [],
    mathErrors: env.errors,
    blocks: env.blocks,
    // 杂题列表直接显示题目，要按段落排；其余摘要是一行文字
    // known：摘要单独渲染，里面引用的是正文里的块和标题
    summaryHtml: md[isProblem ? "render" : "renderInline"](summarySource, { ...fresh(), known: env.targets }),
    where,
  };
}

// 最后一步：把别的文章的引用换成链接和编号，再照读者看到的样子数字数、取搜索文字、做摘要。构建、后台预览、导出共用
//   words 字数、formulas 公式个数：修订记录、侧栏里的内容不算；杂题的「题目」两个字网页上不显示，也不算
export function finalizePost(post, ext, warnings) {
  post.html = linkExternal(post.html, ext, warnings, post.where);
  post.revHtml = linkExternal(post.revHtml, ext, warnings, post.where);
  post.summaryHtml = withoutLinks(linkExternal(post.summaryHtml, ext, [], ""));
  post.summaryText = lineText(post.summaryHtml);
  for (const h of post.headings) h.html = withoutLinks(linkExternal(h.html, ext, [], ""));   // 目录里一行也整条是链接
  const read = post.kind === "problem" ? post.html.replace(/<h2\b[^>]*\bid="题目"[^>]*>[\s\S]*?<\/h2>/, "") : post.html;
  post.search = searchBlocks(read);
  return Object.assign(post, countHtml(read));
}

// ============================================================
// 知识库与跨文章引用（条目的读取和快照在 scripts/kb.mjs）
//   prepareKnowledge  读条目并渲染（::: proof 拿出来单独放，侧栏里默认折叠）
//   buildExtIndex     全部文章读完后，收集每篇写了 {#id} 的块：「slug#id」→ 编号、所在文章、块的 HTML
//   linkExternal      把 [[slug#id]] 的占位换成真正的链接（文章在 finalizePost 里调用）
//   panelData         每篇文章页面末尾的一段 JSON：侧栏要用的条目和别的文章的块（只放这一页点得到的）
// ============================================================
// 能整篇引用的文章和杂题（草稿不算）：slug → { kind, slug, url, title, label }。只读文件头，写坏的文件跳过（loadPosts 会报错）
//   posts.names：已发布文章里写了名称的定义、引理、定理，名称 → [{ slug, id, name, label, type, title, path, line, discipline }]
export function postIndex() {
  const posts = new Map();
  posts.names = new Map();
  for (const [kind, base] of Object.entries(KIND_DIR)) {
    for (const file of walk(path.join(CONTENT, base), ".md")) {
      const name = path.basename(file, ".md");
      if (name.startsWith("_")) continue;
      let data, body;
      try { ({ data, body } = parseFrontMatter(fs.readFileSync(file, "utf8"), name)); } catch { continue; }
      if (isDraft(data)) continue;
      const slug = kind === "problem" ? name : data.slug || name;
      if (kind === "blog" && problemRef(slug)) continue;   // 占了杂题的编号：构建会报错，这里别让 [[杂题 3]] 指过去
      const title = data.title || (kind === "problem" ? "" : name);
      posts.set(slug, { kind, slug, url: kindUrl(kind, slug), title, label: kind === "problem" ? `杂题 ${problemNo(slug)}` : `《${title}》` });
      const text = body.replace(/\r\n?/g, "\n").replace(/^\n+/, "");   // 行号和后台编辑器里的一致
      const rel = toPosix(path.relative(path.join(CONTENT, base), file));
      for (const b of hasNames(`content/${base}/${rel}`) ? namedBlocks(text) : []) {
        const key = kbKey(b.name);
        if (!posts.names.has(key)) posts.names.set(key, []);
        posts.names.get(key).push({
          slug, id: b.id, name: b.name, label: b.label, type: b.type, title: posts.get(slug).label,
          path: `content/${base}/${rel}`, line: text.slice(0, b.at).split("\n").length - 1,
          discipline: kind === "blog" ? rel.split("/")[0] : data.discipline || "",
        });
      }
    }
  }
  return posts;
}
// [[杂题 3]] 或 [[0003]] → "0003"，不是杂题的写法返回 ""
export const problemRef = target => { const m = /^(?:杂题\s*(\d{1,4})|(\d{4}))$/.exec(target); return m ? (m[1] || m[2]).padStart(4, "0") : ""; };
// 引用只靠 slug 找文章，不分博客和杂题，所以博客不能用上面这两种写法作 slug
export const slugReserved = slug => `slug 不能写成「${slug}」：四位数字和「杂题3」这样的写法留给杂题，请换一个`;
export const findPost = (posts, target) => posts?.get(problemRef(target) || target) || null;

export function prepareKnowledge(warnings) {
  const kb = loadKnowledge(ROOT, parseFrontMatter, warnings);
  kb.posts = postIndex();
  kb.rendered = new Map();
  for (const e of kb.entries.values()) {
    const where = `Knowledge/entries/${e.discipline}/${e.id}.md`;
    const env = { warnings: [], errors: [], kb };
    const proofs = [];
    const html = md.render(e.body, env)
      .replace(/<section class="sb sb-proof[^"]*"[^>]*>[\s\S]*?<\/section>\n?/g, m => (proofs.push(m), ""));
    env.warnings.forEach(w => warnings.push(`${where}：${w}`));
    kb.rendered.set(e.id, { where, html, proof: proofs.join("") });
  }
  return kb;
}

const unescapeAttr = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function buildExtIndex(posts) {
  const index = new Map();
  index.slugs = new Map(posts.map(p => [p.slug, p.title]));
  for (const p of posts) {
    for (const [id, t] of p.targets) {
      if (t.kind !== "block") continue;
      const m = p.html.match(new RegExp(`<section class="sb[^"]*" id="${escapeRe(escapeHtml(id))}"[\\s\\S]*?</section>`));
      // 块里的本文引用换成指向原文的：块是 [[slug#…]]，标题是普通链接
      const html = (m ? m[0] : "").replace(/ id="[^"]*"/, "")
        .replace(/<a class="([^"]*)" href="#([^"]*)" data-xref="(block|heading)">/g, (_, cls, href, kind) => kind === "block"
          ? `<a class="${cls}" href="${p.url}#${href}" data-xref="ext" data-key="${escapeHtml(`${p.slug}#${decodeURIComponent(href)}`)}">`
          : `<a class="${cls}" href="${p.url}#${href}">`);
      index.set(`${p.slug}#${id}`, { label: t.label, explicit: t.explicit, title: p.title, url: p.url, html });
    }
  }
  return index;
}

export function linkExternal(html, ext, warnings, where) {
  return html.replace(/<!--xref:([^>]*?)-->/g, (_, enc) => {
    const info = JSON.parse(decodeURIComponent(enc));
    const key = `${info.slug}#${info.id}`;
    const hit = ext.get(key);
    const at = `${where}：${info.where}：[[${key}]] `;
    if (!hit) {
      warnings.push(at + (ext.slugs?.has(info.slug)
        ? `找不到：《${ext.slugs.get(info.slug)}》里没有 id 为「${info.id}」的块`
        : `找不到：没有网址为「${info.slug}」的文章或杂题（杂题写编号，例如 0001#id）`));
      return `<span class="xref xref--missing" data-xref="missing" data-name="${escapeHtml(key)}" role="button" tabindex="0">${info.html || escapeHtml(key)}</span>`;
    }
    if (!hit.explicit && !info.byName) warnings.push(at + "引用的块没写 {#id}，那篇文章增删块后编号会变，请给它起个 id");
    const text = info.html ? info.html.replace(/<[^>]+>/g, "") : hit.label;
    const cls = ["xref", "xref--block", info.hanL && /^[A-Za-z0-9]/.test(text) && "xref--gl", info.hanR && /[A-Za-z0-9]$/.test(text) && "xref--gr"].filter(Boolean).join(" ");
    return `<a class="${cls}" href="${hit.url}#${encodeURIComponent(info.id)}" data-xref="ext" data-key="${escapeHtml(key)}">${info.html || escapeHtml(hit.label)}</a>`;
  });
}

// 一段 HTML 里点得到的东西：知识库条目 kb:id、别的文章的块 ext:slug#id
const refsIn = html => [
  ...[...html.matchAll(/data-kb="([^"]+)"/g)].map(m => `kb:${unescapeAttr(m[1])}`),
  ...[...html.matchAll(/data-key="([^"]+)"/g)].map(m => `ext:${unescapeAttr(m[1])}`),
];
const entryHtml = (kb, id) => { const r = kb.rendered.get(id); return r ? r.html + r.proof : ""; };

// 公开的条目：已发布文章引用的 + 这些条目正文里链到的（一层层往下）。「相关」里的不算
export function publicEntries(posts, kb) {
  const starts = posts.flatMap(p => refsIn(p.html + (p.revHtml || ""))).filter(n => n.startsWith("kb:")).map(n => n.slice(3));
  return closure(starts, id => refsIn(entryHtml(kb, id)).filter(n => n.startsWith("kb:")).map(n => n.slice(3)));
}

// 侧栏里一个知识库条目的样子：名称 + 英文名、正文、证明（默认折叠）、相关（没公开的是灰色、不能点）、延伸阅读
//   网站（panelData）和写作后台的条目预览共用；proofOpen：后台预览里证明直接展开
export function kbPanelHtml({ title, en, html, proof, see, links }, { proofOpen = false, proseId = "", bySlug = null } = {}) {
  let h = `<h3 class="rnote-title">${escapeHtml(title)}${en ? `<span class="rnote-en">${escapeHtml(en)}</span>` : ""}</h3>` +
    `<div class="prose rnote-prose"${proseId ? ` id="${proseId}"` : ""}>${html}</div>`;
  if (proof) h += `<details class="rnote-proof"${proofOpen ? " open" : ""}><summary>证明</summary><div class="prose rnote-prose">${proof}</div></details>`;
  if (see.length) {
    h += `<div class="rnote-meta"><span class="k">相关</span>${see.map(s => s.on
      ? `<button type="button" class="xref xref--kb" data-xref="kb" data-kb="${escapeHtml(s.id)}">${escapeHtml(s.title)}</button>`
      : `<span class="off" title="还没有公开">${escapeHtml(s.title)}</span>`).join("、")}</div>`;
  }
  if (links.length) {
    h += `<div class="rnote-meta"><span class="k">延伸阅读</span>${links.map(u => {
      // 站内文章（/notes/…/）显示标题，外部链接显示页面名和网站
      const post = bySlug?.get(u.match(/^\/notes\/([^/]+)\/$/)?.[1]);
      if (post) return `<a href="${escapeHtml(post.url)}">${escapeHtml(post.title)}</a>`;
      return `<a href="${escapeHtml(u)}" target="_blank" rel="noopener">${escapeHtml(linkLabel(u).text)}</a>`;
    }).join("、")}</div>`;
  }
  return h;
}

// 写作后台的条目预览：单独一张侧栏，和网站上点开条目时一样（正文带 data-line，供同步滚动）
export function kbPreviewPage({ title, kind, panel }, ctx) {
  const content = `<div class="rnote rnote--static is-open"><div class="rnote-top"><span class="rnote-kind">知识库 · ${escapeHtml(kind)}</span>` +
    `<span class="rnote-hint">侧栏里的样子</span></div><article class="rnote-body">${panel}</article></div>`;
  return page({ ctx, title: title || "新条目", path: "/kb-preview/", noindex: true, content, bodyClass: "page-kb-preview" });
}

export function panelData(html, { kb, ext, publicKb, bySlug }) {
  if (!kb) return "";
  const on = id => publicKb.has(id) && kb.rendered.has(id);
  const nodes = closure(refsIn(html), node => {
    const key = node.slice(node.indexOf(":") + 1);
    if (node.startsWith("kb:")) return [...refsIn(entryHtml(kb, key)), ...(kb.entries.get(key)?.see || []).filter(on).map(id => `kb:${id}`)];
    return refsIn(ext?.get(key)?.html || "");
  });
  const data = { kb: {}, ext: {} };
  for (const node of nodes) {
    const key = node.slice(node.indexOf(":") + 1);
    if (node.startsWith("kb:")) {
      const e = kb.entries.get(key), r = kb.rendered.get(key);
      if (!e || !r) continue;
      data.kb[key] = {
        title: e.title, kind: KB_KINDS[e.kind],
        panel: kbPanelHtml({ ...e, html: r.html, proof: r.proof, see: e.see.map(id => ({ id, title: kb.titleOf(id), on: on(id) })) }, { bySlug }),
      };
    } else {
      const x = ext?.get(key);
      if (x) data.ext[key] = { label: x.label, title: x.title, url: x.url, html: x.html };
    }
  }
  if (!Object.keys(data.kb).length && !Object.keys(data.ext).length) return "";
  return `<script type="application/json" id="rn-data">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

// 索引、搜索里显示的归属：博客「数学 · 专题」，杂题「杂题 · 1」（没写标题的，标题里已经有编号，只写「杂题」）
export const placeLabel = p => p.kind === "problem" ? (p.name ? `杂题 · ${p.number}` : "杂题") : `${p.disciplineName} · ${p.typeName}`;

function loadPosts(kind, taxonomy, warnings, kb) {
  const base = KIND_DIR[kind];
  const dir = path.join(CONTENT, base);
  const posts = walk(dir, ".md")
    .filter(file => !path.basename(file).startsWith("_"))
    .map(file => {
      const rel = toPosix(path.relative(dir, file));
      const { data, body } = parseFrontMatter(fs.readFileSync(file, "utf8"), `content/${base}/${rel}`);
      return isDraft(data) ? null : parsePost({ data, body, kind, rel, taxonomy, warnings, kb });
    })
    .filter(Boolean);

  const seen = new Map();
  for (const post of posts) {
    if (seen.has(post.slug)) throw new Error(`slug 重复：「${post.slug}」同时用在 ${seen.get(post.slug)} 和 ${post.where}`);
    seen.set(post.slug, post.where);
  }
  return posts;
}

const byNewest = (a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, "zh");

// ============================================================
// 模板：{{ key }} 转义输出，{{{ key }}} 原样输出，{{> name }} 引入 src/templates/partials/name.html
// 只扫描一遍：插进去的内容（正文、代码块）里即使出现 {{ }} 也不会再被替换
// ============================================================
const templateCache = new Map();
function readTemplate(name) {
  if (!templateCache.has(name)) {
    templateCache.set(name, fs.readFileSync(path.join(SRC, "templates", `${name}.html`), "utf8"));
  }
  return templateCache.get(name);
}

function render(name, data) {
  const lookup = key => key.split(".").reduce((value, part) => value?.[part], data);
  let html = readTemplate(name);
  for (let depth = 0; depth < 5 && html.includes("{{>"); depth++) {
    html = html.replace(/\{\{>\s*([\w/-]+)\s*\}\}/g, (_, partial) => readTemplate(`partials/${partial}`));
  }
  return html.replace(/\{\{\{\s*([\w.]+)\s*\}\}\}|\{\{\s*([\w.]+)\s*\}\}/g,
    (_, raw, escaped) => raw ? String(lookup(raw) ?? "") : escapeHtml(lookup(escaped) ?? ""));
}

// ============================================================
// 图标与工具按钮
// ============================================================
const ICONS = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  cats: '<path d="M4 6.5h16M7 12h10M10 17.5h4"/>',
  toc: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" stroke-width="2.4"/>',
  more: '<path d="M5.5 12h.01M12 12h.01M18.5 12h.01" stroke-width="2.6"/>',
  music: '<path d="M9 18V5.5l10-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  back: '<path d="M9.5 14.5L5 10l4.5-4.5"/><path d="M5 10h9.5a4.75 4.75 0 0 1 0 9.5H12"/>',
  home: '<path d="M3.5 10.5L12 4l8.5 6.5"/><path d="M6 9v10.5h12V9"/>',
};
const svg = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
// open：点了打开哪个浮层；音乐不是浮层，由 music-player.js 按 data-music-open 打开
const iconButton = (name, label, open, extra = "") =>
  `<button type="button" class="ib${name === "more" ? " ib--more" : ""}"${open ? ` data-open="${open}"` : ""} aria-haspopup="dialog" aria-expanded="false" aria-label="${label}" title="${label}"${extra}>${svg(name)}</button>`;

// 纸张右上角：搜索 + 分类（主页）或目录（正文）；手机上再加「⋯」（音乐、设置、回到主站）
function headIcons(second) {
  const mid = second === "cats" ? iconButton("cats", "分类与排序", "cats", " data-aside-dup")
    : second === "toc" ? iconButton("toc", "目录", "toc", " data-aside-dup") : "";
  return `<div class="icons">${iconButton("search", "搜索（Ctrl K）", "search")}${mid}${iconButton("more", "更多", "more")}</div>`;
}

// 纸张右下角外侧：音乐、阅读设置、返回
function utilsHtml(back) {
  return `<div class="utils">
  ${iconButton("music", "音乐", "", " data-music-open")}
  ${iconButton("settings", "阅读设置", "settings")}
  <a class="ib" href="${back.href}"${back.data ? " data-back" : ""} aria-label="${back.label}" title="${back.label}">${svg(back.icon)}</a>
</div>`;
}

const backSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';

// noindex：404 这类页面不给 canonical，告诉搜索引擎不要收录
function page({ title, description, path: pagePath, canonical, noindex = false, content, bodyClass, head = "", mbar = "", utils = "", pagePanels = "", ctx }) {
  const url = SITE.url + (canonical || pagePath);
  return render("base", {
    site: SITE,
    title: title ? `${title} · ${SITE.title}` : SITE.title,
    ogTitle: title || SITE.title,
    description: description || SITE.description,
    url,
    canonicalTag: noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${escapeHtml(url)}">`,
    head,
    prefsScript: ctx.prefsScript,
    assets: ctx.assets,
    bodyClass,
    mbar,
    content,
    utils,
    pagePanels,
  });
}

// ============================================================
// 文章索引：分类导航、排序、年份、列表
// 构建时按「最新在前」输出完整列表；换分类 / 排序时由 app.js 用页内 JSON 重新渲染（同样的结构）
// ============================================================
const SORTS = { new: "最新在前", old: "最早在前", updated: "最近修订", title: "按标题", num: "按编号" };
// 「按编号」只给杂题；杂题大多没有标题，不给「按标题」
const sortHidden = (key, cat) => key === (cat === "problems" ? "title" : "num");
const defaultSort = cat => cat === "problems" ? "num" : "new";
// 二级筛选：博客是类型（?type=），杂题是状态（?status=）
const typeParam = cat => cat === "problems" ? "status" : "type";
const typeOf = p => p.kind === "problem" ? p.status : p.type;
const catUrl = cat => cat === "" ? "/" : cat === "problems" ? "/problems/" : `/category/${cat}/`;
const inCat = (post, cat) => cat === "problems" ? post.kind === "problem"
  : post.kind === "blog" && (!cat || post.discipline === cat);
const byNumber = (a, b) => a.number - b.number;

// 左栏 / 分类面板：全部博客 → 学科 → 类型；杂题 → 状态。没有内容的都不显示
function catNav({ disciplines, types }, posts, cat) {
  const count = (c, t = "") => posts.filter(p => inCat(p, c) && (!t || typeOf(p) === t)).length;
  const link = (c, t, label) => {
    const href = catUrl(c) + (t ? `?${typeParam(c)}=${t}` : "");
    return `<a class="nav-link" href="${escapeHtml(href)}" data-cat="${escapeHtml(c)}"${t ? ` data-type="${escapeHtml(t)}"` : ""}` +
      `${c === cat && !t ? ' aria-current="page"' : ""}><span>${escapeHtml(label)}</span><span class="n">${count(c, t)}</span></a>`;
  };
  const sub = (c, table) => {
    const items = Object.entries(table).filter(([t]) => count(c, t));
    return items.length ? `<ul class="nav-list nav-sub">${items.map(([t, label]) => `<li>${link(c, t, label)}</li>`).join("")}</ul>` : "";
  };
  const group = (c, label, table) => `<li data-folder="${escapeHtml(c)}"${cat === c ? ' class="is-open"' : ""}>${link(c, "", label)}${sub(c, table)}</li>`;
  const subjects = Object.keys(disciplines).filter(d => count(d)).map(d => group(d, disciplines[d], types)).join("");
  return `<nav class="nav-group" aria-label="分类"><h2 class="nav-title">分类</h2><ul class="nav-list">
  <li>${link("", "", "全部博客")}<ul class="nav-list">${subjects}</ul></li>
  ${count("problems") ? group("problems", "杂题", STATUSES) : ""}
</ul></nav>
<nav class="nav-group" aria-label="标签" data-tags-group hidden><h2 class="nav-title">标签</h2><div class="tag-cloud" data-tags></div></nav>`;
}

function sortNav(cat) {
  const sort = defaultSort(cat);
  return `<nav class="nav-group" aria-label="排序"><h2 class="nav-title">排序</h2><ul class="nav-list">${Object.entries(SORTS).map(([key, label]) =>
    `<li${sortHidden(key, cat) ? " hidden" : ""}><button type="button" class="nav-link" data-sort="${key}" aria-pressed="${key === sort}">${label}</button></li>`).join("")}</ul></nav>`;
}

// 列表右侧的小字：当前视图里没体现出来的归属（全部博客里显示「数学 · 专题」，学科页只显示类型）
function itemLabel(post, cat) {
  if (post.kind === "problem") return [post.statusName, post.disciplineName].filter(Boolean).join(" · ");
  return cat ? post.typeName : `${post.disciplineName} · ${post.typeName}`;
}

function listItem(post, cat) {
  const label = itemLabel(post, cat);
  // 杂题：上面一行小字（编号、状态、学科、日期），下面直接是题目，太长的由样式截断
  if (post.kind === "problem") {
    return `<li><a class="item prob" href="${post.url}"><span class="d"><span class="no">${post.number}</span>` +
      `${label ? `<span class="k">${escapeHtml(label)}</span>` : ""}<time datetime="${post.date}">${formatDate(post.date)}</time></span>` +
      `<div class="q">${post.summaryHtml}</div></a></li>`;
  }
  return `<li><a class="item" href="${post.url}"><span class="t">${escapeHtml(post.title)}</span>` +
    (post.summaryHtml ? `<span class="s">${post.summaryHtml}</span>` : "") +
    `<span class="d">${label ? `<span class="k">${escapeHtml(label)}</span>` : ""}<time datetime="${post.date}">${formatDate(post.date.slice(5))}</time></span></a></li>`;
}

function yearGroups(list) {
  const groups = [];
  for (const post of list) {
    const y = post.date.slice(0, 4);
    if (groups.at(-1)?.y !== y) groups.push({ y, items: [] });
    groups.at(-1).items.push(post);
  }
  return groups;
}

// 一个索引页面，三种视图：全部博客 / 某学科 / 杂题。类型、标签、排序由 app.js 按地址参数在页内筛选
function indexPage({ taxonomy, posts, cat, pagePath, canonical, ctx }) {
  const problems = cat === "problems";
  const list = posts.filter(p => inCat(p, cat)).sort(problems ? byNumber : byNewest);
  const groups = yearGroups(list);
  const name = problems ? "杂题" : taxonomy.disciplines[cat] || "";
  const nav = catNav(taxonomy, posts, cat);
  const unit = problems ? "题" : "篇";
  const empty = problems ? "还没有杂题。" : "这个分类还没有文章。";
  const listHtml = !list.length ? `<p class="empty">${empty}</p>`
    : problems ? `<ul class="list flat">${list.map(p => listItem(p, cat)).join("")}</ul>`
    : groups.map(g => `<section class="year"><h2 class="y" id="y${g.y}">${g.y}</h2><ul class="list">${g.items.map(p => listItem(p, cat)).join("")}</ul></section>`).join("\n");
  const data = {
    site: SITE.title,
    cats: taxonomy.disciplines,
    types: taxonomy.types,
    statuses: STATUSES,
    sorts: SORTS,
    posts: posts.map(p => ({
      t: p.title, u: p.url, d: p.date, up: p.updated || undefined, s: p.summaryHtml, k: p.kind,
      f: p.discipline || undefined, ty: typeOf(p) || undefined, g: p.tags.length ? p.tags : undefined, n: p.number || undefined,
    })),
  };

  const content = render("index", {
    site: SITE,
    nav: nav + "\n" + sortNav(cat),
    years: problems ? "" : groups.map(g => `<li><a class="nav-link" href="#y${g.y}"><span>${g.y}</span><span class="n">${g.items.length}</span></a></li>`).join(""),
    icons: headIcons("cats"),
    filterHidden: cat ? "" : " hidden",
    yearsHidden: groups.length && !problems ? "" : " hidden",
    filterName: name,
    count: list.length,
    unit,
    randomHidden: problems && list.length ? "" : " hidden",
    updated: formatDate(SITE.updated),
    list: listHtml,
    data: JSON.stringify(data).replace(/</g, "\\u003c"),
  });

  return page({
    ctx,
    title: name,
    description: problems ? "Ethan Xu 的杂题档案：做过、遇到过、值得回顾的题目。" : name ? `${name}：${SITE.description}` : SITE.description,
    path: pagePath,
    canonical,
    content,
    bodyClass: "page-index has-aside",
    head: '<meta property="og:type" content="website">',
    mbar: `<a class="mt" href="/">${escapeHtml(SITE.title)}</a>${headIcons("cats").replace(" data-aside-dup", "")}`,
    utils: utilsHtml({ href: SITE.hub, icon: "home", label: "回到主站 yang181969.com" }),
    pagePanels: `<div class="panel" id="panel-cats" role="dialog" aria-modal="false" aria-label="分类、标签与排序" hidden>\n${nav}\n<hr class="sep">\n${sortNav(cat)}\n</div>`,
  });
}

// ============================================================
// 正文页
// ============================================================
function tocNav(headings) {
  if (headings.length < 2) return "";
  const min = Math.min(...headings.map(h => h.level));
  return `<nav class="nav-group" aria-label="目录"><h2 class="nav-title">目录</h2><ul class="nav-list">${headings.map(h =>
    `<li class="lv${h.level - min + 1}"><a class="nav-link" href="#${encodeURIComponent(h.id)}" data-toc="${escapeHtml(h.id)}"><span>${h.html}</span></a></li>`).join("")}</ul></nav>`;
}

// 杂题最后的「用到的知识」：文中引用过的知识库条目（按出现顺序，点开侧栏）、标签；都没有就不显示
function knowledgeSection(post, kb, tagLine) {
  const ids = [...new Set(refsIn(post.html).filter(n => n.startsWith("kb:")).map(n => n.slice(3)))];
  const rows = [
    ["公式定理", ids.map(id => `<span class="xref xref--kb" data-xref="kb" data-kb="${escapeHtml(id)}" role="button" tabindex="0">${escapeHtml(kb?.titleOf(id) || id)}</span>`).join("")],
    ["标签", tagLine],
  ].filter(([, v]) => v);
  return rows.length ? `<section class="know-end"><h2>用到的知识</h2>${rows.map(([k, v]) => `<div class="row"><span class="k">${k}</span><div>${v}</div></div>`).join("")}</section>` : "";
}

export function postPage(post, ctx) {
  const { bySlug, warnings, problems = [] } = ctx;
  const isProblem = post.kind === "problem", isDiary = post.kind === "diary";
  const parts = isProblem ? splitStatement(post.html, post.number, post.name) : null;
  const toc = tocNav(parts?.headingId ? post.headings.filter(h => h.id !== parts.headingId) : post.headings);
  const backUrl = isProblem ? "/problems/" : "/";

  const catLine = isDiary ? "日记 · 只存在本机"
    : isProblem ? `<a href="/problems/">杂题</a>`
    : `<a href="${catUrl(post.discipline)}">${escapeHtml(post.disciplineName)}</a> · ` +
      `<a href="${escapeHtml(`${catUrl(post.discipline)}?type=${post.type}`)}">${escapeHtml(post.typeName)}</a>`;
  // 「修订于」：写了修订记录的可以点，在右侧栏打开；内容放在旁边的 template 里（没有 JS 时就是普通的字）
  const updated = !post.updated ? "" : (text => post.revHtml
    ? `<button type="button" class="xref xref--rev" data-xref="rev" title="查看修订记录">${text}</button><template id="rev-tpl">${post.revHtml}</template>` : text
  )(`修订于 <time datetime="${post.updated}">${formatDate(post.updated)}</time>`);
  const dateLine = (isDiary ? "" : `发布于 <time datetime="${post.date}">${formatDate(post.date)}</time>${updated ? ` · ${updated}` : ""} · `) +
    `<span${post.formulas ? ` title="不含公式，另有 ${post.formulas} 个公式"` : ""}>${post.words.toLocaleString("en-US")} 字</span>`;
  // 标签：点了回到对应索引并按这个标签筛选
  const tagBase = isProblem ? "/problems/" : "/";
  const tagLine = post.tags.length
    ? `<p class="post-tags">${post.tags.map(t => `<a href="${escapeHtml(`${tagBase}?tags=${encodeURIComponent(t)}`)}">${escapeHtml(t)}</a>`).join("")}</p>`
    : "";

  // 页眉和正文。杂题：顶部小字是状态和日期，正文从题目开始，题目下面一行是难度、用时、来源、成文，
  // 最后是「用到的知识」。都放在 #prose 里（侧栏、后台预览只认它的子元素）
  let header, bodyHtml;
  if (isProblem) {
    const article = post.article && bySlug.get(post.article);
    if (post.article && !article) warnings.push(`${post.where}：article 里的「${post.article}」找不到对应文章`);
    const top = [catLine, escapeHtml(post.statusName), `<time datetime="${post.date}">${formatDate(post.date)}</time>`,
      updated].filter(Boolean);
    header = `            <p class="post-cat">${top.join(" · ")}</p>\n` +
      `            <h1 class="sr-only">杂题 ${post.number}${post.name ? ` ${escapeHtml(post.name)}` : ""}</h1>`;
    // 来源里的「杂题 3」链到那道题
    const source = escapeHtml(post.source).replace(/杂题\s*\d{1,4}(?!\d)/g, m => {
      const target = findPost(ctx.kb?.posts, m);
      return target && target.slug !== post.slug ? `<a href="${target.url}">${m}</a>` : m;
    });
    const meta = [
      post.difficulty ? `<span class="stars" role="img" aria-label="难度 ${post.difficulty} / 5">${"★".repeat(post.difficulty)}${"☆".repeat(5 - post.difficulty)}</span>` : "",
      /^\d+$/.test(post.time) ? `${post.time} 分钟` : escapeHtml(post.time),
      source && `来源：${source}${post.sourceVerified ? "" : ' <span class="unverified">待核实</span>'}`,
      article ? `成文：<a href="${article.url}">${escapeHtml(article.title)}</a>` : "",
    ].filter(Boolean);
    bodyHtml = [parts.statement, meta.length ? `<p class="q-meta">${meta.map(x => `<span class="i">${x}</span>`).join("")}</p>` : "", parts.rest,
      knowledgeSection(post, ctx.kb, tagLine)].filter(Boolean).join("\n");
  } else {
    header = `            <p class="post-cat">${catLine}</p>
            <h1 class="post-title">${escapeHtml(post.title)}</h1>
            <p class="post-date">${dateLine}</p>
${tagLine}
            <hr class="post-rule">`;
    bodyHtml = post.html;
  }

  // 落款：署名；文件头写了 written（写于）/ place（地点）才显示第二行。杂题是档案，不落款
  const signLine = [post.place, post.written && formatDate(post.written)].filter(Boolean).map(escapeHtml).join(" · ");
  const sign = isProblem || isDiary ? "" : `<div class="sign"><div class="name">${escapeHtml(SITE.name)}</div>${signLine ? `<div>${signLine}</div>` : ""}</div>`;

  // 延伸阅读：文件头 related: slug1, slug2；相关杂题：哪些杂题的 article 指向这篇
  const related = post.related.map(slug => {
    const target = bySlug.get(slug);
    if (!target) warnings.push(`${post.where}：related 里的「${slug}」找不到对应文章`);
    return target;
  }).filter(Boolean);
  const fromProblems = isProblem ? [] : problems.filter(p => p.article === post.slug);
  const section = (title, items) => items.length
    ? `<section class="after" aria-label="${title}"><h2>${title}</h2><ul>${items.join("")}</ul></section>` : "";
  const after = section("延伸阅读", related.map(r => `<li><a href="${r.url}">${escapeHtml(r.title)}</a></li>`)) +
    section("相关杂题", fromProblems.map(p => `<li><a href="${p.url}"><span class="no">${p.number}</span>${p.name ? escapeHtml(p.name) : p.leadHtml}</a></li>`));

  const content = render("post", {
    backUrl,
    backText: isProblem ? "杂题索引" : "文章索引",
    tocNav: toc,
    icons: headIcons(toc ? "toc" : ""),
    header,
    bodyHtml,
    sign,
    after,
  });

  return page({
    ctx,
    title: post.name && isProblem ? `${post.number} ${post.name}` : post.title,
    description: post.summaryText.slice(0, 120),
    path: post.url,
    content: content + panelData(post.html + post.revHtml, ctx),
    bodyClass: `page-post${isProblem ? " page-problem" : ""}${toc ? " has-aside" : ""}`,
    head: `<meta property="og:type" content="article">\n  <meta property="article:published_time" content="${post.date}">`,
    mbar: `<a class="back" href="${backUrl}" data-back>${backSvg}索引</a>${headIcons(toc ? "toc" : "").replace(" data-aside-dup", "")}`,
    utils: utilsHtml({ href: backUrl, data: true, icon: "back", label: isProblem ? "返回杂题索引" : "返回文章索引" }),
    pagePanels: toc ? `<div class="panel" id="panel-toc" role="dialog" aria-modal="false" aria-label="目录" hidden>\n${toc}\n</div>` : "",
  });
}

// ============================================================
// 资源：图片、纸纹、KaTeX、SCSS、JS
// ============================================================
function buildAssets() {
  const assets = {};

  // 静态文件原样复制到根目录（favicon、robots.txt 等）
  fs.cpSync(path.join(SRC, "static"), DIST, { recursive: true });
  if (fs.existsSync(path.join(SRC, "assets"))) fs.cpSync(path.join(SRC, "assets"), path.join(DIST, "assets"), { recursive: true });
  paperTexture(write);

  // KaTeX：本地托管样式和字体，不依赖任何 CDN
  const katexDist = path.dirname(require.resolve("katex/dist/katex.min.css"));
  fs.cpSync(path.join(katexDist, "fonts"), path.join(DIST, "vendor/katex/fonts"), {
    recursive: true,
    filter: src => !/\.(ttf|woff)$/.test(src), // 现代浏览器只需要 woff2
  });
  const katexCss = fs.readFileSync(path.join(katexDist, "katex.min.css"), "utf8")
    .replace(/,url\(fonts\/[^)]+\.woff\) format\("woff"\)|,url\(fonts\/[^)]+\.ttf\) format\("truetype"\)/g, "");
  write("vendor/katex/katex.min.css", katexCss);
  assets.katexCss = `/vendor/katex/katex.min.css?v=${hash(katexCss)}`;

  const css = sass.compile(path.join(SRC, "scss/main.scss"), { style: "compressed" }).css;
  write("css/blog.css", css);
  assets.css = `/css/blog.css?v=${hash(css)}`;

  // prefs.js 内联进 <head>（首屏前执行），不单独输出
  for (const file of fs.readdirSync(path.join(SRC, "js"))) {
    if (file === "prefs.js") continue;
    const content = fs.readFileSync(path.join(SRC, "js", file));
    write(`js/${file}`, content);
    assets[path.basename(file, ".js").replace(/-(\w)/g, (_, c) => c.toUpperCase())] = `/js/${file}?v=${hash(content)}`;
  }
  assets.fonts = "__FONTS_CSS__";
  return assets;
}

// 页面需要的资源（写进 dist/）+ 要内联的 prefs.js。后台在完整构建失败时也靠它把预览跑起来
export function siteAssets() {
  const assets = buildAssets();
  const prefsScript = fs.readFileSync(path.join(SRC, "js", "prefs.js"), "utf8").replace(/^\/\*[\s\S]*?\*\/\s*/, "").trim();
  return { assets, prefsScript };
}

// ============================================================
// 主流程
// ============================================================
export async function build({ quiet = false } = {}) {
  const started = Date.now();
  const warnings = [];
  templateCache.clear();

  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  const { assets, prefsScript } = siteAssets();
  const taxonomy = loadTaxonomy();
  const kb = prepareKnowledge(warnings);
  const notes = loadPosts("blog", taxonomy, warnings, kb).sort(byNewest);
  const problems = loadPosts("problem", taxonomy, warnings, kb).sort(byNumber);
  const all = [...notes, ...problems];
  const bySlug = new Map(notes.map(p => [p.slug, p]));

  // 跨文章引用要等全部文章读完；知识库快照只在本机有 Knowledge 仓库时更新
  const ext = buildExtIndex(all);
  for (const p of all) finalizePost(p, ext, warnings);
  for (const r of kb.rendered.values()) { r.html = linkExternal(r.html, ext, warnings, r.where); r.proof = linkExternal(r.proof, ext, warnings, r.where); }
  for (const x of ext.values()) x.html = linkExternal(x.html, ext, [], "");
  const publicKb = publicEntries(all, kb);
  if (kb.source === "live" && writeSnapshot(ROOT, kb, publicKb)) {
    console.log(`  · 知识库快照 content/_kb.json 已更新：${publicKb.size} 个公开条目`);
  }
  const ctx = { assets, prefsScript, taxonomy, bySlug, problems, warnings, kb, ext, publicKb };

  // 先在内存里生成全部页面，最后统计用到的字、挑好字体切片再写出
  const pages = [];
  const out = (rel, html) => pages.push([rel, html]);

  // ----- 文章与杂题 -----
  for (const post of all) out(`${post.url.slice(1)}index.html`, postPage(post, ctx));

  // ----- 索引：同一个页面，不同的筛选状态 -----
  const index = (cat, pagePath, canonical) => indexPage({ taxonomy, posts: all, cat, pagePath, canonical, ctx });
  const homeHtml = index("", "/");
  out("index.html", homeHtml);
  out("notes/index.html", index("", "/notes/", "/"));
  out("archive/index.html", index("", "/archive/", "/"));
  out("problems/index.html", index("problems", "/problems/"));
  const categoryPages = Object.keys(taxonomy.disciplines).filter(d => notes.some(n => n.discipline === d));
  for (const d of categoryPages) out(`category/${d}/index.html`, index(d, `/category/${d}/`));

  // ----- 404 -----
  out("404.html", page({
    ctx, title: "页面不存在", path: "/404.html", noindex: true, content: render("404", {}), bodyClass: "page-lost",
    utils: utilsHtml({ href: "/", icon: "back", label: "回到文章索引" }),
  }));

  // ----- 字体：只带上用到的切片 -----
  // 保留内嵌索引、引用侧栏和交互时才出现的文字。
  const app = await transform(fs.readFileSync(path.join(SRC, "js/app.js"), "utf8"), {
    charset: "utf8", legalComments: "none", // 不收录源码注释中的字
  });
  // 歌单的歌名在面板里用正文和标题的字体，也要带上
  const songs = JSON.parse(fs.readFileSync(path.join(ROOT, PLAYLIST), "utf8")).tracks.map(t => t.title).join("");
  const common = homeHtml + app.code + songs +
    fs.readFileSync(path.join(DIST, "css/blog.css"), "utf8");
  const fonts = await buildFonts(withoutMathml(common), pages.map(([, html]) => withoutMathml(html)).join(""), write, hash);
  for (const [rel, html] of pages) write(rel, html.replace("__FONTS_CSS__", fonts.href));

  const stale = musicChanges();
  if (stale.length) warnings.push(`音乐播放器和主站不一致（${stale.map(x => x.to).join("、")}）：运行 npm run music:sync`);

  // ----- 给机器读的文件 -----
  // blocks：正文一段一条，[在第几个小标题下面（-1 = 第一个标题之前）, 文字]
  write("search-index.json", JSON.stringify(all.map(p => {
    const headings = p.headings.filter(h => p.kind !== "problem" || h.id !== "题目");
    return {
      title: p.title, url: p.url, date: p.date, kind: p.kind,
      category: placeLabel(p),
      tags: p.tags,
      summary: p.summaryText,
      headings: headings.map(h => ({ id: h.id, text: lineText(h.html) })),
      blocks: p.search.map(b => [headings.findIndex(h => h.id === b.head), b.text]),
    };
  })));

  const words = list => list.reduce((s, p) => s + p.words, 0);
  write("meta.json", JSON.stringify({
    site: "blog",
    name: "博客",
    url: SITE.url,
    generatedAt: new Date().toISOString(),
    updated: notes[0]?.date || null,
    counts: { notes: notes.length, problems: problems.length, words: words(notes) },
    latest: notes.slice(0, 5).map(p => ({ title: p.title, url: SITE.url + p.url, date: p.date, kind: p.kind })),
    changelog: [],
  }, null, 2));

  // 旧主站地址 → 新地址：旧路径冻结在 content/notes/_legacy.json（不随文件移动而变）
  const legacy = JSON.parse(fs.readFileSync(path.join(CONTENT, "notes", "_legacy.json"), "utf8"));
  delete legacy._说明;
  write("redirects.json", JSON.stringify(Object.fromEntries(Object.entries(legacy).map(([old, slug]) => {
    if (!bySlug.has(slug)) warnings.push(`content/notes/_legacy.json：「${slug}」找不到对应文章`);
    return [old, bySlug.get(slug)?.url || "/"];
  })), null, 2));

  const rssItems = notes.slice(0, 20).map(p => `<item>
  <title>${escapeHtml(p.title)}</title>
  <link>${SITE.url}${p.url}</link>
  <guid>${SITE.url}${p.url}</guid>
  <pubDate>${new Date(p.date + "T00:00:00+08:00").toUTCString()}</pubDate>
  <category>${escapeHtml(placeLabel(p))}</category>
  <description>${escapeHtml(p.summaryText)}</description>
</item>`).join("\n");
  write("feed.xml", `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>${escapeHtml(SITE.title)} · ${escapeHtml(SITE.name)}</title>
<link>${SITE.url}/</link>
<description>${escapeHtml(SITE.description)}</description>
<language>zh-cn</language>
${rssItems}
</channel></rss>
`);

  const urls = ["/", ...(problems.length ? ["/problems/"] : []), ...categoryPages.map(catUrl), ...all.map(p => p.url)];
  // 主站的更新页和统计页跨域读取：版本号、每天更新次数（_headers 里允许跨域）
  write("version.json", JSON.stringify({ version: SITE.version, date: SITE.updated }) + "\n");
  write("activity.json", fs.readFileSync(path.join(ROOT, "activity.json"), "utf8"));
  write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `<url><loc>${SITE.url}${u}</loc></url>`).join("\n")}
</urlset>
`);

  if (!quiet || warnings.length) {
    warnings.forEach(w => console.warn(`  ⚠ ${w}`));
    console.log(`✓ 构建完成：${notes.length} 篇博客，${problems.length} 道杂题；字体 ${fonts.files} 个切片 ${(fonts.bytes / 1024).toFixed(0)} KB；用时 ${Date.now() - started} ms`);
  }
  // ctx 给后台预览复用（资源地址、内联的 prefs.js、分类、跨文章引用的块、公开的条目）
  return { notes, problems, warnings, ctx };
}

// 直接运行（npm run build）时执行；被 dev.mjs 引入时不执行
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  build().catch(err => {
    console.error(`✗ 构建失败：${err.message}`);
    process.exit(1);
  });
}
