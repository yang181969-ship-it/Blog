// ============================================================
// 编辑器里和公式有关的判断（光标在不在公式里），以及打字时的自动纠正
//   admin.js 用它；autocorrect.test.html 在无头浏览器里测它（npm run test:autocorrect）
// ============================================================
import { EditorView, keymap } from "@codemirror/view";
import { StateField, StateEffect, Prec } from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { texMarkdown } from "./tex-markdown.js";
import { protectedAt, asciiCommand, casesRows, CASES_ROW, IME_IN_MATH } from "./writing.js";

// 写作偏好由 admin.js 传进来（偏好会在运行中改变，所以传的是取值函数）
let prefs = () => ({});

export const mathLanguage = markdown({ base: markdownLanguage, extensions: [texMarkdown] });


export function mathAt(tree, pos) {
  let node = tree.resolveInner(pos, -1);
  while (node && node.name !== "InlineMath" && node.name !== "BlockMath") node = node.parent;
  return node;
}

export function inFormula(state, pos) {
  const tree = ensureSyntaxTree(state, pos, 100) || mathLanguage.language.parser.parse(state.doc.toString());
  if (protectedAt(tree.resolveInner(pos, -1))) return false;
  const node = mathAt(tree, pos);
  if (node && pos < node.to) return true;
  // 公式还没写完（还没有结尾的 $）：试着在光标处补上结尾再解析一次。
  // 补 x$：刚打了开头的 $（不然 $$ 会被当成块级公式的开头）；补 }$：还有没配对的 {，比如 $x_{n
  const before = state.sliceDoc(0, pos);
  for (const close of ["$", "x$", "}$", "}}$", "}}}$", "$$", "\\)", "\\]"]) {
    const probe = mathAt(mathLanguage.language.parser.parse(before + close + state.sliceDoc(pos)), pos);
    if (probe && probe.to === pos + close.length && probe.from < pos) return true;
  }
  return false;
}

// 正文里（不在公式、代码、链接里）
export const inProse = (state, pos) => !inFormula(state, pos) && !protectedAt((ensureSyntaxTree(state, pos, 100) || mathLanguage.language.parser.parse(state.doc.toString())).resolveInner(pos, -1));

// ============================================================
// 打字时自动纠正（写作偏好「输入时自动转换标点」可以关）
//   正文：紧跟在中文后面打的 , . ; : ! ? ( ) " 换成中文标点；「。」后再打 . 变成「……」
//         字母、数字、行内公式后面打的标点不换（作者的习惯：公式、字母后面用英文标点）
//         英文段落（到这里为止没有汉字）里输入法打出的 ，。；：！？（） 换成英文标点，句末标点后带一个空格
//   漏掉的由「保存时自动规范」兜底（admin.js 用 writing.js 的 normalizeText）
//   公式：输入法打出的全角符号换成半角（，→ ,  ……→ ^  ——→ _  、→ \ 等，见 IME_IN_MATH）
//         <= >= <=> => -> 换成 \leqslant 等命令（这一项跟着「自动展开首选符号」）
//         大括号（cases 等环境）里打 \\ 换成 \\[4pt]；紧接着打 [ 就换成 \\[，自己写间距（也跟着「自动展开首选符号」）
//   ￥ 换成 $（中文输入法下 Shift 4）
//   【 补上 】，里面的字对上已有的内容时弹出引用列表（admin.js 的 refComplete）；【【 换成 [[
//   纠正是单独的一步：Ctrl Z，或者紧接着按退格，都恢复成刚才打的字
// ============================================================
const isHan = ch => !!ch && /\p{Script=Han}/u.test(ch);
const FULL_PUNCT = { ",": "，", ".": "。", ";": "；", ":": "：", "!": "！", "?": "？" };
const HALF_PUNCT = { "，": ", ", "、": ", ", "；": "; ", "：": ": ", "！": "! ", "？": "? ", "。": ". ", "（": "(", "）": ")" };

