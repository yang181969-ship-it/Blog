// ============================================================
// 博客构建脚本：content/ + src/ → dist/
//
//   npm run build   完整构建一次（Cloudflare Pages 也运行这一条）
//   npm run dev     本地预览：构建 + 本地服务器 + 改文件自动刷新（scripts/dev.mjs）
//
// 做的事情，按顺序：
//   1. 清空 dist/，复制静态文件、图片和 KaTeX 的样式与字体
//   2. 编译 SCSS，复制 JS；按文件内容算出版本号（?v=），浏览器缓存永远不会拿到旧文件
//   3. 读取 content/notes/**/*.md：YAML 文件头 + Markdown 正文
//   4. Markdown → HTML，公式在这一步由 KaTeX 渲染好，目录也在这一步生成
//   5. 套进 src/templates/ 里手写的模板，每篇笔记输出一个真实的页面
//   6. 输出列表页、分类页、首页、404，以及给机器读的文件：
//        search-index.json  站内搜索
//        meta.json          给主站 yang181969.com 汇总统计和更新日志
//        redirects.json     旧站地址 → 新地址，给主站做旧链接跳转
//        feed.xml           RSS 订阅
//        sitemap.xml        给搜索引擎
// ============================================================

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import MarkdownIt from "markdown-it";
import katex from "katex";
import * as sass from "sass";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const CONTENT = path.join(ROOT, "content");
const SRC = path.join(ROOT, "src");

