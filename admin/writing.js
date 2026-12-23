import { IME_IN_MATH, groupEnd, textRanges } from "../scripts/tex-chars.mjs";
export { IME_IN_MATH };

// 每项的首选值也是初始默认值。数学对象的含义由作者在插入时指定。
const font = { italic: "斜体", upright: "正体" };
export const notationFields = {
  leq: ["小于等于", { leqslant: "⩽  \\leqslant", leq: "≤  \\leq" }],
  geq: ["大于等于", { geqslant: "⩾  \\geqslant", geq: "≥  \\geq" }],
  emptyset: ["空集", { varnothing: "∅  \\varnothing", emptyset: "∅  \\emptyset" }],
  vector: ["向量", { boldsymbol: "粗斜体", vec: "短箭头", overrightarrow: "长箭头" }],
  matrix: ["矩阵", { boldsymbol: "粗斜体", mathbf: "粗正体" }],
  brackets: ["矩阵括号", { bmatrix: "方括号 [ ]", pmatrix: "圆括号 ( )" }],
  diff: ["微分 d", font],
  euler: ["自然常数 e", font],
  imaginary: ["虚数单位 i", font],
};

export function writingPreferences(stored = {}) {
  const prefs = {};
  for (const [key, [, options]] of Object.entries(notationFields)) {
    const value = stored?.[key];
    prefs[key] = typeof value === "string" && Object.hasOwn(options, value) ? value : Object.keys(options)[0];
  }
  for (const key of ["expand", "autocorrect", "normalize", "notation", "punctuation", "english", "spacing"]) {
    prefs[key] = stored?.[key] !== false;
  }
  return prefs;
}

const letters = { diff: "d", euler: "e", imaginary: "i" };
export function symbolTex(key, prefs) {
  const letter = letters[key];
  if (!letter) return "\\" + prefs[key];
  return prefs[key] === "italic" ? letter : "\\mathrm{" + letter + "}";
}

// \le、\ge 是 \leq、\geq 的简写，也换成首选写法
const COMMAND_ALIAS = { le: "leq", ge: "geq" };
export function preferredCommand(name, prefs) {
  const full = COMMAND_ALIAS[name] || name;
  for (const key of ["leq", "geq", "emptyset"]) {
    if (Object.hasOwn(notationFields[key][1], full)) return prefs[key];
  }
  return name;
}

// ListMark / HeaderMark：「1. 」「## 」这些标记不是正文，不能当成句号、也不能删掉后面的空格
const protectedNodes = new Set([
  "InlineCode", "CodeBlock", "FencedCode", "Blockquote", "URL", "Autolink",
  "Link", "Image", "LinkReference", "HTMLBlock", "HTMLTag", "Comment", "Escape",
  "ListMark", "HeaderMark", "StyleMark",
]);
export function protectedAt(node) {
  for (let part = node; part; part = part.parent) {
    if (protectedNodes.has(part.name)) return true;
  }
  return false;
}

// 一条建议怎么改：edits（几处一起改，比如一对括号）或 insert（改一处）；都没有就是只提示
// batch: false 表示可能改变含义，只能逐条确认，不进「一键修复」
export const fixOf = issue => issue.edits
  || (issue.insert !== undefined ? [{ from: issue.from, to: issue.to, insert: issue.insert }] : null);

// 能不能放进「一键修复」（保存时自动规范也只做这些）
export const batchFixable = (issue, prefs) => !!fixOf(issue) && issue.batch !== false && (prefs.notation || issue.kind === "text");

// 几条建议的修改合在一起：按位置排好；改到同一处的只取第一条，其余的下一轮检查再给
export function mergeEdits(issues) {
  const edits = issues.flatMap(i => fixOf(i) || []).sort((a, b) => a.from - b.from || a.to - b.to);
  const out = [];
  for (const e of edits) {
    const last = out[out.length - 1];
    if (last && (e.from < last.to || (e.from === last.from && e.to === last.to))) continue;
    out.push({ from: e.from, to: e.to, insert: e.insert });
  }
  return out;
}

// 反复做「一键修复」直到没有可改的（最多 4 轮）。parse(text) 返回 Markdown 语法树
// 返回规范后的文字，和每一轮的修改（后台用它们合成一步可撤销的修改）
export function normalizeText(text, parse, prefs) {
  const passes = [];
  for (let round = 0; round < 4; round++) {
    const edits = mergeEdits(checkWriting(text, parse(text), prefs).filter(i => batchFixable(i, prefs)));
    if (!edits.length) break;
    passes.push(edits);
    let out = "", pos = 0;
    for (const e of edits) { out += text.slice(pos, e.from) + e.insert; pos = e.to; }
    text = out + text.slice(pos);
  }
  return { text, passes };
}

const isHan = ch => !!ch && /\p{Script=Han}/u.test(ch);
const isLetter = ch => !!ch && /[A-Za-z]/.test(ch);
const punctuation = { ",": "，", ".": "。", ";": "；", ":": "：", "!": "！", "?": "？" };
const HALF_PUNCT = { "，": ",", "、": ",", "；": ";", "：": ":", "！": "!", "？": "?", "。": ".", "（": "(", "）": ")" };
const FULL_PUNCT = "，。；：！？、）》」』”’（《「『“‘";

// ---- 公式里的规则用到的表 ----
// 必须写成命令的运算符（长的放前面）
const OPERATORS = ["arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "limsup", "liminf",
  "sin", "cos", "tan", "cot", "sec", "csc", "log", "ln", "exp", "lim", "max", "min", "sup", "inf",
  "det", "gcd", "deg", "dim", "ker", "arg"];
