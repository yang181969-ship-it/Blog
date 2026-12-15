// ============================================================
// 写作后台的「作图速查」页面（/figures/）：插图代码的每种写法 + 画出来的样子
//   内容在 admin/figure-docs.js；图由 figure.mjs 画，样式是网站的 _figure.scss，动画播放器是网站的 app.js
// ============================================================
import path from "node:path";
import { fileURLToPath } from "node:url";
import katex from "katex";
import * as sass from "sass";
import { renderFigure } from "./figure.mjs";
import { FIGURE_DOCS } from "../admin/figure-docs.js";

const SCSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/scss/_figure.scss");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// 说明文字：`代码`、$公式$
const rich = s => String(s).split(/(`[^`]+`|\$[^$]+\$)/).map(p =>
  p[0] === "`" ? `<code>${esc(p.slice(1, -1))}</code>`
  : p[0] === "$" && p.length > 1 ? katex.renderToString(p.slice(1, -1), { throwOnError: false, output: "html" })
  : esc(p)).join("");

export const exampleCode = e => (e.pre ? e.pre + "\n" : "") + e.code;

function card(e) {
  // 预览不按 size 缩小（卡片里本来就小）
  const { html } = renderFigure(exampleCode(e).replace(/^size .*$/m, ""), { katex });
  const search = [e.sig, e.note, e.code].join(" ").toLowerCase();
  return `<article class="card" data-search="${esc(search)}">
    <div class="pic prose">${html}</div>
    <div class="txt">
      <h3><code>${esc(e.sig)}</code></h3>
      <p>${rich(e.note)}</p>
      <pre>${e.pre ? `<span class="pre">${esc(e.pre)}</span>\n` : ""}<span class="main">${esc(e.code)}</span></pre>
      <button type="button" data-copy="${esc(e.code)}">复制</button>${e.pre ? `<button type="button" data-copy="${esc(exampleCode(e))}">复制整段</button>` : ""}
    </div>
  </article>`;
}

