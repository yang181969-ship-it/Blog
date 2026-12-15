// ============================================================
// 写作后台的「缩写表」页面（/cheatsheet/）：所有能快速输入的写法 + 渲染效果
//   数据和编辑器同一份：admin/snippets.json（自己的缩写）、admin/latex-commands.js（内置命令）、
//   admin/writing.js（首选写法、公式里的自动替换）。按当前写作偏好显示
// ============================================================
import katex from "katex";
import { SYMBOL_GROUPS, SNIPPET_GROUPS, snippetTemplate, IME_IN_MATH, asciiCommand } from "../admin/latex-commands.js";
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

// 单独写渲染不出来、或者要配上下文才看得出效果的命令
const SAMPLE = {
  bigl: "\\bigl(", bigr: "\\bigr)", Bigl: "\\Bigl(", Bigr: "\\Bigr)", not: "\\not\\in",
  limits: "\\sum\\limits_{i=1}^{n}", nolimits: "\\sum\\nolimits_{i=1}^{n}",
  displaystyle: "\\displaystyle\\sum_{i=1}^{n}", textstyle: "\\textstyle\\sum_{i=1}^{n}",
  quad: "a\\quad b", qquad: "a\\qquad b", colon: "f\\colon A\\to B", bmod: "a \\bmod b", mod: "a \\mod b",
};

function row({ render, cells, search }) {
  return `<tr data-search="${esc(search.toLowerCase())}"><td class="r">${render}</td>${cells.map(c => `<td>${c}</td>`).join("")}</tr>`;
}
function section(title, note, head, groups) {
  const body = groups.filter(([, rows]) => rows.length).map(([name, rows]) =>
    `<tbody>${name ? `<tr class="g"><th colspan="${head.length + 1}">${esc(name)}</th></tr>` : ""}${rows.join("")}</tbody>`).join("");
  return `<section><h2>${esc(title)}</h2>${note ? `<p class="note">${note}</p>` : ""}
    <table><thead><tr><th class="r">效果</th>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead>${body}</table></section>`;
}