const OPERATOR_RE = new RegExp(`(?<![\\\\A-Za-z])(${OPERATORS.join("|")})(?![A-Za-z])`, "g");
const GLUED_OPERATOR_RE = /(?<![\\A-Za-z])(sin|cos|tan|cot|sec|csc|ln|log|exp)([A-Za-z])(?![A-Za-z])/g;
// 必选参数个数：参数没写花括号时补上
const ARITY = {
  frac: 2, dfrac: 2, tfrac: 2, cfrac: 2, binom: 2, dbinom: 2, tbinom: 2,
  sqrt: 1, mathbb: 1, mathbf: 1, mathrm: 1, mathcal: 1, mathfrak: 1, mathscr: 1, mathsf: 1, mathit: 1,
  boldsymbol: 1, vec: 1, hat: 1, bar: 1, tilde: 1, dot: 1, ddot: 1, overline: 1, underline: 1,
  widehat: 1, widetilde: 1, overrightarrow: 1, overleftarrow: 1,
};
// 公式里直接用键盘打的关系符号 → 命令。编辑器打字时自动替换（!= 除外：可能是阶乘 n! 后面接等号），检查器也用它
export const ASCII_RELATIONS = ["<=>", "<=", ">=", "=>", "->", "!="];
export function asciiCommand(seq, prefs) {
  return { "<=>": "\\iff", "<=": "\\" + prefs.leq, ">=": "\\" + prefs.geq, "=>": "\\implies", "->": "\\to", "!=": "\\neq" }[seq];
}
const UPRIGHT_LETTER = { e: "euler", i: "imaginary", d: "diff" };

// 一段文字里没放进 $…$ 的式子（带 ^、下标或 \\命令 的才算）：[[位置, 式子], …]
const BARE_ATOM = String.raw`(?:\\[A-Za-z]+|\\[{}|,;]|[0-9^_{}()+\-*/=.,<>|[\]']|(?<![A-Za-z])[A-Za-z]{1,2}(?![A-Za-z]))`;
const BARE_MATH = new RegExp(`${BARE_ATOM}(?: *${BARE_ATOM})*`, "g");
function bareMath(words) {
  const rest = words.replace(/\$[^$]*\$|\[\[.*?\]\]/g, s => "\0".repeat(s.length)), out = [];
  for (const m of rest.matchAll(BARE_MATH)) {
    const tex = m[0].replace(/[.,]+$/, "");
    if (/[\w)}\]]\^|[A-Za-z]_[\w{]|\\[A-Za-z]/.test(tex)) out.push([m.index, tex]);
  }
  return out;
}

// ---- 括号大小：普通括号还是 \left…\right ----
// 高的式子：括号里有这些，普通括号盖不住，\left…\right 才有用
const TALL = /\\(?:[dc]?frac|d?binom|sum|prod|coprod|i{1,3}nt|oint|big(?:cup|cap|oplus|otimes|odot|vee|wedge|sqcup|uplus)|begin|over|choose|atop|overset|underset|stackrel|overbrace|underbrace|substack|displaystyle|middle|[Bb]igg?[lrm]?)(?![A-Za-z])|\\(?:lim|limsup|liminf|max|min|sup|inf)\s*(?:\\limits\s*)?_/;
// 说不准的：\left 会把括号撑大一点，普通括号也说得过去，两头都不提示
const UNSURE = /\\(?:sqrt|tfrac|tbinom)(?![A-Za-z])/;
// 普通括号该换成 \left…\right 的：行间公式里看 STRONG，行内（和 cases、矩阵这些按行内大小排的环境）只看 STRONG_INLINE
const STRONG = /\\(?:[dc]?frac|d?binom|sum|prod|coprod|i{1,3}nt|oint|big(?:cup|cap|oplus|otimes)|begin|over|choose|displaystyle)(?![A-Za-z])/;
const STRONG_INLINE = /\\(?:dfrac|dbinom|displaystyle|begin)(?![A-Za-z])/;
const TEXT_STYLE_ENV = /^(?:cases|rcases|array|subarray|smallmatrix|[pbBvV]?matrix\*?)$/;
const TALL_NAME = [[/frac/, "分数"], [/binom/, "组合数"], [/sum|prod|coprod/, "求和"], [/int/, "积分"], [/begin/, "矩阵或多行"]];
const tallName = s => TALL_NAME.find(([re]) => re.test(s))?.[1] || "高的式子";
const SIZED = /\\(left|right|middle|[Bb]igg?[lrm]?)(?![A-Za-z])\s*(\\(?:[A-Za-z]+|[{}|])|[.()[\]|/<>])/y;
const PLAIN_CLOSE = { ")": "(", "]": "[", "\\}": "\\{" };

