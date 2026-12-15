// ============================================================
// 工具栏对选中内容做的事：改字号、字体、颜色，套上快捷写法（向量、根号……）
//   只算「改哪里、改成什么」，不碰编辑器（toolbar.js 调用；测试 style-tools.test.mjs，跟着 npm run test:writing 跑）
//
//   选中的是公式里的一段：{\large x}、\textcolor{red}{x}、\mathbf{x}；跨了 & 或 \\ 就一格一格分别改
//   选中整个公式：字号写在最前面（\large x），编号和换行不受影响
//   选中正文：[文字]{red large}、**粗体**、*斜体*（见 scripts/text-style.mjs）；跨几行就一行一行改，中间的公式按整个公式改
//   已经有的样式先剥下来再换，不会一层套一层
// ============================================================
import { TEXT_COLORS, TEXT_SIZES, styleAt, styleAttr } from "../scripts/text-style.mjs";

const FONTS = ["mathrm", "mathbf", "boldsymbol", "mathbb", "mathcal", "mathscr", "mathfrak", "mathsf", "mathit", "mathtt"];
const ARROWS = ["vec", "overrightarrow"];
const SIZE = TEXT_SIZES.join("|"), FONT = FONTS.join("|"), ARROW = ARROWS.join("|");
const fail = error => { throw Object.assign(new Error(error), { user: true }); };

// s[i] 是 {：返回配对的 } 之后的位置；没有配对返回 -1
function groupEnd(s, i) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "\\") j++;
    else if (s[j] === "{") depth++;
    else if (s[j] === "}" && --depth === 0) return j + 1;
  }
  return -1;
}

// 按 & 和 \\ 分成格子（括号、环境里面的不算）；括号或环境缺了一半返回 null
function cells(s) {
  const out = [], envs = [];
  let depth = 0, left = 0, start = 0;
  for (let i = 0; i < s.length;) {
    const cmd = /^\\([A-Za-z]+|[\s\S])/.exec(s.slice(i));
    if (cmd) {
      const name = cmd[1];
      let len = cmd[0].length;
      if (name === "begin" || name === "end") {
        const env = /^\s*\{([^{}]*)\}/.exec(s.slice(i + len));
        if (!env) return null;
        len += env[0].length;
        if (name === "begin") envs.push(env[1]);
        else if (envs.pop() !== env[1]) return null;
      } else if (name === "left") left++;
      else if (name === "right") { if (--left < 0) return null; }
      else if (name === "\\" && !depth && !left && !envs.length) {
        const gap = /^\*?(?:\[[^\]\n]*\])?/.exec(s.slice(i + 2))[0].length;
        out.push([start, i]);
        start = i + 2 + gap;
        len = 2 + gap;
      }
      i += len;
      continue;
    }
    if (s[i] === "{") depth++;
    else if (s[i] === "}") { if (--depth < 0) return null; }
    else if (s[i] === "&" && !depth && !left && !envs.length) { out.push([start, i]); start = i + 1; }
    i++;
  }
  if (depth || left || envs.length) return null;
  out.push([start, s.length]);
  return out;
}

