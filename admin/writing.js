// 每项的首选值也是初始默认值。数学对象的含义由作者在插入时指定。
const font = { italic: "斜体", upright: "正体" };
export const notationFields = {
  leq: ["小于等于", { leqslant: "⩽  \\leqslant", leq: "≤  \\leq" }],
  geq: ["大于等于", { geqslant: "⩾  \\geqslant", geq: "≥  \\geq" }],
  emptyset: ["空集", { varnothing: "∅  \\varnothing", emptyset: "∅  \\emptyset" }],
  vector: ["向量", { boldsymbol: "粗斜体", vec: "短箭头", overrightarrow: "长箭头" }],
  matrix: ["矩阵", { boldsymbol: "粗斜体", mathbf: "粗正体" }],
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
  for (const key of ["expand", "notation", "punctuation", "english", "spacing"]) {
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

export function preferredCommand(name, prefs) {
  for (const key of ["leq", "geq", "emptyset"]) {
    if (Object.hasOwn(notationFields[key][1], name)) return prefs[key];
  }
  return name;
}

const protectedNodes = new Set([
  "InlineCode", "CodeBlock", "FencedCode", "Blockquote", "URL", "Autolink",
  "Link", "Image", "LinkReference", "HTMLBlock", "HTMLTag", "Comment", "Escape",
]);
export function protectedAt(node) {
  for (let part = node; part; part = part.parent) {
    if (protectedNodes.has(part.name)) return true;
  }
  return false;
}

const punctuation = { ",": "，", ".": "。", ";": "；", ":": "：", "!": "！", "?": "？" };

// 位置都相对于同一份 Markdown，供逐条定位、批量修改和粘贴整理共用。
export function checkWriting(text, tree, prefs) {
  const issues = [];
  function report(from, to, message, insert, kind = "text") {
    issues.push({ from, to, message, insert, kind });
  }
  function checkProse(start, end) {
    const prose = text.slice(start, end);
    if (prefs.english) {
      for (const m of prose.matchAll(/(?<=\p{Script=Han}) *(?=[A-Za-z])|(?<=[A-Za-z]) *(?=\p{Script=Han})/gu)) {
        if (m[0] !== " ") report(start + m.index, start + m.index + m[0].length, "中英文之间留一个空格", " ");
      }
    }
    if (prefs.punctuation) {
      for (const m of prose.matchAll(/ +(?=[，。；：！？、])/g)) {
        if (start + m.index && !/[\r\n]/.test(text[start + m.index - 1])) {
          report(start + m.index, start + m.index + m[0].length, "删除中文标点前的空格", "");
        }
      }
      for (const m of prose.matchAll(/(?<=[\p{Script=Han}A-Za-z0-9]) *([,.;:!?])(?: *(?=\p{Script=Han})|(?=$|\r?\n))/gu)) {
        const after = start + m.index + m[0].length;
        const before = prose[m.index - 1];
        if (!/\p{Script=Han}/u.test(before) && !/\p{Script=Han}/u.test(text[after] || "")) continue;
        if (after === end && end < text.length && !/[$“「]/.test(text[end])) continue;
        const replacement = punctuation[m[1]];
        report(start + m.index, start + m.index + m[0].length, "中文标点改为「" + replacement + "」", replacement);
      }
    }
  }
  function checkMath(from, to, inline) {
    const formula = text.slice(from, to);
    if (inline && prefs.spacing && !formula.startsWith("$$") && !formula.startsWith("\\[")) {
      const left = text.slice(text.lastIndexOf("\n", from - 1) + 1, from).match(/\p{Script=Han}( *)$/u);
      const right = text.slice(to).match(/^( *)\p{Script=Han}/u);
      if (left && left[1] !== " ") report(from - left[1].length, from, "行内公式前留一个空格", " ");
      if (right && right[1] !== " ") report(to, to + right[1].length, "行内公式后留一个空格", " ");
    }
    for (const m of formula.matchAll(/\\([A-Za-z]+|.)|%[^\n]*/g)) {
      const name = m[1];
      if (!name) continue;
      const pos = from + m.index;
      const preferred = preferredCommand(name, prefs);
      if (preferred !== name) {
        report(pos, pos + m[0].length, m[0] + " → \\" + preferred, "\\" + preferred, "symbol");
      } else if (name === "subset" || name === "supset") {
        report(pos, pos + m[0].length, m[0] + " 是否允许相等？请核对 \\" + name + "eq 或 \\" + name + "neq", undefined, "notation");
      }
    }
  }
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
  let cursor = 0;
  for (const span of spans) {
    if (span.from >= cursor) {
      checkProse(cursor, span.from);
      if (span.math) checkMath(span.from, span.to, span.inline);
    }
    cursor = Math.max(cursor, span.to);
  }
  checkProse(cursor, text.length);
  return issues.sort((a, b) => a.from - b.from);
}