export const SITE = {
  name: "Ethan Xu",
  title: "Ethan Xu 的笔记本",
  tagline: "Notes · Blog",
  description: "数学、物理与生活的笔记本。",
  url: "https://blog.yang181969.com",
  hub: "https://yang181969.com",
  lang: "zh-CN",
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
function parseFrontMatter(source, file) {
  const text = source.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const match = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) throw new Error(`${file}：缺少文件头（开头两行 --- 之间的 title / slug / date）`);
  const data = {};
  for (const line of match[1].split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const m = line.match(/^([\w-]+):\s*(.*)$/);
    if (!m) throw new Error(`${file}：文件头这一行看不懂：「${line}」`);
    data[m[1]] = m[2].trim().replace(/^(["'])(.*)\1$/, "$2");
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
function findMathEnd(src, delimiter, start, max) {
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

function renderTex(tex, displayMode, env) {
  try {
    return katex.renderToString(tex, { displayMode, throwOnError: true, strict: false, output: "html" });
  } catch (err) {
    env.warnings?.push(`公式有误：${err.message.split("\n")[0]}\n      ${tex.trim().slice(0, 80)}`);
    return katex.renderToString(tex, { displayMode, throwOnError: false, strict: false, output: "html" });
  }
}

function createMarkdown() {
  const md = new MarkdownIt({ html: false, breaks: true, linkify: false, typographer: false });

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
      token.meta = { display };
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

  md.renderer.rules.math_inline = (tokens, idx, _o, env) =>
    renderTex(tokens[idx].content, tokens[idx].meta.display, env);
  md.renderer.rules.math_block = (tokens, idx, _o, env) =>
    `<div class="formula">${renderTex(tokens[idx].content, true, env)}</div>\n`;

  // 表格包一层：窄屏横向滚动，不撑破纸张
  md.renderer.rules.table_open = () => '<div class="table-wrap"><table>\n';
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

  // h1–h3 加锚点并收集进目录；锚点 = 标题文字（重名时加 -2、-3），分享出去的链接能看懂
  md.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const level = Number(token.tag.slice(1));
    const inline = tokens[idx + 1];
    if (env.headings && level <= 3) {
      const text = inline.children.map(child =>
        child.type === "math_inline" ? "" : child.content).join("").trim();
      const base = text.replace(/[\s.:：，,、]+/g, "-").replace(/[^\w一-龥-]/g, "")
        .replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || `section-${env.headings.length + 1}`;
      let id = base;
      for (let n = 2; env.headings.some(h => h.id === id); n++) id = `${base}-${n}`;
      token.attrSet("id", id);
      env.headings.push({ level, id, html: md.renderer.renderInline(inline.children, options, env) });
    }
    return self.renderToken(tokens, idx, options);
  };

  return md;
}

const md = createMarkdown();

// 纯文字（给摘要、搜索、字数统计用）：去掉公式、代码和 Markdown 符号
function plainText(markdown) {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]/g, " ")
    .replace(/\$[^$\n]*\$|\\\([\s\S]*?\\\)/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/[*_`>|#-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// 字数：中文按字，英文按词
function countWords(text) {
  const cjk = (text.match(/[一-龥]/g) || []).length;
  const latin = (text.replace(/[一-龥]/g, " ").match(/[A-Za-z0-9]+/g) || []).length;
  return cjk + latin;
}

// 摘要：文件头写了 summary 就用它，否则取正文第一段（保留行内公式）
function firstParagraph(markdown) {
  for (const block of markdown.split(/\n\s*\n/)) {
    const t = block.trim();
    if (!t || /^(#|\$\$|\\\[|```|\||>|-\s|\d+\.\s|!\[)/.test(t)) continue;
    return t;
  }
  return "";
}

// ============================================================
// 读取笔记
// ============================================================
function loadCategories() {
  const file = path.join(CONTENT, "notes", "_categories.json");
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  delete raw._说明;
  return raw;
}

function loadNotes(categories, warnings) {
  const dir = path.join(CONTENT, "notes");
  const notes = walk(dir, ".md")
    .filter(file => !path.basename(file).startsWith("_"))
    .map(file => {
      const rel = toPosix(path.relative(dir, file));
      const { data, body } = parseFrontMatter(fs.readFileSync(file, "utf8"), `content/notes/${rel}`);
      const folder = path.posix.dirname(rel);
      const subject = folder.split("/")[0];
      const where = `content/notes/${rel}`;

      if (!data.title) throw new Error(`${where}：文件头缺少 title`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date || "")) throw new Error(`${where}：date 要写成 2026-04-19 这样的格式`);
      if (!categories[folder]) throw new Error(`${where}：文件夹「${folder}」还没有中文名，请在 content/notes/_categories.json 里补一行`);
      if (!data.slug) warnings.push(`${where}：没有写 slug，暂时用文件名作网址`);
      const slug = data.slug || path.basename(rel, ".md");
      if (!/^[\w一-龥-]+$/.test(slug)) throw new Error(`${where}：slug 只能用字母、数字、中文和 -`);

      const env = { headings: [], warnings: [] };
      const html = md.render(body, env);
      const summarySource = data.summary || firstParagraph(body);
      const text = plainText(body);
      env.warnings.forEach(w => warnings.push(`${where}：${w}`));

      return {
        title: data.title,
        slug,
        date: data.date,
        updated: data.updated || "",
        url: `/notes/${slug}/`,
        folder,
        subject,
        subjectName: categories[subject] || subject,
        categoryName: categories[folder],
        html,
        headings: env.headings,
        summaryHtml: md.renderInline(summarySource, { warnings: [] }),
        summaryText: plainText(summarySource),
        text,
        words: countWords(text),
        // 旧站地址：content/<学科>/<分类>/<文件名>.md
        legacyPath: `content/${rel}`,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, "zh"));

  const seen = new Map();
  for (const note of notes) {
    if (seen.has(note.slug)) throw new Error(`slug 重复：「${note.slug}」同时用在 ${seen.get(note.slug)} 和 ${note.legacyPath}`);
    seen.set(note.slug, note.legacyPath);
  }
  return notes;
}

// ============================================================
// 模板：{{ key }} 转义输出，{{{ key }}} 原样输出，{{> name }} 引入 src/templates/partials/name.html
// 列表、导航这类重复结构在下面用 JS 拼好再传进模板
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
  return html
    .replace(/\{\{\{\s*([\w.]+)\s*\}\}\}/g, (_, key) => lookup(key) ?? "")
    .replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key) => escapeHtml(lookup(key) ?? ""));
}