// ----- 公式：剥下已有的字号、颜色、箭头、字体 -----
function peelMath(s, whole = false) {
  const st = { size: "", color: "", arrow: "", font: "", core: s.trim() };
  for (;;) {
    const c = st.core;
    let m;
    if ((m = new RegExp(`^\\{\\\\(${SIZE})(?![A-Za-z])\\s*`).exec(c)) && groupEnd(c, 0) === c.length) {
      st.size = m[1]; st.core = c.slice(m[0].length, -1).trim();
    } else if (whole && (m = new RegExp(`^\\\\(${SIZE})(?![A-Za-z])\\s*`).exec(c))) {
      st.size = m[1]; st.core = c.slice(m[0].length);
    } else if ((m = /^\\textcolor\s*\{([^{}]+)\}\s*\{/.exec(c)) && groupEnd(c, m[0].length - 1) === c.length) {
      st.color = m[1].trim(); st.core = c.slice(m[0].length, -1).trim();
    } else if ((m = new RegExp(`^\\\\(${ARROW}|${FONT})\\{`).exec(c)) && groupEnd(c, m[0].length - 1) === c.length) {
      st[ARROWS.includes(m[1]) ? "arrow" : "font"] = m[1]; st.core = c.slice(m[0].length, -1).trim();
    } else return st;
  }
}
function buildMath(st, whole = false) {
  let s = st.core;
  if (st.font) s = `\\${st.font}{${s}}`;
  if (st.arrow) s = `\\${st.arrow}{${s}}`;
  if (st.color) s = `\\textcolor{${st.color}}{${s}}`;
  if (st.size) s = whole ? `\\${st.size}${s.includes("\n") ? "\n" : " "}${s}` : `{\\${st.size} ${s}}`;
  return s;
}
// 选中的正好是某个样式里面的内容：往外扩到整个样式
function growMath(doc, from, to, lo, hi) {
  const open = new RegExp(`(?:\\{\\\\(?:${SIZE})\\s+|\\\\textcolor\\{[^{}]+\\}\\{|\\\\(?:${FONT}|${ARROW})\\{)$`);
  for (;;) {
    const m = open.exec(doc.slice(lo, from));
    if (!m || doc[to] !== "}" || to + 1 > hi) return [from, to];
    from = lo + m.index;
    to++;
  }
}
// 选中的边界切在命令中间、或者丢下了参数：补全
function snapMath(doc, from, to, lo, hi) {
  for (const m of doc.slice(lo, hi).matchAll(/\\(?:[A-Za-z]+|[\s\S])/g)) {
    const a = lo + m.index, b = a + m[0].length;
    if (a < from && from < b) from = a;
    if (a < to && to < b) to = b;
  }
  if (/\\[A-Za-z]+$/.test(doc.slice(from, to)) && !/\\(?:left|right|begin|end)$/.test(doc.slice(from, to))) {
    for (;;) {
      if (doc[to] === "[" && /\\sqrt$/.test(doc.slice(from, to))) { const e = doc.indexOf("]", to); if (e < 0 || e >= hi) break; to = e + 1; }
      else if (doc[to] === "{") { const e = groupEnd(doc.slice(0, hi), to); if (e < 0) break; to = e; }
      else break;
    }
  }
  return [from, to];
}
// 放回原处：\alpha 后面接字母要留空格；上下标里多于一个记号要加花括号
function fit(doc, from, to, s) {
  const before = doc.slice(Math.max(0, from - 30), from), after = doc[to] || "";
  if (/[\^_]$/.test(before) && s.length !== 1 && !/^\\[A-Za-z]+$/.test(s) && !(s[0] === "{" && groupEnd(s, 0) === s.length)) s = `{${s}}`;
  if (/\\[A-Za-z]+$/.test(before) && /^[A-Za-z]/.test(s)) s = " " + s;
  if (/\\[A-Za-z]+$/.test(s) && /[A-Za-z]/.test(after)) s += " ";
  return s;
}

// ----- 正文：剥下 [文字]{red large}、**粗体**、*斜体* -----
function labelEnd(s) {   // s[0] 是 [：返回配对的 ] 的位置
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "$") { const e = s.indexOf("$", i + 1); if (e > 0) i = e; }
    else if (s[i] === "[") depth++;
    else if (s[i] === "]" && --depth === 0) return i;
  }
  return -1;
}
function peelText(s) {
  const st = { size: "", color: "", bold: false, italic: false, core: s };
  for (;;) {
    const c = st.core;
    let m;
    if (c[0] === "[") {
      const end = labelEnd(c), style = end > 1 ? styleAt(c, end + 1) : null;
      if (!style || end + 1 + style.length !== c.length) return st;
      st.size = style.size || st.size; st.color = style.color || st.color; st.core = c.slice(1, end);
    } else if ((m = /^\*\*((?:(?!\*\*)[\s\S])+)\*\*$/.exec(c))) { st.bold = true; st.core = m[1]; }
    else if ((m = /^\*([^*]+)\*$/.exec(c))) { st.italic = true; st.core = m[1]; }
    else return st;
  }
}
function buildText(st) {
  let s = st.core;
  if (st.bold || st.italic) {
    // 标点留在标记外面：「**重点，**」后面紧跟文字时，Markdown 不认这个结尾的 **
    const m = /^([，。；：！？、“”（）《》「」]*)([\s\S]*?)([，。；：！？、“”（）《》「」]*)$/.exec(s);
    const mark = (st.bold ? "**" : "") + (st.italic ? "*" : "");
    if (m[2] || !s) s = m[1] + mark + m[2] + [...mark].reverse().join("") + m[3];
  }
  return st.color || st.size ? `[${s}]${styleAttr(st)}` : s;
}
function growText(doc, from, to, lo, hi) {
  for (;;) {
    const before = doc.slice(lo, from), after = doc.slice(to, hi);
    const style = before.endsWith("[") && after[0] === "]" ? styleAt(after, 1) : null;
    if (style) { from--; to += 1 + style.length; continue; }
    const mark = before.endsWith("**") && after.startsWith("**") ? 2 : before.endsWith("*") && after.startsWith("*") && !before.endsWith("**") && !after.startsWith("**") ? 1 : 0;
    if (!mark) return [from, to];
    from -= mark;
    to += mark;
  }
}

