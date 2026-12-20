// ============================================================
// 写作后台的「代码表」页面（/cheatsheet/）：网站认识的所有 LaTeX 命令 + 渲染效果 + 对应的缩写
//   命令来自 admin/latex-catalog.js，自己的缩写来自 admin/snippets.json，
//   输入时的自动转换来自 admin/writing.js。按当前写作偏好显示
// ============================================================
import katex from "katex";
import { CATALOG } from "../admin/latex-catalog.js";
import { SNIPPETS, snippetTemplate, IME_IN_MATH, asciiCommand } from "../admin/latex-commands.js";
import { notationFields, symbolTex } from "../admin/writing.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// 依次试：行内、块级（align* 之类只能块级）、把 □ 换成 x（\text{} 里不能放 □）
function tex(src) {
  for (const [s, displayMode] of [[src, false], [src, true], [src.replaceAll("\\square", "x"), false], [src.replaceAll("\\square", "x"), true]]) {
    try {
      return katex.renderToString(s, { throwOnError: true, strict: false, output: "html", displayMode });
    } catch { /* 换一种再试 */ }
  }
  return '<span class="none">—</span>';
}
// 输入法符号换成半角以后的样子：单个 ^ _ { } \ 渲染不出来，配一个例子
const IME_SAMPLE = { "……": "x^2", "——": "x_1", "、": "\\alpha", "｛": "x^{10}", "｝": "x^{10}" };
// 模板的空位：#{x} 显示 x，#{} 显示 □
const fill = tpl => tpl.replace(/#\{([^}]*)\}/g, (_, x) => x || "\\square");
const code = tpl => tpl.replace(/#\{([^}]*)\}/g, (_, x) => x || "□").replace(/\n\t?/g, " ");

// 一行命令：效果 | 代码（点一下复制）| 缩写 | 说明
function line({ src, code, shorts = [], detail = "", search = "" }) {
  return `<div class="it${shorts.length ? " has" : ""}" data-search="${esc([code, ...shorts, detail, search].join(" ").toLowerCase())}">` +
    `<span class="r">${src ? tex(src) : '<span class="none">—</span>'}</span><code class="copy" title="点一下复制">${esc(code)}</code>` +
    `<span class="k">${shorts.map(s => `<code class="key">${esc(s)}</code>`).join(" ")}</span><span class="d">${esc(detail)}</span></div>`;
}
function group({ title, rare, rows }) {
  const body = `<div class="grid">${rows.join("")}</div>`;
  const count = `<small>${rows.length}</small>`;
  return rare ? `<details class="g"><summary>${esc(title)} ${count}</summary>${body}</details>`
    : `<div class="g"><h3>${esc(title)} ${count}</h3>${body}</div>`;
}

// 缩写 → 它展开成的命令（命令名的数组）；找不到单个对应的命令就是空数组
function targetsOf(tpl, byCode, byTemplate) {
  if (byCode.has(tpl)) return [byCode.get(tpl)];
  if (byTemplate.has(tpl)) return [byTemplate.get(tpl)];
  let m;
  if ((m = tpl.match(/^\\begin\{([A-Za-z*]+)\}/))) return [`begin{${m[1]}}`];
  if ((m = tpl.match(/^\\left\\([a-z]+) /))) return [`left\\${m[1]}`];
  if ((m = tpl.match(/^\\([a-z]+)_/))) return [m[1] + "_"];
  if ((m = tpl.match(/^\\([A-Za-z]+) #\{\} ?\\([A-Za-z]+)$/))) return [m[1], m[2]];
  return [];
}

function row({ render, cells, search }) {
  return `<tr data-search="${esc(search.toLowerCase())}"><td class="r">${render}</td>${cells.map(c => `<td>${c}</td>`).join("")}</tr>`;
}
function section(id, title, note, head, groups) {
  const body = groups.filter(([, rows]) => rows.length).map(([name, rows]) =>
    `<tbody>${name ? `<tr class="g"><th colspan="${head.length + 1}">${esc(name)}</th></tr>` : ""}${rows.join("")}</tbody>`).join("");
  return `<section id="${id}"><h2>${esc(title)}</h2>${note ? `<p class="note">${note}</p>` : ""}
    <table><thead><tr><th class="r">效果</th>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead>${body}</table></section>`;
}

export function cheatsheetPage({ snippets, prefs, katexCss, base }) {
  const all = CATALOG.flatMap(s => s.groups.flatMap(g => g.items));
  const byCode = new Map(all.map(it => [it.code, it.name]));
  const byTemplate = new Map(SNIPPETS.map(([name, tpl]) => [tpl, name]));
  const shortsOf = new Map();   // 命令名 → 缩写
  const addShort = (name, short) => shortsOf.set(name, [...(shortsOf.get(name) || []), short]);

  // 自己的缩写，按 group 分组（没写 group 的放「其他」）
  const groups = new Map();
  for (const s of snippets) {
    const tpl = snippetTemplate(s.template, prefs);
    const label = "\\" + String(s.label).replace(/^\\/, "");
    for (const name of targetsOf(tpl, byCode, byTemplate)) addShort(name, label);
    const name = s.group || "其他";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(line({ src: fill(tpl), code: code(tpl), shorts: [label], detail: s.detail }));
  }
  // 公式里直接打的 <= >= => -> 也算缩写
  for (const seq of ["<=", ">=", "<=>", "=>", "->"]) addShort(asciiCommand(seq, prefs).trim().slice(1), seq);

  const mine = `<section id="mine"><h2>自己的缩写</h2><p class="note">每行依次是效果、代码（点一下复制）、缩写、说明。在公式里输入缩写，从补全列表里选中（回车或 Tab）展开，再按 Tab 在空位之间跳。定义在 <code>admin/snippets.json</code>。</p>
    ${[...groups].map(([title, rows]) => group({ title, rows })).join("")}</section>`;
  const commands = CATALOG.map((s, i) => `<section id="s${i}"><h2>${esc(s.title)}</h2>
    ${s.groups.map(g => group({ title: g.title, rare: g.rare, rows: g.items.map(it =>
      line({ src: it.sample, code: it.code, shorts: shortsOf.get(it.name), detail: it.detail, search: it.name + " " + it.char })) })).join("")}</section>`).join("\n");

  // 公式里直接打的自动替换
  const relations = ["<=", ">=", "<=>", "=>", "->"].map(seq => {
    const cmd = asciiCommand(seq, prefs);
    return row({ render: tex(cmd), cells: [`<code class="key">${esc(seq)}</code>`, `<code>${esc(cmd)}</code>`, ""], search: seq + " " + cmd });
  });
  relations.push(row({ render: tex("\\neq"), cells: ['<code class="key">!=</code>', "<code>\\neq</code>",
    "不自动替换（可能是阶乘 n! 后面接等号），检查器会提示"], search: "!= \\neq" }));
  const expanded = ["leq", "geq", "emptyset"].map(key => {
    const [label, options] = notationFields[key];
    const others = Object.keys(options).filter(k => k !== prefs[key]);
    return row({ render: tex("\\" + prefs[key]), cells: [others.map(k => `<code class="key">\\${esc(k)}</code>`).join(" "),
      `<code>\\${esc(prefs[key])}</code>`, esc(label) + "：手打其他写法时自动换成首选写法"], search: label + " " + key });
  });
  const ime = Object.entries(IME_IN_MATH).map(([from, to]) => row({
    render: tex(IME_SAMPLE[from] || to.trim()),
    cells: [`<code class="key">${esc(from)}</code>`, `<code>${esc(to.trim())}</code>`,
      { "……": "中文输入法下的 Shift 6", "——": "中文输入法下的 Shift -", "、": "中文输入法下的 \\ 键", "·": "中文输入法下的 ` 键" }[from] || "中文输入法打出的全角符号"],
    search: from + " " + to,
  }));
  const auto = section("auto", "公式里自动替换", `在 <code>$…$</code> 里直接打左边的字，自动换成右边的命令。紧接着按退格或 Ctrl Z 可以恢复成原样。` +
    `写作偏好里的「自动展开首选符号」「输入时自动转换标点」可以分别关掉。`,
    ["打", "变成", "说明"], [["键盘符号", relations], ["首选写法", expanded], ["输入法打出的全角符号（还有 ￥ → $，正文里也换）", ime]]);

  // 正文里的标点
  const punct = [
    [",  .  ;  :  !  ?", "，。；：！？", "紧跟在中文、中文右括号 / 右引号后面。字母、数字、公式后面不换（用英文标点）"],
    ["。 后再打 .", "……", "连打三个点就是中文省略号"],
    ["(", "（", "紧跟在中文或中文标点后面；成对插入"],
    [")", "）", "同一行里有没配对的「（」"],
    ['"', "“ 或 ”", "同一行里有没配对的「“」就是右引号，否则在中文后面是左引号"],
    ["，。；：！？", ",  .  ;  :  !  ?", "英文段落里（这一段到光标为止没有汉字），后面自动带一个空格；紧接着再打的空格不重复"],
    ["（  ）", "(  )", "英文段落里；跟在单词后面的「(」前面自动补空格"],
    ["【文字】", "[[…]]", "里面的字对上已有的条目、文章、杂题、定理时弹出列表，选中就换成引用；不选就是普通括号"],
    ["【【  】】  ｜", "[[  ]]  |", "写引用 [[#id]]、[[名称|文字]] 时，中文输入法打出的方括号和竖线"],
  ].map(([typed, out, when]) => row({ render: `<span class="plain">${esc(out)}</span>`,
    cells: [`<code class="key">${esc(typed)}</code>`, esc(out), esc(when)], search: typed + " " + out + " " + when }));
  const prose = section("prose", "正文里自动转换标点", "代码、链接、网址里不转换。转换后紧接着按退格或 Ctrl Z 恢复原样。" +
    "打字时没转对的，保存时还会按写作规范再统一一遍（写作偏好「保存时自动规范」，Ctrl Z 可撤销）。",
    ["打", "变成", "什么时候"], [["", punct]]);

  // 写作偏好决定的字体
  const fonts = ["diff", "euler", "imaginary", "vector", "matrix"].map(key => {
    const [label, options] = notationFields[key];
    const sample = key === "vector" ? `\\${prefs.vector}{v}` : key === "matrix" ? `\\${prefs.matrix}{A}` : symbolTex(key, prefs);
    return row({ render: tex(sample), cells: [esc(label), `<code>${esc(sample)}</code>`, esc(options[prefs[key]])], search: label + " " + sample });
  });
  const notation = section("notation", "记号与字体", "按写作偏好。向量、e、i、d 从工具栏「快捷方式」插入，矩阵从「矩阵」插入。",
    ["对象", "写法", "当前偏好"], [["", fonts]]);

  const toc = [["mine", "自己的缩写"], ...CATALOG.map((s, i) => [`s${i}`, s.title]), ["auto", "公式里自动替换"], ["prose", "正文标点"], ["notation", "记号与字体"]];
  const total = all.length;

  return `<!DOCTYPE html>
<html lang="zh-CN" data-mode="light">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>代码表 · 写作后台</title>
<link rel="icon" href="${base}icon.ico" sizes="any">
<link rel="stylesheet" href="${esc(katexCss)}">
<script>try { document.documentElement.dataset.mode = JSON.parse(localStorage.getItem("admin-prefs") || "{}").mode || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); } catch {}</script>
<style>
  :root { --bg: #F4F2EC; --paper: #FBFAF6; --ink: #2B2B28; --muted: #6E6F69; --line: #E2DFD6; --key: #6E4A8E; --band: #EFECE4; }
  [data-mode="dark"] { --bg: #1C1D1F; --paper: #26282A; --ink: #D6D6CF; --muted: #9C9D97; --line: #3A3C3E; --key: #CBA8E6; --band: #2E3032; color-scheme: dark; }
  * { box-sizing: border-box; }
  html { scroll-padding-top: 68px; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 14px/1.5 system-ui, "Microsoft YaHei UI", sans-serif; }
  header { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; gap: 8px 18px; align-items: center; padding: 10px 24px; background: var(--bg); border-bottom: 1px solid var(--line); }
  header h1 { margin: 0; font-size: 17px; }
  header input[type="search"] { flex: 1 1 200px; max-width: 380px; min-width: 0; padding: 6px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--paper); color: var(--ink); font: inherit; }
  header label { display: flex; gap: 6px; align-items: center; color: var(--muted); cursor: pointer; }
  header .links { margin-left: auto; display: flex; gap: 16px; }
  a { color: var(--muted); text-decoration: none; }
  a:hover { color: var(--key); }
  .wrap { display: grid; grid-template-columns: 150px minmax(0, 1fr); gap: 24px; max-width: 1480px; margin: 0 auto; padding: 0 24px 80px; }
  nav { position: sticky; top: 56px; align-self: start; max-height: calc(100vh - 56px); overflow: auto; padding: 22px 0; display: grid; gap: 5px; }
  section { margin-top: 24px; }
  h2 { font-size: 16px; margin: 0 0 4px; }
  .note { margin: 0 0 8px; color: var(--muted); }
  .g { margin: 0 0 10px; background: var(--paper); border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
  h3, summary { margin: 0; padding: 5px 12px; background: var(--band); font-size: 12.5px; font-weight: 600; }
  summary { cursor: pointer; }
  .g small { color: var(--muted); font-weight: 400; }
  .grid { columns: 2; column-gap: 0; column-rule: 1px solid var(--line); }
  .it { display: grid; grid-template-columns: 124px minmax(0, 1.15fr) 64px minmax(0, 1fr); gap: 10px; align-items: center; min-height: 34px; padding: 4px 12px; border-top: 1px solid var(--line); break-inside: avoid; }
  .it .r { text-align: center; }
  .it .katex-display { margin: 4px 0; }
  .it .d { color: var(--muted); font-size: 13px; }
  code { font: 13px/1.5 Consolas, "Cascadia Mono", monospace; overflow-wrap: anywhere; }
  .copy { cursor: copy; justify-self: start; border-radius: 4px; padding: 0 4px; margin: 0 -4px; }
  .copy:hover { background: var(--band); }
  .copy.done { background: var(--key); color: var(--paper); }
  code.key { color: var(--key); font-weight: 600; }
  table { width: 100%; border-collapse: collapse; background: var(--paper); border: 1px solid var(--line); }
  th, td { padding: 6px 12px; text-align: left; vertical-align: middle; border-top: 1px solid var(--line); }
  thead th { color: var(--muted); font-weight: 500; font-size: 12.5px; border-top: 0; }
  tr.g th { background: var(--band); font-size: 12.5px; font-weight: 600; }
  td.r, th.r { width: 160px; text-align: center; }
  .none { color: var(--muted); }
  .plain { font-size: 1.15em; }
  .empty { display: none; color: var(--muted); margin-top: 40px; text-align: center; }
  [hidden] { display: none !important; }
  @media (max-width: 1240px) { .grid { columns: 1; } }
  @media (max-width: 860px) { .wrap { display: block; padding: 0 14px 60px; } nav { display: none; } header { padding: 10px 14px; } }
  @media (max-width: 600px) {
    .it { grid-template-columns: 96px minmax(0, 1fr) auto; }
    .it .d { grid-column: 2 / -1; margin-top: -6px; }
  }
</style>
</head>
<body>
<header><h1>代码表</h1><input type="search" id="q" placeholder="搜索 ${total} 个命令：子集、箭头、abs、<=" autofocus><label><input type="checkbox" id="short">只看有缩写的</label><label><input type="checkbox" id="open">展开不常用的</label><span class="links"><a href="${esc(base)}figures/">作图速查</a><a href="${esc(base)}">← 回到写作后台</a></span></header>
<div class="wrap">
<nav>${toc.map(([id, t]) => `<a href="#${id}">${esc(t)}</a>`).join("")}</nav>
<main>
${mine}
${commands}
<p class="note">网站上不能用：<code>\\href</code>、<code>\\url</code>、<code>\\includegraphics</code> 和 <code>\\html…</code> 这几个（出于安全没有打开）；链接和图片用正文的写法。</p>
${auto}
${prose}
${notation}
<p class="empty" id="empty">没有找到</p>
</main>
</div>
<script>
  const $ = id => document.getElementById(id);
  const all = [...document.querySelectorAll("[data-search]")], boxes = [...document.querySelectorAll("div.g, details.g, tbody")], rare = [...document.querySelectorAll("details.g")];
  function apply() {
    const words = $("q").value.trim().toLowerCase().split(/\\s+/).filter(Boolean), only = $("short").checked;
    const filtering = words.length > 0 || only;
    for (const el of all) el.hidden = !(words.every(w => el.dataset.search.includes(w)) && (!only || el.classList.contains("has")));
    for (const box of boxes) box.hidden = !box.querySelector("[data-search]:not([hidden])");
    for (const d of rare) d.open = filtering || $("open").checked;
    let any = false;
    for (const sec of document.querySelectorAll("section")) { sec.hidden = !boxes.some(b => !b.hidden && sec.contains(b)); any ||= !sec.hidden; }
    $("empty").style.display = any ? "none" : "block";
  }
  $("q").addEventListener("input", () => { apply(); scrollTo(0, 0); });
  $("short").addEventListener("change", apply);
  $("open").addEventListener("change", apply);
  document.addEventListener("click", async e => {
    const el = e.target.closest(".copy");
    if (!el || String(getSelection())) return;
    try { await navigator.clipboard.writeText(el.textContent.replaceAll("□", "")); } catch { return; }
    el.classList.add("done");
    setTimeout(() => el.classList.remove("done"), 500);
  });
  if ($("q").value) apply();
</script>
</body>
</html>`;
}