// ---- 大括号（cases 这一类环境）里的换行：统一写 \\[4pt]，不空一行 ----
export const CASES_ROW = "\\\\[4pt]";
const CASES_ENV = /^(?:cases|rcases|dcases|drcases)$/;
// breaks：属于大括号自己这一层的 \\（里面的矩阵、aligned、花括号里的不算）；open：s 的末尾是不是还在大括号这一层
export function casesRows(s) {
  const breaks = [], envs = [];
  const own = () => { const top = envs[envs.length - 1]; return !!top && top.depth === 0 && CASES_ENV.test(top.name); };
  for (const m of s.matchAll(/\\(begin|end)\s*\{([^{}]*)\}|\\[\s\S]|[{}]/g)) {
    const top = envs[envs.length - 1];
    if (m[1] === "begin") envs.push({ name: m[2].trim(), depth: 0 });
    else if (m[1] === "end") envs.pop();
    else if (m[0] === "\\\\") { if (own()) breaks.push(m.index); }
    else if (top && m[0] === "{") top.depth++;
    else if (top && m[0] === "}") top.depth--;
  }
  return { breaks, open: own() };
}
// 要改的地方 [{ from, to, insert, blank }]：连着几个 \\（空行）合成一个；写了别的间距（\\[8pt]）的不动，最后一行末尾的 \\ 不管
function casesSpacing(s) {
  const out = [], { breaks } = casesRows(s);
  const gapAt = i => /^\*?(?:[ \t]*\[[ \t]*-?[\d.]+[ \t]*[a-z]{2}[ \t]*\])?/.exec(s.slice(i + 2))[0];
  for (let k = 0; k < breaks.length; k++) {
    const from = breaks[k];
    let gap = gapAt(from), to = from + 2 + gap.length, blank = false;
    while (k + 1 < breaks.length && !s.slice(to, breaks[k + 1]).trim()) {
      const next = gapAt(breaks[++k]);
      to = breaks[k] + 2 + next.length;
      gap ||= next;
      blank = true;
    }
    if ((gap && !blank) || /^\s*\\end\b/.test(s.slice(to))) continue;
    to += /^[ \t]*(?=\n)/.exec(s.slice(to))?.[0].length || 0;
    out.push({ from, to, insert: gap ? "\\\\" + gap : CASES_ROW, blank });
  }
  return out;
}