// ============================================================
// 选中的是什么。ctx：
//   doc 全文；from、to 选中的范围；math 公式的范围 [{ from, to }]（含 $）；code 代码的范围 [{ from, to }]
//   open 光标在还没写完的公式里（没有结尾的 $）
// ============================================================
function inner(doc, m) {
  const open = /^(?:\$\$|\$|\\\(|\\\[)/.exec(doc.slice(m.from, m.from + 2))[0].length;
  return { from: m.from + open, to: Math.max(m.from + open, m.to - open) };
}
function trim(doc, from, to) {
  while (from < to && /\s/.test(doc[from])) from++;
  while (to > from && /\s/.test(doc[to - 1])) to--;
  return [from, to];
}
// 返回 { pieces: [{ kind: "math" | "whole" | "text", from, to, lo, hi }], empty }
function locate({ doc, from, to, math, code = [], open }) {
  const empty = from === to;
  if (!empty) [from, to] = trim(doc, from, to);
  if (code.some(c => from < c.to && to > c.from && !(from <= c.from && to >= c.to))) fail("代码里的文字不能改样式");
  const within = math.map(m => ({ m, i: inner(doc, m) })).find(({ i }) => from >= i.from && to <= i.to);
  if (empty) {
    const i = within?.i;
    return { empty: true, pieces: [{ kind: within || open ? "math" : "text", from, to, lo: i?.from ?? 0, hi: i?.to ?? doc.length }] };
  }
  const wholeOf = m => {
    const i = inner(doc, m), [a, b] = trim(doc, i.from, i.to);
    return { kind: "whole", from: a, to: b, lo: i.from, hi: i.to, outer: m };
  };
  if (within) {
    const w = wholeOf(within.m);
    if (from === w.from && to === w.to) return { pieces: [w] };
    const { i } = within;
    [from, to] = snapMath(doc, from, to, i.from, i.to);
    [from, to] = growMath(doc, from, to, i.from, i.to);
    const parts = cells(doc.slice(from, to));
    if (!parts) fail("选中的公式不完整：括号或环境缺了一半");
    return {
      pieces: parts.map(([a, b]) => trim(doc, from + a, from + b)).filter(([a, b]) => b > a)
        .map(([a, b]) => ({ kind: "math", from: a, to: b, lo: i.from, hi: i.to })),
    };
  }
  if (open && !math.some(m => from < m.to && to > m.from)) return { pieces: [{ kind: "math", from, to, lo: from, hi: to }] };
  // 正文。切到一半的公式整个算进来；正好选中一个公式就是改这个公式
  for (const m of math) if (from < m.to && to > m.from) { from = Math.min(from, m.from); to = Math.max(to, m.to); }
  const only = math.find(m => m.from === from && m.to === to);
  if (only) return { pieces: [wholeOf(only)] };
  const isBlock = m => /^(?:\$\$|\\\[)/.test(doc.slice(m.from, m.from + 2)) && !doc.slice(doc.lastIndexOf("\n", m.from - 1) + 1, m.from).trim();
  const solid = [...math.filter(isBlock).map(m => ({ ...m, math: true })), ...code].filter(m => from < m.to && to > m.from).sort((a, b) => a.from - b.from);
  const pieces = [];
  for (let at = from; at < to;) {
    const hit = solid.find(m => at >= m.from && at < m.to);
    if (hit) { if (hit.math) pieces.push(wholeOf(hit)); at = hit.to; continue; }
    const start = doc.lastIndexOf("\n", at - 1) + 1;
    let end = doc.indexOf("\n", at);
    if (end < 0) end = doc.length;
    const line = doc.slice(start, end);
    if (line.trim() && !/^\s*(?::::|```|~~~|\|)/.test(line)) {
      const mark = /^\s*(?:(?:#{1,6}|[-*+]|\d+[.)]|>)\s+)*/.exec(line)[0].length;
      let [a, b] = trim(doc, Math.max(at, start + mark), Math.min(to, end));
      if (b > a) {
        [a, b] = growText(doc, a, b, start + mark, end);
        pieces.push({ kind: "text", from: a, to: b, lo: start, hi: end });
      }
    }
    at = end + 1;
  }
  return { pieces };
}

const read = (doc, p) => p.kind === "text" ? peelText(doc.slice(p.from, p.to)) : peelMath(doc.slice(p.from, p.to), p.kind === "whole");
// 正文里的字母、算式可以直接变成公式；有汉字或已经有标记的不行
const asMath = s => /^[A-Za-z0-9+\-/=()|,.' ]+$/.test(s);
const MATH_ONLY = "这个只用在公式里：先选中公式，或者选中字母";

// 选中内容现在的样式，菜单里打勾用：{ kind, size, color, font, arrow }
export function currentStyle(ctx) {
  try {
    const { pieces, empty } = locate(ctx);
    const kind = pieces[0]?.kind === "text" ? "text" : "math";
    if (empty || !pieces.length) return { kind, size: "", color: "", font: "", arrow: "" };
    const st = read(ctx.doc, pieces[0]);
    return { kind, size: st.size, color: st.color, arrow: st.arrow || "", font: kind === "math" ? st.font : st.bold ? "mathbf" : st.italic ? "mathit" : "" };
  } catch { return { kind: "text", size: "", color: "", font: "", arrow: "" }; }
}

// 改样式。patch：{ size }、{ color }、{ font }、{ vector }，空字符串是去掉。字体、向量已经是这个就去掉
// 返回 { changes, from, to（改完以后选中哪里） } 或 { error }
export function applyStyle(ctx, patch) {
  return run(ctx, (doc, p, on) => {
    const st = read(doc, p);
    if (p.kind === "text") {
      if ("font" in patch || "vector" in patch) {
        const f = patch.font;
        if (f === "") st.bold = st.italic = false;
        else if (f === "mathbf") st.bold = on.value ??= !st.bold;
        else if (f === "mathit") st.italic = on.value ??= !st.italic;
        else {
          if (st.core && !asMath(st.core)) fail(MATH_ONLY);
          return "$" + buildMath(setMath({ core: st.core, size: "", color: "", font: "", arrow: "" }, patch, on)) + "$";
        }
      } else Object.assign(st, patch);
      if (labelEnd(`[${st.core}]`) !== st.core.length + 1) fail("选中的文字里方括号不完整，换个范围再试");
      return buildText(st);
    }
    return buildMath(setMath(st, patch, on), p.kind === "whole");
  });
}
function setMath(st, patch, on) {
  if ("font" in patch) st.font = (on.value ??= st.font !== patch.font) ? patch.font : "";
  else if ("vector" in patch) {
    const v = patch.vector, has = v === "boldsymbol" ? st.font === v : st.arrow === v;
    on.value ??= !has;
    st.arrow = "";
    if (st.font === "boldsymbol") st.font = "";
    if (on.value) st[v === "boldsymbol" ? "font" : "arrow"] = v;
  } else Object.assign(st, patch);
  return st;
}

// 套上快捷写法：[左, 右]，cursor 是光标要停的空位在「右」里的位置（分母、花括号上的说明），不写就选中整个
//   short：只有一个记号时用的短写法（\hat 和 \widehat）。已经套着的再点一次就去掉
export function applyWrap(ctx, { wrap, short, cursor }) {
  return run(ctx, (doc, p) => {
    const raw = p.kind === "text" ? doc.slice(p.from, p.to) : doc.slice(p.from, p.to).trim();
    if (p.kind === "text" && raw && !asMath(raw)) fail(MATH_ONLY);
    for (const [a, b] of [wrap, short].filter(Boolean)) {
      const body = raw.slice(a.length, raw.length - b.length);
      if (cursor === undefined && raw.length > a.length + b.length && raw.startsWith(a) && raw.endsWith(b) && cells(body)) return body.trim();
    }
    const single = !raw || raw.length === 1 || /^\\[A-Za-z]+$/.test(raw);
    const [a, b] = short && single ? short : wrap;
    const out = a + raw + b, text = p.kind === "text";
    const hole = !raw ? a.length : cursor === undefined ? -1 : a.length + raw.length + cursor;
    return { text: text ? `$${out}$` : out, hole: hole < 0 ? -1 : hole + (text ? 1 : 0) };
  }, true);
}

function run(ctx, edit, single = false) {
  try {
    const { doc } = ctx;
    const { pieces, empty } = locate(ctx);
    if (!pieces.length) fail("选中的内容里没有可以改的文字");
    if (single && (pieces.length > 1 || (pieces[0].kind === "whole" && cells(doc.slice(pieces[0].from, pieces[0].to))?.length > 1))) fail("一次只能选一个式子：不要跨过 & 或换行");
    const on = {}, changes = [];
    let start = null, end = null, delta = 0, hole = -1;
    for (const p of pieces) {
      let out = edit(doc, p, on);
      if (typeof out === "string") out = { text: out, hole: empty ? out.length - closing(out) : -1 };
      const s = p.kind === "math" ? fit(doc, p.from, p.to, out.text) : out.text;
      const at = p.from + delta, shift = s.indexOf(out.text);
      if (out.hole >= 0) hole = at + shift + out.hole;
      // 整个公式：连 $ 一起选中，接着再改还是改整个
      if (start === null) start = p.outer ? p.outer.from + delta : at + shift;
      changes.push({ from: p.from, to: p.to, insert: s });
      delta += s.length - (p.to - p.from);
      end = p.outer ? p.outer.to + delta : at + shift + out.text.length;
    }
    return hole >= 0 ? { changes, from: hole, to: hole } : { changes, from: start, to: end };
  } catch (err) {
    if (!err.user) throw err;
    return { error: err.message };
  }
}
// 空壳 \textcolor{red}{}、[]{red}、****、$\mathbb{}$：光标停在里面，后面还有几个字符
function closing(s) {
  const tail = /(?:\]\{[A-Za-z ]+\}|\}+\$?|\*+)$/.exec(s);
  if (!tail) return 0;
  return tail[0][0] === "*" ? s.length / 2 : tail[0].length;
}

export { TEXT_COLORS, TEXT_SIZES };