// ============================================================
// 页面外壳：导航高亮在构建时就决定好，不需要 JS
// ============================================================
const ICONS = {
  home: '<path d="M3 9.5L12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1V9.5z"/>',
  notes: '<path d="M2 6h4M2 10h4M2 14h4M2 18h4"/><rect x="6" y="3" width="16" height="18" rx="2"/><path d="M10 8h8M10 12h8M10 16h5"/>',
  archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/>',
};
const NAV = [
  { key: "home", label: "首页", href: "/" },
  { key: "notes", label: "笔记", href: "/notes/" },
  { key: "archive", label: "归档", href: "/archive/" },
];

function navHtml(active) {
  return NAV.map(item => {
    const on = item.key === active;
    return `<a href="${item.href}" class="nav-link${on ? " active" : ""}"${on ? ' aria-current="page"' : ""} aria-label="${item.label}" title="${item.label}">` +
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[item.key]}</svg>` +
      `<span class="nav-label">${item.label}</span></a>`;
  }).join("\n");
}

function page({ title, description, path: pagePath, nav, content, bodyClass = "", head = "", scripts = "", assets }) {
  const fullTitle = title ? `${title} · ${SITE.name}` : SITE.title;
  return render("base", {
    site: SITE,
    title: fullTitle,
    ogTitle: title || SITE.title,
    description: description || SITE.description,
    canonical: SITE.url + pagePath,
    nav: navHtml(nav),
    content,
    bodyClass,
    head,
    scripts,
    assets,
    year: new Date().getFullYear(),
  });
}

// ============================================================
// 各类页面的内容片段
// ============================================================
function noteListItem(note) {
  return `<li class="note-row">
  <a class="note-row__link" href="${note.url}">
    <time class="note-row__date" datetime="${note.date}">${formatDate(note.date)}</time>
    <span class="note-row__main">
      <span class="note-row__title">${escapeHtml(note.title)}</span>
      <span class="note-row__summary">${note.summaryHtml}</span>
    </span>
    <span class="chip">${escapeHtml(note.categoryName)}</span>
  </a>
</li>`;
}

function groupByYear(notes) {
  const groups = new Map();
  for (const note of notes) {
    const year = note.date.slice(0, 4);
    if (!groups.has(year)) groups.set(year, []);
    groups.get(year).push(note);
  }
  return [...groups].map(([year, items]) => `<section class="year-group">
  <h2 class="year-group__title">${year}<span>${items.length} 篇</span></h2>
  <ol class="note-rows">${items.map(noteListItem).join("\n")}</ol>
</section>`).join("\n");
}

// 分类树：学科（数学 / 物理 / 工具）下面挂具体分类，带篇数
function categoryTree(categories, notes, activeFolder = "") {
  const count = folder => notes.filter(n => n.folder === folder || n.folder.startsWith(folder + "/")).length;
  const subjects = Object.keys(categories).filter(key => !key.includes("/"));
  const link = (folder, label, n, cls) =>
    `<a class="${cls}${folder === activeFolder ? " active" : ""}" href="${folder ? `/category/${folder}/` : "/notes/"}"${folder === activeFolder ? ' aria-current="page"' : ""}>` +
    `<span>${escapeHtml(label)}</span><span class="cat-count">${n}</span></a>`;
  const blocks = subjects.map(subject => {
    const children = Object.keys(categories).filter(key => key.startsWith(subject + "/") && count(key) > 0);
    if (!count(subject)) return "";
    return `<li>${link(subject, categories[subject], count(subject), "cat-subject")}
      <ul>${children.map(key => `<li>${link(key, categories[key], count(key), "cat-leaf")}</li>`).join("")}</ul></li>`;
  });
  return `<nav class="cat-tree" aria-label="笔记分类"><ul>
  <li>${link("", "全部笔记", notes.length, "cat-subject")}</li>
  ${blocks.join("\n")}
</ul></nav>`;
}

function tocHtml(headings) {
  if (headings.length < 2) return "";
  const min = Math.min(...headings.map(h => h.level));
  const items = headings.map(h =>
    `<li class="toc-l${h.level - min + 1}"><a href="#${escapeHtml(h.id)}" data-toc-target="${escapeHtml(h.id)}">${h.html}</a></li>`).join("\n");
  return `<details class="toc paper" open data-toc>
  <summary class="toc__title">目录</summary>
  <ol class="toc__list">${items}</ol>
</details>`;
}

function readingTime(words) {
  return Math.max(1, Math.round(words / 400));
}

// ============================================================
// 资源：SCSS、JS、图片、KaTeX
// ============================================================
function buildAssets() {
  const assets = {};

  // 静态文件原样复制到根目录（favicon、_headers 等）
  fs.cpSync(path.join(SRC, "static"), DIST, { recursive: true });
  fs.cpSync(path.join(SRC, "assets"), path.join(DIST, "assets"), { recursive: true });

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

  for (const file of fs.readdirSync(path.join(SRC, "js"))) {
    const content = fs.readFileSync(path.join(SRC, "js", file));
    write(`js/${file}`, content);
    assets[path.basename(file, ".js").replace(/-(\w)/g, (_, c) => c.toUpperCase())] = `/js/${file}?v=${hash(content)}`;
  }
  return assets;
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

  const assets = buildAssets();
  const categories = loadCategories();
  const notes = loadNotes(categories, warnings);
  const common = { assets };

  // ----- 单篇笔记 -----
  notes.forEach((note, index) => {
    const newer = notes[index - 1];
    const older = notes[index + 1];
    const pager = [
      older ? `<a class="pager__link pager__link--prev" href="${older.url}"><span>上一篇</span>${escapeHtml(older.title)}</a>` : "<span></span>",
      newer ? `<a class="pager__link pager__link--next" href="${newer.url}"><span>下一篇</span>${escapeHtml(newer.title)}</a>` : "<span></span>",
    ].join("");
    const content = render("post", {
      note,
      date: formatDate(note.date),
      updated: note.updated ? `<span>修订于 ${formatDate(note.updated)}</span>` : "",
      minutes: readingTime(note.words),
      categoryUrl: `/category/${note.folder}/`,
      toc: tocHtml(note.headings),
      pager,
    });
    write(`notes/${note.slug}/index.html`, page({
      ...common,
      title: note.title,
      description: note.summaryText.slice(0, 120),
      path: note.url,
      nav: "notes",
      content,
      bodyClass: "page-post",
      head: `<link rel="stylesheet" href="${assets.katexCss}">\n  <meta property="og:type" content="article">`,
      scripts: `<script defer src="${assets.post}"></script>`,
    }));
  });

  // ----- 笔记列表与分类页 -----
  const listPage = (folder, heading, list) => render("notes", {
    heading,
    count: list.length,
    tree: categoryTree(categories, notes, folder),
    list: list.length ? groupByYear(list) : '<p class="empty">这个分类还没有笔记。</p>',
  });
  write("notes/index.html", page({
    ...common, title: "笔记", path: "/notes/", nav: "notes",
    content: listPage("", "全部笔记", notes),
    head: `<link rel="stylesheet" href="${assets.katexCss}">`,
  }));
  for (const folder of Object.keys(categories)) {
    const list = notes.filter(n => n.folder === folder || n.folder.startsWith(folder + "/"));
    if (!list.length) continue;
    const name = folder.includes("/") ? `${categories[folder.split("/")[0]]} · ${categories[folder]}` : categories[folder];
    write(`category/${folder}/index.html`, page({
      ...common, title: name, path: `/category/${folder}/`, nav: "notes",
      content: listPage(folder, name, list),
      head: `<link rel="stylesheet" href="${assets.katexCss}">`,
    }));
  }

  // ----- 归档：按年月的紧凑目录 -----
  const months = new Map();
  for (const note of notes) {
    const key = note.date.slice(0, 7);
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(note);
  }
  const archive = [...months].map(([key, items]) => `<section class="archive-month">
  <h2>${key.slice(0, 4)} 年 ${Number(key.slice(5))} 月</h2>
  <ul>${items.map(n => `<li><time datetime="${n.date}">${n.date.slice(8)} 日</time><a href="${n.url}">${escapeHtml(n.title)}</a><span class="chip">${escapeHtml(n.categoryName)}</span></li>`).join("")}</ul>
</section>`).join("\n");
  write("archive/index.html", page({
    ...common, title: "归档", path: "/archive/", nav: "archive",
    content: render("archive", { archive, count: notes.length, words: notes.reduce((s, n) => s + n.words, 0).toLocaleString("zh-CN") }),
  }));

  // ----- 首页 -----
  write("index.html", page({
    ...common, path: "/", nav: "home",
    content: render("home", {
      site: SITE,
      latest: `<ol class="note-rows">${notes.slice(0, 6).map(noteListItem).join("\n")}</ol>`,
      tree: categoryTree(categories, notes),
      count: notes.length,
    }),
    bodyClass: "page-home",
    head: `<link rel="stylesheet" href="${assets.katexCss}">`,
  }));

  // ----- 404 -----
  write("404.html", page({ ...common, title: "页面不存在", path: "/404.html", nav: "", content: render("404", {}) }));

  // ----- 给机器读的文件 -----
  write("search-index.json", JSON.stringify(notes.map(n => ({
    title: n.title, url: n.url, date: n.date, category: `${n.subjectName} · ${n.categoryName}`,
    headings: n.headings.map(h => h.html.replace(/<[^>]+>/g, "")), text: n.text,
  }))));

  write("meta.json", JSON.stringify({
    site: "blog",
    name: "博客",
    url: SITE.url,
    generatedAt: new Date().toISOString(),
    updated: notes[0]?.date || null,
    counts: { notes: notes.length, words: notes.reduce((s, n) => s + n.words, 0) },
    latest: notes.slice(0, 5).map(n => ({ title: n.title, url: SITE.url + n.url, date: n.date })),
    changelog: [],
  }, null, 2));

  write("redirects.json", JSON.stringify(Object.fromEntries(notes.map(n => [n.legacyPath, n.url])), null, 2));

  const rssItems = notes.slice(0, 20).map(n => `<item>
  <title>${escapeHtml(n.title)}</title>
  <link>${SITE.url}${n.url}</link>
  <guid>${SITE.url}${n.url}</guid>
  <pubDate>${new Date(n.date + "T00:00:00+08:00").toUTCString()}</pubDate>
  <description>${escapeHtml(n.summaryText)}</description>
</item>`).join("\n");
  write("feed.xml", `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>${escapeHtml(SITE.title)}</title>
<link>${SITE.url}/</link>
<description>${escapeHtml(SITE.description)}</description>
<language>zh-cn</language>
${rssItems}
</channel></rss>
`);

  const urls = ["/", "/notes/", "/archive/", ...notes.map(n => n.url)];
  write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `<url><loc>${SITE.url}${u}</loc></url>`).join("\n")}
</urlset>
`);

  if (!quiet || warnings.length) {
    warnings.forEach(w => console.warn(`  ⚠ ${w}`));
    console.log(`✓ 构建完成：${notes.length} 篇笔记，用时 ${Date.now() - started} ms`);
  }
  return { notes, warnings };
}

// 直接运行（npm run build）时执行；被 dev.mjs 引入时不执行
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  build().catch(err => {
    console.error(`✗ 构建失败：${err.message}`);
    process.exit(1);
  });
}