export function figureSheetPage({ katexCss, appJs, base }) {
  const css = sass.compile(SCSS, { style: "compressed" }).css;
  const sections = FIGURE_DOCS.map(([name, note, items], i) => `<section id="s${i + 1}"><h2>${esc(name)}</h2>${note ? `<p class="note">${rich(note)}</p>` : ""}
  <div class="cards">${items.map(card).join("\n")}</div></section>`).join("\n");
  return `<!DOCTYPE html>
<html lang="zh-CN" data-mode="light">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>作图速查 · 写作后台</title>
<link rel="icon" href="/favicon-32.png" type="image/png">
<link rel="stylesheet" href="${esc(katexCss)}">
<script>try { document.documentElement.dataset.mode = JSON.parse(localStorage.getItem("admin-prefs") || "{}").mode || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); } catch {}</script>
<style>
  :root { --bg: #F4F2EC; --paper: #FBFAF6; --ink: #2B2B28; --muted: #6E6F69; --line: #E2DFD6; --key: #6E4A8E; --band: #EFECE4;
    --line-strong: color-mix(in srgb, var(--ink) 22%, transparent); --hover: color-mix(in srgb, var(--ink) 7%, transparent); --press: color-mix(in srgb, var(--ink) 10%, transparent);
    --t: .22s; --t-fast: .15s; --f-ui: system-ui, "Microsoft YaHei UI", sans-serif; --f-mono: Consolas, "Cascadia Mono", "Microsoft YaHei UI", monospace; }
  [data-mode="dark"] { --bg: #1C1D1F; --paper: #26282A; --ink: #D6D6CF; --muted: #9C9D97; --line: #3A3C3E; --key: #CBA8E6; --band: #2E3032; }
  * { box-sizing: border-box; }
  html { scroll-padding-top: 110px; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 14px/1.6 var(--f-ui); }
  header { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; padding: 12px 28px; background: var(--bg); border-bottom: 1px solid var(--line); }
  header h1 { margin: 0; font-size: 17px; }
  header input { flex: 1; max-width: 360px; padding: 6px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--paper); color: var(--ink); font: inherit; }
  header .links { margin-left: auto; display: flex; gap: 16px; }
  header a { color: var(--muted); text-decoration: none; }
  header a:hover { color: var(--ink); }
  nav { flex-basis: 100%; display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 13px; }
  main { max-width: 1240px; margin: 0 auto; padding: 8px 28px 80px; }
  section { margin-top: 28px; }
  h2 { font-size: 16px; margin: 0 0 4px; }
  .note { margin: 0 0 10px; color: var(--muted); }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 540px), 1fr)); gap: 12px; }
  .card { display: grid; grid-template-columns: 210px minmax(0, 1fr); gap: 18px; padding: 14px 16px; background: var(--paper); border: 1px solid var(--line); border-radius: 8px; }
  .card[hidden], section[hidden] { display: none; }
  .pic { align-self: center; min-width: 0; }
  .fig-ctl { font-size: 12px; }
  .fig-ctl button { width: 24px; height: 24px; }
  .fig-dots { margin-left: 2px; }
  .fig-cap { font-size: 12.5px; }
  h3 { margin: 0; font-size: 14px; }
  h3 code { color: var(--key); font-weight: 600; font-size: 14px; }
  .txt p { margin: 2px 0 8px; }
  code, pre { font: 13px/1.6 var(--f-mono); }
  .txt p code { padding: 0 .25em; background: var(--band); border-radius: 3px; }
  pre { margin: 0 0 8px; padding: 8px 10px; background: var(--band); border-radius: 6px; white-space: pre-wrap; overflow-wrap: anywhere; }
  pre .pre { color: var(--muted); }
  .txt button { margin-right: 6px; padding: 2px 10px; font: inherit; font-size: 12.5px; color: var(--muted); background: none; border: 1px solid var(--line); border-radius: 5px; cursor: pointer; }
  .txt button:hover { color: var(--ink); background: var(--hover); }
  .empty { display: none; color: var(--muted); margin-top: 40px; text-align: center; }
  @media (max-width: 560px) { .card { grid-template-columns: 1fr; } .pic { width: 210px; justify-self: center; } }
</style>
<style>${css}
  .pic .fig { margin: 0 auto; }</style>
<script defer src="${esc(appJs)}"></script>
</head>
<body>
<!-- app.js（播放器）需要的遮罩元素，这一页用不到 -->
<div id="scrim" hidden></div>
<header><h1>作图速查</h1><input type="search" id="q" placeholder="搜索：写法或中文说明，如 垂线、circle、虚线" autofocus>
  <span class="links"><a href="${esc(base)}cheatsheet/">代码表</a><a href="${esc(base)}">← 回到写作后台</a></span>
  <nav>${FIGURE_DOCS.map(([name], i) => `<a href="#s${i + 1}">${esc(name)}</a>`).join("")}</nav></header>
<main>
<p class="note">插图写在 <code>::: figure 名称 {#id}</code> 块里的 <code>figure</code> 代码块中，一行一步。代码里灰色的几行是准备工作，其余是这一条要看的写法；「复制」只复制后者。</p>
${sections}
<p class="empty" id="empty">没有找到</p>
</main>
<script>
  const q = document.getElementById("q");
  q.addEventListener("input", () => {
    const words = q.value.trim().toLowerCase().split(/\\s+/).filter(Boolean);
    let any = false;
    for (const sec of document.querySelectorAll("section")) {
      let shown = 0;
      for (const c of sec.querySelectorAll(".card")) {
        c.hidden = !words.every(w => c.dataset.search.includes(w));
        if (!c.hidden) shown++;
      }
      sec.hidden = !shown;
      any ||= !!shown;
    }
    document.getElementById("empty").style.display = any ? "none" : "block";
  });
  document.addEventListener("click", async e => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    const label = b.textContent;
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "已复制"; }
    catch { b.textContent = "复制失败"; }
    setTimeout(() => { b.textContent = label; }, 1200);
  });
</script>
</body>
</html>`;
}