export function cheatsheetPage({ snippets, prefs, katexCss, base }) {
  // 自己的缩写，按 group 分组（没写 group 的放「其他」）
  const groups = new Map();
  const shortcutOf = new Map();   // 展开后的写法 → 缩写，内置命令表里标出来
  for (const s of snippets) {
    const tpl = snippetTemplate(s.template, prefs);
    const label = "\\" + String(s.label).replace(/^\\/, "");
    if (!tpl.includes("#{")) shortcutOf.set(tpl, label);
    const name = s.group || "其他";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(row({
      render: tex(fill(tpl)),
      cells: [`<code class="key">${esc(label)}</code>`, `<code>${esc(code(tpl))}</code>`, esc(s.detail)],
      search: [label, tpl, s.detail].join(" "),
    }));
  }
  const mine = section("自己的缩写", `输入缩写，从补全列表里选中（回车或 Tab）展开。定义在 <code>admin/snippets.json</code>。`,
    ["缩写", "展开成", "说明"], [...groups]);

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
  const auto = section("公式里自动替换", `在 <code>$…$</code> 里直接打左边的字，自动换成右边的命令。紧接着按退格或 Ctrl Z 可以恢复成原样。` +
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
    ["【【  】】  ｜", "[[  ]]  |", "写引用 [[#id]]、[[名称|文字]] 时，中文输入法打出的方括号和竖线"],
  ].map(([typed, out, when]) => row({ render: `<span class="plain">${esc(out)}</span>`,
    cells: [`<code class="key">${esc(typed)}</code>`, esc(out), esc(when)], search: typed + " " + out + " " + when }));
  const prose = section("正文里自动转换标点", "代码、链接、网址里不转换。转换后紧接着按退格或 Ctrl Z 恢复原样。" +
    "打字时没转对的，保存时还会按写作规范再统一一遍（写作偏好「保存时自动规范」，Ctrl Z 可撤销）。",
    ["打", "变成", "什么时候"], [["", punct]]);

  // 写作偏好决定的字体
  const fonts = ["diff", "euler", "imaginary", "vector", "matrix"].map(key => {
    const [label, options] = notationFields[key];
    const sample = key === "vector" ? `\\${prefs.vector}{v}` : key === "matrix" ? `\\${prefs.matrix}{A}` : symbolTex(key, prefs);
    return row({ render: tex(sample), cells: [esc(label), `<code>${esc(sample)}</code>`, esc(options[prefs[key]])], search: label + " " + sample });
  });
  const notation = section("记号与字体", "按写作偏好。向量、矩阵从工具栏「插入向量」「矩阵」插入；e、i、d 从「符号」菜单插入。",
    ["对象", "写法", "当前偏好"], [["", fonts]]);

  // 内置命令
  const builtInTemplates = SNIPPET_GROUPS.map(([name, items]) => [name, items.map(([label, tpl, detail]) => row({
    render: tex(fill(tpl)),
    cells: [`<code class="key">\\${esc(label)}</code>`, `<code>${esc(code(tpl))}</code>`, esc(detail)],
    search: [label, tpl, detail].join(" "),
  }))]);
  const builtInSymbols = SYMBOL_GROUPS.map(([name, items]) => [name, Object.entries(items).map(([cmd, detail]) => {
    const short = shortcutOf.get("\\" + cmd);
    return row({
      render: tex(SAMPLE[cmd] || "\\" + cmd),
      cells: [`<code class="key">\\${esc(cmd)}</code>`, short ? `<code class="key">${esc(short)}</code>` : "", esc(detail)],
      search: [cmd, detail, short].join(" "),
    });
  })]);
  const builtIn = section("内置命令：模板", "输入 \\ 和命令名的开头，从补全列表里选（也可以按列表里的编号 1–9）。Tab 在空位之间跳；光标在括号、花括号、\\left( … \\right) 或行内公式里时，Tab 跳到结尾后面。", ["输入", "得到", "说明"], builtInTemplates)
    + section("内置命令：符号", "", ["输入", "缩写", "说明"], builtInSymbols);

  return `<!DOCTYPE html>
<html lang="zh-CN" data-mode="light">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>缩写表 · 写作后台</title>
<link rel="icon" href="/favicon-32.png" type="image/png">
<link rel="stylesheet" href="${esc(katexCss)}">
<script>try { document.documentElement.dataset.mode = JSON.parse(localStorage.getItem("admin-prefs") || "{}").mode || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); } catch {}</script>
<style>
  :root { --bg: #F4F2EC; --paper: #FBFAF6; --ink: #2B2B28; --muted: #6E6F69; --line: #E2DFD6; --key: #6E4A8E; --band: #EFECE4; }
  [data-mode="dark"] { --bg: #1C1D1F; --paper: #26282A; --ink: #D6D6CF; --muted: #9C9D97; --line: #3A3C3E; --key: #CBA8E6; --band: #2E3032; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 14px/1.6 system-ui, "Microsoft YaHei UI", sans-serif; }
  header { position: sticky; top: 0; z-index: 2; display: flex; gap: 16px; align-items: center; padding: 12px 28px; background: var(--bg); border-bottom: 1px solid var(--line); }
  header h1 { margin: 0; font-size: 17px; }
  header input { flex: 1; max-width: 360px; padding: 6px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--paper); color: var(--ink); font: inherit; }
  header .links { margin-left: auto; display: flex; gap: 16px; }
  header a { color: var(--muted); text-decoration: none; }
  main { max-width: 1080px; margin: 0 auto; padding: 8px 28px 80px; }
  section { margin-top: 28px; }
  h2 { font-size: 16px; margin: 0 0 4px; }
  .note { margin: 0 0 10px; color: var(--muted); }
  table { width: 100%; border-collapse: collapse; background: var(--paper); border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
  th, td { padding: 6px 12px; text-align: left; vertical-align: middle; border-top: 1px solid var(--line); }
  thead th { color: var(--muted); font-weight: 500; font-size: 12.5px; border-top: 0; }
  tr.g th { background: var(--band); font-size: 12.5px; font-weight: 600; }
  td.r, th.r { width: 190px; text-align: center; }
  td.r .katex { font-size: 1.12em; }
  td:nth-child(3) { overflow-wrap: anywhere; }
  code { font: 13px/1.5 Consolas, "Cascadia Mono", monospace; }
  code.key { color: var(--key); font-weight: 600; }
  .none { color: var(--muted); }
  .plain { font-size: 1.15em; }
  .empty { display: none; color: var(--muted); margin-top: 40px; text-align: center; }
</style>
</head>
<body>
<header><h1>缩写表</h1><input type="search" id="q" placeholder="搜索：命令、缩写、中文说明，如 子集、abs、<=" autofocus><span class="links"><a href="${esc(base)}figures/">作图速查</a><a href="${esc(base)}">← 回到写作后台</a></span></header>
<main>
${mine}
${auto}
${prose}
${notation}
${builtIn}
<p class="empty" id="empty">没有找到</p>
</main>
<script>
  const q = document.getElementById("q");
  q.addEventListener("input", () => {
    const words = q.value.trim().toLowerCase().split(/\\s+/).filter(Boolean);
    let any = false;
    for (const tbody of document.querySelectorAll("tbody")) {
      let shown = 0;
      for (const tr of tbody.querySelectorAll("tr[data-search]")) {
        const hit = words.every(w => tr.dataset.search.includes(w));
        tr.hidden = !hit;
        if (hit) shown++;
      }
      tbody.hidden = !shown;
      any ||= !!shown;
    }
    for (const sec of document.querySelectorAll("section")) sec.hidden = ![...sec.querySelectorAll("tbody")].some(t => !t.hidden);
    document.getElementById("empty").style.display = any ? "none" : "block";
  });
</script>
</body>
</html>`;
}
