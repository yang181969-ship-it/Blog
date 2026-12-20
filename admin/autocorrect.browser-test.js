// 打字时自动纠正的测试：在真正的编辑器里模拟打字（npm run test:autocorrect 用无头浏览器跑它）
//   写法：[起始内容（| 是光标，没有就在末尾）, 依次打的字, 期望结果（| 是光标）, 偏好]
//   打的字用数组时，每一项是一次输入（比如输入法一次上屏的「……」）；字符串则逐字输入
//   特殊按键：{BS} 退格，{UNDO} 撤销
import { EditorView, basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { runScopeHandlers } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import { insertBracket } from "@codemirror/autocomplete";
import { mathLanguage, autoCorrect } from "./autocorrect.js";
import { writingPreferences } from "./writing.js";

const CASES = [
  // 正文标点
  ["中文", ",", "中文，|"],
  ["中文", ".", "中文。|"],
  ["中文", "...", "中文……|"],
  ["中文", "?!;:", "中文？！；：|"],
  ["English", ",", "English,|"],
  ["版本 2", ".0", "版本 2.0|"],
  ["1", ". 第一项", "1. 第一项|"],
  ["设 $x$", ",", "设 $x$,|"],
  ["则有 $OB=a+b$", ".", "则有 $OB=a+b$.|"],
  ["Let $x$", ",", "Let $x$,|"],
  ["他说“你好”", ",", "他说“你好”，|"],
  ["`中文|`", ",", "`中文,|`"],
  ["见 [中文|](url)", ",", "见 [中文,|](url)"],
  // 中文句子里，英文单词后面：也用英文标点
  ["用到 Gauss", ",", "用到 Gauss,|"],
  ["点 A", ".", "点 A.|"],
  ["见 Fig", ".", "见 Fig.|"],
  ["见 Graham，Knuth", ",", "见 Graham，Knuth,|"],
  ["see Gauss", ",", "see Gauss,|"],
  ["中文 e.g", ",", "中文 e.g,|"],
  // 英文段落里，输入法打出的全角标点
  ["Hello", ["，"], "Hello, |"],
  ["Hello", ["，", " ", "w"], "Hello, w|"],
  ["Hello", ["。"], "Hello. |"],
  ["Hello|world", ["，"], "Hello,|world"],
  ["see Lemma", ["（"], "see Lemma (|"],
  ["see Lemma (1", ["）"], "see Lemma (1)|"],
  ["Let $x$", ["，"], "Let $x$, |"],
  ["中文\n\nHello", ["，"], "中文\n\nHello, |"],
  ["中文\nHello", ["，"], "中文\nHello，|"],
  ["中文 Hello", ["，"], "中文 Hello，|"],
  ["$x$", ["，"], "$x$，|"],
  ["Hello", ["，", "{BS}"], "Hello，|"],
  ["Hello", ["，"], "Hello，|", { autocorrect: false }],
  // [[…]] 引用：中文输入法的 【【 】】 ｜
  ["由", ["【", "【"], "由[[|"],
  ["由", ["【", "【", "#cs", "】", "】"], "由[[#cs]]|"],
  ["由[[高斯和", ["｜"], "由[[高斯和||"],
  ["由", ["【", "【", "{BS}"], "由【【|"],
  ["他说【", ["注"], "他说【注|"],
  // 【】配对（打出来的、输入法上屏的），公式里照旧变成 []
  ["由", ["【"], "由【|】"],
  ["由", ["【", "注", "】"], "由【注】|"],
  ["由|得", ["【"], "由【|得"],
  ["由|。", ["【"], "由【|】。"],
  ["由【注|】", ["】"], "由【注】|"],
  ["由", ["【", "【", "#cs", "】", "】", "得"], "由[[#cs]]得|"],
  ["$x", ["【"], "$x[|]"],
  // 括号、引号
  ["中文", "(", "中文（|）"],
  ["中文", "(注)", "中文（注）|"],
  ["English", "(", "English(|)"],
  ["他说", '"', "他说“|"],
  ["他说", '"你好"', "他说“你好”|"],
  ["say", '"', 'say"|'],
  // 撤回
  ["中文", ",{BS}", "中文,|"],
  ["中文", ",{UNDO}", "中文,|"],
  ["中文", "({BS}", "中文(|)"],
  ["中文", ",{BS}{BS}", "中文|"],
  // 公式：键盘符号
  ["$a", "<=", "$a \\leqslant |"],
  ["$a", "<= b$", "$a \\leqslant b$|"],
  ["$a ", "<= b$", "$a \\leqslant b$|"],
  ["$a", "<=>", "$a \\iff |"],
  ["$a", ">=", "$a \\geqslant |"],
  ["$p", "=>", "$p \\implies |"],
  ["$f: A", "->", "$f: A \\to |"],
  ["$x_{n", "->", "$x_{n \\to |"],
  ["${", "<=", "${\\leqslant |"],
  ["$a", "<={BS}", "$a<=|"],
  ["$a", "<b", "$a<b|"],
  ["$n!", "=", "$n!=|"],
  ["a", "<=", "a<=|"],
  ["$a|$ 中", "<=", "$a \\leqslant |$ 中"],
  // 大括号里的换行：\\ → \\[4pt]
  ["$$\n\\begin{cases}\n  x=1,|\n\\end{cases}\n$$", "\\\\", "$$\n\\begin{cases}\n  x=1,\\\\[4pt]|\n\\end{cases}\n$$"],
  ["$$\n\\begin{cases}\n  x=1,", "\\\\", "$$\n\\begin{cases}\n  x=1,\\\\[4pt]|"],
  ["\\[\nf=\\begin{cases}\n  1,|\n\\end{cases}\n\\]", "\\\\", "\\[\nf=\\begin{cases}\n  1,\\\\[4pt]|\n\\end{cases}\n\\]"],
  ["$$\n\\begin{cases}\n  x=1,\\\\[4pt]\n  y=2,|\n\\end{cases}\n$$", "\\\\", "$$\n\\begin{cases}\n  x=1,\\\\[4pt]\n  y=2,\\\\[4pt]|\n\\end{cases}\n$$"],
  ["$$\n\\begin{cases}\n  x|\n\\end{cases}\n$$", ["、", "、"], "$$\n\\begin{cases}\n  x\\\\[4pt]|\n\\end{cases}\n$$"],
  ["$$\n\\begin{cases}\n  x|\n\\end{cases}\n$$", "\\\\{BS}", "$$\n\\begin{cases}\n  x\\\\|\n\\end{cases}\n$$"],
  ["$$\n\\begin{cases}\n  x|\n\\end{cases}\n$$", "\\\\[8pt", "$$\n\\begin{cases}\n  x\\\\[8pt|]\n\\end{cases}\n$$"],
  ["$$\n\\begin{cases}\n  x|[8pt]\n\\end{cases}\n$$", "\\\\", "$$\n\\begin{cases}\n  x\\\\|[8pt]\n\\end{cases}\n$$"],
  ["$$\n\\begin{cases}\n  x|\n\\end{cases}\n$$", "\\\\", "$$\n\\begin{cases}\n  x\\\\|\n\\end{cases}\n$$", { expand: false }],
  // 大括号外面、里面的矩阵、代码里照旧
  ["$$\n\\begin{aligned}\n  x|\n\\end{aligned}\n$$", "\\\\", "$$\n\\begin{aligned}\n  x\\\\|\n\\end{aligned}\n$$"],
  ["$$\n\\begin{cases}\n  \\begin{pmatrix}a|\\end{pmatrix}\n\\end{cases}\n$$", "\\\\", "$$\n\\begin{cases}\n  \\begin{pmatrix}a\\\\|\\end{pmatrix}\n\\end{cases}\n$$"],
  ["$$\n\\begin{cases}\n  x\n\\end{cases}|\n$$", "\\\\", "$$\n\\begin{cases}\n  x\n\\end{cases}\\\\|\n$$"],
  ["```\n\\begin{cases}\nx|\n\\end{cases}\n```", "\\\\", "```\n\\begin{cases}\nx\\\\|\n\\end{cases}\n```"],
  // 公式：输入法
  ["$x", ["，"], "$x,|"],
  ["$x", ["（"], "$x(|"],
  ["$x", ["……"], "$x^|"],
  ["$x", ["——"], "$x_|"],
  ["$", ["、"], "$\\|"],
  ["$a", ["·"], "$a\\cdot |"],
  ["$f", ["’"], "$f'|"],
  ["中文", ["，"], "中文，|"],
  ["中文", ["、"], "中文、|"],
  ["设 ", ["￥"], "设 $|"],
  ["$x", [["，"], "{BS}"], "$x，|"],
  // 偏好关掉
  ["中文", ",", "中文,|", { autocorrect: false }],
  ["这是[重点]{red}", ",", "这是[重点]{red}，|"],
  ["see [x]{red}", ",", "see [x]{red},|"],
  ["$x", ["，"], "$x，|", { autocorrect: false }],
  ["$a", "<=", "$a<=|", { expand: false }],
  ["$a", "<=", "$a \\leq |", { leq: "leq" }],
];

const BRACKETS = { closeBrackets: { brackets: ["(", "[", "{", "'", '"', "【"] } };
const tick = () => new Promise(r => setTimeout(r, 0));

async function run([start, typed, expected, prefOverrides]) {
  const prefs = writingPreferences(prefOverrides || {});
  const cursor = start.includes("|") ? start.indexOf("|") : start.length;
  const doc = start.replace("|", "");
  const parent = document.createElement("div");
  document.body.append(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc, selection: { anchor: cursor },
      extensions: [basicSetup, mathLanguage, autoCorrect(() => prefs), EditorState.languageData.of(() => [BRACKETS])],
    }),
  });
  const inputs = Array.isArray(typed) ? typed.flatMap(t => Array.isArray(t) ? t : [t]) : typed.match(/\{BS\}|\{UNDO\}|./gu);
  for (const input of inputs) {
    if (input === "{BS}") {
      runScopeHandlers(view, new KeyboardEvent("keydown", { key: "Backspace", keyCode: 8 }), "editor");
    } else if (input === "{UNDO}") {
      undo(view);
    } else {
      const tr = input.length === 1 && insertBracket(view.state, input);
      if (tr) view.dispatch(tr);
      else {
        const head = view.state.selection.main.head;
        view.dispatch({ changes: { from: head, insert: input }, selection: { anchor: head + input.length }, userEvent: "input.type" });
      }
    }
    await tick();
  }
  const text = view.state.doc.toString();
  const head = view.state.selection.main.head;
  const got = text.slice(0, head) + "|" + text.slice(head);
  view.destroy();
  parent.remove();
  return { start, typed: JSON.stringify(typed), expected, got, ok: got === expected };
}

const results = [];
for (const c of CASES) {
  try { results.push(await run(c)); } catch (err) { results.push({ start: c[0], typed: JSON.stringify(c[1]), expected: c[2], got: String(err), ok: false }); }
}
const out = document.createElement("pre");
out.id = "result";
out.textContent = JSON.stringify(results);
document.body.append(out);