// 光标所在段落从开头到 pos 的正文（去掉行内公式和代码）：有没有汉字、有没有英文单词
function paragraphBefore(state, pos) {
  const line = state.doc.lineAt(pos);
  let start = line.from;
  for (let n = line.number - 1; n >= 1 && line.number - n < 50; n--) {
    const l = state.doc.line(n);
    if (!l.text.trim()) break;
    start = l.from;
  }
  return state.sliceDoc(start, pos).replace(/\$[^$\n]*\$|`[^`\n]*`/g, " ").replace(/^[ \t]*(?:#{1,6}|[-*+>]|\d+[.)])[ \t]/gm, "");
}
const setAutoFix = StateEffect.define();
// 最近一次自动纠正：{ from, to, text 换成的字, original 原来的字, at 光标位置, back 恢复后光标在原文里的位置 }
const autoFixed = StateField.define({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setAutoFix)) return e.value;
    return tr.docChanged || tr.selection ? null : value;
  },
});

function autoFix(view, from, to, insert, { cursor, original, back } = {}) {
  original ??= view.state.sliceDoc(from, to);
  cursor ??= from + insert.length;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: cursor },
    effects: setAutoFix.of({ from, to: from + insert.length, text: insert, original, at: cursor, back: back ?? original.length }),
    annotations: isolateHistory.of("full"),
    userEvent: "input.autofix",
    scrollIntoView: true,
  });
}

// 紧接着按退格：撤回自动纠正
function revertAutoFix(view) {
  const last = view.state.field(autoFixed, false);
  const sel = view.state.selection.main;
  if (!last || !sel.empty || sel.head !== last.at) return false;
  view.dispatch({
    changes: { from: last.from, to: last.to, insert: last.original },
    selection: { anchor: last.from + last.back },
    userEvent: "delete.autofix",
  });
  return true;
}

// 越过已经存在的右括号 / 右引号（不再多插一个）
function skipOver(view, from, to) {
  view.dispatch({ changes: { from, to }, selection: { anchor: from + 1 }, userEvent: "input.autofix" });
}

// 公式里的关系符号：前面补一个空格（紧跟着 { ( & 时不补），后面留一个空格
function relation(state, pos, seq) {
  const c = state.sliceDoc(pos - 1, pos);
  return (c && !/[\s{(&$]/.test(c) ? " " : "") + asciiCommand(seq, prefs()) + " ";
}

// pos 前面刚好是一个 \（不是 \\ 的后一半），而且光标在大括号环境自己这一层：再打一个 \ 就是换行
function casesBreakAt(state, pos) {
  const before = state.sliceDoc(Math.max(0, pos - 5000), pos);
  if (!/(?:^|[^\\])(?:\\\\)*\\$/.test(before)) return false;
  return casesRows(before.slice(before.lastIndexOf("$") + 1, -1)).open && inFormula(state, pos - 1);
}

// from 处刚打了 text；prev 是打字之前最近的一次自动纠正（连打 ... 和 <=> 要用）
function correctTyping(view, from, text, prev) {
  const { state } = view;
  const to = from + text.length;
  if (!state.selection.main.empty || state.sliceDoc(from, to) !== text) return;
  if (text === "￥") { if (prefs().autocorrect) autoFix(view, from, to, "$"); return; }
  const before = state.sliceDoc(Math.max(0, from - 1), from);
  const after = state.sliceDoc(to, to + 1);

  const typed = prefs().autocorrect && IME_IN_MATH[text] || text;   // 中文输入法下 \ 是「、」
  if (prefs().expand && typed === "\\" && after !== "[" && casesBreakAt(state, from)) {
    return autoFix(view, from - 1, to, CASES_ROW, { original: "\\\\" });
  }
  // 刚补成 \\[4pt] 又打 [：要自己写间距（closeBrackets 会插入一对 []）
  if ((text === "[" || text === "[]") && prev && prev.at === from && prev.text === CASES_ROW) {
    return autoFix(view, prev.from, to, "\\\\" + text, { cursor: prev.from + 3, original: CASES_ROW + text, back: CASES_ROW.length + 1 });
  }

  if (inFormula(state, from)) {
    if (text === "【】" && prefs().autocorrect) return autoFix(view, from, to, "[]", { cursor: from + 1, back: 1 });   // closeBrackets 补的一对
    if (prefs().autocorrect && Object.hasOwn(IME_IN_MATH, text)) return autoFix(view, from, to, IME_IN_MATH[text]);
    if (!prefs().expand) return;
    // 换成的命令后面已经带了空格：紧接着再打的空格不重复
    if (text === " " && prev && prev.at === from && prev.text.endsWith(" ")) {
      view.dispatch({ changes: { from, to }, selection: { anchor: from }, userEvent: "input.autofix" });
      return;
    }
    if (text === ">" && prev && prev.original === "<=" && prev.at === from) {
      return autoFix(view, prev.from, to, relation(state, prev.from, "<=>"), { original: "<=>" });
    }
    const seq = before + text;
    if (["<=", ">=", "=>", "->"].includes(seq)) return autoFix(view, from - 1, to, relation(state, from - 1, seq));
    return;
  }

  if (!prefs().autocorrect) return;
  const tree = ensureSyntaxTree(state, to, 50);
  if (!tree || protectedAt(tree.resolveInner(from, 1))) return;   // 代码、链接、网址里不动
  const lineBefore = state.sliceDoc(state.doc.lineAt(from).from, from);
  const unclosed = (open, close) => lineBefore.split(open).length - lineBefore.split(close).length > 0;
  const chinese = isHan(before) || /[，。；：！？”’）》」』]/.test(before) ||
    /[\p{Script=Han}，。；：！？”’）》」』]\*{0,3}\]\{[A-Za-z]+(?: [A-Za-z]+)?\}$/u.test(lineBefore);   // [重点]{red} 后面

  // 句末标点换成的「, 」后面带了空格：紧接着再打的空格不重复
  if (text === " " && prev && prev.at === from && prev.text.endsWith(" ")) {
    view.dispatch({ changes: { from, to }, selection: { anchor: from }, userEvent: "input.autofix" });
    return;
  }
  // [[…]] 引用：中文输入法打出的 【【 】】 ｜ ＃ 换成半角
  if (text === "【" && before === "【") return autoFix(view, from - 1, after === "】" ? to + 1 : to, "[[", { original: "【【", back: 2 });
  // 【 后面补上 】（输入法上屏的；直接打出来的由 closeBrackets 补，再打 】 时跳过去）
  if (text === "【" && (!after || /[\s，。；：！？、）]/.test(after))) {
    view.dispatch({ changes: { from: to, insert: "】" }, selection: { anchor: to }, userEvent: "input.autofix" });
    return;
  }
  const inRef = /\[\[[^\[\]\n]*$/.test(lineBefore);
  if (text === "】" && before === "】" && /\[\[[^\[\]\n]*】$/.test(lineBefore)) return autoFix(view, from - 1, to, "]]", { original: "】】", back: 2 });
  if (text === "】" && after === "】" && unclosed("【", "】")) return skipOver(view, from, to);
  if (inRef && (text === "｜" || text === "＃")) return autoFix(view, from, to, text === "｜" ? "|" : "#");

  // 英文段落里输入法打出的全角标点
  if (HALF_PUNCT[text] && /[A-Za-z0-9)\]$'"*_]/.test(before)) {
    const para = paragraphBefore(state, from);
    if (!/\p{Script=Han}/u.test(para) && /[A-Za-z]{2}/.test(para)) {
      if (text === "（") return autoFix(view, from, to, (/[A-Za-z0-9.,;:!?$]/.test(before) ? " " : "") + "(");
      if (text === "）") return autoFix(view, from, to, ")");
      return autoFix(view, from, to, after && !/\s/.test(after) ? HALF_PUNCT[text].trim() : HALF_PUNCT[text]);
    }
  }

  if (text === "." && prev && prev.at === from && (prev.text === "。" || prev.text === "……")) {
    return autoFix(view, prev.from, to, "……", { original: prev.text === "。" ? ".." : "..." });
  }
  if (FULL_PUNCT[text] && chinese) return autoFix(view, from, to, FULL_PUNCT[text]);
  // 括号：closeBrackets 打 ( 时会插入一对 ()
  if ((text === "(" || text === "()") && (chinese || /[，。；：！？、“（]/.test(before))) {
    return text === "()" ? autoFix(view, from, to, "（）", { cursor: from + 1, back: 1 }) : autoFix(view, from, to, "（");
  }
  if (text === ")" && unclosed("（", "）")) return after === "）" ? skipOver(view, from, to) : autoFix(view, from, to, "）");
  // 引号：同一行里有没配对的 “ 就是右引号，否则在中文后面是左引号
  if (text === '"' || text === '""') {
    if (unclosed("“", "”")) return after === "”" ? skipOver(view, from, to) : autoFix(view, from, to, "”");
    if (chinese || /[，。；：！？、（]/.test(before)) {
      return text === '""' ? autoFix(view, from, to, "“”", { cursor: from + 1, back: 1 }) : autoFix(view, from, to, "“");
    }
  }
}

export function autoCorrect(getPrefs) {
  prefs = getPrefs;
  return [
  autoFixed,
  Prec.highest(keymap.of([{ key: "Backspace", run: revertAutoFix }])),
  // 普通打字：等这次更新结束再纠正（更新过程中不能再改文档）
  EditorView.updateListener.of(u => {
    if (!u.docChanged || u.view.composing || !u.transactions.some(tr => tr.isUserEvent("input.type"))) return;
    let typed = null, count = 0;
    u.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
      count++;
      if (fromA === toA) typed = { from: fromB, text: inserted.toString() };
    });
    if (count !== 1 || !typed || !typed.text || typed.text.length > 2) return;
    const prev = u.startState.field(autoFixed, false);
    const doc = u.state.doc;
    queueMicrotask(() => { if (u.view.state.doc === doc) correctTyping(u.view, typed.from, typed.text, prev); });
  }),
  // 输入法：标点有时随「上屏」一起提交，上屏结束后再看一次刚提交的字
  EditorView.domEventHandlers({
    compositionend(e, view) {
      const data = e.data;
      if (!data || data.length > 2) return false;
      setTimeout(() => {
        const head = view.state.selection.main.head;
        if (!view.composing && view.state.sliceDoc(head - data.length, head) === data) correctTyping(view, head - data.length, data, null);
      }, 0);
      return false;
    },
  }),
  ];
}