// ---- 矩阵、向量的写法（位置都相对于 s，返回 [{ from, to, message, edits, batch? }]） ----
// 两行记号的置换：第一行 1 2 … n，第二行是它的重排（或者带省略号）。这种记号习惯用圆括号，只提示
function isPermutation(body) {
  const rows = body.split(/\\\\(?:\[[^\]]*\])?/).map(r => r.split("&").map(c => c.trim())).filter(r => r.join(""));
  if (rows.length !== 2 || rows[0].length < 2 || rows[0].length !== rows[1].length) return false;
  if (rows[0][0] === "1" && rows[0][1] === "2" && rows[0].some(c => /^\\[cl]?dots$/.test(c))) return true;
  return rows[0].every((c, i) => c === String(i + 1)) && [...rows[1]].sort().join() === [...rows[0]].sort().join();
}
// 括号：pmatrix ↔ bmatrix，按首选；\left(\begin{matrix}…\end{matrix}\right) 也认得。行列式 vmatrix 不动
function matrixBrackets(s, want) {
  const out = [], envs = [];
  const other = want === "bmatrix" ? "pmatrix" : "bmatrix", plain = want === "bmatrix" ? ["(", ")"] : ["[", "]"];
  const esc = c => "\\" + c;
  const before = new RegExp(String.raw`\\left\s*${esc(plain[0])}\s*$`), after = new RegExp(String.raw`^\s*\\right\s*${esc(plain[1])}`);
  for (const m of s.matchAll(/\\(begin|end)\s*\{([^{}]*)\}/g)) {
    if (m[1] === "begin") { envs.push(m); continue; }
    const open = envs.pop();
    if (!open || open[2] !== m[2]) return out;   // 没配上：写了一半，不猜
    const name = open[2], openEnd = open.index + open[0].length, body = s.slice(openEnd, m.index);
    const nameAt = x => x.index + x[0].indexOf("{") + 1;
    if (name.replace(/\*$/, "") === other) {
      const keep = isPermutation(body);
      out.push({
        from: open.index, to: openEnd, batch: !keep,
        message: "矩阵用" + notationFields.brackets[1][want] + "：" + other + " → " + want + (keep ? "（如果是置换的两行记号，请忽略）" : ""),
        edits: [open, m].map(x => ({ from: nameAt(x), to: nameAt(x) + 1, insert: want[0] })),
      });
    } else if (name === "matrix") {
      const l = before.exec(s.slice(0, open.index)), end = m.index + m[0].length, r = after.exec(s.slice(end));
      if (l && r) out.push({
        from: l.index, to: openEnd, message: "带括号的矩阵直接写 \\begin{" + want + "}",
        edits: [{ from: l.index, to: nameAt(open), insert: "\\begin{" + want[0] }, { from: nameAt(m), to: nameAt(m), insert: want[0] }, { from: end, to: end + r[0].length, insert: "" }],
      });
    }
  }
  return out;
}
// 粗体只套字母，转置写 ^{\mathrm{T}}
const BOLD_ATOM = String.raw`(?:[A-Za-z0-9]|\\[A-Za-z]+)`;
const BOLD_PARTS = [
  [new RegExp(String.raw`^(${BOLD_ATOM})([_^](?:[A-Za-z0-9]|\{[^{}]*\}))$`), (c, m) => `${c}{${m[1]}}${m[2]}`],   // I_2
  [new RegExp(String.raw`^(${BOLD_ATOM})(\([^()]*\))$`), (c, m) => `${c}{${m[1]}}${m[2]}`],                       // R(\theta)
  [new RegExp(String.raw`^\((${BOLD_ATOM})\)$`), (c, m) => `(${c}{${m[1]}})`],                                     // (0)
];
function boldScope(s) {
  const out = [];
  for (const m of s.matchAll(/\\(?:boldsymbol|mathbf)(?![A-Za-z])\s*\{/g)) {
    const end = groupEnd(s, m.index + m[0].length - 1);
    if (end < 0) continue;
    const cmd = m[0].replace(/\s*\{$/, ""), body = s.slice(m.index + m[0].length, end - 1).trim();
    const rest = s.slice(end).trimStart()[0] || "";
    // x^\boldsymbol{I_2} 拆开意思就变了；后面已经有上下标的也不动
    if (!/[\^_]\s*$/.test(s.slice(0, m.index))) for (const [re, make] of BOLD_PARTS) {
      const hit = re.exec(body);
      if (!hit || (/^[_^]/.test(hit[2] || "") && rest === hit[2][0])) continue;
      const to = make(cmd, hit);
      out.push({ from: m.index, to: end, message: "粗体只套字母：" + s.slice(m.index, end) + " → " + to, edits: [{ from: m.index, to: end, insert: to }] });
      break;
    }
    // \boldsymbol{A}^T、\boldsymbol{e}_1^\top
    const t = /^(\s*_(?:[A-Za-z0-9]|\{[^{}]*\}))?\s*\^\s*(T(?![A-Za-z])|\{\s*T\s*\}|\\top(?![A-Za-z])|\{\s*\\top\s*\})/.exec(s.slice(end));
    if (t) {
      const from = end + t[0].length - t[2].length, to = end + t[0].length;
      out.push({ from, to, message: "转置写 ^{\\mathrm{T}}", edits: [{ from, to, insert: "{\\mathrm{T}}" }] });
    }
  }
  for (const m of s.matchAll(/\^\s*(\\mathrm\s*\{\s*T\s*\})/g)) {
    out.push({ from: m.index, to: m.index + m[0].length, message: "转置写 ^{\\mathrm{T}}", edits: [{ from: m.index, to: m.index + m[0].length, insert: "^{\\mathrm{T}}" }] });
  }
  return out;
}
// 编号 (\mathrm{i})、(\mathrm{d})：整个公式就是一个编号，或者开头是编号、后面隔开再写式子。不是虚数单位、微分
const ROMAN_LABEL = /^\s*\(\s*\\mathrm\s*\{\s*[a-z]\s*\}\s*\)\s*(?:$|\\(?:q?quad(?![A-Za-z])|[ ;,:])|~)/;

// 返回 [{ from, to, message, edits }]，位置相对于 s（公式去掉 $ 之后的部分）
function bracketSizes(s, display, inText) {
  const out = [], lefts = [], plains = [], envs = [];
  const textStyle = () => !display || (envs.length > 0 && TEXT_STYLE_ENV.test(envs[envs.length - 1]));
  for (let i = 0; i < s.length; i++) {
    if (inText(i)) {
      const m = /^\\(begin|end)\s*\{\s*([A-Za-z]+\*?)\s*\}/.exec(s.slice(i));
      if (m) { if (m[1] === "begin") envs.push(m[2]); else envs.pop(); i += m[0].length - 1; }
      continue;
    }
    const c = s[i];
    if (c === "\\") {
      SIZED.lastIndex = i;
      const m = SIZED.exec(s);
      if (m) {
        const end = i + m[0].length;
        if (m[1] === "left") lefts.push({ at: i, end, delim: m[2], tall: m[2] === "." });
        else if (m[1] === "right" && lefts.length) {
          const open = lefts.pop(), body = s.slice(open.end, i);
          const tall = open.tall || m[2] === "." || TALL.test(body.replace(/\\(?:left|right)\b/g, ""));
          if (tall) { if (lefts.length) lefts[lefts.length - 1].tall = true; }
          else if (!UNSURE.test(body) && !/[<>]/.test(open.delim + m[2])) {
            const sup = /\^/.test(body), nested = /[([]|\\\{/.test(body);
            out.push({
              from: open.at, to: end,
              message: "括号里没有分数、求和这类高的式子，用普通括号就行：\\left…\\right " +
                (sup ? "遇到上标会把括号撑大，还会" : "不会让括号变大，反而") + "和前后的字隔开一点" +
                (nested ? "；里面还有一层括号，想让外层大一点可以用 \\bigl \\bigr" : ""),
              edits: [{ from: open.at, to: open.end - open.delim.length, insert: "" }, { from: i, to: end - m[2].length, insert: "" }],
            });
          }
        } else if (m[1] === "middle" && lefts.length) lefts[lefts.length - 1].tall = true;
        i = end - 1;
        continue;
      }
      if (s[i + 1] === "{" || s[i + 1] === "}") {
        handlePlain("\\" + s[i + 1], i);
        i++;
        continue;
      }
      const name = /^\\(?:[A-Za-z]+|[^]|$)/.exec(s.slice(i))[0];   // 反斜杠后面可能是换行，也可能什么都没有
      i += name.length - 1;
      continue;
    }
    if ("()[]".includes(c)) handlePlain(c, i);
  }
  return out;

  function handlePlain(tok, i) {
    const opener = PLAIN_CLOSE[tok];
    if (!opener) { plains.push({ at: i, tok, inline: textStyle() }); return; }
    const top = plains[plains.length - 1];
    if (!top || top.tok !== opener) { plains.length = 0; return; }   // [0, 1) 这样的区间：配不上就不猜了
    plains.pop();
    // 里面的矩阵、cases 自己的 & 和 \\ 不算跨行
    const body = s.slice(top.at + top.tok.length, i).replace(/\\begin\s*\{([^{}]*)\}[\s\S]*?\\end\s*\{\1\}/g, "\\begin");
    if (/\\\\|&/.test(body)) return;   // 跨行的括号不能用 \left…\right
    const found = (top.inline ? STRONG_INLINE : STRONG).exec(body);
    if (!found) return;
    out.push({
      from: top.at, to: i + tok.length,
      message: "括号里有" + tallName(found[0]) + "，普通括号盖不住，建议用 \\left" + top.tok + " \\right" + tok,
      edits: [{ from: top.at, to: top.at, insert: "\\left" }, { from: i, to: i, insert: "\\right" }],
    });
  }
}

// 位置都相对于同一份 Markdown，供逐条定位、批量修改和粘贴整理共用。
export function checkWriting(text, tree, prefs) {
  const issues = [];
  function report(from, to, message, insert, kind = "text", extra) {
    issues.push({ from, to, message, insert, kind, ...extra });
  }

  // ---- 先把全文分成三类：公式、不检查的部分（代码、链接、引文……）、正文 ----
  // Markdown 语法树之外的裸网址、邮箱和引文也原样保留。
  const excluded = /(?:https?:\/\/|www\.)[^\s，。；！？]+|[\w.+-]+@[\w.-]+|“[^”]*”|「[^」]*」/g;
  const spans = [];
  tree.iterate({
    enter(node) {
      const math = node.name === "InlineMath" || node.name === "BlockMath";
      if (!math && !protectedNodes.has(node.name)) return;
      spans.push({ from: node.from, to: node.to, math, inline: node.name === "InlineMath" });
      return false;
    },
  });
  for (const match of text.matchAll(excluded)) {
    spans.push({ from: match.index, to: match.index + match[0].length });
  }
  spans.sort((a, b) => a.from - b.from || b.to - a.to);
  const prose = [];
  const formulas = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.from >= cursor) {
      if (span.from > cursor) prose.push([cursor, span.from]);
      if (span.math) formulas.push(span);
    }
    cursor = Math.max(cursor, span.to);
  }
  if (cursor < text.length) prose.push([cursor, text.length]);

  // [a, b) 整段都在同一块正文里
  function inProse(a, b) {
    let lo = 0, hi = prose.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (a < prose[mid][0]) hi = mid - 1;
      else if (a >= prose[mid][1]) lo = mid + 1;
      else return b <= prose[mid][1];
    }
    return false;
  }
  // 正则在全文上跑（前后文看得到公式和引号），只保留落在正文里的匹配
  function* proseMatches(re) {
    for (const m of text.matchAll(re)) if (inProse(m.index, m.index + m[0].length)) yield m;
  }
  // 英文段落：段落或标题的正文里没有汉字、有英文单词（只有公式和标点的不算）
  const english = [];
  tree.iterate({
    enter(node) {
      if (node.name !== "Paragraph" && !/^(ATX|Setext)Heading/.test(node.name)) return;
      let words = "";
      for (const [a, b] of prose) {
        if (b <= node.from || a >= node.to) continue;
        words += text.slice(Math.max(a, node.from), Math.min(b, node.to));
      }
      if (!/\p{Script=Han}/u.test(words) && /[A-Za-z]{2}/.test(words)) english.push([node.from, node.to]);
      return false;
    },
  });
  const inEnglish = pos => english.some(([a, b]) => a <= pos && pos < b);

  const lineStartOf = pos => text.lastIndexOf("\n", pos - 1) + 1;
  // pos 处的字符是不是可以和后面的标点「贴在一起」：行首、列表符号、标题的 # 不行
  const joinable = pos => {
    const c = text[pos];
    return !!c && c !== "\n" && c !== "\r" && !/^(ListMark|HeaderMark|QuoteMark)$/.test(tree.resolveInner(pos, 1).name);
  };

  // ---- 正文：[[…]] 引用和中文之间不留空格（网页上「定理 1」后面接中文时会自动留出间距） ----
  if (prefs.english) {
    const REF = String.raw`\[\[[^\[\]\n]+\]\]`;
    const re = new RegExp(String.raw`(?<=[\p{Script=Han}，。；：！？、）」』”]) +(?=${REF})|(?<=${REF}) +(?=[\p{Script=Han}，。；：！？、（「『“])`, "gu");
    for (const m of proseMatches(re)) report(m.index, m.index + m[0].length, "引用和中文之间不用空格（网页上会自动留出间距）", "");
  }

  // ---- 正文：中英文之间的空格（含 **粗体**、*斜体* 的标记） ----
  if (prefs.english) {
    for (const m of proseMatches(/(\p{Script=Han})([*_~]*)( *)(?=[A-Za-z])|([A-Za-z])([*_~]*)( *)(?=\p{Script=Han})/gu)) {
      const first = m[1] ?? m[4], marks = m[2] ?? m[5], spaces = m[3] ?? m[6];
      const markFrom = m.index + first.length, spaceFrom = markFrom + marks.length;
      if (!marks) {
        if (spaces !== " ") report(spaceFrom, spaceFrom + spaces.length, "中英文之间留一个空格", " ");
        continue;
      }
      if (spaces) continue;
      // 强调标记：开头的标记前面加空格，结尾的标记后面加空格（否则 ** 不再生效）
      const node = tree.resolveInner(markFrom, 1);
      if (!/Mark$/.test(node.name) || !node.parent) continue;
      const at = node.from === node.parent.from ? markFrom : spaceFrom;
      report(at, at, "中英文之间留一个空格", " ");
    }
  }

  if (prefs.punctuation) {
    // 中文标点前后不留空格
    for (const m of proseMatches(new RegExp(`( +)(?=[${FULL_PUNCT}])`, "gu"))) {
      if (joinable(m.index - 1) && !inEnglish(m.index)) report(m.index, m.index + m[0].length, "删除中文标点前的空格", "");
    }
    for (const m of proseMatches(new RegExp(`(?<=[${FULL_PUNCT}])( +)(?=[^\\s])`, "gu"))) {
      if (!inEnglish(m.index)) report(m.index, m.index + m[0].length, "删除中文标点后的空格", "");
    }
    // 英文段落里输入法打出的全角标点 → 英文标点（后面接着字母、数字时补一个空格）
    for (const m of proseMatches(/( *)([，、；：！？。）])|(（)/gu)) {
      if (!inEnglish(m.index)) continue;
      const mark = m[2] || m[3], at = m.index + m[0].length;
      const half = HALF_PUNCT[mark];
      if (mark === "（") {
        report(m.index, at, "英文段落用英文括号「(」", (/[A-Za-z0-9.,;:!?$]/.test(text[m.index - 1] || "") ? " " : "") + half);
      } else {
        report(m.index, at, "英文段落用英文标点「" + half + "」", half + (/[A-Za-z0-9$(*_]/.test(text[at] || "") ? " " : ""));
      }
    }
    // 半角标点 → 中文标点：只在紧跟中文时。字母、数字、公式后面用英文标点（作者的习惯：「则有 $OB=a+b$.」「点 A.」）
    for (const m of proseMatches(/(?<=\p{Script=Han})( *)([,.;:!?])(?![.\d])(?:( *)(?=[\p{Script=Han}$“「（])|(?=\r?\n|$))/gu)) {
      const from = m.index, to = from + m[0].length;
      const full = punctuation[m[2]];
      report(from, to, "中文标点改为「" + full + "」", full);
    }
    // 中文省略号
    for (const m of proseMatches(/(?<![.…])(?:\.{3,}|…)(?![.…])/g)) {
      const before = text[m.index - 1], after = text[m.index + m[0].length];
      if (isHan(before) || isHan(after) || /[，。；：！？、]/.test(before || "")) {
        report(m.index, m.index + m[0].length, "中文省略号用「……」", "……");
      }
    }
    // 括号里有中文：半角括号改全角，括号外的空格去掉
    const stack = [];
    for (const [a, b] of prose) {
      for (let i = a; i < b; i++) {
        if (text[i] === "\n") stack.length = 0;
        else if (text[i] === "(") stack.push(i);
        else if (text[i] === ")" && stack.length) {
          const open = stack.pop();
          if (!/\p{Script=Han}/u.test(text.slice(open + 1, i))) continue;
          let before = 0, after = 0;
          while (text[open - 1 - before] === " ") before++;
          while (text[i + 1 + after] === " ") after++;
          if (!before || !joinable(open - before - 1)) before = 0;
          if (!after || !text[i + 1 + after] || /\s/.test(text[i + 1 + after])) after = 0;
          report(open - before, i + 1 + after, "括号里有中文，改用全角括号「（）」", undefined, "text", {
            edits: [{ from: open - before, to: open + 1, insert: "（" }, { from: i, to: i + 1 + after, insert: "）" }],
          });
        }
      }
    }
    // 直引号里有中文：改成弯引号
    let quote = -1;
    for (const [a, b] of prose) {
      for (let i = a; i < b; i++) {
        if (text[i] === "\n" && text[i + 1] === "\n") quote = -1;
        if (text[i] !== '"') continue;
        if (quote < 0) { quote = i; continue; }
        if (/\p{Script=Han}/u.test(text.slice(quote + 1, i))) {
          report(quote, i + 1, "中文引号用「“”」", undefined, "text", {
            edits: [{ from: quote, to: quote + 1, insert: "“" }, { from: i, to: i + 1, insert: "”" }],
          });
        }
        quote = -1;
      }
    }
  }

  // ---- 块标题、插图里的文字：式子没放进 $…$ 就不会渲染 ----
  const reportBare = (from, words) => {
    for (const [i, tex] of bareMath(words)) {
      report(from + i, from + i + tex.length, "「" + tex + "」不在 $…$ 里，会原样显示；加上 $ 才渲染成公式", "$" + tex + "$", "text", { batch: false });
    }
  };
  for (const m of text.matchAll(/^(:::[ \t]*[A-Za-z]+[ \t]+)(.*?)(?:\{[^{}]*[#=][^{}]*\})?[ \t]*\r?$/gm)) {
    if (!protectedAt(tree.resolveInner(m.index, 1))) reportBare(m.index + m[1].length, m[2]);
  }
  for (const m of text.matchAll(/^```figure\b.*\n([\s\S]*?)^```/gm)) {
    const fence = tree.resolveInner(m.index, 1);
    if ((fence.name === "CodeMark" ? fence.parent : fence).from !== m.index) continue;   // 讲写法的代码块里举的例子
    const start = m.index + m[0].indexOf("\n") + 1;
    for (const line of m[1].matchAll(/^.*$/gm)) {
      const step = /^(\s*step\s+)(.*)/.exec(line[0]);
      if (step) reportBare(start + line.index + step[1].length, step[2]);
      else for (const s of line[0].matchAll(/"([^"]*)"/g)) reportBare(start + line.index + s.index + 1, s[1]);
    }
  }

  const hasRomanLabels = /\$\(\\mathrm\{ii\}\)\$/.test(text);   // 同一篇里有 $(\mathrm{ii})$，那 $(i)$ 也是编号
  const boldLetters = new Set(), plainLetters = new Map();     // 大写字母：哪些加过粗，没加粗的在哪里
  for (const span of formulas) checkMath(span.from, span.to, span.inline);
  for (const [letter, places] of plainLetters) {
    if (boldLetters.has(letter)) report(places[0], places[0] + 1, "字母 " + letter + " 有的地方是粗体，有 " + places.length + " 处不是；是同一个矩阵的话请统一", undefined, "notation");
  }

  function checkMath(from, to, inline) {
    const formula = text.slice(from, to);
    const display = formula.startsWith("$$") || formula.startsWith("\\[");
    // 行内公式和中文之间的空格
    if (inline && prefs.spacing && !display) {
      const left = text.slice(lineStartOf(from), from).match(/\p{Script=Han}( *)$/u);
      const right = text.slice(to).match(/^( *)\p{Script=Han}/u);
      if (left && left[1] !== " ") report(from - left[1].length, from, "行内公式前留一个空格", " ");
      if (right && right[1] !== " ") report(to, to + right[1].length, "行内公式后留一个空格", " ");
    }
    // 行内公式后面紧跟的半角标点不改：公式后用英文标点（作者的习惯）

    const open = /^(\$\$|\$|\\\(|\\\[)/.exec(formula)?.[0] || "";
    const close = { "$$": "$$", "$": "$", "\\(": "\\)", "\\[": "\\]" }[open] || "";
    const end = close && formula.length >= open.length + close.length && formula.endsWith(close) ? formula.length - close.length : formula.length;
    const s = formula.slice(open.length, end), base = from + open.length;
    const inText = textRanges(s);
    const at = (i, len, message, insert, kind, extra) => report(base + i, base + i + len, message, insert, kind, extra);
    const spaceIfLetter = i => isLetter(s[i]) ? " " : "";

    // 首选写法（\leq → \leqslant 等）、\subset 歧义
    for (const m of s.matchAll(/\\([A-Za-z]+|.)|%[^\n]*/g)) {
      const name = m[1];
      if (!name || inText(m.index)) continue;
      const preferred = preferredCommand(name, prefs);
      if (preferred !== name) {
        at(m.index, m[0].length, m[0] + " → \\" + preferred, "\\" + preferred, "symbol");
      } else if (name === "subset" || name === "supset") {
        at(m.index, m[0].length, m[0] + " 是否允许相等？请核对 \\" + name + "eq 或 \\" + name + "neq", undefined, "notation");
      } else if (ARITY[name]) {
        // 必选参数补花括号：\frac12 → \frac{1}{2}，\mathbb R → \mathbb{R}
        let p = m.index + m[0].length, out = m[0], wrapped = false, ok = true;
        const skip = () => { while (p < s.length && /\s/.test(s[p])) p++; };
        if (name === "sqrt") {
          const q = p;
          skip();
          const e = s[p] === "[" ? s.indexOf("]", p) : -1;
          if (e >= 0) { out += s.slice(p, e + 1); p = e + 1; } else p = q;
        }
        for (let k = 0; k < ARITY[name] && ok; k++) {
          skip();
          const c = s[p];
          if (c === "{") {
            const e = groupEnd(s, p);
            if (e < 0) ok = false;
            else { out += s.slice(p, e); p = e; }
          } else if (c === "\\") {
            const t = /^\\(?:[A-Za-z]+|[^]|$)/.exec(s.slice(p))[0];
            out += "{" + t + "}"; p += t.length; wrapped = true;
          } else if (c && !/[}&^_$\s]/.test(c)) {
            const ch = String.fromCodePoint(s.codePointAt(p));
            out += "{" + ch + "}"; p += ch.length; wrapped = true;
          } else ok = false;
        }
        if (ok && wrapped) at(m.index, p - m.index, m[0] + " 的参数加上花括号：" + out, out, "symbol");
      }
    }
    // 运算符要用命令：sin x → \sin x
    for (const m of s.matchAll(OPERATOR_RE)) {
      if (!inText(m.index)) at(m.index, m[0].length, m[0] + " → \\" + m[0] + "（运算符用命令，显示为正体）", "\\" + m[0], "notation");
    }
    for (const m of s.matchAll(GLUED_OPERATOR_RE)) {
      if (inText(m.index) || OPERATORS.includes(m[1] + m[2])) continue;
      at(m.index, m[0].length, m[0] + " 是不是 \\" + m[1] + " " + m[2] + "？", "\\" + m[1] + " " + m[2], "notation", { batch: false });
    }
    // 键盘上的 <= >= != => -> 换成命令
    for (const m of s.matchAll(/<=>|<=|>=|!=|=>|->/g)) {
      if (inText(m.index) || s[m.index - 1] === "\\") continue;
      const cmd = asciiCommand(m[0], prefs);
      const factorial = m[0] === "!=";
      at(m.index, m[0].length, m[0] + " → " + cmd + (factorial ? "（如果是阶乘 n! 后面接等号，请忽略）" : ""),
        cmd + spaceIfLetter(m.index + m[0].length), "symbol", factorial ? { batch: false } : undefined);
    }
    // 多位数的上下标没加花括号：x^10 只把 1 放进上标
    for (const m of s.matchAll(/(?<!\\)([_^])(\d{2,}|-(?:\d+|[A-Za-z]))/g)) {
      if (inText(m.index)) continue;
      const where = m[1] === "^" ? "上标" : "下标";
      at(m.index, m[0].length, m[0] + " 只把第一个字符放进" + where + "，是否要写成 " + m[1] + "{" + m[2] + "}？",
        m[1] + "{" + m[2] + "}", "notation", { batch: false });
    }
    // 公式里的 ...：逗号之间 \ldots，运算符之间 \cdots
    for (const m of s.matchAll(/(?<![.\\])\.{3}(?!\.)/g)) {
      if (inText(m.index)) continue;
      const prev = s.slice(0, m.index).trimEnd().slice(-1), next = s.slice(m.index + 3).trimStart()[0] || "";
      const cmd = prev === "," || next === "," ? "\\ldots" : /[+\-=<>]/.test(prev + next) ? "\\cdots" : "";
      at(m.index, 3, cmd ? "... → " + cmd : "公式里的 ... 请改成 \\ldots（逗号之间）或 \\cdots（运算符之间）",
        cmd ? cmd + spaceIfLetter(m.index + 3) : undefined, "symbol");
    }
    // * 会显示成星号
    for (const m of s.matchAll(/(?<=[A-Za-z0-9)\]}])\s*\*\s*(?=[A-Za-z0-9(\\{])/g)) {
      if (!inText(m.index)) at(m.index, m[0].length, "公式里的 * 显示为星号；乘号请用 \\cdot 或 \\times", undefined, "notation");
    }
    // \begin…\end 里每行缩进两格，嵌套一层多两格；\end 和 \begin 对齐（以 $$ 那一行的缩进为准，引用块里的不管）
    const prefix = text.slice(lineStartOf(from), from);
    if (s.includes("\n") && /\\begin\b/.test(s) && /^[ \t]*$/.test(prefix)) {
      const base = prefix.replace(/\t/g, "    ").length;
      let depth = 0, pos = 0;
      for (const line of s.split("\n")) {
        const lead = /^[ \t]*/.exec(line)[0], rest = line.slice(lead.length);
        const level = depth - (/^\\end\b/.test(rest) ? 1 : 0);
        if (pos > 0 && rest && level >= 0 && (depth > 0 || /^\\begin\b/.test(rest))) {
          const want = " ".repeat(base + 2 * level);
          if (lead !== want) {
            at(pos, lead.length, /^\\end\b/.test(rest) ? "\\end 和对应的 \\begin 对齐"
              : level === 0 ? "\\begin 和 $$ 对齐，不用缩进" : "\\begin 里的内容缩进 " + (2 * level) + " 格（每层两格）", want, "symbol");
          }
        }
        depth += (rest.match(/\\begin\b/g) || []).length - (rest.match(/\\end\b/g) || []).length;
        pos += line.length + 1;
      }
    }
    // 大括号里的换行
    for (const r of casesSpacing(s)) {
      at(r.from, r.to - r.from, r.blank ? "大括号里不空一行，换行写 " + r.insert : "大括号里换行写 " + r.insert + "，行距松一点", r.insert, "symbol");
    }
    // 括号大小：普通括号和 \left…\right 互相建议（可能是作者有意的，只逐条确认）
    for (const b of bracketSizes(s, display, inText)) {
      at(b.from, b.to - b.from, b.message, undefined, "notation",
        { batch: false, edits: b.edits.map(e => ({ from: base + e.from, to: base + e.to, insert: e.insert })) });
    }
    // 输入法留下的全角符号
    for (const m of s.matchAll(/……|——|[，；：（）！？【】｛｝《》＜＞‘’｜＝＋－、·。]/g)) {
      if (inText(m.index)) continue;
      if (m[0] === "。") { at(m.index, 1, "公式里有「。」：句末标点请放在公式外", undefined, "symbol"); continue; }
      const half = IME_IN_MATH[m[0]];
      const unsure = m[0].length > 1 || m[0] === "、";
      at(m.index, m[0].length, "公式里的「" + m[0] + "」改为「" + half.trim() + "」" + (unsure ? "？（像是中文输入法打出来的）" : ""),
        half, "symbol", unsure ? { batch: false } : undefined);
    }
    // 公式里的中文
    for (const m of s.matchAll(/\p{Script=Han}+/gu)) {
      if (!inText(m.index)) at(m.index, m[0].length, "公式里的中文「" + m[0] + "」请移到公式外，或放进 \\text{}", undefined, "notation");
    }
    // 矩阵的括号、粗体的范围、转置
    for (const b of [...matrixBrackets(s, prefs.brackets), ...boldScope(s)]) {
      at(b.from, b.to - b.from, b.message, undefined, "symbol",
        { batch: b.batch !== false, edits: b.edits.map(e => ({ from: base + e.from, to: base + e.to, insert: e.insert })) });
    }
    // \mathrm{det} → \det；min、sec、deg 也可能是单位，不管
    for (const m of s.matchAll(/\\(?:mathrm|operatorname)\s*\{\s*([a-z]+)\s*\}/g)) {
      if (!OPERATORS.includes(m[1]) || /^(?:min|sec|deg)$/.test(m[1])) continue;
      at(m.index, m[0].length, m[0] + " → \\" + m[1], "\\" + m[1] + spaceIfLetter(m.index + m[0].length), "symbol");
    }
    // 运算符之间的 \ldots
    for (const m of s.matchAll(/(?<=[+\-=<>]\s*)\\ldots(?=\s*[+\-=<>])/g)) {
      if (!inText(m.index)) at(m.index, m[0].length, "\\ldots → \\cdots（运算符之间的省略号居中）", "\\cdots", "symbol", { batch: false });
    }
    // 编号被写成斜体的 (i)
    if (inline && hasRomanLabels && s.trim() === "(i)") {
      at(0, s.length, "$(i)$ → $(\\mathrm{i})$（和后面的 (ii) 一样用正体）", "(\\mathrm{i})", "symbol");
    }
    // 记下大写字母有没有加粗，全文看完再比
    for (const m of s.matchAll(/\\(?:boldsymbol|mathbf)\s*\{\s*([A-Z])\s*\}/g)) boldLetters.add(m[1]);
    const bare = s.replace(/\\[A-Za-z]+\s*\{[^{}]*\}/g, x => /^\\(?:[dt]?frac|sqrt|overline|widehat|hat|tilde)/.test(x) ? x : " ".repeat(x.length)).replace(/\\[A-Za-z]+/g, x => " ".repeat(x.length));
    for (const m of bare.matchAll(/(?<![A-Za-z])[A-Z](?![A-Za-z])/g)) {
      if (!plainLetters.has(m[0])) plainLetters.set(m[0], []);
      plainLetters.get(m[0]).push(base + m.index);
    }
    // e、i、d 的字体跟随偏好（偏好斜体时把 \mathrm{d} 改回 d）
    for (const m of s.matchAll(/\\mathrm\s*\{\s*([eid])\s*\}/g)) {
      const key = UPRIGHT_LETTER[m[1]];
      if (prefs[key] !== "italic" || (m.index < 4 && ROMAN_LABEL.test(s))) continue;
      at(m.index, m[0].length, m[0] + " → " + m[1] + "（" + notationFields[key][0] + "用斜体）",
        (isLetter(s[m.index - 1]) ? " " : "") + m[1], "symbol");
    }
  }

  return issues.sort((a, b) => a.from - b.from);
}
